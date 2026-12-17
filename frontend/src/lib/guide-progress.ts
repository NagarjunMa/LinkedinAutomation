import { GUIDE_STEP_IDS, type GuideStepId } from '@/lib/guide-content';

export interface GuideProgress { done: GuideStepId[]; dismissed: boolean }
export const GUIDE_PROGRESS_EVENT = 'prism:guide-progress';

// Not under the `prism.resume:` prefix: sign-out clears that prefix and must not reset the guide.
const key = (userId: string) => `prism.guide:${userId}`;
const empty = (): GuideProgress => ({ done: [], dismissed: false });

export function readGuideProgress(userId: string): GuideProgress {
  if (!userId) return empty();
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? 'null');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return empty();
    const { done, dismissed } = stored as { done?: unknown; dismissed?: unknown };
    return {
      done: GUIDE_STEP_IDS.filter((id) => Array.isArray(done) && done.includes(id)),
      dismissed: dismissed === true,
    };
  } catch {
    return empty();
  }
}

// The guide must never fail the action it follows, so every write swallows storage errors.
function write(userId: string, next: GuideProgress) {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), JSON.stringify(next));
    window.dispatchEvent(new Event(GUIDE_PROGRESS_EVENT));
  } catch {}
}

export function markGuideStep(userId: string, step: GuideStepId) {
  const current = readGuideProgress(userId);
  if (!current.done.includes(step)) write(userId, { ...current, done: [...current.done, step] });
}

export function setGuideDismissed(userId: string, dismissed: boolean) {
  write(userId, { ...readGuideProgress(userId), dismissed });
}
