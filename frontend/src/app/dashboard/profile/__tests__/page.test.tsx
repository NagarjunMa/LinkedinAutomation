import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  savePreferences: vi.fn(),
  list: vi.fn(),
  auth: { user: { id: 'u1' }, isCurrentUser: () => true },
  toastApi: { toast: vi.fn() },
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/app/lib/api/profile', () => ({ profileApi: { getProfile: mocks.getProfile, savePreferences: mocks.savePreferences } }));
vi.mock('@/app/lib/api/resume', () => ({ resumeApi: {} }));
vi.mock('@/app/lib/api/resume-v2', () => ({ resumeV2Api: { list: mocks.list } }));
vi.mock('@/components/tailored-resumes/library', () => ({ TailoredResumeLibrary: () => null }));
vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  motion: new Proxy({}, {
    get: (_t, tag: string) => ({ children, ...props }: Record<string, unknown>) => {
      const { initial, animate, exit, ...rest } = props;
      void initial; void animate; void exit;
      return React.createElement(tag, rest, children as React.ReactNode);
    },
  }),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => mocks.toastApi }));

import ProfilePage from '../page';

const baseProfile: Record<string, unknown> = {
  full_name: 'Synthetic Person',
  email: 'p@example.com',
  desired_roles: ['Engineer'],
  preferred_locations: [],
  target_market: null,
  target_job_description: null,
};

async function openEditor(profile = baseProfile) {
  mocks.getProfile.mockResolvedValue(profile);
  render(<ProfilePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit job preferences' }));
}

describe('profile target fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue({ resumes: [] });
    mocks.savePreferences.mockResolvedValue(baseProfile);
  });

  it('offers a labelled market select and a job description box with help', async () => {
    await openEditor();
    const select = screen.getByLabelText('Target market');
    expect(Array.from((select as HTMLSelectElement).options).map(o => o.text)).toEqual(['Not set', 'US', 'India']);
    const box = screen.getByLabelText('Job description');
    expect(box).toHaveAccessibleDescription(/Up to 6,000 characters/);
    expect(box).not.toHaveAttribute('maxlength');
    expect(screen.getByLabelText(/Roles/)).toHaveAccessibleDescription(/The first role is your target role/);
  });

  it('blocks Save and says so when the job description is over the limit', async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'x'.repeat(6001) } });
    expect(screen.getByText(/1 over the limit/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Commit Changes' })).toBeDisabled();
  });

  it('sends the changed market and trimmed job description', async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText('Target market'), { target: { value: 'IN' } });
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: '  Build things  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', {
      target_market: 'IN',
      target_job_description: 'Build things',
    }));
  });

  it('clears a saved market and job description with null and sends nothing when unchanged', async () => {
    await openEditor({ ...baseProfile, target_market: 'US', target_job_description: 'Old posting' });
    fireEvent.change(screen.getByLabelText('Target market'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', {
      target_market: null,
      target_job_description: null,
    }));
  });

  it('shows the market and only the length of the job description when reading', async () => {
    mocks.getProfile.mockResolvedValue({ ...baseProfile, target_market: 'IN', target_job_description: 'Secret posting text' });
    const { container } = render(<ProfilePage />);
    expect(await screen.findByText('India')).toBeInTheDocument();
    expect(screen.getByText('Job description: 19 characters')).toBeInTheDocument();
    expect(container).not.toHaveTextContent('Secret posting text');
  });

  it('shows Not set for an empty job description', async () => {
    mocks.getProfile.mockResolvedValue(baseProfile);
    render(<ProfilePage />);
    expect(await screen.findByText('Job description: Not set')).toBeInTheDocument();
  });

  it('saves the seniority and priorities with the target role', async () => {
    await openEditor();
    expect(screen.getByLabelText('Seniority')).toHaveAccessibleDescription(/Your level, for example Senior/);
    fireEvent.change(screen.getByLabelText('Seniority'), { target: { value: ' Senior ' } });
    fireEvent.change(screen.getByLabelText('Target priorities'), { target: { value: ' distributed systems \n\npayments\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', {
      target_seniority: 'Senior',
      target_priorities: ['distributed systems', 'payments'],
    }));
  });

  it('asks for a role and a seniority before saving priorities', async () => {
    await openEditor({ ...baseProfile, desired_roles: [] });
    fireEvent.change(screen.getByLabelText('Target priorities'), { target: { value: 'payments' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    expect(await screen.findByText('Enter a target role and a seniority to save the target.')).toBeInTheDocument();
    expect(mocks.savePreferences).not.toHaveBeenCalled();
  });

  it('shows the saved seniority and priorities when reading', async () => {
    mocks.getProfile.mockResolvedValue({ ...baseProfile, target_seniority: 'Staff', target_priorities: ['reliability', 'payments'] });
    render(<ProfilePage />);
    expect(await screen.findByText('Staff')).toBeInTheDocument();
    expect(screen.getByText('reliability / payments')).toBeInTheDocument();
  });

  it('offers the type of work with help and sends the chosen one', async () => {
    await openEditor();
    const select = screen.getByLabelText('Type of work');
    expect(Array.from((select as HTMLSelectElement).options).map(o => o.text)).toEqual([
      'Not set', 'Software engineering', 'Data engineering', 'Project and program management',
      'Construction management', 'Supply chain',
    ]);
    expect(select).toHaveAccessibleDescription(/evidence interview/);
    fireEvent.change(select, { target: { value: 'supply_chain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', { work_family: 'supply_chain' }));
  });

  it('shows the saved type of work and clears it with null', async () => {
    await openEditor({ ...baseProfile, work_family: 'data' });
    expect(screen.getByLabelText('Type of work')).toHaveValue('data');
    fireEvent.change(screen.getByLabelText('Type of work'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', { work_family: null }));
  });

  it('reads an unknown stored type of work as not set', async () => {
    await openEditor({ ...baseProfile, work_family: 'marketing' });
    expect(screen.getByLabelText('Type of work')).toHaveValue('');
  });

  it('keeps the saved seniority when the box is cleared, and still saves the other edits', async () => {
    const saved = { ...baseProfile, target_seniority: 'Senior', target_market: 'IN' };
    mocks.savePreferences.mockResolvedValue(saved);
    await openEditor({ ...baseProfile, target_seniority: 'Senior' });
    fireEvent.change(screen.getByLabelText('Seniority'), { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Target market'), { target: { value: 'IN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith('u1', { target_market: 'IN' }));
    expect(await screen.findByText(/A target needs a seniority, so the saved one was kept/)).toBeInTheDocument();
    expect(screen.getByText('Senior')).toBeInTheDocument();
  });

  it('says so when only the seniority was cleared', async () => {
    await openEditor({ ...baseProfile, target_seniority: 'Senior' });
    fireEvent.change(screen.getByLabelText('Seniority'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    expect(await screen.findByText(/A target needs a seniority, so the saved one was kept/)).toBeInTheDocument();
    expect(mocks.savePreferences).not.toHaveBeenCalled();
  });

  it('names the limit when a role is too long for a saved target', async () => {
    await openEditor({ ...baseProfile, target_seniority: 'Senior' });
    fireEvent.change(screen.getByLabelText(/Roles/), { target: { value: 'r'.repeat(201) } });
    fireEvent.click(screen.getByRole('button', { name: 'Commit Changes' }));
    expect(await screen.findByText(/up to 200 characters for the role/)).toBeInTheDocument();
    expect(mocks.savePreferences).not.toHaveBeenCalled();
  });
});
