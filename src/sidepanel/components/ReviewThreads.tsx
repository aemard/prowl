import { Fragment, type RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { replyToThread, resolveThread } from '../../lib/github/threads';
import { countMessage, t } from '../../lib/i18n';
import { listedPullRequests, type PullRequest, type ReviewThread } from '../../lib/model';
import { pendingActions, runPrAction } from '../state/prActions';
import { reviewDrafts, setReviewDraft } from '../state/reviewDrafts';
import { loadThreads, reviewThreads, threadsStale } from '../state/reviewThreads';
import { snapshot } from '../state/store';
import { GitHubLink } from './GitHubLink';
import { AlertIcon, LinkExternalIcon } from './icons';
import { copy } from './PrMenu';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { recoverFocus } from './ui/focus';
import { TextField } from './ui/TextField';
import { showToast } from './ui/Toast';
import './ReviewThreads.css';

const placeOf = ({ path, line }: ReviewThread) => (line ? `${path}:${line}` : path);

/** The line it is on, whether the code moved on since, and its last comment on GitHub. */
function Where({ thread }: { thread: ReviewThread }) {
  const last = thread.comments.at(-1);
  return (
    <p class="review-thread__where">
      <code>{placeOf(thread)}</code>
      {thread.outdated && <Badge size="sm">{t('outdated')}</Badge>}
      {last && (
        <GitHubLink class="review-thread__link" href={last.url}>
          {t('viewInTheDiff')}
          <LinkExternalIcon size={12} />
        </GitHubLink>
      )}
    </p>
  );
}

/** The opening comment and the latest ones, with how many are left out between them. */
function Comments({ thread }: { thread: ReviewThread }) {
  const earlier = thread.commentCount - thread.comments.length;
  return (
    <ul class="review-thread__comments">
      {thread.comments.map((comment, index) => (
        <Fragment key={comment.url}>
          <li>
            <strong>{comment.author}</strong>{' '}
            <span class="review-thread__text">{comment.text}</span>
          </li>
          {/* Between the opening comment and the latest ones. */}
          {index === 0 && earlier > 0 && (
            <li class="review-thread__earlier">
              {countMessage(earlier, 'earlierCommentsOne', 'earlierCommentsOther')}
            </li>
          )}
        </Fragment>
      ))}
    </ul>
  );
}

/**
 * The reply being written, focused when it opens. Escape and Cancel close it, not the card, and
 * keep the text for the next Reply.
 */
function ReplyBox({
  where,
  text,
  busy,
  onText,
  onClose,
  onSend,
}: {
  where: string;
  text: string;
  busy: boolean;
  onText: (text: string) => void;
  onClose: () => void;
  onSend: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const group = useRef<HTMLDivElement>(null);
  // Before the next key: a layout effect, or the first letters typed would go to shortcuts.
  useLayoutEffect(() => box.current?.focus(), []);
  const close = () => {
    const thread = group.current?.closest<HTMLElement>('.review-thread');
    onClose();
    // The Reply button takes the box's place, and the focus it had.
    requestAnimationFrame(() =>
      thread?.querySelector<HTMLElement>('.review-thread__actions button')?.focus(),
    );
  };
  return (
    <div class="review-thread__reply" ref={group}>
      <TextField
        inputRef={box}
        label={t('replyOn', where)}
        multiline
        rows={2}
        value={text}
        onValueChange={onText}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.isComposing) return;
          event.preventDefault();
          close();
        }}
      />
      <div class="review-thread__send">
        <Button
          size="sm"
          variant="primary"
          aria-label={t('sendReplyOn', where)}
          disabled={busy || text.trim() === ''}
          onClick={onSend}
        >
          {t('replyAction')}
        </Button>
        <Button size="sm" onClick={close}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}

/** A conversation that goes (resolved elsewhere, its PR left) hands back the reply it held. */
function useUnsentReply(pr: PullRequest, thread: ReviewThread) {
  useEffect(
    () => () => {
      const text = reviewDrafts.peek()[pr.id]?.[`reply:${thread.id}`]?.trim();
      const snap = snapshot.peek();
      const threads = reviewThreads.peek()[pr.id]?.threads;
      // Listed, not only known: a merged or closed PR stays in the snapshot for one more poll.
      const listed = !snap || listedPullRequests(snap).some(({ id }) => id === pr.id);
      const here = listed && threads?.some(({ id }) => id === thread.id);
      if (!text || here) return;
      showToast({
        message: t('replyNotSent', placeOf(thread)),
        action: { label: t('copy'), onClick: () => void copy(text) },
        durationMs: 0,
      });
    },
    [],
  );
}

/**
 * Sending disables or removes the control that had the focus. Called before, returns what gives it
 * back: to this conversation, else the one that took its place, else the card.
 */
