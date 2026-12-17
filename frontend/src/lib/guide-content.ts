// Single source for first-time guide text and numbers.
// jdMin/jdMax and targetRoleMin/targetRoleMax are checked against the API contract in
// __tests__/guide-content.test.ts. The rest is owned by backend code and must be kept in
// step by hand:
//   uploadMaxMb, uploadMaxPages  backend/app/core/config.py (MAX_UPLOAD_SIZE, MAX_PDF_PAGES)
//   resumeCharsRead              backend/app/services/resume/evaluator.py (raw_text cut)
//   targetJdCharsRead            backend/app/services/resume/evaluator.py (MAX_EVALUATOR_JD_CHARS)
//   CREDITS                      backend/app/application/{resume,jd,export}_service.py
//   coachRepliesPer*             backend/app/application/interview_turn_service.py (DAILY_LIMIT, SHORT_LIMIT, SESSION_TURNS)
// coachReplyMax, claimMax and evidenceLabelMax are checked against the API contract.
export const LIMITS = {
  uploadMaxMb: 10,
  uploadMaxPages: 10,
  uploadTypes: ['PDF', 'DOCX'],
  targetRoleMin: 2,
  targetRoleMax: 200,
  jdMin: 50,
  jdMax: 20_000,
  resumeCharsRead: 12_000,
  targetJdCharsRead: 6_000,
  coachReplyMax: 4_000,
  coachRepliesPerDay: 8,
  coachRepliesPerMinute: 3,
  coachRepliesPerSession: 40,
  claimMax: 4_000,
  evidenceLabelMax: 200,
} as const;

export const CREDITS = { check: 1, tailor: 2, export: 1 } as const;

export const GUIDE_STEP_IDS = ['upload', 'check', 'tailor', 'apply', 'export'] as const;
export type GuideStepId = (typeof GUIDE_STEP_IDS)[number];

export interface GuideStep {
  id: GuideStepId;
  title: string;
  what: string;
  why: string;
  needs: string;
  href: string;
  cta: string;
}

const n = (value: number) => value.toLocaleString('en-US');
export const UPLOAD_LIMITS_TEXT =
  `${LIMITS.uploadTypes.join(' or ')}, up to ${LIMITS.uploadMaxMb} MB. PDFs up to ${LIMITS.uploadMaxPages} pages.`;

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    id: 'upload',
    title: 'Upload your resume',
    what: 'Reads your file into sections and bullets.',
    why: 'Every later step works from this file.',
    needs: `${UPLOAD_LIMITS_TEXT} Free.`,
    href: '/dashboard/resume',
    cta: 'Upload',
  },
  {
    id: 'check',
    title: 'Check your resume',
    what: 'Reviews it against one target role in four areas.',
    why: 'Shows what a recruiter and a hiring manager would question.',
    needs: `A target role, ${LIMITS.targetRoleMin}-${LIMITS.targetRoleMax} characters. ${CREDITS.check} credit. About 1 minute. Open your resume from Recent; after signing out, upload it again.`,
    href: '/dashboard/resume',
    cta: 'Open resume',
  },
  {
    id: 'tailor',
    title: 'Tailor to a job',
    what: 'Compares your resume with a job description and proposes edits.',
    why: 'Each posting weighs skills differently.',
    needs: `A job description, ${n(LIMITS.jdMin)}-${n(LIMITS.jdMax)} characters. ${CREDITS.tailor} credits. About 30 seconds.`,
    href: '/dashboard/resume/tailor',
    cta: 'Tailor',
  },
  {
    id: 'apply',
    title: 'Review the changes',
    what: 'You accept or skip each proposed edit.',
    why: 'Only you know which changes your experience supports.',
    needs: 'At least one accepted change. Free.',
    href: '/dashboard/resume/tailor',
    cta: 'Review',
  },
  {
    id: 'export',
    title: 'Export',
    what: 'Downloads the tailored version.',
    why: 'This is the file you send.',
    needs: `${CREDITS.export} credit.`,
    href: '/dashboard/library',
    cta: 'Open library',
  },
];

export const OTHER_SECTIONS: readonly { title: string; what: string; href: string; careerWorkspace?: true }[] = [
  { title: 'Career Coach', what: 'Answer one question at a time about your work; it proposes facts for you to confirm.', href: '/dashboard/career', careerWorkspace: true },
  { title: 'Evidence Notebook', what: 'Confirm, edit, reject or mark private each proposed fact.', href: '/dashboard/evidence', careerWorkspace: true },
  { title: 'Targets', what: 'Save a target role and see which confirmed evidence supports it.', href: '/dashboard/targets', careerWorkspace: true },
  { title: 'LinkedIn review', what: 'Upload your LinkedIn profile PDF for suggestions.', href: '/dashboard/linkedin-review' },
  { title: 'Library', what: 'Saved tailored resumes with their job descriptions.', href: '/dashboard/library' },
  { title: 'Applications', what: 'A record of roles you applied to and the version you sent.', href: '/dashboard/applications' },
  { title: 'Credits', what: 'Your remaining monthly credits.', href: '/dashboard/credits' },
];

