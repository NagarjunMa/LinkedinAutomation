"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronDown, Circle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { GUIDE_STEPS, OTHER_SECTIONS } from '@/lib/guide-content';
import { GUIDE_PROGRESS_EVENT, readGuideProgress, setGuideDismissed, type GuideProgress } from '@/lib/guide-progress';
import { recentResumesKey } from '@/lib/resume-cache';

// The check runs inside a resume, so its button opens the last one uploaded in this browser when there is one.
function lastResumeHref(userId: string) {
  try {
    const [last] = JSON.parse(localStorage.getItem(recentResumesKey(userId)) ?? '[]');
    if (typeof last?.id === 'string' && last.id) return `/dashboard/resume/${encodeURIComponent(last.id)}/edit`;
  } catch {}
  return undefined;
}

export function GettingStarted({ userId, showCareerSections }: { userId: string; showCareerSections: boolean }) {
  // Storage is read after mount so server and first client render match.
  const [progress, setProgress] = useState<GuideProgress | null>(null);
  const [checkHref, setCheckHref] = useState<string>();

  useEffect(() => {
    const sync = () => { setProgress(readGuideProgress(userId)); setCheckHref(lastResumeHref(userId)); };
    sync();
    // `storage` fires in other tabs, the custom event in this one.
    const events = [GUIDE_PROGRESS_EVENT, 'storage'];
    events.forEach((name) => window.addEventListener(name, sync));
    return () => events.forEach((name) => window.removeEventListener(name, sync));
  }, [userId]);

  if (!progress || progress.dismissed) return null;
  const done = GUIDE_STEPS.filter((step) => progress.done.includes(step.id)).length;
  const sections = OTHER_SECTIONS.filter((section) => showCareerSections || !section.careerWorkspace);

  return (
    <section aria-labelledby="getting-started-title" className="mb-10 space-y-4 rounded-lg border border-app-text/10 bg-app-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="getting-started-title" className="text-2xl font-serif-italic tracking-tight">
            {done === GUIDE_STEPS.length ? 'You have completed the first run' : 'Getting started'}
          </h2>
          <p className="text-sm text-app-text/75">{`${done} of ${GUIDE_STEPS.length} done`}</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => setGuideDismissed(userId, true)}>Hide guide</Button>
      </div>

      <ol aria-label="First-run steps" className="space-y-3">
        {GUIDE_STEPS.map((step, index) => {
          const isDone = progress.done.includes(step.id);
          return (
            <li key={step.id} className="flex flex-wrap items-start gap-3 border-t border-app-text/10 pt-3">
              {isDone
                ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                : <Circle aria-hidden="true" className="mt-0.5 size-5 shrink-0 opacity-40" />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">
                  {`${index + 1}. ${step.title}`}
                  {isDone && <span className="ml-2 text-xs font-medium opacity-70">Done</span>}
                </p>
                <p className="text-app-text/80">{step.what} {step.why}</p>
                <p className="text-xs text-app-text/70">{step.needs}</p>
              </div>
              <Button asChild variant={isDone ? 'outline' : 'default'} className="min-h-11">
                <Link href={(step.id === 'check' && checkHref) || step.href}>{step.cta}</Link>
              </Button>
            </li>
          );
        })}
      </ol>

      <Collapsible className="border-t border-app-text/10 pt-2 text-sm">
        <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-left font-semibold">
          Other sections
          <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="space-y-2 pt-1">
            {sections.map((section) => (
              <li key={section.href}>
                <Link href={section.href} className="font-medium underline">{section.title}</Link>
                <span className="text-app-text/75">{` - ${section.what}`}</span>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
