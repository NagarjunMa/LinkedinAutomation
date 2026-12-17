"use client";
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { CHECK_AREAS, CHECK_NOT_JUDGED, RESUME_LENGTH_NOTE } from '@/lib/guide-content';

export function CheckAreas({ defaultOpen }: { defaultOpen: boolean }) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="rounded-md border border-app-text/10 p-4 text-sm">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-left font-semibold">
        What this check looks at
        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 pt-2">
        <dl className="space-y-3">
          {CHECK_AREAS.map((area) => (
            <div key={area.id}>
              <dt className="font-semibold">{area.title}</dt>
              <dd className="opacity-80">{area.covers}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p className="font-semibold">What it does not judge</p>
          <ul className="list-disc pl-5 opacity-80">
            {CHECK_NOT_JUDGED.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
        <p className="opacity-80">{RESUME_LENGTH_NOTE}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}
