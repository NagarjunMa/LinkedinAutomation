'use client';

import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { makeAPIRequest } from '@/app/lib/api/config';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import type { components } from '@/generated/api/types';

type Schemas = components['schemas'];
type Saved = Schemas['SavedCareerPreparation'];
type Version = Schemas['CareerPreparationVersion'];
type Generate = Schemas['GenerateCareerPreparation'];
type Citation = Schemas['EvidenceRevisionRef'];
type Context = { targetId: string; evaluationId: string };

const labels = {
  supported: 'Supported',
  partial: 'Partially supported',
  communication_gap: 'Résumé wording gap',
  evidence_gap: 'Needs evidence of application',
  experience_gap: 'Experience to clarify',
  knowledge_gap: 'Learning only',
  unresolved: 'Unresolved',
} satisfies Record<Saved['brief'][number]['state'], string>;

export function CareerPreparation({ targetId, evaluationId }: Context) {
  const { user, isCurrentUser } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !isCurrentUser(user.id)) return null;
  return <details className="min-w-0 rounded-md border bg-card p-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
      Prepare for this target
    </summary>
    {open && <PreparationHistory key={JSON.stringify([user.id, targetId, evaluationId])} owner={user.id}
      targetId={targetId} evaluationId={evaluationId} isCurrentUser={isCurrentUser} />}
  </details>;
}

