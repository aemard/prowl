import { useId } from 'preact/hooks';
import type { SelectOption } from './Select';
import './Segmented.css';

export interface SegmentedProps<T extends string> {
  /** Visible label, sentence case: "Theme". */
  label: string;
  value: T;
  /** Two or three short choices; longer lists are a `Select`. */
  options: readonly SelectOption<T>[];
  /** What the choice changes, under it. */
  hint?: string;
  onValueChange: (value: T) => void;
}

/** One choice of a few, all in view: native radios, so arrow keys and forms behave as usual. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  hint,
  onValueChange,
}: SegmentedProps<T>) {
  const id = useId();
  return (
    <div class="ui-segmented-field">
      <span id={id} class="ui-segmented-field__label">
        {label}
      </span>
      <div
        class="ui-segmented"
        role="radiogroup"
        aria-labelledby={id}
        aria-describedby={hint && `${id}-hint`}
      >
        {options.map((option) => (
          <label key={option.value} class="ui-segmented__option">
            <input
              type="radio"
              class="sr-only"
              name={id}
              checked={option.value === value}
              onChange={() => onValueChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {hint && (
        <p id={`${id}-hint`} class="ui-segmented-field__hint">
          {hint}
        </p>
      )}
    </div>
  );
}
