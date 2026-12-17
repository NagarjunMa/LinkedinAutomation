import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/components/resume/resume-upload-dropzone', () => ({
  ResumeUploadDropzone: ({ onUploaded }: { onUploaded: (r: unknown) => void }) =>
    <button onClick={() => onUploaded({ resume_document_id: 'doc-1', contact: { name: 'Jane' } })}>pick</button>,
}));

import { JdInputForm } from '@/components/jd/jd-input-form';

describe('JdInputForm guide', () => {
  it('explains the field and its limits before typing', () => {
    render(<JdInputForm onSubmit={vi.fn()} pending={false} />);
    const jd = screen.getByLabelText('Job description');
    expect(jd).not.toHaveAttribute('maxlength');
    expect(jd).toHaveAttribute('aria-describedby', 'jd-help jd-count');
    expect(screen.getByText('Paste the full posting. Each requirement is matched to your resume. Minimum 50 characters.')).toBeInTheDocument();
    expect(screen.getByText('0 / 20,000')).toBeInTheDocument();
  });

  it('counts characters and reports the shortfall', () => {
    render(<JdInputForm onSubmit={vi.fn()} pending={false} />);
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'x'.repeat(38) } });
    expect(screen.getByText('38 / 20,000 · 12 more needed')).toBeInTheDocument();
  });

  it('keeps a long paste whole, blocks it, and sends trimmed text when in range', () => {
    const onSubmit = vi.fn();
    render(<JdInputForm onSubmit={onSubmit} pending={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'pick' }));
    const jd = screen.getByLabelText('Job description');
    fireEvent.change(jd, { target: { value: 'x'.repeat(20340) } });
    expect(screen.getByText('20,340 / 20,000 · 340 over the limit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze (2 credits)' })).toBeDisabled();
    fireEvent.change(jd, { target: { value: `  ${'x'.repeat(60)}\n\n` } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze (2 credits)' }));
    expect(onSubmit).toHaveBeenCalledWith({ resumeDocumentId: 'doc-1', jdText: 'x'.repeat(60) });
  });
});
