import type { ReactNode } from 'react';

export function FieldHelp({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} className="mt-1 text-xs opacity-70">{children}</p>;
}

const n = (value: number) => value.toLocaleString('en-US');

export function CharCount({ id, value, min = 0, max }: { id: string; value: number; min?: number; max: number }) {
  // An empty field is not an error yet; the shortfall shows once the user types.
  const problem = value > max
    ? `${n(value - max)} over the limit`
    : value > 0 && value < min
      ? `${n(min - value)} more needed`
      : null;
  return (
    <p id={id} aria-live={problem ? 'polite' : 'off'} className={`mt-1 text-xs tabular-nums ${problem ? 'font-medium text-amber-600' : 'opacity-70'}`}>
      {`${n(value)} / ${n(max)}${problem ? ` · ${problem}` : ''}`}
    </p>
  );
}
