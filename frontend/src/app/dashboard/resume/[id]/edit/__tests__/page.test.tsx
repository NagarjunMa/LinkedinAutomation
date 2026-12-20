import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EvaluationResponse, VersionResponse } from '@/app/lib/api';
import { resumeDocKey } from '@/lib/resume-cache';

const mocks = vi.hoisted(() => ({
  evaluate: vi.fn(), get: vi.fn(), document: vi.fn(), save: vi.fn(), push: vi.fn(), toast: vi.fn(), userId: 'owner-a',
  answers: {} as Record<string, unknown>,
}));
vi.mock('@/app/lib/api/resume-v2', () => ({ resumeV2Api: { get: mocks.get, document: mocks.document } }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'doc-1' }), useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: mocks.userId, user_metadata: mocks.answers } }) }));
vi.mock('@/hooks/use-resume', () => ({
  useEvaluateResume: () => ({ mutateAsync: mocks.evaluate, isPending: false }),
  useCreateVersion: () => ({ mutateAsync: mocks.save, isPending: false }),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/components/resume/resume-renderer', () => ({ ResumeRenderer: ({ doc, onBulletClick }: any) => <>
  <p>Source resume</p>{doc.experience.flatMap((e: any) => e.bullets).map((b: any) =>
    <button key={b.id} onClick={() => onBulletClick(b.id)}>{b.text}</button>)}
</> }));
vi.mock('@/components/resume/rewrite-modal', () => ({ RewriteModal: ({ open, bullet, onAccept, onOpenChange }: any) =>
  open ? <button onClick={() => { onAccept(bullet.id, `${bullet.text} revised`); onOpenChange(false); }}>Accept test rewrite</button> : null,
}));
import ResumeEditPage from '../page';
import { readGuideProgress } from '@/lib/guide-progress';


const evaluation: EvaluationResponse = {
  evaluation_id: 'eval-1', overall_score: 92, readiness_label: 'minor_edits',
  score_breakdown: { content_quality: 80, role_fit: 70, evidence_strength: 60, recruiter_readability: 90 },
  score_explanation: [{ category: 'evidence_strength', score: 60, reason: 'Clarify personal contribution.',
    evidence: [], before_applying_action: 'Describe the component you built.' }],
  top_actions_before_applying: ['Review ownership claims.'], parser_confidence: 'high',
  bullet_flags: [], format_issues: [], summary_critique: 'Review each suggestion against your work.',
  ats_parseability: 85, ats_raw_text: 'Private synthetic source',
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.userId = 'owner-a';
  mocks.answers = {};
  mocks.document.mockRejectedValue({ status: 404 });
  sessionStorage.clear();
  localStorage.clear();
  sessionStorage.setItem(resumeDocKey('owner-a', 'doc-1'), JSON.stringify({ contact: { name: 'Synthetic' },
    experience: [{ bullets: [{ id: 'b1', text: 'First', raw_text: 'First' }, { id: 'b2', text: 'Second', raw_text: 'Second' }] }], projects: [] }));
});

async function acceptBullet(text: string) {
  fireEvent.click(screen.getByRole('button', { name: text }));
  fireEvent.click(await screen.findByRole('button', { name: 'Accept test rewrite' }));
}

it('hides the edited resume and ignores ownerless cache entries after an account switch', async () => {
  const view = render(<ResumeEditPage />);
  await acceptBullet('First');
  expect(screen.getByRole('button', { name: 'First revised' })).toBeInTheDocument();
  sessionStorage.setItem('resumeDoc:doc-1', JSON.stringify({
    experience: [{ bullets: [{ id: 'legacy', text: 'Legacy source' }] }], projects: [],
  }));

  mocks.userId = 'owner-b';
  view.rerender(<ResumeEditPage />);
  expect(await screen.findByText('No resume loaded.')).toBeInTheDocument();
  expect(mocks.document).toHaveBeenCalledWith('doc-1', 'owner-b');
  expect(screen.queryByText('First revised')).not.toBeInTheDocument();
  expect(screen.queryByText('Legacy source')).not.toBeInTheDocument();
});

