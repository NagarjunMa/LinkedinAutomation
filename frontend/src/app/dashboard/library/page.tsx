"use client";

import { TailoredResumeLibrary } from "@/components/tailored-resumes/library";
import { GuideItems, GuidePanel } from "@/components/guide/guide-panel";
import { LIBRARY_ITEMS } from "@/lib/guide-content";

export default function LibraryPage() {
  return (
    <div className="min-h-screen bg-app-bg py-10 text-app-text">
      <div className="mx-auto mb-8 max-w-[1400px] px-4 md:px-8">
        <GuidePanel id="library" title="How the Library works">
          <GuideItems items={LIBRARY_ITEMS} />
        </GuidePanel>
      </div>
      <TailoredResumeLibrary
        mode="page"
        title="Company Resume Library"
        description="Every accepted JD-tailored resume lives here with the company, role, source JD, accepted changes, and JSON-backed resume content for interview review."
      />
    </div>
  );
}
