import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TargetCoverage } from './target-coverage';

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { id: 'owner-a' }, isCurrentUser: (id: string) => id === 'owner-a' }),
}));
const request = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api/config', () => ({ makeAPIRequest: request, APIError: class extends Error {} }));

const saved = { schema_version: 1, owner_id: 'owner-a', target_id: 'target-1', status: 'active', role_family: 'Backend Engineer', seniority: 'Senior' };

function show(ui: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

afterEach(() => request.mockReset());

it.each([
  ['Target Views', <TargetCoverage key="views" showDetails />],
  ['the dashboard summary', <TargetCoverage key="summary" />],
])('sends %s to the Profile when there is no target, and offers no second form', async (_name, ui) => {
  request.mockResolvedValue([]);
  show(ui);

  expect(await screen.findByRole('link', { name: 'Set your target on Profile' })).toHaveAttribute('href', '/dashboard/profile');
  expect(screen.queryByRole('button', { name: 'Create target' })).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('points at the Profile to change a saved target', async () => {
  request.mockImplementation((url: string) =>
    Promise.resolve(url.includes('/coverage') ? { target_id: 'target-1', focus: [] } : [saved]));
  show(<TargetCoverage showDetails />);

  expect(await screen.findByRole('combobox', { name: 'Career target' })).toHaveValue('target-1');
  expect(screen.getByRole('link', { name: 'Change your target on Profile' })).toHaveAttribute('href', '/dashboard/profile');
  expect(screen.queryByText('Add another target')).not.toBeInTheDocument();
});
