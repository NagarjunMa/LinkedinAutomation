import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { readGuideProgress, setGuideDismissed } from '@/lib/guide-progress';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/library', useRouter: () => ({ push }) }));
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'person@example.com' }, signOutUser: vi.fn() }),
}));

import { SophisticatedSidebar } from './sophisticated-sidebar';

beforeEach(() => { localStorage.clear(); push.mockClear(); });

it('offers Help that brings the hidden guide back and opens the dashboard', () => {
  setGuideDismissed('u1', true);
  render(<SophisticatedSidebar />);
  fireEvent.click(screen.getByRole('button', { name: 'Help' }));
  expect(readGuideProgress('u1').dismissed).toBe(false);
  expect(push).toHaveBeenCalledWith('/dashboard');
});

it('has one control to collapse the sidebar and no invented account tier', () => {
  render(<SophisticatedSidebar />);
  expect(screen.getAllByRole('button', { name: 'Collapse sidebar' })).toHaveLength(1);
  expect(screen.queryByText('Professional Account')).not.toBeInTheDocument();
});
