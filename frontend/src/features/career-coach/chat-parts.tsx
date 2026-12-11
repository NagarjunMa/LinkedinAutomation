'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import { ArrowUp } from 'lucide-react';
import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion';

const MAX_REPLY_LENGTH = 4000;
const COUNTER_FROM = 3600;
const MAX_INPUT_HEIGHT_PX = 200;

/* A live reply should feel typed, not make the reader wait: short replies reveal at a
 * natural pace and long replies speed up so the whole reveal stays around a second. */
const REVEAL_TARGET_MS = 1200;
const REVEAL_MIN_STEP_MS = 16;
const REVEAL_MAX_STEP_MS = 45;

/**
 * Reveals a saved coach reply word by word. The reply is already persisted, so this is
 * presentation only: assistive technology receives the full text at once, reduced-motion
 * visitors see it immediately, and the finished state is a single plain text node.
 */
export function RevealText({ text, animate, onProgress }: { text: string; animate: boolean; onProgress?: () => void }) {
  const reduceMotion = useHydratedReducedMotion();
  const tokens = useMemo(() => text.match(/\S+\s*|\s+/g) ?? [], [text]);
  const [shown, setShown] = useState(0);
  const finished = !animate || reduceMotion || shown >= tokens.length;

  useEffect(() => {
    if (finished) return;
    const step = Math.min(REVEAL_MAX_STEP_MS, Math.max(REVEAL_MIN_STEP_MS, REVEAL_TARGET_MS / tokens.length));
    const perTick = Math.max(1, Math.ceil((tokens.length * step) / REVEAL_TARGET_MS));
    const timer = window.setInterval(() => setShown(count => count + perTick), step);
    return () => window.clearInterval(timer);
  }, [finished, tokens.length]);

  useEffect(() => {
    if (animate && shown > 0) onProgress?.();
  }, [animate, shown, onProgress]);

  if (finished) return <>{text}</>;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {tokens.slice(0, shown).map((token, index) => (
          <span key={index} className="coach-word">{token}</span>
        ))}
        <span className="coach-caret" />
      </span>
    </>
  );
}

/** Shown while the coach prepares a reply; the status region already announces the wait. */
export function TypingIndicator() {
  return (
    <li aria-hidden="true" className="max-w-[65ch]" data-testid="coach-typing">
      <p className="mb-1 text-xs font-medium text-muted-foreground">Coach</p>
      <span className="inline-flex items-center gap-1 rounded-lg bg-muted px-3 py-3">
        {[0, 1, 2].map(index => (
          <span key={index} className="size-1.5 rounded-full bg-muted-foreground/70 motion-safe:animate-bounce"
            style={{ animationDelay: `${index * 150}ms` }} />
        ))}
      </span>
    </li>
  );
}

/**
 * Chat composer: grows with its content, sends on Enter, keeps Shift+Enter for new lines,
 * and never sends while an input method is composing. While a reply is in flight the draft
 * is shown in the transcript instead; if the send fails the draft reappears for editing.
 */
export function Composer({ busy, sending, inputRef, send }: {
  busy: boolean;
  sending: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  send: (body: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const inputId = useId();
  const hintId = useId();
  const value = sending ? '' : draft;
  const canSend = !busy && !sending && draft.trim().length > 0;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    const height = input.scrollHeight;
    input.style.height = `${Math.min(height, MAX_INPUT_HEIGHT_PX)}px`;
    input.style.overflowY = height > MAX_INPUT_HEIGHT_PX ? 'auto' : 'hidden';
  }, [value, inputRef]);

  return (
    <form className="space-y-1.5" onSubmit={event => {
      event.preventDefault();
      if (canSend) send(draft);
    }}>
      <label htmlFor={inputId} className="sr-only">Your reply</label>
      <div className="flex items-end gap-2 rounded-xl border border-input bg-background p-1.5 shadow-sm transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
        <textarea id={inputId} ref={inputRef} rows={1} maxLength={MAX_REPLY_LENGTH} value={value} disabled={busy}
          placeholder="Reply to the coach…" aria-describedby={hintId}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
            if (event.key === 'Enter' && !event.shiftKey && !composing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-6 text-foreground outline-none [overflow-wrap:anywhere] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60" />
        <button type="submit" aria-label="Send" disabled={!canSend}
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-[background-color,color,transform] duration-150 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring enabled:motion-safe:active:scale-95 disabled:bg-muted disabled:text-muted-foreground">
          <ArrowUp aria-hidden="true" className="size-4" />
        </button>
      </div>
      <p id={hintId} className="flex justify-between gap-3 px-1 text-xs text-muted-foreground">
        <span>Enter to send · Shift + Enter for a new line</span>
        {draft.length >= COUNTER_FROM && <span>{draft.length} / {MAX_REPLY_LENGTH}</span>}
      </p>
    </form>
  );
}
