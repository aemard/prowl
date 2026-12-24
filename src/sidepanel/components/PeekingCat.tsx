import './PeekingCat.css';

/**
 * The logo's cat looking over an empty pull request card: the picture of a list with nothing in
 * it. The head is the logo itself (`pnpm icons` rasterizes it at 2x), so it is never a second
 * drawing of the mascot. Decorative: the title below says it in words.
 */
export function PeekingCat() {
  return (
    <svg class="peeking-cat" viewBox="22 0 176 142" width="176" height="142" aria-hidden="true">
      <image href="/icons/cat-176.png" x="66" y="2" width="88" height="88" />
      <rect class="peeking-cat__card" x="24" y="66" width="172" height="72" rx="16" />
      <g class="peeking-cat__text">
        <rect x="42" y="88" width="104" height="8" rx="4" />
        <rect x="42" y="108" width="46" height="13" rx="6.5" />
        <rect x="94" y="108" width="34" height="13" rx="6.5" />
      </g>
      <g class="peeking-cat__paws">
        <circle cx="66" cy="66" r="9" />
        <circle cx="154" cy="66" r="9" />
        <path d="M63.5 69.5v3.5M68.5 69.5v3.5M151.5 69.5v3.5M156.5 69.5v3.5" />
      </g>
    </svg>
  );
}
