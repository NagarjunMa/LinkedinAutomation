/**
 * Task 22: ResumeUploadDropzone component tests
 *
 * Covers selection, validation, drag/drop, pending state, and upload recovery.
 *
 * useUploadResume is mocked so no network calls occur.
 * useToast is mocked to avoid Radix portal issues in jsdom.
 * QueryClientProvider is required because the component uses mutations under the hood.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { mutateAsync, toast, mutation, auth } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toast: vi.fn(),
  mutation: { isPending: false },
  auth: { activeId: 'owner-a' },
}));

// The component boundary is mocked; hook/API tests exercise the actual request.
vi.mock('@/hooks/use-resume', () => ({
  useUploadResume: () => ({
    mutateAsync,
    isPending: mutation.isPending,
  }),
}));

// Mock useToast to avoid Radix portal issues in jsdom
vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast }),
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({
  user: { id: 'owner-a' },
  isCurrentUser: (id: string) => auth.activeId === id,
}) }));

import { ResumeUploadDropzone } from '@/components/resume/resume-upload-dropzone';
import { readGuideProgress } from '@/lib/guide-progress';


function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function renderDropzone(
  overrides: Partial<React.ComponentProps<typeof ResumeUploadDropzone>> = {}
) {
  const props: React.ComponentProps<typeof ResumeUploadDropzone> = {
    onUploaded: vi.fn(),
    ...overrides,
  };
  const client = makeClient();
  return render(
    <QueryClientProvider client={client}>
      <ResumeUploadDropzone {...props} />
    </QueryClientProvider>
  );
}

describe('ResumeUploadDropzone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsync.mockReset().mockResolvedValue({ resume_document_id: 'doc-001' });
    mutation.isPending = false;
    auth.activeId = 'owner-a';
    localStorage.clear();
  });

  it('renders upload affordance with PDF / DOCX copy', () => {
    renderDropzone();
    // The drag instruction text explicitly mentions "PDF or DOCX"
    expect(screen.getByText(/Drag PDF or DOCX/i)).toBeInTheDocument();
    expect(screen.getByText('PDF or DOCX, up to 10 MB. PDFs up to 10 pages.')).toBeInTheDocument();
    // "Choose file" button should be visible
    expect(screen.getByRole('button', { name: /choose file/i })).toBeInTheDocument();
  });

  it('calls onUploaded after selecting a valid file and clicking Upload', async () => {
    const handler = vi.fn();
    renderDropzone({ onUploaded: handler });

    // Pick a file via the hidden file input
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();

    const file = new File(['resume content'], 'resume.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });

    // After picking a file the Upload button should appear
    const uploadBtn = await screen.findByRole('button', { name: /^upload$/i });
    fireEvent.click(uploadBtn);

    // mutateAsync resolves, then onUploaded should have been called
    await waitFor(() => expect(handler).toHaveBeenCalledWith({ resume_document_id: 'doc-001' }));
    expect(mutateAsync).toHaveBeenCalledExactlyOnceWith({ file, userId: 'owner-a' });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Uploaded' }));
    expect(readGuideProgress('owner-a').done).toEqual(['upload']);
  });

  it('does not record the guide step when the upload fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('nope'));
    renderDropzone();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'resume.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: /^upload$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Upload failed' })));
    expect(readGuideProgress('owner-a').done).toEqual([]);
  });

  it('ignores an upload response after the account view has unmounted', async () => {
    let finishUpload!: (response: { resume_document_id: string }) => void;
    mutateAsync.mockReturnValue(new Promise(resolve => { finishUpload = resolve; }));
    const onUploaded = vi.fn();
    const view = renderDropzone({ onUploaded });
    const file = new File(['synthetic'], 'private-resume.pdf', { type: 'application/pdf' });
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    view.unmount();

    await act(async () => finishUpload({ resume_document_id: 'doc-001' }));
    expect(onUploaded).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('ignores a response when auth changes before the old view unmounts', async () => {
    let finishUpload!: (response: { resume_document_id: string }) => void;
    mutateAsync.mockReturnValue(new Promise(resolve => { finishUpload = resolve; }));
    const onUploaded = vi.fn();
    const view = renderDropzone({ onUploaded });
    const file = new File(['synthetic'], 'private-resume.pdf', { type: 'application/pdf' });
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    auth.activeId = 'owner-b';

    await act(async () => finishUpload({ resume_document_id: 'doc-001' }));
    expect(onUploaded).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    ['resume.txt', 10, 'Only PDF and DOCX files are supported'],
    ['resume.pdf', 10 * 1024 * 1024 + 1, 'File too large (max 10 MB)'],
  ])('rejects invalid file %s without starting an upload', (name, size, message) => {
    renderDropzone();
    const file = new File(['content'], name);
    Object.defineProperty(file, 'size', { value: size });
    fireEvent.drop(screen.getByTestId('resume-dropzone'), { dataTransfer: { files: [file] } });
    expect(toast).toHaveBeenCalledWith({ title: 'Invalid file', description: message, variant: 'destructive' });
    expect(screen.queryByRole('button', { name: /^Upload$/ })).not.toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('accepts a case-insensitive DOCX at the size limit and allows removal', () => {
    renderDropzone();
    const file = new File(['content'], 'resume.DOCX');
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 });
    const zone = screen.getByTestId('resume-dropzone');
    fireEvent.dragOver(zone);
    expect(zone).toHaveClass('border-app-accent');
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveClass('border-app-accent');
    fireEvent.dragOver(zone);
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(zone).not.toHaveClass('border-app-accent');
    expect(screen.getByText('resume.DOCX')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }));
    expect(screen.queryByText('resume.DOCX')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeEnabled();
    expect(toast).not.toHaveBeenCalled();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('opens the file picker and safely handles cancelled selection and empty drops', () => {
    const { container } = renderDropzone();
    const input = container.querySelector('input')!;
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Choose file' }));
    expect(click).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { files: [] } });
    fireEvent.drop(screen.getByTestId('resume-dropzone'), { dataTransfer: { files: [] } });
    expect(screen.queryByRole('button', { name: /^Upload$/ })).not.toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(mutateAsync).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it('disables submission while an upload is pending', () => {
    mutation.isPending = true;
    renderDropzone();
    fireEvent.drop(screen.getByTestId('resume-dropzone'), {
      dataTransfer: { files: [new File(['content'], 'resume.pdf')] },
    });
    const button = screen.getByRole('button', { name: 'Uploading…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it.each([new Error('Service unavailable'), null])('keeps the file available for retry after failure %s', async (error) => {
    mutateAsync.mockRejectedValueOnce(error);
    const onUploaded = vi.fn();
    renderDropzone({ onUploaded });
    const file = new File(['content'], 'resume.pdf');
    fireEvent.drop(screen.getByTestId('resume-dropzone'), { dataTransfer: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({
      title: 'Upload failed', description: error?.message ?? 'Try again', variant: 'destructive',
    }));
    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.getByText('resume.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith({ resume_document_id: 'doc-001' }));
    expect(mutateAsync).toHaveBeenNthCalledWith(2, { file, userId: 'owner-a' });
  });
});
