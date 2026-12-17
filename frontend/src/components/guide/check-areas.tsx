"use client";
import { GuideItems, GuideNotes, GuidePanel } from '@/components/guide/guide-panel';
import { CHECK_AREAS, CHECK_NOT_JUDGED, RESUME_LENGTH_NOTE } from '@/lib/guide-content';

export function CheckAreas() {
  return (
    <GuidePanel id="check-areas" title="What this check looks at">
      <GuideItems items={CHECK_AREAS} />
      <GuideNotes title="What it does not judge" notes={CHECK_NOT_JUDGED} />
      <p className="opacity-80">{RESUME_LENGTH_NOTE}</p>
    </GuidePanel>
  );
}
