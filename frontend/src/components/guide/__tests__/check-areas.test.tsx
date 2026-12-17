import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { CheckAreas } from '@/components/guide/check-areas';

describe('CheckAreas', () => {
  beforeEach(() => localStorage.clear());

  it('lists the four areas and what is not judged', () => {
    render(<CheckAreas />);
    for (const title of ['Evidence strength', 'Role fit', 'Content quality', 'Recruiter readability']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText(/scale of the work/)).toBeInTheDocument();
    expect(screen.getByText('It does not predict a hiring outcome.')).toBeInTheDocument();
  });

  it('stays closed for that user once closed, and reopens on request', () => {
    const first = render(<CheckAreas />);
    fireEvent.click(screen.getByRole('button', { name: 'What this check looks at' }));
    expect(screen.queryByText('Evidence strength')).not.toBeInTheDocument();
    first.unmount();
    render(<CheckAreas />);
    expect(screen.queryByText('Evidence strength')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What this check looks at' }));
    expect(screen.getByText('Evidence strength')).toBeInTheDocument();
    expect(localStorage.getItem('prism.guide:u1:panel:check-areas')).toBeNull();
  });
});
