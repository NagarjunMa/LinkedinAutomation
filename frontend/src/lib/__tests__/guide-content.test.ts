import { describe, expect, it } from 'vitest';
import openapi from '@/generated/api/openapi.json';
import { CHECK_AREAS, CHECK_NOT_JUDGED, CREDITS, GUIDE_STEPS, LIMITS, OTHER_SECTIONS } from '@/lib/guide-content';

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
    expect(OTHER_SECTIONS.filter((s) => s.careerWorkspace).map((s) => s.title)).toEqual(['Career Coach', 'Evidence Notebook', 'Targets']);
  });
});
