import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUIDE_PROGRESS_EVENT, markGuideStep, readGuideProgress, setGuideDismissed } from '@/lib/guide-progress';

describe('guide progress', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('starts empty', () => {
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('marks a step once and keeps users apart', () => {
    markGuideStep('u1', 'upload');
    markGuideStep('u1', 'upload');
    expect(readGuideProgress('u1').done).toEqual(['upload']);
    expect(readGuideProgress('u2').done).toEqual([]);
  });

  it('round-trips dismissed without losing steps', () => {
    markGuideStep('u1', 'check');
    setGuideDismissed('u1', true);
    expect(readGuideProgress('u1')).toEqual({ done: ['check'], dismissed: true });
    setGuideDismissed('u1', false);
    expect(readGuideProgress('u1').dismissed).toBe(false);
  });

  it('tolerates malformed and unknown stored data', () => {
    localStorage.setItem('prism.guide:u1', '{not json');
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
    localStorage.setItem('prism.guide:u1', JSON.stringify({ done: ['upload', 'bogus', 7], dismissed: 'yes' }));
    expect(readGuideProgress('u1')).toEqual({ done: ['upload'], dismissed: false });
    localStorage.setItem('prism.guide:u1', JSON.stringify(['upload']));
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('never throws when storage is unavailable', () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    expect(() => markGuideStep('u1', 'upload')).not.toThrow();
    expect(() => setGuideDismissed('u1', true)).not.toThrow();
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('announces changes', () => {
    const heard = vi.fn();
    window.addEventListener(GUIDE_PROGRESS_EVENT, heard);
    markGuideStep('u1', 'tailor');
    setGuideDismissed('u1', true);
    window.removeEventListener(GUIDE_PROGRESS_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('ignores an empty user id', () => {
    markGuideStep('', 'upload');
    expect(localStorage.length).toBe(0);
  });
});
