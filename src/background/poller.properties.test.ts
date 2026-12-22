/**
 * Property-based model tests of the poll pipeline: random sequences of GitHub changes between
 * polls (`poller.world.test-support.ts`), with a network failure or a worker stop injected at a
 * random request (so at a random publication point), run against the real worker poll. The
 * invariants it checks are listed under "Poll invariants" in docs/service-worker.md. Seeded:
 * `PROWL_PROPERTY_RUNS` runs more scenarios, `PROWL_PROPERTY_SEED` other ones.
 */
import fc from 'fast-check';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PrEvent, PrEventType, Snapshot } from '../lib/model';
import { NOTIFIED } from '../lib/storage/session';
import { defaultSettings, PR_EVENT_TYPES } from '../lib/storage/settings';
import { everyNotification } from '../lib/storage/settings.test-support';
import { getItem, setItem } from '../lib/storage/storage';
import { rateLimitWaitEnd } from '../lib/time/backoff';
import { fakeChrome, installFakeChrome } from '../test/chrome';
import { later, MINUTE, NOW, pollState, signIn } from './poller.test-support';
import {
  BOT,
  type Fault,
  gh,
  type InitialPr,
  isListed,
  type Mutation,
  OTHERS,
  VIEWER,
  World,
  type WorldPr,
} from './poller.world.test-support';

/** Every publication's events, as the notifier received them. */
const told = vi.hoisted(() => ({ events: [] as PrEvent[][] }));
vi.mock('./notifier', async (importOriginal) => {
  const real = await importOriginal<typeof import('./notifier')>();
  return {
    ...real,
    notifyEvents: (events: PrEvent[], ...rest: unknown[]) => {
      told.events.push(events);
      return (real.notifyEvents as (...args: unknown[]) => Promise<void>)(events, ...rest);
    },
  };
});

type Poller = typeof import('./poller');
type Step = { mutations: Mutation[]; fault: Fault | { kind: 'restart' } };
type Scenario = { initial: InitialPr[]; steps: Step[] };

const RUNS = Number(process.env.PROWL_PROPERTY_RUNS) || 100;
const TURN = new Set(['your_turn', 'review_requested']);
const MERGE_TURNS = new Set(['ready_to_merge', 'update_branch', 'conflicts', 'unresolved_threads']);

