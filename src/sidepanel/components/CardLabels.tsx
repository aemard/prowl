import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { formatNumber } from '../../lib/i18n';
import type { Label } from '../../lib/model';

/** Labels a card names at most; the rest collapse into "+N". */
const MAX_LABELS = 3;
/** The last label shown may shrink to this many em, never to a one-letter stub. */
const MIN_LABEL_EM = 4;

/** A label's width unshrunk, capped as the row caps it (12em, `.pr-label`). */
function naturalWidth(label: HTMLElement): number {
  const style = getComputedStyle(label);
  const cap = Number.parseFloat(style.maxWidth) || Number.POSITIVE_INFINITY;
  return Math.min(label.scrollWidth + label.offsetWidth - label.clientWidth, cap);
}

/**
 * How many of the row's labels fit beside a "+N" for the others: every one in full but the last,
 * which may shrink to `MIN_LABEL_EM`. Hidden labels stay laid out (`data-overflow`) so their
 * width is known.
 */
function labelsThatFit(row: HTMLElement, beyond: number): number {
  const labels = [...row.querySelectorAll<HTMLElement>('.pr-label:not(.pr-label--more)')];
  const more = row.querySelector<HTMLElement>('.pr-label--more');
  const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
  const widths = labels.map(naturalWidth);
  for (let count = labels.length; count > 0; count--) {
    const last = labels[count - 1] as HTMLElement;
    const min = (Number.parseFloat(getComputedStyle(last).fontSize) || 0) * MIN_LABEL_EM;
    const needed =
      widths.slice(0, count - 1).reduce((sum, width) => sum + width + gap, 0) +
      Math.min(widths[count - 1] ?? 0, min) +
      (count < labels.length || beyond > 0 ? gap + (more?.offsetWidth ?? 0) : 0);
    if (needed <= row.clientWidth) return count;
  }
  return 0;
}

/**
 * The first labels on one line and "+N" for the rest (named in its tooltip): a label that would
 * only show a letter or two joins the "+N" instead. Measured after layout and on every resize.
 */
export function CardLabels({ labels }: { labels: readonly Label[] }) {
  const row = useRef<HTMLSpanElement>(null);
  const named = labels.slice(0, MAX_LABELS);
  const beyond = labels.length - named.length;
  const [fit, setFit] = useState(named.length);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const measure = () => setFit(labelsThatFit(element, beyond));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [labels, beyond]);
  if (labels.length === 0) return null;
  const rest = labels.slice(fit);
  return (
    <span class="pr-card__labels" ref={row}>
      {named.map(({ name, color }, index) => (
        <span
          class="pr-label"
          key={name}
          title={name}
          data-overflow={index >= fit || undefined}
          style={{ '--label-color': `#${color}` }}
        >
          {name}
        </span>
      ))}
      <span
        class="pr-label pr-label--more"
        title={rest.map((label) => label.name).join(', ')}
        data-overflow={rest.length === 0 || undefined}
      >
        +{formatNumber(rest.length)}
      </span>
    </span>
  );
}
