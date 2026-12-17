import { redirect } from 'next/navigation';
import { TargetCoverage } from '@/features/career-workspace/target-coverage';
import { careerWorkspaceEnabled } from '@/lib/career-workspace';
import { GuideItems, GuideNotes, GuidePanel } from '@/components/guide/guide-panel';
import { COVERAGE_NOTES, COVERAGE_STATES } from '@/lib/guide-content';

export default async function TargetsPage({ searchParams }: {
  searchParams: Promise<{ target?: string | string[] }>;
}) {
  if (!careerWorkspaceEnabled) redirect('/dashboard');
  const { target } = await searchParams;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-3xl font-semibold">Target Views</h1>
      <p className="text-sm text-muted-foreground">Pick a target role to see which of its focus areas your confirmed evidence supports and what is missing.</p>
      <GuidePanel id="target-views" title="How to read coverage">
        <GuideItems items={COVERAGE_STATES} />
        <GuideNotes notes={COVERAGE_NOTES} />
      </GuidePanel>
      <TargetCoverage showDetails initialTarget={typeof target === 'string' ? target : undefined} />
    </div>
  );
}
