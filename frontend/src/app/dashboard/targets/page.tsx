import { redirect } from 'next/navigation';
import { TargetCoverage } from '@/features/career-workspace/target-coverage';
import { careerWorkspaceEnabled } from '@/lib/career-workspace';

export default async function TargetsPage({ searchParams }: {
  searchParams: Promise<{ target?: string | string[] }>;
}) {
  if (!careerWorkspaceEnabled) redirect('/dashboard');
  const { target } = await searchParams;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-3xl font-semibold">Target Views</h1>
      <TargetCoverage showDetails initialTarget={typeof target === 'string' ? target : undefined} />
    </div>
  );
}
