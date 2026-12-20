import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query.value) }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: 'owner' }, isCurrentUser: () => true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/use-jd-analyze', () => ({ useJdAnalyze: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/hooks/use-tailor-apply', () => ({ useTailorApply: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/components/jd/jd-input-form', () => ({ JdInputForm: () => <p>paste form</p> }));
vi.mock('@/components/tailor/grounded-tailor', () => ({
  GroundedTailorEntry: () => (query.value ? <p>evidence tool</p> : null),
}));

import TailorPage from '../page';

beforeEach(() => { query.value = ''; });

it('shows only the job-posting tool on a plain visit', () => {
  render(<TailorPage />);
  expect(screen.getByText('paste form')).toBeVisible();
  expect(screen.queryByText('Tailor from a job posting instead')).not.toBeInTheDocument();
});

it('leads with the evidence tool and folds the job-posting tool away when a review is linked', () => {
  query.value = 'resumeDocument=doc-1&careerTarget=target-1&groundedReview=eval-1';
  render(<TailorPage />);
  expect(screen.getByText('evidence tool')).toBeVisible();
  const other = screen.getByText('Tailor from a job posting instead').closest('details');
  expect(other).not.toHaveAttribute('open');
  expect(other).toContainElement(screen.getByText('paste form'));
});
