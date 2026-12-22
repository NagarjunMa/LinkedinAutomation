import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EvaluationResponse, VersionResponse } from '@/app/lib/api';
import { resumeDocKey, resumeEditorKey } from '@/lib/resume-cache';
import { PROFILE_TARGET } from '@/lib/guide-content';

const mocks = vi.hoisted(() => ({
  evaluate: vi.fn(), get: vi.fn(), document: vi.fn(), save: vi.fn(), push: vi.fn(), toast: vi.fn(), userId: 'owner-a',
  answers: {} as Record<string, unknown>,
  getProfile: vi.fn(), modal: vi.fn(), fullName: undefined as string | undefined, email: undefined as string | undefined,
}));
vi.mock('@/app/lib/api/profile', () => ({ profileApi: { getProfile: mocks.getProfile } }));
vi.mock('@/app/lib/api/resume-v2', () => ({ resumeV2Api: { get: mocks.get, document: mocks.document } }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'doc-1' }), useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({
  user: { id: mocks.userId, email: mocks.email, user_metadata: { full_name: mocks.fullName, ...mocks.answers } },
}) }));
vi.mock('@/hooks/use-resume', () => ({
  useEvaluateResume: () => ({ mutateAsync: mocks.evaluate, isPending: false }),
  useCreateVersion: () => ({ mutateAsync: mocks.save, isPending: false }),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/components/resume/resume-renderer', () => ({ ResumeRenderer: ({ doc, onBulletClick }: any) => <>
  <p>Source resume</p>{doc.experience.flatMap((e: any) => e.bullets).map((b: any) =>
    <button key={b.id} onClick={() => onBulletClick(b.id)}>{b.text}</button>)}
</> }));
vi.mock('@/components/resume/grounded-findings', async (original) => ({
  ...await original<typeof import('@/components/resume/grounded-findings')>(),
  ResumeReviewTargetPicker: ({ onSelect }: any) =>
    <button onClick={() => onSelect({ target_id: 't1', role_family: 'Platform' })}>Pick test target</button>,
}));
vi.mock('@/components/resume/rewrite-modal', () => ({ RewriteModal: (props: any) => {
  const { open, bullet, onAccept, onOpenChange } = props;
  mocks.modal(props);
  return open ? <button onClick={() => { onAccept(bullet.id, `${bullet.text} revised`); onOpenChange(false); }}>Accept test rewrite</button> : null;
} }));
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
  mocks.fullName = undefined;
  mocks.email = undefined;
  mocks.getProfile.mockResolvedValue({});
  mocks.document.mockRejectedValue({ status: 404 });
  sessionStorage.clear();
  localStorage.clear();
  sessionStorage.setItem(resumeDocKey('owner-a', 'doc-1'), JSON.stringify({ contact: { name: 'Synthetic' },
    experience: [{ bullets: [{ id: 'b1', text: 'First', raw_text: 'First' }, { id: 'b2', text: 'Second', raw_text: 'Second' }] }], projects: [] }));
});

// Checks and rewrites wait for the Profile read; tests that start one wait for it too.
const profileSettled = () => waitFor(() =>
  expect(screen.getByRole('button', { name: /^Check (resume|again) \(1 credit\)$/ })).toBeEnabled());

async function acceptBullet(text: string) {
  fireEvent.click(screen.getByRole('button', { name: text }));
  fireEvent.click(await screen.findByRole('button', { name: 'Accept test rewrite' }));
}