const actor = fc.constantFrom(VIEWER, ...OTHERS);
const commenter = fc.constantFrom(VIEWER, ...OTHERS, BOT);
// Most changes go to the first two open PRs, so the same PR changes over several polls.
const pr = fc.oneof({ weight: 3, arbitrary: fc.nat({ max: 1 }) }, fc.nat({ max: 40 }));
const checks = fc.constantFrom('success' as const, 'failure' as const, 'pending' as const);
const mutation: fc.Arbitrary<Mutation> = fc.oneof(
  fc.record({ kind: fc.constant('arrive' as const), author: actor }),
  fc.record({ kind: fc.constant('end' as const), pr, merged: fc.boolean(), by: actor }),
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('ci' as const), pr, to: checks }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('comment' as const), pr, by: commenter }) },
  fc.record({
    kind: fc.constant('review' as const),
    pr,
    by: commenter,
    state: fc.constantFrom('APPROVED' as const, 'CHANGES_REQUESTED' as const, 'COMMENTED' as const),
  }),
  fc.record({ kind: fc.constant('push' as const), pr }),
  fc.record({ kind: fc.constant('request' as const), pr, on: fc.boolean() }),
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('ready' as const), pr }) },
  fc.record({ kind: fc.constant('base' as const), pr }),
);
const fault: fc.Arbitrary<Step['fault']> = fc.oneof(
  { weight: 2, arbitrary: fc.constant({ kind: 'none' as const }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constantFrom('network' as const, 'stop' as const),
      at: fc.nat({ max: 5 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'restart' as const }) },
);
const scenario: fc.Arbitrary<Scenario> = fc.record({
  // Past `MERGE_STATE_PER_POLL` (20) open PRs, merge facts are read over several polls.
  initial: fc.array(
    fc.record({ author: actor, requested: fc.boolean(), checks, approved: fc.boolean() }),
    { minLength: 1, maxLength: 28, size: 'max' },
  ),
  steps: fc.array(
    fc.record({ mutations: fc.array(mutation, { maxLength: 5, size: 'max' }), fault }),
    { minLength: 1, maxLength: 8, size: 'max' },
  ),
});

/** A change that must be told before the next complete poll, if `holds` then. */
interface Must {
  prId: string;
  /** `<type>` of the event, or `turn` for any turn event. */
  type: string;
  since: number;
  holds: () => boolean;
}

const listedIn = (snapshot: Snapshot | undefined) =>
  new Set(Object.values(snapshot?.sections ?? {}).flat());

/** One scenario, from a fresh browser profile and a freshly started worker. */
class Run {
  readonly world: World;
  poller!: Poller;
  /** Per poll: the events of its publications, and the notifications it created. */
  readonly polls: { events: PrEvent[]; notes: string[] }[] = [];
  /** Every stored list: which PRs it lists, and the world version each was listed in. */
  readonly stored: Map<string, number>[] = [];
  readonly musts: Must[] = [];
  readonly notified = new Set<string>();
  /** PR id -> the last CI conclusion a stored list showed, while it stays in the lists. */
  readonly concluded = new Map<string, string>();
  complete = '';

  constructor(initial: InitialPr[]) {
    this.world = new World(initial);
  }

  async start() {
    installFakeChrome();
    vi.setSystemTime(NOW);
    told.events = [];
    this.world.stub();
    chrome.storage.onChanged.addListener((changes, area) => {
      const snapshot = changes.snapshot?.newValue as Snapshot | undefined;
      if (area !== 'local' || !snapshot) return;
      const versions = new Map(this.world.prs.map((p) => [p.id, p.version]));
      this.stored.push(new Map([...listedIn(snapshot)].map((id) => [id, versions.get(id) ?? -1])));
      for (const id of this.concluded.keys())
        if (!snapshot.pullRequests[id]) this.concluded.delete(id);
      for (const { id, checks } of Object.values(snapshot.pullRequests))
        if (checks.state !== 'pending') this.concluded.set(id, checks.state);
    });
    const settings = defaultSettings();
    settings.notifications = everyNotification();
    settings.notifications.events = Object.fromEntries(
      PR_EVENT_TYPES.map((type) => [type, true]),
    ) as Record<PrEventType, boolean>;
    await setItem('settings', settings);
    await signIn();
    await this.restart();
    await this.poll({ kind: 'none' });
    this.world.tracking = true;
  }

  async restart() {
    vi.resetModules();
    this.poller = await import('./poller');
  }

  /**
   * Applies the step's changes between polls three minutes apart, so merge facts also age past
   * their 15 minutes over a scenario.
   */
  async change(mutations: Mutation[]) {
    later(MINUTE);
    for (const [index, m] of mutations.entries()) {
      const stored = await getItem('snapshot');
      const changed = this.world.apply(m, gh(Date.now() + index * 1000));
      if (changed && stored) this.expect(m, changed, stored);
    }
    later(2 * MINUTE);
  }

  /**
   * The events `m` must give, judged against the stored list: a change by someone else to a
   * listed PR, a CI conclusion other than the last one seen, or a review asked.
   */
  private expect(m: Mutation, p: WorldPr, stored: Snapshot) {
    const listed = listedIn(stored).has(p.id);
    const { version, head } = p;
    const add = (type: string, holds: () => boolean) =>
      this.musts.push({ prId: p.id, type, since: this.polls.length, holds });
    const still = () => isListed(p) && p.version === version;
    if (m.kind === 'end' && m.by !== VIEWER && listed)
      add(m.merged ? 'merged' : 'closed', () => true);
    // Told while it stays the latest person's comment, whatever bots post after it.
    if (m.kind === 'comment' && m.by !== VIEWER && m.by !== BOT && listed) {
      const comment = p.comments.at(-1);
      add('comment_new', () => still() && p.comments.findLast((c) => c.author !== BOT) === comment);
    }
    const botComment = m.kind === 'review' && m.by === BOT && m.state === 'COMMENTED';
    if (m.kind === 'review' && m.by !== VIEWER && !botComment && listed) {
      const review = p.reviews.at(-1);
      const type = {
        APPROVED: 'approved',
        CHANGES_REQUESTED: 'changes_requested',
        COMMENTED: 'review_new',
      }[m.state];
      add(type, () => still() && p.reviews.includes(review as WorldPr['reviews'][number]));
    }
    if (m.kind === 'ci' && listed) {
      const seen = stored.pullRequests[p.id]?.checks.state;
      const holds = () => still() && p.checks === m.to && p.head === head;
      if (m.to === 'failure' && seen !== 'failure') add('ci_failed', holds);
      if (m.to === 'success' && this.concluded.get(p.id) === 'failure') add('ci_passed', holds);
    }
    const asked =
      m.kind === 'arrive' ? m.author !== VIEWER : m.kind === 'request' && m.on && !listed;
    if (asked) add('turn', () => still() && p.requested);
  }

  /** One poll (with the restarted worker's poll after a stop); checks what it stored and told. */
  async poll(fault: Step['fault']): Promise<void> {
    if (fault.kind === 'restart') await this.restart();
    const armed = fault.kind === 'restart' ? { kind: 'none' as const } : fault;
    const before = await pollState();
    this.world.arm(armed);
    const from = {
      events: told.events.length,
      notes: fakeChrome().__state.notificationsCreated.length,
    };
    const outcome = await Promise.race([
      this.poller.poll({ reason: 'user' }),
      this.world.stopped.then(() => 'stopped' as const),
    ]);
    const published = told.events.length - from.events;
    this.record(from);
    if (outcome === 'stopped') {
      expect((await getItem('snapshot'))?.fetchedAt).toBe(this.complete);
      await this.restart();
      return this.poll({ kind: 'none' });
    }
    if (outcome === null) return this.checkFailed(before, published);
    this.complete = outcome.snapshot.fetchedAt;
    await this.checkMusts();
  }

  private record(from: { events: number; notes: number }) {
    const events = told.events.slice(from.events).flat();
    const notes = fakeChrome().__state.notificationsCreated.slice(from.notes);
    this.polls.push({ events, notes });
  }

  /** A failed poll leaves a valid baseline: the last complete list's date, a counted failure. */
  private async checkFailed(before: Awaited<ReturnType<typeof pollState>>, published: number) {
    const state = await pollState();
    expect((await getItem('snapshot'))?.fetchedAt).toBe(this.complete);
    expect(state).toMatchObject({
      inFlight: false,
      lastError: { kind: 'network' },
      lastSuccessAt: before.lastSuccessAt,
      // A publication means GitHub answered: it ends earlier failures.
      consecutiveFailures: published > 0 ? 1 : before.consecutiveFailures + 1,
    });
    expect(rateLimitWaitEnd(state, Date.now())).toBeNull();
  }

  /** After a complete poll, every change that still stands was told, and notified. */
  private async checkMusts() {
    const stored = await chrome.storage.session.get(NOTIFIED);
    for (const id of Object.keys((stored[NOTIFIED] as object | undefined) ?? {}))
      this.notified.add(id);
    for (const must of this.musts.splice(0)) {
      if (!must.holds()) continue;
      const events = this.polls.slice(must.since).flatMap((poll) => poll.events);
      const match = (e: PrEvent) =>
        e.prId === must.prId && (must.type === 'turn' ? TURN.has(e.type) : e.type === must.type);
      expect(events.some(match), `${must.type} of ${must.prId}`).toBe(true);
      if (must.type !== 'turn')
        expect([...this.notified].some((id) => id.startsWith(`${must.prId}:${must.type}:`))).toBe(
          true,
        );
    }
  }
}

/** Invariants over the whole run: presence, turn events per poll, caps, duplicates, news. */
function checkRun(run: Run) {
  for (const { events, notes } of run.polls) {
    const turns = events.filter((e) => TURN.has(e.type)).map((e) => e.prId);
    expect(new Set(turns).size, 'one turn event per PR per poll').toBe(turns.length);
    expect(notes.filter((id) => !id.startsWith('summary:')).length).toBeLessThanOrEqual(3);
    expect(new Set(notes.filter((id) => id.startsWith('summary:'))).size).toBeLessThanOrEqual(1);
    expect(events.every((e) => e.actor !== VIEWER)).toBe(true);
    const chat = events.filter((e) => e.type === 'comment_new' || e.type === 'review_new');
    expect(
      chat.every((e) => e.actor !== BOT),
      "a bot's comments are never news",
    ).toBe(true);
  }
  const notes = run.polls.flatMap((p) => p.notes).filter((id) => !id.startsWith('summary:'));
  expect(new Set(notes).size, 'an event is notified once').toBe(notes.length);
  const all = run.polls.flatMap((p) => p.events);
  for (const p of run.world.prs) {
    const count = (match: (e: PrEvent) => boolean) =>
      all.filter((e) => e.prId === p.id && match(e)).length;
    expect(
      count((e) => e.type === 'ready_to_merge'),
      `ready_to_merge of ${p.id}`,
    ).toBeLessThanOrEqual(p.becameReady);
    const mergeTurns = count((e) => e.type === 'your_turn' && MERGE_TURNS.has(e.reason ?? ''));
    expect(mergeTurns, `merge-derived your_turn of ${p.id}`).toBeLessThanOrEqual(p.becameReady);
    expect(count((e) => e.type === 'ci_failed')).toBeLessThanOrEqual(p.failed);
    expect(count((e) => e.type === 'ci_passed')).toBeLessThanOrEqual(p.passed);
    checkPresence(run, p);
  }
}

/** A card listed, then gone from a stored list, never comes back while GitHub did not move it. */
function checkPresence(run: Run, p: WorldPr) {
  let shown: number | undefined;
  let gone = false;
  for (const stored of run.stored) {
    const version = stored.get(p.id);
    if (version === undefined) gone = shown !== undefined;
    else {
      expect(gone && version === shown, `${p.id} left and came back`).toBe(false);
      shown = version;
      gone = false;
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

it('keeps the poll invariants over random changes, failures and restarts', async () => {
  await fc.assert(
    fc.asyncProperty(scenario, async ({ initial, steps }) => {
      const run = new Run(initial);
      await run.start();
      for (const step of steps) {
        await run.change(step.mutations);
        await run.poll(step.fault);
      }
      // A last complete poll tells whatever a failure left untold.
      later(2 * MINUTE);
      await run.poll({ kind: 'none' });
      checkRun(run);
    }),
    {
      seed: Number(process.env.PROWL_PROPERTY_SEED) || 20261130,
      numRuns: RUNS,
    },
  );
}, 120_000);
