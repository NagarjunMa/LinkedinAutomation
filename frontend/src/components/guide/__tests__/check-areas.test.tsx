import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CheckAreas } from '@/components/guide/check-areas';

describe('CheckAreas', () => {
  it('lists the four areas and what is not judged when open', () => {
    render(<CheckAreas defaultOpen />);
    for (const title of ['Evidence strength', 'Role fit', 'Content quality', 'Recruiter readability']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText(/scale of the work/)).toBeInTheDocument();
    expect(screen.getByText('It does not predict a hiring outcome.')).toBeInTheDocument();
  });

  it('starts closed when asked and opens on click', () => {
    render(<CheckAreas defaultOpen={false} />);
    expect(screen.queryByText('Evidence strength')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What this check looks at' }));
    expect(screen.getByText('Evidence strength')).toBeInTheDocument();
  });
});
