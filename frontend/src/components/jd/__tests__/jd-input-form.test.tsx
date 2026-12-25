import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderBare, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

const list = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api/resume-v2', () => ({ resumeV2Api: { list } }));
const auth = vi.hoisted(() => ({ value: { user: { id: 'user-1' } as { id: string } | null, loading: false } }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => auth.value }));

vi.mock('@/components/resume/resume-upload-dropzone', () => ({
  ResumeUploadDropzone: ({ onUploaded }: { onUploaded: (r: unknown) => void }) =>
    <button onClick={() => onUploaded({ resume_document_id: 'doc-1', contact: { name: 'Jane' } })}>pick</button>,
}));

import { JdInputForm } from '@/components/jd/jd-input-form';

const render = (ui: ReactElement) => renderBare(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>,
);
const saved = (id: string, name: string) => ({ id, original_filename: name, uploaded_at: '2026-12-01T10:00:00Z' });

beforeEach(() => {
  list.mockReset().mockResolvedValue({ resumes: [] });
  auth.value = { user: { id: 'user-1' }, loading: false };
});

describe('JdInputForm saved resumes', () => {
  // The box is unmounted when the saved resumes start loading, which would drop a file chosen before sign-in resolved.
  it('offers no upload box until the sign-in check has finished', async () => {
    auth.value = { user: null, loading: true };
    const view = render(<JdInputForm onSubmit={vi.fn()} pending={false} />);

    expect(screen.getByText('Loading your resumes…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'pick' })).not.toBeInTheDocument();

    auth.value = { user: { id: 'user-1' }, loading: false };
    view.rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <JdInputForm onSubmit={vi.fn()} pending={false} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'pick' })).toBeInTheDocument();
  });

  it('uses a resume that is already saved, without a new upload', async () => {
    list.mockResolvedValue({ resumes: [saved('doc-new', 'new.pdf'), saved('doc-old', 'old.pdf')] });
    const onSubmit = vi.fn();
    render(<JdInputForm onSubmit={onSubmit} pending={false} />);

    const resume = await screen.findByRole('combobox', { name: 'Resume' });
    expect(resume).toHaveValue('doc-new');
    expect(screen.queryByRole('button', { name: 'pick' })).not.toBeInTheDocument();
    fireEvent.change(resume, { target: { value: 'doc-old' } });
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'x'.repeat(60) } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze (2 credits)' }));
    expect(onSubmit).toHaveBeenCalledWith({ resumeDocumentId: 'doc-old', jdText: 'x'.repeat(60) });
  });

  it('still lets the person upload a different file', async () => {
    list.mockResolvedValue({ resumes: [saved('doc-new', 'new.pdf')] });
    const onSubmit = vi.fn();
    render(<JdInputForm onSubmit={onSubmit} pending={false} />);

    fireEvent.change(await screen.findByRole('combobox', { name: 'Resume' }), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'x'.repeat(60) } });
    expect(screen.getByRole('button', { name: 'Analyze (2 credits)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'pick' }));
    fireEvent.click(screen.getByRole('button', { name: 'Analyze (2 credits)' }));
    expect(onSubmit).toHaveBeenCalledWith({ resumeDocumentId: 'doc-1', jdText: 'x'.repeat(60) });
  });

  it('keeps the upload box mounted while the failed list is fetched again', async () => {
    // An upload refreshes the list. Unmounting the box then would drop the upload result.
    list.mockRejectedValue(new Error('offline'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderBare(<QueryClientProvider client={client}><JdInputForm onSubmit={vi.fn()} pending={false} /></QueryClientProvider>);
    const box = await screen.findByRole('button', { name: 'pick' });
    list.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      void client.invalidateQueries({ queryKey: ['resumes'] });
      await new Promise(resolve => setTimeout(resolve, 20)); // query notifications are delivered on a timer
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'pick' })).toBe(box);
  });

  it('falls back to upload when the saved list cannot be loaded', async () => {
    list.mockRejectedValue(new Error('offline'));
    render(<JdInputForm onSubmit={vi.fn()} pending={false} />);
    expect(await screen.findByRole('button', { name: 'pick' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Resume' })).not.toBeInTheDocument();
  });
});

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

  it('keeps a long paste whole, blocks it, and sends trimmed text when in range', async () => {
    const onSubmit = vi.fn();
    render(<JdInputForm onSubmit={onSubmit} pending={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    const jd = screen.getByLabelText('Job description');
    fireEvent.change(jd, { target: { value: 'x'.repeat(20340) } });
    expect(screen.getByText('20,340 / 20,000 · 340 over the limit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze (2 credits)' })).toBeDisabled();
    fireEvent.change(jd, { target: { value: `  ${'x'.repeat(60)}\n\n` } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze (2 credits)' }));
    expect(onSubmit).toHaveBeenCalledWith({ resumeDocumentId: 'doc-1', jdText: 'x'.repeat(60) });
  });
});
