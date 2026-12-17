import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CharCount, FieldHelp } from '@/components/guide/field-help';

describe('FieldHelp', () => {
  it('renders help text under the given id', () => {
    render(<FieldHelp id="role-help">Why we ask</FieldHelp>);
    expect(screen.getByText('Why we ask')).toHaveAttribute('id', 'role-help');
  });
});

describe('CharCount', () => {
  it('shows the count against the maximum', () => {
    render(<CharCount id="c" value={1240} min={50} max={20000} />);
    expect(screen.getByText('1,240 / 20,000')).toBeInTheDocument();
  });

  it('says how many more are needed under the minimum', () => {
    render(<CharCount id="c" value={38} min={50} max={20000} />);
    expect(screen.getByText('38 / 20,000 · 12 more needed')).toBeInTheDocument();
  });

  it('says how far over the maximum', () => {
    render(<CharCount id="c" value={20340} min={50} max={20000} />);
    expect(screen.getByText('20,340 / 20,000 · 340 over the limit')).toBeInTheDocument();
  });

  it('stays quiet while empty and is announced politely', () => {
    render(<CharCount id="c" value={0} min={50} max={20000} />);
    const count = screen.getByText('0 / 20,000');
    expect(count).toHaveAttribute('aria-live', 'polite');
    expect(count).toHaveAttribute('id', 'c');
  });
});
