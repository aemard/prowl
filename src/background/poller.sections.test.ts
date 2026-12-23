import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closedNode,
  headCommit,
  nodesResponse,
  prNode,
  searchResponse,
} from '../../tests/fixtures/github';
import { jsonResponse } from '../../tests/fixtures/http';
import type { Snapshot } from '../lib/model';
import { defaultSettings } from '../lib/storage/settings';
import { getItem, setItem } from '../lib/storage/storage';
import { poll } from './poller';
import { at, CHECKS, github, later, MINUTE, NOW, PR, signIn } from './poller.test-support';

const REVIEW = 'user-review-requested:@me';
const ENDED = at(NOW + MINUTE);
const types = (result: { events: { type: string }[] } | null) =>
  result?.events.map(({ type }) => type);

/** The sections of `kinds` on, searched in their default order. */
async function sections(kinds: string[]) {
  const settings = defaultSettings();
  settings.sections = settings.sections.map((section) => ({
    ...section,
    enabled: kinds.includes(section.kind),
  }));
  await setItem('settings', settings);
}

describe('poll across sections', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * The viewer's PR, found by "Created by me" until `end` (merged or closed by hubot), with the
   * list stored when the poll after reached "Review requested".
   */
  async function ending(state: 'MERGED' | 'CLOSED') {
    let ended = false;
    let midPoll: Snapshot | undefined;
    github(async (query) => {
      if (query === undefined)
        return nodesResponse([PR], [closedNode(PR, { state, by: 'hubot', updatedAt: ENDED })]);
      if (query.includes(REVIEW) && ended) midPoll = await getItem('snapshot');
      return searchResponse(query.includes(' author:@me') && !ended ? [prNode()] : []);
    });
    await signIn();
    await poll();
    ended = true;
    later(3 * MINUTE);
    return { result: await poll(), midPoll: () => midPoll };
  }

  it('tells a merge out of the first section, keeping the card until the poll knows', async () => {
    const { result, midPoll } = await ending('MERGED');
    expect(types(result)).toEqual(['merged']);
    expect(result?.events[0]).toMatchObject({
      id: `${PR}:merged:${'a'.repeat(40)}`,
      actor: 'hubot',
    });
    // Not found by its search yet not known merged: still listed as it was.
    expect(midPoll()?.sections.authored).toEqual([PR]);
    expect(midPoll()?.pullRequests[PR]?.state).toBe('open');
    expect(result?.snapshot.pullRequests[PR]?.state).toBe('merged');
  });

  it('tells a close out of the first section', async () => {
    const { result } = await ending('CLOSED');
    expect(types(result)).toEqual(['closed']);
  });

  it('tells a merge with one section', async () => {
    await sections(['authored']);
    const { result } = await ending('MERGED');
    expect(types(result)).toEqual(['merged']);
  });

  it('tells what changed on a PR that moved to a later section', async () => {
    await sections(['authored', 'review_requested', 'mentioned']);
    let moved = false;
    const theirs = (passing: boolean) =>
      prNode({
        author: { __typename: 'User', login: 'hubot', avatarUrl: '' },
        updatedAt: passing ? ENDED : '2026-10-05T12:00:00Z',
        commits: headCommit(passing ? CHECKS.success : CHECKS.failure),
      });
    github((query) => {
      if (query?.includes(REVIEW)) return searchResponse(moved ? [] : [theirs(false)]);
      if (query?.includes('mentions:@me')) return searchResponse(moved ? [theirs(true)] : []);
      return searchResponse([]);
    });
    await signIn();
    await poll();
    moved = true;
    later(3 * MINUTE);
    const result = await poll();
    expect(types(result)).toEqual(['ci_passed']);
    expect(result?.snapshot.sections).toMatchObject({ review_requested: [], mentioned: [PR] });
  });

  it('keeps a pending section’s error and coverage while it waits for its search', async () => {
    let midPoll: Snapshot | undefined;
    let polled = 0;
    github(async (query) => {
      if (!query?.includes(REVIEW)) return searchResponse([prNode()]);
      if (polled > 1) midPoll = await getItem('snapshot');
      return jsonResponse({ message: 'Something went wrong' }, { status: 502 });
    });
    await signIn();
    polled = 1;
    await poll();
    const failed = await getItem('snapshot');
    expect(failed?.sectionErrors?.review_requested).toBeTruthy();
    polled = 2;
    later(3 * MINUTE);
    await poll();
    expect(midPoll?.sectionsPending).toEqual(['review_requested']);
    expect(midPoll?.sectionErrors?.review_requested).toBe(failed?.sectionErrors?.review_requested);
    expect(midPoll?.sectionCoverage?.review_requested).toEqual(
      failed?.sectionCoverage?.review_requested,
    );
  });
});
