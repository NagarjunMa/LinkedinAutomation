import type { ReactNode } from 'react';
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJobDetails, fetchRecentApplications } = vi.hoisted(() => ({
  fetchJobDetails: vi.fn(),
  fetchRecentApplications: vi.fn(),
}));
const { makeAPIRequest } = vi.hoisted(() => ({ makeAPIRequest: vi.fn() }));

vi.mock('@/app/lib/api/jobs', () => ({ fetchJobDetails, fetchRecentApplications }));
vi.mock('@/app/lib/api/config', () => ({ makeAPIRequest }));

import { ApplicationSubmissionPanel } from '../application-submission-panel';
import { useApplicationDetails, useApplications } from '../use-applications';

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000, refetchOnWindowFocus: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('applications queries', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps separate submission IDs for two applications to the same job', async () => {
    fetchRecentApplications.mockResolvedValue([{
      id: 'job-1',
      applicationId: 17,
      title: 'Backend Engineer',
      company: 'Acme',
      appliedAt: '2026-08-15T00:00:00Z',
      extracted_date: '2026-08-15T00:00:00Z',
      status: 'Applied',
    }, {
      id: 'job-1',
      applicationId: 18,
      title: 'Backend Engineer',
      company: 'Acme',
      appliedAt: '2026-08-16T00:00:00Z',
      extracted_date: '2026-08-15T00:00:00Z',
      status: 'Interview scheduled',
    }]);

    const { result } = renderHook(() => useApplications(25, 'owner-a'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(fetchRecentApplications).toHaveBeenCalledWith(25, 'owner-a');
    expect(result.current.data).toMatchObject([
      { id: 'job-1', applicationId: 17, status: 'applied' },
      { id: 'job-1', applicationId: 18, status: 'interview_scheduled' },
    ]);
  });

  it('does not request job details until a job is selected', () => {
    renderHook(() => useApplicationDetails(null), { wrapper });
    expect(fetchJobDetails).not.toHaveBeenCalled();
  });

  it('loads selected job details through the canonical jobs API', async () => {
    fetchJobDetails.mockResolvedValue({
      id: 10,
      title: 'AI Engineer',
      company: 'Acme',
      skills: ['Python'],
    });

    const { result } = renderHook(() => useApplicationDetails('10', 'owner-a'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(fetchJobDetails).toHaveBeenCalledWith('10', 'owner-a');
    expect(result.current.data).toMatchObject({ id: '10', title: 'AI Engineer' });
  });
});

it('links an exact grounded résumé and clears the history when the owner changes', async () => {
  const endpoint = '/api/v1/jobs/applications/17/submission';
  const history = {
    application_id: 17, company: 'Original company', job_title: 'Release engineer',
    target_id: 'target-1', target_role: 'Senior engineer', target_seniority: 'Senior',
    job_description: { source_id: 'jd', source_version: 2 }, recorded_at: '2026-11-29T12:00:00Z',
    availability: 'available', evidence_revisions: [{ evidence_id: 'proof-1', revision: 2 }],
    resume: {
      contact: { name: 'Synthetic owner A' }, raw_text: 'Pinned résumé',
      experience: [{ role: 'Engineer', company: 'Example company', location: 'Austin, TX' }],
      education: [{ school: 'Example university', degree: 'BSc', gpa: '3.8' }],
      certifications: ['Synthetic cloud certification'],
    },
  };
  let linked = false;
  let withdrawn = false;
  makeAPIRequest.mockImplementation(async (path, options) => {
    if (!onlineManager.isOnline()) throw new Error('Offline');
    if (path === '/api/v1/tailored-resumes') {
      return [
        { version_id: 'grounded-v1', is_grounded: true, source_filename: 'grounded.pdf' },
        { version_id: 'legacy-v9', is_grounded: false, source_filename: 'legacy.pdf' },
      ];
    }
    if (options.method === 'PUT') {
      linked = true;
      return history;
    }
    if (!linked || options.expectedUserId !== 'owner-a') return null;
    return withdrawn ? { ...history, availability: 'unavailable', resume: null, evidence_revisions: [] } : history;
  });
  const result = render(<ApplicationSubmissionPanel owner="owner-a" applicationId={17} />, { wrapper });
  fireEvent.click(await screen.findByRole('button', { name: 'Link submitted materials' }));
  await screen.findByRole('option', { name: 'grounded.pdf' });
  expect(screen.queryByRole('option', { name: 'legacy.pdf' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Submitted résumé version'), { target: { value: 'grounded-v1' } });
  fireEvent.change(screen.getByLabelText('Saved interview preparation version (optional)'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save submitted materials' }));
  expect(await screen.findByText('Release engineer at Original company')).toBeVisible();
  expect(makeAPIRequest).toHaveBeenCalledWith(endpoint, {
    method: 'PUT', expectedUserId: 'owner-a',
    body: JSON.stringify({ resume_version_id: 'grounded-v1', preparation_version: 3 }),
  });
  fireEvent.click(screen.getByText('Submitted résumé', { selector: 'summary' }));
  expect(screen.getByText('Austin, TX')).toBeVisible();
  expect(screen.getByText(/GPA 3\.8/)).toBeVisible();
  expect(screen.getByText('Synthetic cloud certification')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Evidence 1 · revision 2' })).toHaveAttribute(
    'href', '/dashboard/evidence?evidence=proof-1&revision=2',
  );
  withdrawn = true;
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  expect(await screen.findByText(/Some source materials are now unavailable/)).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Evidence 1 · revision 2' })).toBeNull();

  withdrawn = false;
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  expect(await screen.findByRole('link', { name: 'Evidence 1 · revision 2' })).toBeVisible();
  withdrawn = true;
  onlineManager.setOnline(false);
  try {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByText('Submitted materials could not be loaded.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Evidence 1 · revision 2' })).toBeNull();
  } finally {
    onlineManager.setOnline(true);
  }
  expect(await screen.findByText(/Some source materials are now unavailable/)).toBeVisible();
  result.rerender(<ApplicationSubmissionPanel key="owner-b" owner="owner-b" applicationId={17} />);
  expect(await screen.findByRole('button', { name: 'Link submitted materials' })).toBeVisible();
  expect(screen.queryByText('Release engineer at Original company')).toBeNull();
  expect(makeAPIRequest).toHaveBeenCalledWith(endpoint, expect.objectContaining({ expectedUserId: 'owner-b' }));
});
