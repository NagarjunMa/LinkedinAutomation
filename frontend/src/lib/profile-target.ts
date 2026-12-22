export type Market = 'US' | 'IN';
export interface ProfileTarget { role: string; market: Market | undefined; jobDescription: string }

type Preferences = { desired_roles?: string[] | null; target_market?: string | null; target_job_description?: string | null };

/** The target the resume tools read. Tolerates an older backend or an unset profile. */
export function profileTarget(preferences: Preferences | null | undefined): ProfileTarget {
  const market = preferences?.target_market;
  return {
    role: preferences?.desired_roles?.find((role) => role.trim())?.trim() ?? '',
    market: market === 'US' || market === 'IN' ? market : undefined,
    jobDescription: preferences?.target_job_description?.trim() ?? '',
  };
}

const norm = (v: string) => v.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const same = (a: string, b: string) => norm(a) === norm(b);

/** The line under a fresh check's results: what that check was sent. */
export function describeCheck(sent: {
  savedTargetRole?: string; role: string; market: Market; usedJobDescription: boolean;
  roleFromProfile: boolean; marketFromProfile: boolean;
}): string {
  if (sent.savedTargetRole) return `Checked against your saved target: ${sent.savedTargetRole}`;
  const fromProfile = (yes: boolean) => (yes ? ' (from your profile)' : '');
  return [
    `Checked against: ${sent.role}${fromProfile(sent.roleFromProfile)}`,
    `${sent.market === 'IN' ? 'India' : 'US'}${fromProfile(sent.marketFromProfile)}`,
    ...(sent.usedJobDescription ? ['job description from your profile'] : []),
  ].join(' · ');
}

/**
 * What to point out before applying: where resume and profile disagree, and contact details the
 * resume lacks. Computed in the browser; nothing is sent anywhere.
 */
export function resumeDifferences(
  contact: { name?: string | null; email?: string | null; phone?: string | null },
  profile: { name?: string | null; email?: string | null },
): { differences: string[]; missing: string[] } {
  const differences: string[] = [];
  const missing: string[] = [];
  if (contact.name?.trim() && profile.name?.trim() && !same(contact.name, profile.name)) {
    differences.push(`The name on your resume (${contact.name}) differs from your profile (${profile.name}).`);
  }
  if (contact.email && profile.email && !same(contact.email, profile.email)) {
    differences.push('The email on your resume differs from your account email.');
  }
  if (!contact.email) missing.push('Your resume has no email. Recruiters need a way to reach you.');
  if (!contact.phone) missing.push('Your resume has no phone number. Recruiters need a way to reach you.');
  return { differences, missing };
}
