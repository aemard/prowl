import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { Button } from './ui/Button';
import { TextField } from './ui/TextField';

/** Ctrl or ⌘ with Enter sends what is being written, as on GitHub. */
export const isSend = ({ key, ctrlKey, metaKey }: KeyboardEvent) =>
  key === 'Enter' && (ctrlKey || metaKey);
export const sendKeys = () => `Ctrl / ⌘ + ${t('keyEnter')}`;

/**
 * A reply, or a comment on a line, being written: focused when it opens. Escape and Cancel close
 * it, not the card, and keep the text for the next time.
 */
export function ReplyBox({
  label,
  send,
  sendLabel,
  text,
  busy,
  onText,
  onClose,
  onSend,
  children,
}: {
  label: string;
  /** What the button says, and its accessible name. */
  send: string;
  sendLabel: string;
  text: string;
  busy: boolean;
  onText: (text: string) => void;
  onClose: () => void;
  onSend: () => void;
  /** Another way to send it. */
  children?: ComponentChildren;
}) {
  const box = useRef<HTMLElement>(null);
  const group = useRef<HTMLDivElement>(null);
  // Before the next key: a layout effect, or the first letters typed would go to shortcuts.
  useLayoutEffect(() => box.current?.focus(), []);
  const close = () => {
    const thread = group.current?.closest<HTMLElement>('.review-thread, .diff__line');
    onClose();
    // What opened the box takes back the focus.
    requestAnimationFrame(() =>
      thread?.querySelector<HTMLElement>('.review-thread__actions button, .diff__number')?.focus(),
    );
  };
  return (
    <div class="review-thread__reply" ref={group}>
      <TextField
        inputRef={box}
        label={label}
        multiline
        rows={Math.min(12, Math.max(2, text.split('\n').length))}
        value={text}
        onValueChange={onText}
        onKeyDown={(event) => {
          if (isSend(event) && !busy && text.trim() !== '') onSend();
          if (event.key !== 'Escape' || event.isComposing) return;
          event.preventDefault();
          close();
        }}
      />
      <div class="review-thread__send">
        <Button
          size="sm"
          variant="primary"
          aria-label={sendLabel}
          title={sendKeys()}
          disabled={busy || text.trim() === ''}
          onClick={onSend}
        >
          {send}
        </Button>
        {children}
        <Button size="sm" onClick={close}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