it('hides the edited resume and ignores ownerless cache entries after an account switch', async () => {
  const view = render(<ResumeEditPage />);
  await profileSettled();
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
  await profileSettled();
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
  await profileSettled();
  await acceptBullet('First');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledWith({
    resumeId: 'doc-1', targetRole: 'Software Engineer', versionId: 'v1', review: { userId: 'owner-a' },
    context: { country: 'US' },
  }));
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it('does not start evaluation when a save completes after an account switch', async () => {
  let finishSave!: (version: VersionResponse) => void;
  mocks.save.mockReturnValue(new Promise<VersionResponse>(resolve => { finishSave = resolve; }));
  const view = render(<ResumeEditPage />);
  await profileSettled();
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
  await profileSettled();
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
  await profileSettled();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Clarify personal contribution.')).toBeInTheDocument();
  expect(screen.getByText('Describe the component you built.')).toBeInTheDocument();
  expect(screen.getByText('Review ownership claims.')).toBeInTheDocument();
  expect(screen.queryByText(/Overall:|Potential Score|92/)).not.toBeInTheDocument();
  expect(screen.queryByText('Private synthetic source')).not.toBeInTheDocument();
  expect(mocks.evaluate).toHaveBeenCalledWith({
    resumeId: 'doc-1', targetRole: 'Software Engineer', review: { userId: 'owner-a' }, context: { country: 'US' },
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
  await profileSettled();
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
  await profileSettled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Target role' }), { target: { value: 'Platform Engineer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against: Platform Engineer · US')).toBeInTheDocument();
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
  await profileSettled();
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
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
  expect(screen.getByText(/Select any bullet to rewrite it/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Save edits/ })).not.toBeInTheDocument();
});

it('falls back to a general role when sign-up gave none', async () => {
  mocks.answers = { target_role: 'x' };
  render(<ResumeEditPage />);
  expect(await screen.findByLabelText('Target role')).toHaveValue('Software Engineer');
  expect(screen.getByLabelText('Target market')).toHaveValue('US');
});

const profile = { desired_roles: ['Backend Engineer'], target_market: 'IN', target_job_description: 'Run payment APIs' };
const useJd = 'Use the job description from your profile (16 characters)';

it('pre-fills the role and market from the profile and offers its job description without showing it', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  render(<ResumeEditPage />);
  expect(await screen.findByDisplayValue('Backend Engineer')).toBe(screen.getByLabelText('Target role'));
  const market = screen.getByLabelText('Target market');
  expect(market).toHaveValue('IN');
  expect(market).toHaveAttribute('aria-describedby', 'country-help');
  expect(document.getElementById('country-help')).toHaveTextContent(PROFILE_TARGET.market);
  expect(screen.getByRole('checkbox', { name: useJd })).toBeChecked();
  expect(screen.getByRole('link', { name: 'Change in Profile' })).toHaveAttribute('href', '/dashboard/profile');
  expect(mocks.getProfile).toHaveBeenCalledExactlyOnceWith('owner-a');
  expect(document.body).not.toHaveTextContent('Run payment APIs');
  expect(sessionStorage.getItem(resumeEditorKey('owner-a', 'doc-1'))).not.toContain('Run payment APIs');
});

it('sends the market and the profile job description only when ticked, and no context with a saved target', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  mocks.evaluate.mockResolvedValue(evaluation);
  const view = render(<ResumeEditPage />);
  const box = await screen.findByRole('checkbox', { name: useJd });
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledWith({
    resumeId: 'doc-1', targetRole: 'Backend Engineer', review: { userId: 'owner-a' },
    context: { country: 'IN', jobDescription: 'Run payment APIs' },
  }));
  await screen.findByRole('button', { name: 'Check again (1 credit)' });
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Check again (1 credit)' }));
  await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledTimes(2));
  expect(mocks.evaluate.mock.calls[1][0].context).toEqual({ country: 'IN', jobDescription: undefined });
  expect(await screen.findByText('Checked against: Backend Engineer (from your profile) · India (from your profile)')).toBeInTheDocument();
  view.unmount();

  mocks.evaluate.mockClear();
  sessionStorage.setItem(resumeEditorKey('owner-a', 'doc-1'), JSON.stringify({
    pendingChanges: [], target: { target_id: 't1', role_family: 'Platform' },
  }));
  render(<ResumeEditPage />);
  await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Change in Profile' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against your saved target: Platform')).toBeInTheDocument();
  expect(mocks.evaluate.mock.calls[0][0]).toStrictEqual({ resumeId: 'doc-1', review: { userId: 'owner-a', targetId: 't1' } });
});

