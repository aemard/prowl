import type { ComponentChildren } from 'preact';
import './Settings.css';

/** One card of a settings page. Untitled when the page's own title already names it. */
export function SettingsGroup({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ComponentChildren;
}) {
  return (
    <section class="settings-group">
      {title && <h3 class="settings-group__title">{title}</h3>}
      {description && <p class="settings-note">{description}</p>}
      {children}
    </section>
  );
}