function PreparationHistory({ owner, targetId, evaluationId, isCurrentUser }: Context & {
  owner: string; isCurrentUser: (owner: string) => boolean;
}) {
  const path = `/api/v1/career/targets/${encodeURIComponent(targetId)}/preparation/${encodeURIComponent(evaluationId)}`;
  const [chosen, setChosen] = useState<number>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const mutation = useRef<AbortController | null>(null);
  const retry = useRef<Generate | null>(null);
  useEffect(() => () => mutation.current?.abort(), []);

  const history = useInfiniteQuery({
    queryKey: ['career-preparation-history', owner, targetId, evaluationId],
    queryFn: ({ pageParam, signal }) => makeAPIRequest<Version[]>(pageParam ? `${path}?before=${pageParam}` : path,
      { signal, cache: 'no-store', expectedUserId: owner }),
    initialPageParam: 0,
    getNextPageParam: page => page.length === 50 ? page.at(-1)?.version : undefined,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const versions = history.data?.pages.flat() ?? [];
  const latest = versions[0]?.version ?? null;
  const selected = chosen ?? latest;
  const details = useQuery({
    queryKey: ['career-preparation-version', owner, targetId, evaluationId, selected],
    enabled: selected !== null && !history.isError,
    queryFn: async ({ signal }) => {
      const value = await makeAPIRequest<Saved>(`${path}/${selected}`, { signal, cache: 'no-store', expectedUserId: owner });
      if (!isCurrentUser(owner) || value.target_id !== targetId || value.jd_evaluation_id !== evaluationId
        || value.version !== selected) throw new Error('Version unavailable');
      return value;
    },
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    networkMode: 'always',
  });

  async function save(review: boolean) {
    if (mutation.current || !isCurrentUser(owner) || (review && selected === null)) return;
    const controller = new AbortController();
    mutation.current = controller;
    setPending(true);
    setError('');
    const current = () => isCurrentUser(owner) && !controller.signal.aborted;
    try {
      let body: string | undefined;
      if (!review) {
        if (!retry.current || retry.current.previous_version !== latest) {
          retry.current = { request_id: crypto.randomUUID(), previous_version: latest };
        }
        body = JSON.stringify(retry.current);
      }
      const value = await makeAPIRequest<Saved>(review ? `${path}/${selected}/review` : path, {
        method: 'POST', body, cache: 'no-store', signal: controller.signal, expectedUserId: owner,
      });
      if (!current()) return;
      if (value.target_id !== targetId || value.jd_evaluation_id !== evaluationId
        || value.version !== (review ? selected : (latest ?? 0) + 1)) throw new Error('Version unavailable');
      if (!review) {
        retry.current = null;
        setChosen(value.version);
      } else {
        await details.refetch();
      }
    } catch {
      if (!current()) return;
      setError(review ? 'This version could not be reviewed. Refresh it or generate a new version.'
        : 'Preparation could not be saved. Refresh history and try again.');
      if (review) await details.refetch();
    } finally {
      if (current()) {
        await history.refetch();
        if (current()) setPending(false);
      }
      if (mutation.current === controller) mutation.current = null;
    }
  }

  const version = !pending && !history.isError && !details.isFetching && !details.isError ? details.data : undefined;
  return <div className="mt-4 space-y-4 text-sm [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-end gap-2">
      {versions.length > 0 && <label className="block font-medium">
        Saved version
        <select value={selected ?? ''} onChange={event => { setChosen(Number(event.target.value)); setError(''); }}
          disabled={pending} className="mt-1 block min-h-10 rounded-md border bg-background px-2">
          {versions.map(item => <option key={item.version} value={item.version}>Version {item.version}</option>)}
        </select>
      </label>}
      {history.hasNextPage && <Button size="sm" variant="outline" disabled={history.isFetching || pending}
        onClick={() => void history.fetchNextPage()}>Load earlier versions</Button>}
      <Button size="sm" disabled={pending || history.isFetching || history.isError}
        onClick={() => void save(false)}>{latest ? 'Generate new version' : 'Generate preparation'}</Button>
      <Button size="sm" variant="outline" disabled={pending || history.isFetching || details.isFetching} onClick={() => {
        setError('');
        void history.refetch();
        if (selected !== null) void details.refetch();
      }}>Refresh preparation</Button>
    </div>
    {(history.isFetching || details.isFetching || pending) && <p role="status">Checking career preparation…</p>}
    {error && <p role="alert">{error}</p>}
    {!error && (history.isError || details.isError) && <p role="alert">
      This preparation is unavailable. Refresh or generate a new version for the current evidence.
    </p>}
    {!pending && history.isSuccess && latest === null && <p>No saved preparation for this job analysis.</p>}
    {version && <>
      {version.omitted_entries > 0 && <p role="status">Some entries were removed because their evidence is no longer available.</p>}
      {version.reviewed_at ? <p>Version reviewed</p> : <Button size="sm" variant="outline"
        disabled={version.omitted_entries > 0 || pending} onClick={() => void save(true)}>Mark version reviewed</Button>}
      <PreparationContent version={version} />
    </>}
  </div>;
}

export function PreparationContent({ version }: { version: Saved }) {
  return <div className="grid min-w-0 gap-4 lg:grid-cols-3">
    <section className="space-y-2">
      <h3 className="font-semibold">Interview stories</h3>
      {version.stories.length === 0 && <p>No confirmed story is available.</p>}
      {version.stories.map(story => <article key={story.evidence.evidence_id} className="space-y-1 rounded-md border p-3">
        {story.context && <p><strong>Context:</strong> {story.context}
          {story.context_evidence && <> · <EvidenceLink evidence={story.context_evidence} /></>}</p>}
        {story.constraint && <p><strong>Constraint:</strong> {story.constraint}
          {story.constraint_evidence && <> · <EvidenceLink evidence={story.constraint_evidence} /></>}</p>}
        <p><strong>Action:</strong> Used {story.method} to {story.action}.</p>
        {story.implementation && <p><strong>Implementation:</strong> {story.implementation}</p>}
        {story.ownership_scope && <p><strong>Contribution within team:</strong> {story.ownership_scope}</p>}
        {story.qualifiers.length > 0 && <p><strong>Conditions:</strong> {story.qualifiers.join(' · ')}</p>}
        <p><strong>{story.result_ownership === 'team' || story.result_ownership === 'shared' ? 'Team result' : 'Result'}:</strong>{' '}
          {story.result?.description ?? 'Unknown'}
          {story.result_evidence && <> · <EvidenceLink evidence={story.result_evidence} /></>}</p>
        {!!story.result_qualifiers?.length && <p><strong>Result conditions:</strong> {story.result_qualifiers.join(' · ')}</p>}
        {story.metric && <p>{story.metric.estimated ? 'Estimated' : 'Recorded as exact'} · {story.result?.measurement_method}
          {' · '}{story.result?.measurement_scope}</p>}
        <EvidenceLink evidence={story.evidence} />
        <details>
          <summary className="cursor-pointer font-medium">Link a confirmed fact to this action</summary>
          <p>In Evidence, enter this reference in the fact’s scope field and confirm the edit.</p>
          <code>action:{story.evidence.evidence_id}:{story.evidence.revision}</code>
        </details>
      </article>)}
    </section>
    <section className="space-y-2">
      <h3 className="font-semibold">Hiring-manager brief</h3>
      {version.brief.length === 0 && <p>No requirement findings are available.</p>}
      {version.brief.map(row => <article key={row.requirement.revision} className="space-y-1 rounded-md border p-3">
        <p className="font-medium">{row.requirement_label ?? row.requirement.requirement_id} · {labels[row.state]}</p>
        {row.summary && <p>{row.summary}</p>}
        {row.evidence && <EvidenceLink evidence={row.evidence} />}
      </article>)}
    </section>
    <section className="space-y-2">
      <h3 className="font-semibold">Learning plan</h3>
      {version.learning_plan.length === 0 && <p>No learning steps are suggested.</p>}
      {version.learning_plan.map(step => <article key={step.requirement.revision} className="space-y-1 rounded-md border p-3">
        <p className="font-medium">{step.requirement_label ?? step.requirement.requirement_id} · Suggested</p>
        <p>{step.suggestion}</p>
        {step.evidence && <EvidenceLink evidence={step.evidence} />}
      </article>)}
    </section>
  </div>;
}

function EvidenceLink({ evidence }: { evidence: Citation }) {
  return <Link prefetch={false} className="underline underline-offset-2"
    href={`/dashboard/evidence?evidence=${encodeURIComponent(evidence.evidence_id)}&revision=${evidence.revision}`}>
    Evidence revision {evidence.revision}
  </Link>;
}