it('says what a check was judged against, as sent, and marks only unedited profile values', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  mocks.evaluate.mockResolvedValue(evaluation);
  render(<ResumeEditPage />);
  await screen.findByRole('checkbox', { name: useJd });
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  const line = await screen.findByText(
    'Checked against: Backend Engineer (from your profile) · India (from your profile) · job description from your profile');
  expect(screen.getByRole('region', { name: 'Content findings' })).toContainElement(line);
  // Changing the form afterwards does not rewrite what the finished check used.
  fireEvent.click(screen.getByRole('checkbox', { name: useJd }));
  fireEvent.change(screen.getByLabelText('Target market'), { target: { value: 'US' } });
  expect(line).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Target role'), { target: { value: 'Staff Engineer' } });
  expect(screen.queryByText(/Checked against/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against: Staff Engineer · US')).toBeInTheDocument();
});

it('names only the role, not the market, for a saved check', async () => {
  const report = {
    schema_version: 1, mode: 'document_only', target_id: null, target_role: 'Software Engineer', resume_version_id: null,
    policy: { schema_version: 1, profile_id: 'universal', policy_version: 'resume-review-v1',
      universal_rules_version: 'resume-review-v1', market_overlay: 'universal', page_limit: 2 },
    findings: [],
  };
  mocks.evaluate.mockResolvedValue({ ...evaluation, grounded_review: report });
  mocks.get.mockResolvedValue({ resume: { id: 'doc-1' }, grounded_review: report, grounded_evaluation_id: 'eval-1' });
  render(<ResumeEditPage />);
  await profileSettled();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  const line = await screen.findByText('Checked against: Software Engineer · US');
  expect(screen.getByRole('region', { name: 'Check findings' })).toContainElement(line);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh last check' }));
  // A saved check does not record its market or posting, so only its role is named.
  expect(await screen.findByText('Checked against Software Engineer')).toBeInTheDocument();
  expect(screen.queryByText(/Checked against:/)).not.toBeInTheDocument();
});

const editorKey = resumeEditorKey('owner-a', 'doc-1');
const cacheEditor = (state: object) => sessionStorage.setItem(editorKey, JSON.stringify({ pendingChanges: [], target: null, ...state }));
async function openWithProfile() {
  const view = render(<ResumeEditPage />);
  await screen.findByRole('checkbox', { name: useJd });
  return view;
}
const fromProfileTail = 'India (from your profile) · job description from your profile';

it('keeps a role typed on this screen over the profile role, and does not call it the profile role', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  mocks.evaluate.mockResolvedValue(evaluation);
  cacheEditor({ targetRole: 'Staff Engineer', roleEdited: true });
  await openWithProfile();
  expect(screen.getByLabelText('Target role')).toHaveValue('Staff Engineer');
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText(`Checked against: Staff Engineer · ${fromProfileTail}`)).toBeInTheDocument();
});

it('follows a changed profile role on a later visit when the role was not typed here', async () => {
  mocks.getProfile.mockResolvedValue({ ...profile, desired_roles: ['Data Engineer'] });
  mocks.evaluate.mockResolvedValue(evaluation);
  cacheEditor({ targetRole: 'Backend Engineer', roleEdited: false });
  await openWithProfile();
  expect(screen.getByLabelText('Target role')).toHaveValue('Data Engineer');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText(`Checked against: Data Engineer (from your profile) · ${fromProfileTail}`)).toBeInTheDocument();
});

it('follows the profile market unless the market was changed on this screen', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  cacheEditor({ country: 'US', marketEdited: false });
  const view = await openWithProfile();
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
  view.unmount();

  cacheEditor({ country: 'US', marketEdited: true });
  mocks.evaluate.mockResolvedValue(evaluation);
  await openWithProfile();
  expect(screen.getByLabelText('Target market')).toHaveValue('US');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText(
    'Checked against: Backend Engineer (from your profile) · US · job description from your profile')).toBeInTheDocument();
});

it('restores a cached market when the profile has none', async () => {
  cacheEditor({ country: 'IN', marketEdited: false });
  render(<ResumeEditPage />);
  await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
});

it('reads older cached state without flags: the default role follows the profile, a typed role is kept', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  cacheEditor({ targetRole: 'Software Engineer' });
  const view = await openWithProfile();
  expect(screen.getByLabelText('Target role')).toHaveValue('Backend Engineer');
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
  view.unmount();

  cacheEditor({ targetRole: 'Product Manager' });
  await openWithProfile();
  expect(screen.getByLabelText('Target role')).toHaveValue('Product Manager');
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
});

