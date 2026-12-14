import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('@/components/landing/Navigation', () => ({ Navigation: () => null }));
vi.mock('@/components/landing/site-chrome/SiteFooter', () => ({ SiteFooter: () => null }));
import Documentation from '../page';

it('describes the current product without stale sign-in or score promises', () => {
  const { container } = render(<Documentation />);
  expect(screen.getByRole('heading', { level: 1, name: /PrismPro documentation/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Join the preview' })).toHaveAttribute('href', '/#early-access');
  expect(container).toHaveTextContent(/career-evidence coach/);
  expect(container).not.toHaveTextContent(/Sign in with Google|resume intelligence platform|recruiter-grade|ATS readiness score/);
});
