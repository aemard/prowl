import type { AnchorHTMLAttributes } from 'preact';
import { t } from '../../lib/i18n';
import { isGitHubUrl } from '../../lib/url';
import { openGitHubUrl } from '../openUrl';
import { LinkExternalIcon } from './icons';
import './ui/Button.css';

type GitHubLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'target'> & {
  href: string;
};

/**
 * A link to GitHub that opens in a new tab through `openGitHubUrl`, and says so to assistive tech.
 * With Ctrl, Cmd or Shift, Chrome opens it its own way (a background tab, a window). Only URLs on the GitHub web
 * origin (`env.webUrl`) are links; any other (a third-party CI, say) renders as plain text, which
 * nothing could open, so it is neither styled nor announced as a link.
 */
export function GitHubLink({ href, ...rest }: GitHubLinkProps) {
  // A `generic` span may not carry an `aria-label`: keep only its look and tooltip.
  if (!isGitHubUrl(href)) {
    return (
      <span class={rest.class} title={rest.title}>
        {rest.children}
      </span>
    );
  }
  return (
    <a
      {...rest}
      href={href}
      aria-description={t('opensInANewTab')}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        void openGitHubUrl(href);
      }}
    />
  );
}

/** An action done on GitHub, among the buttons of a row: a link that looks like them. */
export function GitHubButtonLink({ href, children }: Pick<GitHubLinkProps, 'href' | 'children'>) {
  return (
    <GitHubLink class="ui-button" data-variant="secondary" data-size="sm" href={href}>
      <span class="ui-button__label">{children}</span>
      <LinkExternalIcon size={12} />
    </GitHubLink>
  );
}