it('stores whether the role and market were set here, and the market, but never the job description', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  await openWithProfile();
  const stored = () => JSON.parse(sessionStorage.getItem(editorKey)!);
  await waitFor(() => expect(stored()).toMatchObject({ targetRole: 'Backend Engineer', roleEdited: false, country: 'IN', marketEdited: false }));
  expect(Object.keys(stored()).sort()).toEqual(['country', 'marketEdited', 'pendingChanges', 'roleEdited', 'targetRole']);
  fireEvent.change(screen.getByLabelText('Target role'), { target: { value: 'Staff Engineer' } });
  await waitFor(() => expect(stored()).toMatchObject({ targetRole: 'Staff Engineer', roleEdited: true, marketEdited: false }));
  fireEvent.change(screen.getByLabelText('Target market'), { target: { value: 'US' } });
  await waitFor(() => expect(stored()).toMatchObject({ country: 'US', marketEdited: true }));
  expect(sessionStorage.getItem(editorKey)).not.toContain('Run payment APIs');
});

it('does not overwrite what the user typed when the profile arrives late', async () => {
  let finish!: (value: unknown) => void;
  mocks.getProfile.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = render(<ResumeEditPage />);
  fireEvent.change(screen.getByLabelText('Target role'), { target: { value: 'Data Scientist' } });
  fireEvent.change(screen.getByLabelText('Target market'), { target: { value: 'IN' } });
  await act(async () => finish({ ...profile, target_market: 'US' }));
  expect(await screen.findByRole('checkbox', { name: useJd })).toBeChecked();
  expect(screen.getByLabelText('Target role')).toHaveValue('Data Scientist');
  expect(screen.getByLabelText('Target market')).toHaveValue('IN');
  view.unmount();

  // A reply that lands after the screen is gone is ignored.
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.getProfile.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<ResumeEditPage />).unmount();
  await act(async () => finish(profile));
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

it('passes the profile job description to the rewrite only while the box is ticked', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  render(<ResumeEditPage />);
  const box = await screen.findByRole('checkbox', { name: useJd });
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  await screen.findByRole('button', { name: 'Accept test rewrite' });
  expect(mocks.modal.mock.lastCall![0]).toMatchObject({ open: true, country: 'IN', jdContext: 'Run payment APIs' });
  fireEvent.click(screen.getByRole('button', { name: 'Accept test rewrite' }));
  fireEvent.click(box);
  expect(box).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Second' }));
  await screen.findByRole('button', { name: 'Accept test rewrite' });
  expect(mocks.modal.mock.lastCall![0]).toMatchObject({ open: true, targetRole: 'Backend Engineer', country: 'IN' });
  expect(mocks.modal.mock.lastCall![0].jdContext).toBeUndefined();
});

it('points out where the resume and the profile differ, and stays quiet when they agree', async () => {
  mocks.fullName = 'Someone Else';
  const view = render(<ResumeEditPage />);
  const note = await screen.findByRole('note');
  expect(note).toHaveTextContent('Check your name and contact details');
  expect(note).toHaveTextContent('The name on your resume (Synthetic) differs from your profile (Someone Else).');
  expect(note).toHaveTextContent('Your resume has no email. Recruiters need a way to reach you.');
  expect(note).toHaveTextContent(PROFILE_TARGET.resumeIsSent);
  expect(screen.getByRole('heading', { name: 'Check your name and contact details' })).toBeInTheDocument();
  view.unmount();

  // Missing details alone are not a difference, so there is no "which one is wrong" sentence.
  mocks.fullName = undefined;
  const missing = render(<ResumeEditPage />);
  expect(await screen.findByRole('note')).toHaveTextContent('Your resume has no phone number. Recruiters need a way to reach you.');
  expect(screen.getByRole('note')).not.toHaveTextContent(PROFILE_TARGET.resumeIsSent);
  missing.unmount();

  mocks.fullName = 'synthetic';
  mocks.email = 'S@example.test';
  sessionStorage.setItem(resumeDocKey('owner-a', 'doc-1'), JSON.stringify({
    contact: { name: 'Synthetic', email: 's@example.test', phone: '555 0100' }, experience: [], projects: [] }));
  render(<ResumeEditPage />);
  expect(await screen.findByText('Source resume')).toBeInTheDocument();
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
  expect(screen.queryByText('Check your name and contact details')).not.toBeInTheDocument();
});

it('works as before, with no checkbox and no error, when the profile cannot be read', async () => {
  mocks.getProfile.mockRejectedValue(new Error('offline'));
  render(<ResumeEditPage />);
  await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(screen.getByLabelText('Target role')).toHaveValue('Software Engineer');
  expect(screen.getByLabelText('Target market')).toHaveValue('US');
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(mocks.toast).not.toHaveBeenCalled();
});

