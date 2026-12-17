import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Evidence } from '@/features/career-coach/api';
import { EvidenceEdit } from './evidence-edit';

const item = { claim: 'Cut p95 latency by 40%', ownership: 'individual', scope: null, measurement: null, revision: 1 } as unknown as Evidence;

it('explains each field and its limit, tied to the input', () => {
  render(<EvidenceEdit item={item} disabled={false} save={vi.fn()} cancel={vi.fn()} />);
  const claim = screen.getByLabelText('Claim');
  expect(claim).not.toHaveAttribute('maxlength');
  expect(claim).toHaveAccessibleDescription(/One fact about your work.*22 \/ 4,000/);
  expect(screen.getByLabelText('Ownership')).toHaveAccessibleDescription(/Who did the work/);
  expect(screen.getByLabelText('Contribution scope')).toHaveAccessibleDescription(/Up to 200 characters/);
  expect(screen.getByLabelText('Measurement method')).toHaveAccessibleDescription(/If you fill in one measurement field, fill in both/);
  expect(screen.getByLabelText('Estimated measurement')).toHaveAccessibleDescription(/your estimate/);
  expect(screen.getByLabelText('Measurement scope')).toHaveAccessibleDescription(/What the number covers/);
  fireEvent.change(claim, { target: { value: 'Shorter' } });
  expect(screen.getByText('7 / 4,000')).toBeInTheDocument();
});

it('keeps an over-long claim whole and blocks saving it', () => {
  const save = vi.fn();
  render(<EvidenceEdit item={item} disabled={false} save={save} cancel={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Claim'), { target: { value: 'x'.repeat(4010) } });
  expect(screen.getByText('4,010 / 4,000 · 10 over the limit')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save edit' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Claim'), { target: { value: 'x'.repeat(4000) } });
  expect(screen.getByRole('button', { name: 'Save edit' })).toBeEnabled();
});
