import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { GettingStarted } from '@/components/guide/getting-started';
import { markGuideStep, readGuideProgress } from '@/lib/guide-progress';

describe('GettingStarted', () => {
  beforeEach(() => localStorage.clear());

  it('shows five steps with nothing done on a first visit', () => {
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    expect(screen.getByText('0 of 5 done')).toBeInTheDocument();
    const steps = within(screen.getByRole('list', { name: 'First-run steps' })).getAllByRole('listitem');
    expect(steps).toHaveLength(5);
    expect(within(steps[2]).getByText(/50-20,000 characters/)).toBeInTheDocument();
    expect(within(steps[0]).getByRole('link', { name: 'Upload' })).toHaveAttribute('href', '/dashboard/resume');
  });

  it('reflects stored progress and updates when a step is marked', () => {
    markGuideStep('u1', 'upload');
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByText('1 of 5 done')).toBeInTheDocument();
    act(() => markGuideStep('u1', 'check'));
    expect(screen.getByText('2 of 5 done')).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(2);
  });

  it('opens the last uploaded resume for the check step, or the resume list when there is none', () => {
    const { unmount } = render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('link', { name: 'Open resume' })).toHaveAttribute('href', '/dashboard/resume');
    unmount();
    localStorage.setItem('prism.resume:u1:recent', JSON.stringify([{ id: 'doc-9', name: 'cv.pdf' }]));
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('link', { name: 'Open resume' })).toHaveAttribute('href', '/dashboard/resume/doc-9/edit');
    expect(screen.getByRole('link', { name: 'Open Tailor' })).toHaveAttribute('href', '/dashboard/resume/tailor');
  });

  it('hides for good when dismissed', () => {
    const { unmount } = render(<GettingStarted userId="u1" showCareerSections={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide guide' }));
    expect(screen.queryByRole('heading', { name: 'Getting started' })).not.toBeInTheDocument();
    expect(readGuideProgress('u1').dismissed).toBe(true);
    unmount();
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.queryByRole('heading', { name: 'Getting started' })).not.toBeInTheDocument();
  });

  it('changes the heading when all five are done', () => {
    for (const step of ['upload', 'check', 'tailor', 'apply', 'export'] as const) markGuideStep('u1', step);
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('heading', { name: 'You have completed the first run' })).toBeInTheDocument();
  });

  it('lists career sections only when the workspace is on', () => {
    const { unmount } = render(<GettingStarted userId="u1" showCareerSections={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Other sections' }));
    expect(screen.getByRole('link', { name: 'Library' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Career Coach' })).not.toBeInTheDocument();
    unmount();
    render(<GettingStarted userId="u1" showCareerSections />);
    fireEvent.click(screen.getByRole('button', { name: 'Other sections' }));
    expect(screen.getByRole('link', { name: 'Career Coach' })).toBeInTheDocument();
  });
});
