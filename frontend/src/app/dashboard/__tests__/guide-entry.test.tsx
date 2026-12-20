import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { readGuideProgress, setGuideDismissed } from '@/lib/guide-progress';

vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/app/contexts/dashboard-context', () => ({ useDashboard: () => ({ userProfile: null, loading: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));

import DashboardPage from '@/app/dashboard/page';
import SettingsPage from '@/app/dashboard/settings/page';

describe('guide entry points', () => {
  beforeEach(() => localStorage.clear());

  it('shows the checklist and correct credit costs on the dashboard', () => {
    render(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    // Each step states its own cost; the dashboard carries no second list of actions.
    expect(screen.getByText(/2-200 characters\. 1 credit\./)).toBeInTheDocument();
    expect(screen.getByText(/50-20,000 characters\. 2 credits\./)).toBeInTheDocument();
    expect(screen.queryByText(/Profile Incomplete/)).not.toBeInTheDocument();
    expect(screen.queryByText('Polish a Resume')).not.toBeInTheDocument();
    expect(screen.queryByText(/New here\?/)).not.toBeInTheDocument();
  });

  it('brings a hidden guide back from Settings', () => {
    setGuideDismissed('u1', true);
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the getting-started guide' }));
    expect(readGuideProgress('u1').dismissed).toBe(false);
    expect(screen.getByText('The guide is back on your dashboard.')).toBeInTheDocument();
  });
});
