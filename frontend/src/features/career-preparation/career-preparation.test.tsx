import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CareerPreparation } from './career-preparation';

const auth = vi.hoisted(() => ({ owner: 'owner-a' }));
const request = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { id: auth.owner }, isCurrentUser: (id: string) => auth.owner === id }),
}));
vi.mock('@/app/lib/api/config', () => ({ makeAPIRequest: request }));

it('shows remaining entries after revocation and clears private content on account change', async () => {
  const metadata = { version: 1, created_at: '2026-11-28T12:00:00Z', reviewed_at: null };
  request.mockImplementation((path: string, options: { expectedUserId: string }) => {
    if (options.expectedUserId === 'owner-b') return Promise.resolve([]);
    if (!path.endsWith('/1')) return Promise.resolve([metadata]);
    return Promise.resolve({
      ...metadata, target_id: 'target', jd_evaluation_id: 'evaluation', omitted_entries: 2, stories: [], brief: [],
      learning_plan: [{
        requirement: { revision: 'fixture', requirement_id: 'must_have-1' },
        requirement_label: 'Go', suggestion: 'Review a synthetic practice exercise.', evidence: null,
      }],
    });
  });
  const client = new QueryClient();
  const view = () => <QueryClientProvider client={client}>
    <CareerPreparation targetId="target" evaluationId="evaluation" />
  </QueryClientProvider>;
  const { rerender } = render(view());
  const details = screen.getByText('Prepare for this target').closest('details');
  if (!details) throw new Error('Preparation section missing');
  details.open = true;
  fireEvent(details, new Event('toggle', { bubbles: true }));
  expect(await screen.findByText('Review a synthetic practice exercise.')).toBeVisible();
  expect(screen.getByText(/Some entries were removed/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Mark version reviewed' })).toBeDisabled();
  auth.owner = 'owner-b';
  rerender(view());
  expect(screen.queryByText('Review a synthetic practice exercise.')).not.toBeInTheDocument();
  expect(await screen.findByText('No saved preparation for this job analysis.')).toBeVisible();
  expect(request).toHaveBeenCalledWith(expect.any(String),
    expect.objectContaining({ expectedUserId: 'owner-b', cache: 'no-store' }));
});
