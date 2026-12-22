import { describe, expect, it } from 'vitest';
import { describeCheck, profileTarget, resumeDifferences } from '@/lib/profile-target';

describe('profileTarget', () => {
  it('reads role, market and job description, tolerating a profile without them', () => {
    expect(profileTarget({ desired_roles: [' Backend Engineer ', 'SRE'], target_market: 'IN', target_job_description: 'Run APIs' }))
      .toEqual({ role: 'Backend Engineer', market: 'IN', jobDescription: 'Run APIs' });
    expect(profileTarget({})).toEqual({ role: '', market: undefined, jobDescription: '' });
    expect(profileTarget(null)).toEqual({ role: '', market: undefined, jobDescription: '' });
    expect(profileTarget({ target_market: 'FR' })).toEqual({ role: '', market: undefined, jobDescription: '' });
  });
});

describe('resumeDifferences', () => {
  const contact = { name: 'Jane  Doe', email: 'jane@work.example', phone: '555' };

  it('finds nothing when resume and profile agree, ignoring case and spacing', () => {
    expect(resumeDifferences(contact, { name: 'jane doe', email: 'JANE@work.example' })).toEqual({ differences: [], missing: [] });
  });

  it('points out a different name and email', () => {
    expect(resumeDifferences(contact, { name: 'Janet Doe', email: 'jane@home.example' })).toEqual({
      differences: [
        'The name on your resume (Jane  Doe) differs from your profile (Janet Doe).',
        'The email on your resume differs from your account email.',
      ],
      missing: [],
    });
  });

  it('points out missing contact details and skips comparisons with nothing to compare', () => {
    expect(resumeDifferences({ name: 'Jane Doe', email: null, phone: null }, { name: '', email: 'a@b.example' })).toEqual({
      differences: [],
      missing: [
        'Your resume has no email. Recruiters need a way to reach you.',
        'Your resume has no phone number. Recruiters need a way to reach you.',
      ],
    });
  });

  it('treats a decomposed accent as the same name as the composed one', () => {
    expect(resumeDifferences({ name: 'Jose\u0301 Perez', email: 'a@b.example', phone: '1' }, { name: 'Jos\u00e9 Perez', email: 'a@b.example' })).toEqual({ differences: [], missing: [] });
  });

  it('skips the name line when either name is only whitespace', () => {
    expect(resumeDifferences({ name: '   ', email: 'a@b.example', phone: '1' }, { name: 'Jane Doe', email: 'a@b.example' })).toEqual({ differences: [], missing: [] });
    expect(resumeDifferences({ name: 'Jane Doe', email: 'a@b.example', phone: '1' }, { name: '  ', email: 'a@b.example' })).toEqual({ differences: [], missing: [] });
  });
});

describe('describeCheck', () => {
  const base = { role: 'Backend Engineer', market: 'US' as const, usedJobDescription: false, roleFromProfile: false, marketFromProfile: false };

  it('names a saved target and nothing else', () => {
    expect(describeCheck({ ...base, savedTargetRole: 'Platform', usedJobDescription: true, roleFromProfile: true, marketFromProfile: true }))
      .toBe('Checked against your saved target: Platform');
  });

  it('names the role and market, and the posting only when one was sent', () => {
    expect(describeCheck(base)).toBe('Checked against: Backend Engineer · US');
    expect(describeCheck({ ...base, market: 'IN' })).toBe('Checked against: Backend Engineer · India');
    expect(describeCheck({ ...base, usedJobDescription: true }))
      .toBe('Checked against: Backend Engineer · US · job description from your profile');
  });

  it('marks each value that came from the profile', () => {
    expect(describeCheck({ ...base, roleFromProfile: true })).toBe('Checked against: Backend Engineer (from your profile) · US');
    expect(describeCheck({ ...base, market: 'IN', marketFromProfile: true })).toBe('Checked against: Backend Engineer · India (from your profile)');
    expect(describeCheck({ ...base, market: 'IN', usedJobDescription: true, roleFromProfile: true, marketFromProfile: true }))
      .toBe('Checked against: Backend Engineer (from your profile) · India (from your profile) · job description from your profile');
  });
});
