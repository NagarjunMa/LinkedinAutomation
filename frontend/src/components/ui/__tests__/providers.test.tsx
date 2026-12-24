import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Providers } from '@/components/ui/providers';
import { toast } from '@/components/ui/use-toast';

describe('Providers', () => {
  // The screens only queue a message with toast(); without the Toaster in the tree nothing is drawn.
  it('shows a message raised with toast()', async () => {
    render(<Providers><p>page</p></Providers>);

    act(() => { toast({ title: 'No saved check for this resume version and role' }); });

    expect(await screen.findByText('No saved check for this resume version and role')).toBeInTheDocument();
  });
});