const groundedReport = (target_role: string) => ({
  schema_version: 1, mode: 'document_only', target_id: null, target_role, resume_version_id: null,
  policy: { schema_version: 1, profile_id: 'universal', policy_version: 'resume-review-v1',
    universal_rules_version: 'resume-review-v1', market_overlay: 'universal', page_limit: 2 },
  findings: [],
});

it('starts no check and no rewrite until the profile read has answered', async () => {
  let finishProfile!: (value: unknown) => void;
  mocks.getProfile.mockReturnValue(new Promise(resolve => { finishProfile = resolve; }));
  render(<ResumeEditPage />);
  expect(screen.getByRole('button', { name: 'Check resume (1 credit)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  await act(async () => {});
  expect(mocks.modal.mock.lastCall![0]).toMatchObject({ open: false });
  await act(async () => finishProfile(profile));
  expect(screen.getByLabelText('Target role')).toHaveValue('Backend Engineer');
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  await waitFor(() => expect(mocks.evaluate).toHaveBeenCalledOnce());
  expect(mocks.evaluate.mock.lastCall![0]).toMatchObject({ targetRole: 'Backend Engineer', context: { country: 'IN' } });
});

it('stops waiting for a profile read that never answers', async () => {
  vi.useFakeTimers();
  try {
    mocks.getProfile.mockReturnValue(new Promise(() => {}));
    render(<ResumeEditPage />);
    expect(screen.getByRole('button', { name: 'Check resume (1 credit)' })).toBeDisabled();
    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByRole('button', { name: 'Check resume (1 credit)' })).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});

it('allows a check when the profile read fails', async () => {
  mocks.getProfile.mockRejectedValue(new Error('offline'));
  render(<ResumeEditPage />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check resume (1 credit)' })).toBeEnabled());
});

it('accepts the findings of a check run with a role pre-filled from the profile', async () => {
  mocks.getProfile.mockResolvedValue(profile);
  mocks.evaluate.mockResolvedValue({ ...evaluation, grounded_review: groundedReport('Backend Engineer') });
  await openWithProfile();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against: Backend Engineer (from your profile) · India (from your profile) · job description from your profile')).toBeInTheDocument();
  expect(mocks.toast).not.toHaveBeenCalled();
});

it('drops the "Checked against" line when a saved target is chosen after a check', async () => {
  mocks.evaluate.mockResolvedValue(evaluation);
  render(<ResumeEditPage />);
  await profileSettled();
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText('Checked against: Software Engineer · US')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pick test target' }));
  expect(screen.queryByText(/Checked against/)).not.toBeInTheDocument();
  expect(JSON.parse(sessionStorage.getItem(editorKey)!)).toMatchObject({ roleEdited: false, marketEdited: false });
});

it('keeps the "(from your profile)" marker for a profile role longer than the box allows', async () => {
  const long = 'Engineer '.repeat(30).trim();
  mocks.getProfile.mockResolvedValue({ ...profile, desired_roles: [long] });
  mocks.evaluate.mockResolvedValue(evaluation);
  await openWithProfile();
  const cut = long.slice(0, 200);
  expect(screen.getByLabelText('Target role')).toHaveValue(cut);
  fireEvent.click(screen.getByRole('button', { name: 'Check resume (1 credit)' }));
  expect(await screen.findByText(`Checked against: ${cut.trim()} (from your profile) · ${fromProfileTail}`)).toBeInTheDocument();
});

it('does not re-apply cached editor state when a failed resume load is retried', async () => {
  sessionStorage.clear();
  cacheEditor({ targetRole: 'Staff Engineer', roleEdited: true });
  mocks.document.mockRejectedValueOnce({ status: 503 }).mockResolvedValueOnce({ resume_document_id: 'doc-1', version_id: null,
    contact: { name: 'Synthetic' }, experience: [{ bullets: [{ id: 'b1', text: 'Back again', raw_text: 'Back again' }] }], projects: [] });
  render(<ResumeEditPage />);
  const retry = await screen.findByRole('button', { name: 'Try again' });
  // Anything written to the cache after the screen opened must not be read back over its state.
  cacheEditor({ targetRole: 'Written Later', roleEdited: true });
  fireEvent.click(retry);
  expect(await screen.findByRole('button', { name: 'Back again' })).toBeInTheDocument();
  expect(screen.getByLabelText('Target role')).toHaveValue('Staff Engineer');
});
