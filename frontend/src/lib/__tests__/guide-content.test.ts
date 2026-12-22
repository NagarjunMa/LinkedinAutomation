import { describe, expect, it } from 'vitest';
import openapi from '@/generated/api/openapi.json';
import {
  CHECK_AREAS, CHECK_NOT_JUDGED, COACH_LIMITS, COACH_STEPS, COVERAGE_STATES, CREDITS, EVIDENCE_DECISIONS, EVIDENCE_FIELDS,
  CREDIT_COSTS, CREDIT_NOTES, GUIDE_STEPS, LIBRARY_ITEMS, LIMITS, LINKEDIN_STEPS, OTHER_SECTIONS, TARGET_FIELDS,
} from '@/lib/guide-content';

type Schema = { minLength?: number; maxLength?: number; anyOf?: Schema[] };
const schemas = (openapi as unknown as { components: { schemas: Record<string, { properties: Record<string, Schema> }> } }).components.schemas;
const text = (schema: Schema): Schema => schema.anyOf?.find((s) => s.maxLength !== undefined) ?? schema;

describe('guide content', () => {
  it('matches the job description limits in the API contract', () => {
    const jd = text(schemas.AnalyzeRequest.properties.jd_text);
    expect([jd.minLength, jd.maxLength]).toEqual([LIMITS.jdMin, LIMITS.jdMax]);
  });

  it('matches the target role limits in the API contract', () => {
    const role = text(schemas.EvalRequest.properties.target_role);
    expect([role.minLength, role.maxLength]).toEqual([LIMITS.targetRoleMin, LIMITS.targetRoleMax]);
  });

  it('matches the profile target limits in the API contract', () => {
    expect(text(schemas.JobPreferencesUpdate.properties.target_job_description).maxLength).toBe(LIMITS.targetJdMax);
    expect(text(schemas.EvalRequest.properties.job_description).maxLength).toBe(LIMITS.targetJdMax);
  });

  it('lists the five steps in order, each with complete text and a dashboard link', () => {
    expect(GUIDE_STEPS.map((s) => s.id)).toEqual(['upload', 'check', 'tailor', 'apply', 'export']);
    for (const step of GUIDE_STEPS) {
      for (const field of [step.title, step.what, step.why, step.needs, step.cta]) expect(field.trim()).not.toBe('');
      expect(step.href.startsWith('/dashboard')).toBe(true);
    }
  });

  it('states limits and costs from the shared numbers', () => {
    const needs = Object.fromEntries(GUIDE_STEPS.map((s) => [s.id, s.needs]));
    expect(needs.upload).toContain(`${LIMITS.uploadMaxMb} MB`);
    expect(needs.check).toContain(`${LIMITS.targetRoleMin}-${LIMITS.targetRoleMax} characters`);
    expect(needs.tailor).toContain('50-20,000 characters');
    expect(needs.tailor).toContain(`${CREDITS.tailor} credits`);
    expect(needs.export).toContain(`${CREDITS.export} credit`);
  });

  it('explains the four check areas and what is not judged', () => {
    expect(CHECK_AREAS.map((a) => a.id)).toEqual(['evidence_strength', 'role_fit', 'content_quality', 'recruiter_readability']);
    expect(CHECK_NOT_JUDGED.length).toBeGreaterThanOrEqual(4);
  });

  it('marks which other sections need the career workspace', () => {
    expect(OTHER_SECTIONS.filter((s) => s.careerWorkspace).map((s) => s.title)).toEqual(['Career Coach', 'Evidence Notebook', 'Target Views']);
  });

  it('matches the Career Evidence limits in the API contract', () => {
    expect(text(schemas.TurnInput.properties.content).maxLength).toBe(LIMITS.coachReplyMax);
    expect(text(schemas.EvidenceDecisionInput.properties.claim).maxLength).toBe(LIMITS.claimMax);
    expect(text(schemas.EvidenceDecisionInput.properties.scope).maxLength).toBe(LIMITS.evidenceLabelMax);
  });

  it('explains every evidence decision and coverage state the product has', () => {
    expect(EVIDENCE_DECISIONS.map((d) => d.title)).toEqual(['Confirm', 'Edit', 'Reject', 'Mark private', 'Mark unavailable']);
    expect(COVERAGE_STATES.map((s) => s.title)).toEqual(['Supported', 'Evidence gap', 'Knowledge gap', 'Experience gap']);
    expect(COACH_STEPS[1].text).toContain('4,000 characters');
    expect(COACH_LIMITS.join(' ')).toContain('8 replies in any 24 hours');
    expect(EVIDENCE_FIELDS.scope).toContain('200 characters');
  });

  it('matches the target limits in the API contract', () => {
    const target = schemas.CareerTargetInput;
    expect(text(target.properties.role_family).maxLength).toBe(LIMITS.evidenceLabelMax);
    expect((target.properties.desired_work as { maxItems?: number }).maxItems).toBe(LIMITS.targetPrioritiesMax);
  });

  it('states credit costs and limits for LinkedIn Review, Library and Credits from the shared numbers', () => {
    expect(CREDIT_COSTS.map((c) => c.text).join(' ')).toMatch(/^1 credit each.*2 credits per analysis.*1 credit per PDF or Word download\.$/);
    expect(CREDIT_NOTES[0]).toBe('90 free credits are added every month. Unused credits stay.');
    expect(TARGET_FIELDS.seniority).toContain('The resume check judges your resume against this level.');
    expect(LINKEDIN_STEPS[1].text).toContain('up to 10 MB and 10 pages');
    expect(TARGET_FIELDS.priorities).toContain('Up to 20 lines of 200 characters');
    expect(LIBRARY_ITEMS[1].text).toContain('Each download costs 1 credit');
  });
});