function useKeepPlace(row: RefObject<HTMLLIElement>) {
  return () => {
    const card = row.current?.closest('.pr-card');
    const index = row.current
      ? [...(row.current.parentElement?.children ?? [])].indexOf(row.current)
      : 0;
    return () =>
      recoverFocus(() => {
        const threads = card?.querySelectorAll('.review-thread') ?? [];
        return (
          threads[Math.min(index, threads.length - 1)]?.querySelector<HTMLElement>(
            'textarea, .review-thread__actions button',
          ) ?? card?.querySelector<HTMLElement>('.pr-card__toggle')
        );
      });
  };
}

/**
 * One conversation: where it is, its opening and last comments as text, Reply (which opens a box)
 * and Resolve, both named by the place they act on. A failed reply or resolve says why under the
 * thread's buttons.
 */
function Thread({ pr, thread }: { pr: PullRequest; thread: ReviewThread }) {
  const kind = `reply:${thread.id}` as const;
  // Kept with the panel's other drafts: folding the card or closing the box never loses it.
  const reply = reviewDrafts.value[pr.id]?.[kind] ?? '';
  const [writing, setWriting] = useState(reply !== '');
  const [error, setError] = useState<string>();
  const busy = pendingActions.value[pr.id] !== undefined;
  const where = placeOf(thread);
  const row = useRef<HTMLLIElement>(null);
  const recover = useKeepPlace(row);
  useUnsentReply(pr, thread);
  const act = async (name: string, done: string, run: Parameters<typeof runPrAction>[3]) => {
    setError(undefined);
    const recoverHere = recover();
    if (await runPrAction(pr, name, done, run, setError)) {
      setReviewDraft(pr.id, kind, '');
      setWriting(false);
      recoverHere();
      await loadThreads(pr);
    }
    recoverHere();
  };
  return (
    <li class="review-thread" ref={row}>
      <Where thread={thread} />
      <Comments thread={thread} />
      {writing && (
        <ReplyBox
          where={where}
          text={reply}
          busy={busy}
          onText={(text) => {
            setReviewDraft(pr.id, kind, text);
            setError(undefined);
          }}
          onClose={() => setWriting(false)}
          onSend={() =>
            void act(t('replyAction'), t('replied'), (c) => replyToThread(c, thread.id, reply))
          }
        />
      )}
      <div class="review-thread__actions">
        {thread.canReply && !writing && (
          <Button size="sm" aria-label={t('replyOn', where)} onClick={() => setWriting(true)}>
            {t('replyAction')}
          </Button>
        )}
        {/* A resolved conversation leaves the list, and would take the reply being written along. */}
        {thread.canResolve && !(writing && reply.trim()) && (
          <Button
            size="sm"
            aria-label={t('resolveConversationOn', where)}
            disabled={busy}
            onClick={() =>
              void act(t('resolveAction'), t('resolved'), (c) => resolveThread(c, thread.id))
            }
          >
            {t('resolveAction')}
          </Button>
        )}
      </div>
      {error && (
        <p class="review-thread__error" role="alert">
          <AlertIcon size={12} />
          <span>{error}</span>
        </p>
      )}
    </li>
  );
}

/**
 * The open review conversations of an expanded card, loaded when asked for: read the last
 * comments, reply or resolve without opening GitHub. Shown only when GitHub counts open ones;
 * read again when the pull request changes. When GitHub has more than Prowl reads, says so
 * rather than "none".
 */
export function ReviewThreads({
  pr,
  id,
  required = false,
}: {
  pr: PullRequest;
  id: string;
  /** The base branch merges only once they are all resolved. */
  required?: boolean;
}) {
  const entry = reviewThreads.value[pr.id];
  const stale = threadsStale(entry, pr);
  useEffect(() => {
    if (stale) void loadThreads(pr);
  }, [stale, pr.updatedAt]);
  if (pr.unresolvedThreads === 0 && !entry) return null;
  return (
    <div class="review-threads">
      <p class="pr-detail__label" id={`${id}-threads`}>
        {t('conversations')}{' '}
        {required && pr.unresolvedThreads > 0 && (
          <Badge size="sm" tone="neutral" title={t('conversationsMustBeResolved')}>
            {t('required')}
          </Badge>
        )}
      </p>
      {!entry?.threads && !entry?.error && (
        <Button size="sm" loading={entry?.loading} onClick={() => void loadThreads(pr)}>
          {countMessage(pr.unresolvedThreads, 'showConversationsOne', 'showConversationsOther')}
        </Button>
      )}
      {entry?.error && (
        <p role="alert">
          {entry.error}{' '}
          <Button size="sm" loading={entry.loading} onClick={() => void loadThreads(pr)}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
      {entry?.threads?.length === 0 && entry.complete !== false && (
        <p>{t('noOpenConversations')}</p>
      )}
      {entry?.threads && entry.threads.length > 0 && (
        <ul class="review-threads__list" aria-label={t('conversations')} aria-busy={entry.loading}>
          {entry.threads.map((thread) => (
            <Thread key={thread.id} pr={pr} thread={thread} />
          ))}
        </ul>
      )}
      {entry?.complete === false && (
        <p>
          {t('moreConversationsOnGitHub')}{' '}
          <GitHubLink href={pr.url}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      )}
    </div>
  );
}