it('chains subsequent saves to the previous saved version and restores the editor after refresh', async () => {
  mocks.save.mockResolvedValueOnce({ version_id: 'v1' }).mockResolvedValueOnce({ version_id: 'v2' });
  const view = render(<ResumeEditPage />);
  await acceptBullet('First');
  fireEvent.click(screen.getByRole('button', { name: 'Save edits (1)' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Save edits/ })).not.toBeInTheDocument());
  await acceptBullet('Second');
  fireEvent.click(screen.getByRole('button', { name: 'Save edits (1)' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(mocks.save.mock.calls[1][0].body).toEqual({ parent_version_id: 'v1', source: 'editor', change_set: [
    { type: 'bullet_update', bullet_id: 'b2', new_text: 'Second revised' },
  ] });
  await waitFor(() => expect(screen.queryByRole('button', { name: /Save edits/ })).not.toBeInTheDocument());
  view.unmount();
  render(<ResumeEditPage />);
  expect(await screen.findByRole('button', { name: 'First revised' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Second revised' })).toBeInTheDocument();
});

it('saves pending changes before evaluating the current version', async () => {
  mocks.save.mockResolvedValue({ version_id: 'v1' });
  mocks.evaluate.mockResolvedValue(evaluation);
  render(<ResumeEditPage />);
  await acceptBullet('First');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledWith({
    resumeId: 'doc-1', targetRole: 'Software Engineer', versionId: 'v1', review: { userId: 'owner-a' },
  }));
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it('does not start evaluation when a save completes after an account switch', async () => {
  let finishSave!: (version: VersionResponse) => void;
  mocks.save.mockReturnValue(new Promise<VersionResponse>(resolve => { finishSave = resolve; }));
  const view = render(<ResumeEditPage />);
  await acceptBullet('First');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(mocks.save).toHaveBeenCalledTimes(1);
  mocks.userId = 'owner-b';
  view.rerender(<ResumeEditPage />);

  await act(async () => finishSave({ version_id: 'v1' }));
  expect(mocks.evaluate).not.toHaveBeenCalled();
});

it('waits for an in-flight save before opening another rewrite', async () => {
  let finishSave!: (version: VersionResponse) => void;
  mocks.save.mockReturnValue(new Promise<VersionResponse>((resolve) => { finishSave = resolve; }));
  render(<ResumeEditPage />);
  await acceptBullet('First');
  fireEvent.click(screen.getByRole('button', { name: 'Save edits (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Second' }));
  expect(screen.queryByRole('button', { name: 'Accept test rewrite' })).not.toBeInTheDocument();
  expect(mocks.save).toHaveBeenCalledTimes(1);
  await act(async () => finishSave({ version_id: 'v1' }));
  await acceptBullet('Second');
  expect(screen.getByRole('button', { name: 'Save edits (1)' })).toBeEnabled();
});

it('evaluates into separate findings without an overall score or source-text disclosure', async () => {
  mocks.evaluate.mockResolvedValue(evaluation);
  render(<ResumeEditPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Clarify personal contribution.')).toBeInTheDocument();
  expect(screen.getByText('Describe the component you built.')).toBeInTheDocument();
  expect(screen.getByText('Review ownership claims.')).toBeInTheDocument();
  expect(screen.queryByText(/Overall:|Potential Score|92/)).not.toBeInTheDocument();
  expect(screen.queryByText('Private synthetic source')).not.toBeInTheDocument();
  expect(mocks.evaluate).toHaveBeenCalledWith({
    resumeId: 'doc-1', targetRole: 'Software Engineer', review: { userId: 'owner-a' },
  });
  expect(screen.getByRole('button', { name: 'Check again (1 credit)' })).toBeEnabled();
  expect(screen.getByRole('tab', { name: 'Document checks' })).toBeEnabled();
});

it('shows a limited-confidence document-only review and keeps parseability out of candidate findings', async () => {
  mocks.evaluate.mockResolvedValue({
    ...evaluation,
    grounded_review: {
      schema_version: 1, mode: 'document_only', target_id: null, target_role: 'Software Engineer', resume_version_id: null,
      policy: { schema_version: 1, profile_id: 'universal', policy_version: 'resume-review-v1',
        universal_rules_version: 'resume-review-v1', market_overlay: 'universal', page_limit: 2 },
      findings: [{
        schema_version: 1, finding_id: 'parseability-1', category: 'parseability', severity: 'warning',
        blocking: false, reason_code: 'parser_field_missing', policy_profile_id: 'universal',
        rule_version: 'resume-review-v1', source: { source_id: 'doc-1', source_version: 1 },
        source_locator: 'Original upload', evidence_revisions: [],
        explanation: 'The uploaded file has no extractable text.', next_action: 'Upload a text-based PDF.',
      }],
    },
  });
  render(<ResumeEditPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText(/Limited confidence/)).toBeInTheDocument();
  expect(screen.queryByText('Clarify personal contribution.')).not.toBeInTheDocument();
  expect(screen.queryByText('The uploaded file has no extractable text.')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Document checks' }), { button: 0, ctrlKey: false });
  expect(await screen.findByText('The uploaded file has no extractable text.')).toBeInTheDocument();
});

it('keeps the manual role across reload and only opens matching saved findings', async () => {
  const report = {
    schema_version: 1, mode: 'document_only', target_id: null, target_role: 'Platform Engineer', resume_version_id: null,
    policy: { schema_version: 1, profile_id: 'universal', policy_version: 'resume-review-v1',
      universal_rules_version: 'resume-review-v1', market_overlay: 'universal', page_limit: 2 },
    findings: [],
  };
  mocks.evaluate.mockResolvedValue({ ...evaluation, grounded_review: report });
  mocks.get.mockResolvedValue({
    resume: { id: 'doc-1' }, grounded_review: report, grounded_evaluation_id: 'eval-1',
  });
  const view = render(<ResumeEditPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Target role' }), { target: { value: 'Platform Engineer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against Platform Engineer')).toBeInTheDocument();
  view.unmount();
  render(<ResumeEditPage />);
  expect(await screen.findByDisplayValue('Platform Engineer')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show last check' }));
  expect(await screen.findByText('Checked against Platform Engineer')).toBeInTheDocument();
  expect(mocks.get).toHaveBeenLastCalledWith('doc-1', 'owner-a', 'eval-1');
  fireEvent.change(screen.getByRole('textbox', { name: 'Target role' }), { target: { value: 'Backend Engineer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Show last check' }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: 'No saved check for this resume version and role' }));
  expect(screen.queryByText('Checked against Platform Engineer')).not.toBeInTheDocument();
});

it('does not fabricate findings for an empty evaluation and keeps the upload recovery route', async () => {
  mocks.evaluate.mockResolvedValue({ ...evaluation, score_explanation: [], top_actions_before_applying: [], summary_critique: null });
  const view = render(<ResumeEditPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('No content findings returned. This is not a hiring assessment.')).toBeInTheDocument();
  view.unmount();
  sessionStorage.clear();
  render(<ResumeEditPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Upload one' }));
  expect(mocks.push).toHaveBeenCalledWith('/dashboard/resume');
});

it('explains the target role, shows what the check looks at and records the check step', async () => {
  mocks.evaluate.mockResolvedValueOnce(evaluation);
  render(<ResumeEditPage />);
  const role = await screen.findByLabelText('Target role');
  expect(role).toHaveAttribute('maxlength', '200');
  expect(role).toHaveAttribute('aria-describedby', 'role-help role-count');
  expect(screen.getByText('The check judges your resume against this role.')).toBeInTheDocument();
  expect(screen.getByText(/scale of the work/)).toBeInTheDocument();
  fireEvent.change(role, { target: { value: 'S' } });
  expect(screen.getByText('1 / 200 · 1 more needed')).toBeInTheDocument();
  fireEvent.change(role, { target: { value: 'Software Engineer' } });
  expect(readGuideProgress('owner-a').done).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  await waitFor(() => expect(readGuideProgress('owner-a').done).toEqual(['check']));
});

it('reopens a resume from the server when the browser has no copy, and ignores a mismatched reply', async () => {
  sessionStorage.clear();
  mocks.document.mockResolvedValueOnce({ resume_document_id: 'doc-1', version_id: 'v-saved', contact: { name: 'Synthetic' },
    experience: [{ bullets: [{ id: 'b1', text: 'Saved on server', raw_text: 'Saved on server' }] }], projects: [] });
  const view = render(<ResumeEditPage />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading resume…');
  expect(screen.queryByText('No resume loaded.')).not.toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Saved on server' })).toBeInTheDocument();
  expect(mocks.document).toHaveBeenCalledExactlyOnceWith('doc-1', 'owner-a');
  // The next save builds on the version the server returned.
  mocks.save.mockResolvedValueOnce({ version_id: 'v-next' });
  await acceptBullet('Saved on server');
  fireEvent.click(screen.getByRole('button', { name: 'Save edits (1)' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][0].body.parent_version_id).toBe('v-saved');
  view.unmount();

  sessionStorage.clear();
  mocks.document.mockResolvedValueOnce({ resume_document_id: 'other-doc', contact: { name: 'Other' },
    experience: [{ bullets: [{ id: 'x', text: 'Wrong resume', raw_text: 'Wrong resume' }] }], projects: [] });
  render(<ResumeEditPage />);
  expect(await screen.findByText('No resume loaded.')).toBeInTheDocument();
  expect(screen.queryByText('Wrong resume')).not.toBeInTheDocument();
});

it('offers a retry, not a new upload, when loading the saved resume fails', async () => {
  sessionStorage.clear();
  mocks.document.mockRejectedValueOnce({ status: 503 }).mockResolvedValueOnce({ resume_document_id: 'doc-1', version_id: null,
    contact: { name: 'Synthetic' }, experience: [{ bullets: [{ id: 'b1', text: 'Back again', raw_text: 'Back again' }] }], projects: [] });
  render(<ResumeEditPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Your resume could not be loaded. It is still saved.');
  expect(screen.queryByRole('button', { name: 'Upload one' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: 'Back again' })).toBeInTheDocument();
});

it('starts from the sign-up answers and explains how to rewrite a bullet', async () => {
  mocks.answers = { target_role: ' Product Manager ', target_country: 'India' };
  render(<ResumeEditPage />);
  expect(await screen.findByLabelText('Target role')).toHaveValue('Product Manager');
  expect(screen.getByLabelText('Resume style')).toHaveValue('IN');
  expect(screen.getByText(/Select any bullet to rewrite it/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Save edits/ })).not.toBeInTheDocument();
});

it('falls back to a general role when sign-up gave none', async () => {
  mocks.answers = { target_role: 'x' };
  render(<ResumeEditPage />);
  expect(await screen.findByLabelText('Target role')).toHaveValue('Software Engineer');
  expect(screen.getByLabelText('Resume style')).toHaveValue('US');
});
