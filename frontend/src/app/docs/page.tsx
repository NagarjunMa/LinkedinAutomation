import Link from 'next/link';

import { Navigation } from '@/components/landing/Navigation';
import { SiteFooter } from '@/components/landing/site-chrome/SiteFooter';

const TOPICS = [
  {
    title: 'Career Coach',
    body: 'A guided interview that asks one question at a time about your work: ownership, decisions, constraints and outcomes.',
  },
  {
    title: 'Evidence Notebook',
    body: 'Every proposed fact starts as a suggestion. You confirm it, edit it, reject it, mark it private or mark it unavailable. Only confirmed, non-private facts are used.',
  },
  {
    title: 'Target coverage',
    body: 'Pick a target role and see which requirements your confirmed evidence supports, and whether a gap is evidence, knowledge or experience.',
  },
  {
    title: 'Resume and job tailoring',
    body: 'Upload a PDF or DOCX, paste a job description, approve proposed resume changes one by one and export a PDF or Word file.',
  },
  {
    title: 'LinkedIn PDF review',
    body: 'Upload the PDF exported from your own profile. PrismPro never asks for your LinkedIn login, scrapes your profile or posts for you.',
  },
];

export default function Documentation() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />
      <main className="mx-auto max-w-3xl px-6 pb-20 pt-[calc(var(--site-nav-offset)+1rem)]">
        <h1 className="mb-4 text-4xl font-semibold tracking-tight">PrismPro documentation</h1>
        <p className="mb-6 text-lg leading-relaxed text-foreground/75">
          PrismPro is a career-evidence coach for technical candidates. It interviews you about your work, saves
          only the facts you confirm, and uses them to tailor your resume, review your LinkedIn PDF and prepare
          interview stories.
        </p>
        <p className="mb-12 text-base leading-relaxed text-foreground/75">
          PrismPro is in a private preview and public sign-up is closed.{' '}
          <Link href="/#early-access" className="underline underline-offset-4 hover:no-underline">
            Join the preview
          </Link>{' '}
          to get access when it opens.
        </p>
        <h2 className="mb-6 text-2xl font-semibold">What is inside</h2>
        <dl className="space-y-6">
          {TOPICS.map(({ title, body }) => (
            <div key={title}>
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1 leading-relaxed text-foreground/75">{body}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-12 text-sm leading-relaxed text-foreground/70">
          PrismPro does not promise ATS scores, interviews or job offers.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
