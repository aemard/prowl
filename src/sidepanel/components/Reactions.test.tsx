import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import { reactableNode, reactionGroups } from '../../../tests/fixtures/reactions';
import { reactableOf } from '../../lib/github/reactions';
import { buildAuth } from '../../test/panel';
import { wide } from '../state/fullPage';
import { auth } from '../state/store';
import { Reactions } from './Reactions';
import { toasts } from './ui/Toast';

let answer: () => Response;
const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer());
const sent = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
const comment = () => reactableOf(reactableNode('C1', { THUMBS_UP: [2], HEART: [1, true] }));
const up = () => screen.getByRole('button', { name: /^Thumbs up/ });

describe('Reactions', () => {
  beforeEach(() => {
    auth.value = buildAuth();
    wide.value = true;
    fetch.mockClear();
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    auth.value = undefined;
    wide.value = false;
    toasts.value = [];
    vi.unstubAllGlobals();
  });

  it('adds one at once, once, then shows what GitHub counts', async () => {
    answer = () =>
      jsonResponse({
        data: { addReaction: { reactionGroups: reactionGroups({ THUMBS_UP: [5, true] }) } },
      });
    render(<Reactions to={comment()} />);
    expect(up().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(up());
    await waitFor(() => expect(up().textContent).toBe('👍 3'));
    fireEvent.click(up());
    await waitFor(() => expect(up().textContent).toBe('👍 5'));
    expect(up().getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /^Heart/ })).toBeNull();
    expect(sent().map(({ variables }) => variables)).toEqual([{ id: 'C1', content: 'THUMBS_UP' }]);
  });

  it('takes one back, and puts it back with the reason when GitHub refuses', async () => {
    answer = () => jsonResponse({ errors: [{ type: 'FORBIDDEN', message: 'No access' }] });
    render(<Reactions to={comment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Heart, 1' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Heart/ })).toBeNull());
    await waitFor(() => expect(toasts.value.at(-1)?.message).toMatch(/^Add reaction failed/));
    expect(sent()[0].query).toContain('ProwlUnreact');
    expect(screen.getByRole('button', { name: 'Heart, 1' })).toBeTruthy();
  });

  it('offers the eight of GitHub on the full page, and only those there are on a card', async () => {
    answer = () =>
      jsonResponse({
        data: { addReaction: { reactionGroups: reactionGroups({ ROCKET: [1, true] }) } },
      });
    const { container } = render(<Reactions to={reactableOf(reactableNode('C2'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add reaction' }));
    expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(8);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Rocket/ }));
    expect(await screen.findByRole('button', { name: 'Rocket, 1' })).toBeTruthy();
    wide.value = false;
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add reaction' })).toBeNull());
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('only shows them where the viewer cannot react, and nothing when GitHub did not say', () => {
    const locked = reactableOf({ ...reactableNode('C3', { EYES: [4] }), viewerCanReact: false });
    const { rerender, container } = render(<Reactions to={locked} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Eyes, 4' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add reaction' })).toBeNull();
    rerender(<Reactions to={reactableOf({})} />);
    expect(container.innerHTML).toBe('');
  });
});
