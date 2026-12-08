import { describe, expect, it } from 'vitest';
import type { PullRequest } from '../../lib/model';
import { emptyPrLocal, snooze } from '../../lib/storage/prLocal';
import { buildPullRequest } from '../../test/panel';
import { type InactiveRule, splitSection } from './ListModel';

const NOW = Date.parse('2026-10-27T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();
const idle = (number: number, days: number, overrides: Partial<PullRequest> = {}) =>
  buildPullRequest({ number, updatedAt: daysAgo(days), ...overrides });
const rule = (afterDays: number, yourTurn: PullRequest[] = []): InactiveRule => ({
  afterDays,
  yourTurn: new Set(yourTurn.map((pr) => pr.id)),
});

const recent = idle(1, 2, { lastCommitAt: daysAgo(60) });
const old = idle(2, 40);
const oldSnoozed = idle(3, 90);
const snoozed = idle(4, 1);
const local = [oldSnoozed, snoozed].reduce(
  (state, pr) => snooze(state, pr.id, NOW + 3_600_000),
  emptyPrLocal(),
);
const all = [old, recent, oldSnoozed, snoozed];

describe('splitSection', () => {
  it('sets aside snoozed PRs, then inactive ones, each part in the given order', () => {
    expect(splitSection(all, local, NOW, rule(30))).toEqual({
      shown: [recent],
      inactive: [old],
      // Snoozed wins over inactive: the PR is in one fold only.
      snoozed: [oldSnoozed, snoozed],
    });
    // The snooze over, the old one joins the inactive fold.
    expect(splitSection(all, local, NOW + 7_200_000, rule(30))).toEqual({
      shown: [recent, snoozed],
      inactive: [old, oldSnoozed],
      snoozed: [],
    });
  });

  it('reads activity from updatedAt (any push, comment or review), not the head commit', () => {
    // `recent` has a 60-day-old head commit but a comment two days ago.
    expect(splitSection([recent], emptyPrLocal(), NOW, rule(14)).shown).toEqual([recent]);
    expect(splitSection([idle(5, 14)], emptyPrLocal(), NOW, rule(14)).inactive).toHaveLength(1);
    expect(splitSection([idle(5, 13.9)], emptyPrLocal(), NOW, rule(14)).inactive).toEqual([]);
  });

  it('folds nothing when off', () => {
    expect(splitSection([old, idle(5, 400)], emptyPrLocal(), NOW, rule(0)).inactive).toEqual([]);
  });

  it('never folds a PR where it is the viewer’s turn', () => {
    const waiting = idle(6, 200);
    expect(splitSection([waiting, old], emptyPrLocal(), NOW, rule(30, [waiting]))).toEqual({
      shown: [waiting],
      inactive: [old],
      snoozed: [],
    });
  });

  it('never folds by kind: drafts and bots stay in the list while active', () => {
    const pr = idle(7, 1, {
      isDraft: true,
      author: { login: 'bot', avatarUrl: '', isBot: true },
      lastCommitAt: '2020-01-01T00:00:00Z',
    });
    expect(splitSection([pr], emptyPrLocal(), NOW, rule(14)).shown).toEqual([pr]);
  });

  it('folds a stack only when every open member it lists is inactive', () => {
    const member = (number: number, position: number, days: number, stack = 'S1') =>
      idle(number, days, {
        stack: { id: stack, number: 1, size: 2, position, base: 'main' },
      });
    const [bottom, top] = [member(10, 1, 60), member(11, 2, 1)];
    expect(splitSection([bottom, top], emptyPrLocal(), NOW, rule(30)).inactive).toEqual([]);
    const [a, b] = [member(12, 1, 60, 'S2'), member(13, 2, 45, 'S2')];
    expect(splitSection([a, b], emptyPrLocal(), NOW, rule(30)).inactive).toEqual([a, b]);
    // A merged member is a plain card: it neither holds the stack nor is held by it.
    const merged = { ...member(14, 1, 50, 'S3'), state: 'merged' as const };
    const open = member(15, 2, 1, 'S3');
    expect(splitSection([merged, open], emptyPrLocal(), NOW, rule(30)).inactive).toEqual([merged]);
  });
});
