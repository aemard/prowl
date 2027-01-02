import { useState } from 'preact/hooks';
import './SleepingCat.css';

/**
 * The mascot asleep: the picture of a list with nothing in it. Touched, it opens its eyes, blinks
 * and goes back to sleep. Decorative, so hidden from assistive tech: the title below says it in
 * words. Both pictures come from `docs/brand/sleeping-cat.py`.
 */
export function SleepingCat() {
  const [awake, setAwake] = useState(false);
  const wake = () => setAwake(true);
  return (
    <div
      class={awake ? 'sleeping-cat sleeping-cat--awake' : 'sleeping-cat'}
      aria-hidden="true"
      onPointerEnter={wake}
      onPointerDown={wake}
    >
      <img src="/icons/sleeping-cat.avif" width="200" height="133" alt="" />
      <span class="sleeping-cat__eyes" onAnimationEnd={() => setAwake(false)} />
    </div>
  );
}
