import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TargetCoverage } from './target-coverage';

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { id: 'owner-a' }, isCurrentUser: (id: string) => id === 'owner-a' }),
}));
const request = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api/config', () => ({ makeAPIRequest: request, APIError: class extends Error {} }));

const created = { schema_version: 1, owner_id: 'owner-a', target_id: 'target-1', status: 'active', role_family: 'Backend Engineer', seniority: 'Senior' };

function show(ui: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

afterEach(() => request.mockReset());

it('creates a target on the Target Views page and selects it', async () => {
  let saved: object[] = [];
  request.mockImplementation((url: string, options: { method?: string; body?: string }) => {
    if (options.method === 'POST') { saved = [created]; return Promise.resolve(created); }
    if (url.includes('/coverage')) return Promise.resolve({ target_id: 'target-1', focus: [] });
    return Promise.resolve(saved);
  });
  show(<TargetCoverage showDetails />);

  fireEvent.change(await screen.findByRole('textbox', { name: 'Target role' }), { target: { value: ' Backend Engineer ' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Seniority' }), { target: { value: 'Senior' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Target priorities' }), { target: { value: 'distributed systems\n\n' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create target' }));

  expect(await screen.findByRole('combobox', { name: 'Career target' })).toHaveValue('target-1');
  const post = request.mock.calls.find(([, options]) => options.method === 'POST');
  expect(post?.[0]).toBe('/api/v1/career/targets');
  expect(JSON.parse(post?.[1].body)).toEqual({ role_family: 'Backend Engineer', seniority: 'Senior', desired_work: ['distributed systems'] });
});

it('keeps the typed values and explains a failed save', async () => {
  request.mockImplementation((_url: string, options: { method?: string }) =>
    options.method === 'POST' ? Promise.reject(new Error('offline')) : Promise.resolve([]));
  show(<TargetCoverage showDetails />);

  fireEvent.change(await screen.findByRole('textbox', { name: 'Target role' }), { target: { value: 'Backend Engineer' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Seniority' }), { target: { value: 'Senior' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create target' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('The target could not be verified');
  expect(screen.getByRole('textbox', { name: 'Target role' })).toHaveValue('Backend Engineer');
});

it('sends the dashboard summary to Target Views when there is no target', async () => {
  request.mockResolvedValue([]);
  show(<TargetCoverage />);

  expect(await screen.findByRole('link', { name: 'Set a career target' })).toHaveAttribute('href', '/dashboard/targets');
  expect(screen.queryByRole('button', { name: 'Create target' })).not.toBeInTheDocument();
});
