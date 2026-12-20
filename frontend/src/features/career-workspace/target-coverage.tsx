'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { makeAPIRequest } from '@/app/lib/api/config';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import type { components } from '@/generated/api/types';
import { TargetForm } from './target-form';

type Target = components['schemas']['CareerTarget'];
type Coverage = components['schemas']['TargetRoleCoverage'];
type CoverageProps = { showDetails?: boolean; initialTarget?: string };
const targetsPath = '/api/v1/career/targets';
const pageSize = 50;
const stateLabels = {
  supported: 'Supported',
  evidence_gap: 'Evidence gap',
  knowledge_gap: 'Knowledge gap',
  experience_gap: 'Experience gap',
} satisfies Record<Coverage['focus'][number]['state'], string>;

export function TargetCoverage(props: CoverageProps) {
  const { user, isCurrentUser } = useAuth();
  if (!user || !isCurrentUser(user.id)) return null;
  return <CoveragePanel key={JSON.stringify([user.id, props.initialTarget])}
    {...props} owner={user.id} isCurrentUser={isCurrentUser} />;
}

function CoveragePanel({ owner, isCurrentUser, showDetails, initialTarget }: CoverageProps & {
  owner: string; isCurrentUser: (id: string) => boolean;
}) {
  const [selectedId, setSelectedId] = useState(initialTarget);
  const client = useQueryClient();
  const targetsKey = ['career-workspace-targets', owner];
  const form = <TargetForm session={{ owner, isCurrentUser }} onCreated={created => {
    setSelectedId(created.target_id);
    void client.invalidateQueries({ queryKey: targetsKey, exact: true });
  }} />;
  const targets = useInfiniteQuery({
    queryKey: targetsKey,
    queryFn: async ({ pageParam, signal }) => {
      const page = await makeAPIRequest<Target[]>(`${targetsPath}?limit=${pageSize}&offset=${pageParam}`,
        { signal, expectedUserId: owner, cache: 'no-store' });
      if (!isCurrentUser(owner) || page.some(row => row.owner_id !== owner || row.status !== 'active')) {
        throw new Error('Targets are unavailable');
      }
      return page;
    },
    initialPageParam: 0,
    getNextPageParam: (page, _pages, offset) => page.length === pageSize ? offset + pageSize : undefined,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const targetsUnavailable = targets.isError && !targets.isFetchNextPageError;
  const rows = [...new Map(targets.data?.pages.flat().map(row => [row.target_id, row])).values()];
  const currentId = selectedId ?? rows[0]?.target_id;
  const selected = rows.find(row => row.target_id === currentId);
  const coverage = useQuery({
    queryKey: ['career-workspace-coverage', owner, selected?.target_id],
    enabled: !!selected && !targetsUnavailable,
    queryFn: async ({ signal }) => {
      const id = selected?.target_id;
      if (!id) throw new Error('Select a target');
      const result = await makeAPIRequest<Coverage>(`${targetsPath}/${encodeURIComponent(id)}/coverage`,
        { signal, expectedUserId: owner, cache: 'no-store' });
      if (!isCurrentUser(owner) || result.target_id !== id) throw new Error('Coverage is unavailable');
      return result;
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const focus = coverage.data?.focus ?? [];
  const supported = focus.filter(area => area.state === 'supported').length;

  return (
    <section aria-label="Evidence coverage" className="min-w-0 space-y-4 rounded-lg border border-app-text/10 bg-app-card p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Evidence coverage</h2>
      {targets.isPending ? <p role="status">Loading career targets…</p> : targetsUnavailable ? (
        <div className="space-y-2">
          <p role="alert">Career targets could not be loaded.</p>
          <Button type="button" variant="outline" onClick={() => void targets.refetch()} disabled={targets.isFetching}>Retry targets</Button>
        </div>
      ) : rows.length === 0 ? (showDetails ? (
        <div className="space-y-3">
          <p className="text-sm">You have no career target yet. Create one to see which focus areas your evidence supports.</p>
          {form}
        </div>
      ) : (
        <p className="text-sm">Choose what you want to work toward.{' '}
          <Link className="underline underline-offset-4" href="/dashboard/targets">Set a career target</Link>.
        </p>
      )
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium sm:max-w-xs">
              Career target
              <select value={currentId} onChange={event => setSelectedId(event.target.value)}
                className="min-h-11 min-w-0 rounded-md border border-input bg-app-bg px-3 text-app-text focus-visible:outline-2">
                {!selected && <option value={currentId} disabled>Requested target</option>}
                {rows.map(row => <option key={row.target_id} value={row.target_id}>{row.role_family} · {row.seniority}</option>)}
              </select>
            </label>
            {targets.hasNextPage && <Button type="button" variant="outline" disabled={targets.isFetching}
              onClick={() => void targets.fetchNextPage()}>
              {targets.isFetchingNextPage ? 'Loading targets…'
                : targets.isFetchNextPageError ? 'Retry loading more targets' : 'Load more targets'}
            </Button>}
          </div>
          {targets.isFetchNextPageError && <p role="alert">More targets could not be loaded.</p>}
          {!selected ? <p role="status">{targets.hasNextPage
            ? 'This target may be on a later page. Load more targets or choose another.'
            : 'This target is unavailable. Choose another target.'}</p>
            : coverage.isPending ? <p role="status">Loading evidence coverage…</p>
            : coverage.isError ? (
              <div className="space-y-2">
                <p role="alert">Evidence coverage could not be loaded.</p>
                <Button type="button" variant="outline" onClick={() => void coverage.refetch()} disabled={coverage.isFetching}>Retry coverage</Button>
              </div>
            ) : focus.length === 0 ? <p className="text-sm">This target has no focus areas to compare yet.</p>
            : (
              <>
                <p role="status" className="text-sm font-medium">
                  {supported} of {focus.length} focus {focus.length === 1 ? 'area' : 'areas'} supported
                </p>
                <progress aria-label="Supported target focus areas" className="block h-2 w-full accent-app-accent" value={supported} max={focus.length} />
                {showDetails && (
                  <ul className="divide-y divide-app-text/10">
                    {focus.map((area, index) => (
                      <li key={`${area.label}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
                        <span className="min-w-0 break-words font-medium">{area.label}</span>
                        <span>{stateLabels[area.state]}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          {showDetails && <details className="text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium">Add another target</summary>
            <div className="pt-2">{form}</div>
          </details>}
          {!showDetails && selected && (
            <Link className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
              href={`/dashboard/targets?target=${encodeURIComponent(selected.target_id)}`}>View target coverage</Link>
          )}
        </>
      )}
    </section>
  );
}
