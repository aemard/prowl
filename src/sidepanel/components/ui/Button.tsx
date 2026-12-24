import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ComponentChildren,
  MouseEventHandler,
} from 'preact';
import { cx } from './cx';
import { Spinner } from './Spinner';
import './Button.css';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
type ButtonSize = 'sm' | 'md';

type NativeButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'class' | 'className' | 'size' | 'icon' | 'loading'
>;

export interface ButtonProps extends NativeButtonProps {
  /** Default `secondary`. One `primary` per view; `danger` for destructive actions. */
  variant?: ButtonVariant;
  /** `sm` = 24 px (dense rows), `md` = 28 px (default). */
  size?: ButtonSize;
  /** Shows a spinner, sets `aria-busy` and ignores activation while staying focusable. */
  loading?: boolean;
  /** Decorative leading icon. */
  icon?: ComponentChildren;
  class?: string;
  children: ComponentChildren;
}

export interface ButtonLinkProps
  extends Omit<
      AnchorHTMLAttributes<HTMLAnchorElement>,
      'class' | 'className' | 'size' | 'icon' | 'children'
    >,
    Pick<ButtonProps, 'variant' | 'size' | 'icon' | 'class' | 'children'> {
  /** A page of the panel (`routeHref`, `settingsHref`); GitHub pages go through `GitHubLink`. */
  href: string;
}

/** A link that looks like a button: what it does is take the user to another page of the panel. */
export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  icon,
  class: className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <a {...rest} class={cx('ui-button', className)} data-variant={variant} data-size={size}>
      {icon}
      <span class="ui-button__label">{children}</span>
    </a>
  );
}

/** Blocks activation (and form submission) while a control is busy. */
export function busyGuard<T extends EventTarget>(
  loading: boolean,
  onClick: MouseEventHandler<T> | undefined,
): MouseEventHandler<T> | undefined {
  if (!loading) return onClick;
  return (event) => event.preventDefault();
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  class: className,
  type = 'button',
  onClick,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      class={cx('ui-button', className)}
      data-variant={variant}
      data-size={size}
      aria-busy={loading || undefined}
      aria-disabled={loading || rest['aria-disabled'] || undefined}
      onClick={busyGuard(loading, onClick)}
    >
      {loading ? <Spinner size={size === 'sm' ? 12 : 16} /> : icon}
      <span class="ui-button__label">{children}</span>
    </button>
  );
}