export const CHECK_AREAS: readonly { id: string; title: string; text: string }[] = [
  { id: 'evidence_strength', title: 'Evidence strength', text: 'Whether your own contribution is clear apart from the team’s; the scale of the work (users, data, team size, money); how the result was achieved; links that back the work up.' },
  { id: 'role_fit', title: 'Role fit', text: 'Match to the target role and job description; whether the level fits; growth across roles.' },
  { id: 'content_quality', title: 'Content quality', text: 'Typos, consistent tense and dates, generic wording, weak verbs.' },
  { id: 'recruiter_readability', title: 'Recruiter readability', text: 'Titles and dates easy to find; simple layout; strongest evidence near the top.' },
];

export const CHECK_NOT_JUDGED: readonly string[] = [
  'It does not predict a hiring outcome.',
  'Employer or school prestige does not change the result.',
  'Employment gaps and short tenures do not lower it.',
  'A two-page resume is not penalised.',
];

export const RESUME_LENGTH_NOTE = `Very long resumes: only the first ${n(LIMITS.resumeCharsRead)} characters are read.`;
export const CREDITS_SUMMARY =
  `A resume check costs ${CREDITS.check} credit, tailoring ${CREDITS.tailor} and an export ${CREDITS.export}.`;

// Career Evidence: Career Coach, Evidence Notebook and Target Views.
export const COACH_STEPS: readonly { title: string; text: string }[] = [
  { title: '1. Pick your career stage', text: 'The coach uses it to choose questions that fit your level. A student is not asked about leading teams.' },
  { title: '2. Answer one question at a time', text: `Describe a project, what you did yourself and what changed because of it. Up to ${n(LIMITS.coachReplyMax)} characters per reply.` },
  { title: '3. Review the proposed evidence', text: 'The coach turns your answers into short factual claims. Nothing is used until you confirm it.' },
];

export const COACH_LIMITS: readonly string[] = [
  'The coach does not use credits.',
  `Up to ${LIMITS.coachRepliesPerDay} replies in any 24 hours and ${LIMITS.coachRepliesPerMinute} per minute. Interrupted replies count too.`,
  `A session holds up to ${LIMITS.coachRepliesPerSession} replies. Start a new session to continue.`,
  'A coach reply can take up to about 35 seconds.',
];

export const EVIDENCE_DECISIONS: readonly { title: string; text: string }[] = [
  { title: 'Confirm', text: 'The claim is true as written. PrismPro may use it in your resume, LinkedIn suggestions and interview stories.' },
  { title: 'Edit', text: 'Fix the wording first. An edited claim goes back to review until you confirm it.' },
  { title: 'Reject', text: 'The claim is wrong. It is not used.' },
  { title: 'Mark private', text: 'The claim is true but confidential. It stays in your notebook and out of anything PrismPro writes.' },
  { title: 'Mark unavailable', text: 'You can no longer back the claim up. It is not used.' },
];

export const EVIDENCE_FIELDS = {
  claim: `One fact about your work, in your own words. Up to ${n(LIMITS.claimMax)} characters.`,
  ownership: 'Who did the work: you alone, you with others, or the team. Interviewers ask this first.',
  scope: `The part that was yours, for example "designed the retry logic". Up to ${LIMITS.evidenceLabelMax} characters.`,
  method: `Fill in if the claim has a number: how it was measured, for example "p95 latency from the dashboard". If you fill in one measurement field, fill in both. Up to ${LIMITS.evidenceLabelMax} characters.`,
  measurementScope: `What the number covers, for example "checkout service, March 2025". If you fill in one measurement field, fill in both. Up to ${LIMITS.evidenceLabelMax} characters.`,
  estimated: 'Tick this when the number is your estimate, not a recorded figure.',
} as const;

export const COVERAGE_STATES: readonly { title: string; text: string }[] = [
  { title: 'Supported', text: 'Confirmed evidence shows you have done this.' },
  { title: 'Evidence gap', text: 'You have related confirmed evidence, but it does not show how you applied the skill or how far your part went. A Career Coach session can fill this in.' },
  { title: 'Knowledge gap', text: 'Your evidence shows study or training only, not use at work.' },
  { title: 'Experience gap', text: 'No confirmed evidence matches this focus area.' },
];

export const COVERAGE_NOTES: readonly string[] = [
  'Only confirmed, non-private evidence counts.',
  'Coverage compares your evidence with the target. It does not predict a hiring outcome.',
];
