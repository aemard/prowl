import { useRef } from 'preact/hooks';
import { activityKey, seenBefore } from '../../lib/activity';
import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest, ReviewState } from '../../lib/model';

const REVIEWED: Partial<Record<ReviewState, 'approved' | 'requestedChanges' | 'commented'>> = {
  approved: 'approved',
  changes_requested: 'requestedChanges',
  commented: 'commented',
};

/**
 * What others and CI did to `pr` since the user last saw it (`facts`, from `prLocal.seenFacts`),
 * in the notifications' words: "alice approved", "CI failed". As there, the viewer's own acts and
 * bots' comments are no news. Empty when nothing worth a word changed, or it was never seen.
 */
export function newsSince(pr: PullRequest, facts: string | undefined, viewer: string): string[] {
  const before = seenBefore(facts);
  if (!before) return [];
  const news = pr.reviews.flatMap(({ id, author, isBot, state }) => {
    const verb = REVIEWED[state];
    const told = verb && !before.reviewIds.includes(id) && !sameLogin(author, viewer);
    return told && !(isBot && state === 'commented') ? [t(verb, author)] : [];
  });
  const comment = pr.lastHumanComment;
  if (
    comment &&
    pr.commentCount > before.commentCount &&
    comment.createdAt > before.lastCommentAt &&
    !sameLogin(comment.author, viewer)
  ) {
    news.push(t('commented', comment.author));
  }
  if (pr.checks.state !== before.checks) {
    if (pr.checks.state === 'failure') news.push(t('ciFailed'));
    if (pr.checks.state === 'success') news.push(t('ciPassed'));
  }
  if (!sameLogin(pr.author?.login, viewer)) {
    if (pr.headSha !== before.headSha) news.push(t('newCommits'));
    if (before.isDraft && !pr.isDraft) news.push(t('readyForReview'));
  }
  return [...new Set(news)];
}

/**
 * The news of a card while it is on screen. Resting on a card marks it seen after a moment, so
 * the words stay until it changes again or leaves the screen; they would vanish mid-read.
 */
export function useNews(
  pr: PullRequest,
  unseen: boolean,
  facts: string | undefined,
  viewer: string,
) {
  const kept = useRef<{ key: string; news: string[] }>();
  const key = activityKey(pr);
  if (unseen) kept.current = { key, news: newsSince(pr, facts, viewer) };
  return kept.current?.key === key ? kept.current.news : [];
}
