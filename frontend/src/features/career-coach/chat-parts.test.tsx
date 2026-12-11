import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Composer, RevealText } from './chat-parts';

const reducedMotion = vi.hoisted(() => ({ value: false }));
vi.mock('@/hooks/use-hydrated-reduced-motion', () => ({ useHydratedReducedMotion: () => reducedMotion.value }));

function renderComposer(props: Partial<Parameters<typeof Composer>[0]> = {}) {
  const send = vi.fn();
  const view = render(<Composer busy={false} sending={false} inputRef={createRef()} send={send} {...props} />);
  return { send, input: screen.getByLabelText('Your reply') as HTMLTextAreaElement, ...view };
}

describe('Composer', () => {
  it('sends on Enter and keeps Shift+Enter for a new line', async () => {
    const user = userEvent.setup();
    const { send, input } = renderComposer();
    await user.type(input, 'First line{Shift>}{Enter}{/Shift}second line');
    expect(send).not.toHaveBeenCalled();
    expect(input).toHaveValue('First line\nsecond line');
    await user.keyboard('{Enter}');
    expect(send).toHaveBeenCalledExactlyOnceWith('First line\nsecond line');
  });

  it('does not send while an input method is composing text', () => {
    const { send, input } = renderComposer();
    fireEvent.change(input, { target: { value: '漢' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(send).not.toHaveBeenCalled();
  });

  it('treats the legacy composition key code as composing', () => {
    const { send, input } = renderComposer();
    fireEvent.change(input, { target: { value: 'かな' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(send).not.toHaveBeenCalled();
  });

  it('caps a reply at the server limit', () => {
    const { input } = renderComposer();
    expect(input).toHaveAttribute('maxLength', '4000');
  });

  it('keeps empty and busy drafts from being sent', async () => {
    const user = userEvent.setup();
    const { send, input, unmount } = renderComposer();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await user.type(input, '   {Enter}');
    expect(send).not.toHaveBeenCalled();
    unmount();

    const busy = renderComposer({ busy: true });
    expect(busy.input).toBeDisabled();
  });

  it('clears the visible draft while a reply is in flight and restores it if the send fails', async () => {
    const user = userEvent.setup();
    const { input, rerender, send } = renderComposer();
    await user.type(input, 'I led the migration.');
    const props = { busy: true, sending: true, inputRef: createRef<HTMLTextAreaElement>(), send };
    rerender(<Composer {...props} />);
    expect(screen.getByLabelText('Your reply')).toHaveValue('');
    rerender(<Composer {...props} busy={false} sending={false} />);
    expect(screen.getByLabelText('Your reply')).toHaveValue('I led the migration.');
  });

  it('shows how much room is left near the length limit', async () => {
    const { input } = renderComposer();
    fireEvent.change(input, { target: { value: 'a'.repeat(3700) } });
    expect(screen.getByText('3700 / 4000')).toBeInTheDocument();
  });
});

describe('RevealText', () => {
  beforeEach(() => {
    reducedMotion.value = false;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows saved history immediately as one block of text', () => {
    render(<RevealText text="How did you verify it?" animate={false} />);
    expect(screen.getByText('How did you verify it?', { exact: true })).toBeInTheDocument();
  });

  it('reveals a live reply word by word while exposing the full text to assistive technology', () => {
    const { container } = render(<RevealText text="How did you verify the scheduling behavior?" animate />);
    const visible = () => container.querySelector('[aria-hidden="true"]')?.textContent ?? '';
    expect(screen.getByText('How did you verify the scheduling behavior?', { selector: '.sr-only' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60); });
    const partial = visible();
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan('How did you verify the scheduling behavior?'.length);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(container.querySelector('.sr-only')).toBeNull();
    expect(screen.getByText('How did you verify the scheduling behavior?', { exact: true })).toBeInTheDocument();
  });

  it('finishes long replies quickly instead of making the reader wait', () => {
    const long = Array.from({ length: 300 }, (_, index) => `word${index}`).join(' ');
    const { container } = render(<RevealText text={long} animate />);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(container.querySelector('.sr-only')).toBeNull();
  });

  it('stops its timer when the reply leaves the screen', () => {
    const { unmount } = render(<RevealText text="One two three four five" animate />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports each revealed step so the transcript can stay scrolled to the newest line', () => {
    const onProgress = vi.fn();
    render(<RevealText text="One two three" animate onProgress={onProgress} />);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(onProgress).toHaveBeenCalled();
  });

  it('skips the animation for reduced-motion visitors', () => {
    reducedMotion.value = true;
    const { container } = render(<RevealText text="No motion please" animate />);
    expect(container.querySelector('.sr-only')).toBeNull();
    expect(screen.getByText('No motion please', { exact: true })).toBeInTheDocument();
  });
});
