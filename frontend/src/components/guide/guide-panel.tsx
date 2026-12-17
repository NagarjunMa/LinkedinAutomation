"use client";
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useAuth } from '@/contexts/auth-context';

export type GuideItem = { title: string; text: string };

/** An explanation that starts open and stays closed once the person closes it (per user, per browser). */
export function GuidePanel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const { user } = useAuth();
  const key = `prism.guide:${user?.id ?? ''}:panel:${id}`;
  // Unknown until the saved choice is read after mount: drawing it open first would flash for people who closed it.
  const [open, setOpen] = useState<boolean>();

  useEffect(() => {
    try { setOpen(localStorage.getItem(key) !== 'closed'); } catch { setOpen(true); }
  }, [key]);

  if (open === undefined) return null;

  return (
    <Collapsible open={open} className="rounded-md border border-border p-4 text-sm"
      onOpenChange={(next) => {
        setOpen(next);
        try {
          if (next) localStorage.removeItem(key); else localStorage.setItem(key, 'closed');
        } catch {}
      }}>
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-left font-semibold">
        {title}
        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function GuideItems({ items }: { items: readonly GuideItem[] }) {
  return (
    <dl className="space-y-3">
      {items.map((item) => (
        <div key={item.title}>
          <dt className="font-semibold">{item.title}</dt>
          <dd className="opacity-80">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function GuideNotes({ title, notes }: { title?: string; notes: readonly string[] }) {
  return (
    <div>
      {title && <p className="font-semibold">{title}</p>}
      <ul className="list-disc pl-5 opacity-80">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
    </div>
  );
}
