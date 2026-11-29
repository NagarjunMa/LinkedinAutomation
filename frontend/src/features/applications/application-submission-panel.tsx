import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { makeAPIRequest } from '@/app/lib/api/config';
import { submittedResume } from '@/app/lib/api/resume-response-parser';
import { ResumeRenderer } from '@/components/resume/resume-renderer';
import { Button } from '@/components/ui/button';
import { PreparationContent } from '@/features/career-preparation/career-preparation';
import type { components } from '@/generated/api/types';

type Submission = components['schemas']['ApplicationSubmission'];
type LinkSubmission = components['schemas']['LinkApplicationSubmission'];
type Choice = components['schemas']['TailoredResumeListItem'];

export function ApplicationSubmissionPanel({ owner, applicationId }: { owner: string; applicationId: number }) {
  const [editing, setEditing] = useState(false);
  const [versionId, setVersionId] = useState('');
  const [preparation, setPreparation] = useState('');
  const client = useQueryClient();
  const key = ['application-submission', owner, applicationId] as const;
  const url = `/api/v1/jobs/applications/${applicationId}/submission`;
  const submission = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => makeAPIRequest<Submission | null>(url, { expectedUserId: owner, signal }),
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
  });
  const choices = useQuery({
    queryKey: ['application-submission-resumes', owner],
    queryFn: () => makeAPIRequest<Choice[]>('/api/v1/tailored-resumes', { expectedUserId: owner }),
    select: versions => versions.filter(version => version.is_grounded),
    enabled: editing,
    gcTime: 0,
  });
  const save = useMutation({
    mutationFn: (input: LinkSubmission) => makeAPIRequest<Submission>(url, {
      method: 'PUT', body: JSON.stringify(input), expectedUserId: owner,
    }),
    gcTime: 0,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
      setEditing(false);
    },
  });
  const record = submission.isFetching || submission.isError ? null : submission.data;

  return <section className="space-y-3 border-t pt-4 [overflow-wrap:anywhere]">
    <h3 className="font-semibold">Submitted materials</h3>
    {submission.isFetching ? <p role="status">Checking submitted materials…</p>
      : submission.isError ? <div>
        <p role="alert">Submitted materials could not be loaded.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void submission.refetch()}>Try again</Button>
      </div> : record ? <SubmissionDetails record={record} /> : editing ? (
        <form className="space-y-3" onSubmit={event => {
          event.preventDefault();
          if (versionId) save.mutate({
            resume_version_id: versionId, preparation_version: preparation ? Number(preparation) : null,
          });
        }}>
          {choices.isPending ? <p role="status">Loading résumé versions…</p> : choices.isError ? (
            <p role="alert">Saved résumé versions could not be loaded.</p>
          ) : choices.data.length ? <>
            <label className="block text-sm font-medium">
              Submitted résumé version
              <select required value={versionId} disabled={save.isPending}
                onChange={event => { setVersionId(event.target.value); save.reset(); }}
                className="mt-1 block w-full rounded-md border bg-background p-2">
                <option value="">Choose a saved grounded résumé</option>
                {choices.data.map(version => (
                  <option key={version.version_id} value={version.version_id}>
                    {[version.target_role_title, version.company_name, version.source_filename,
                      version.created_at && new Date(version.created_at).toLocaleString()].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Saved interview preparation version (optional)
              <input type="number" min={1} max={2147483647} step={1} value={preparation} disabled={save.isPending}
                onChange={event => setPreparation(event.target.value)} className="mt-1 block rounded-md border bg-background p-2" />
            </label>
          </> : <p>Save a grounded résumé in Tailor to link it here.</p>}
          {save.isError && <p role="alert">Could not link this submission. Check that the saved résumé and preparation are still available.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!versionId || save.isPending}>{save.isPending ? 'Saving…' : 'Save submitted materials'}</Button>
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>Link submitted materials</Button>}
  </section>;
}

function SubmissionDetails({ record }: { record: Submission }) {
  const resume = submittedResume.safeParse(record.resume);
  return <div className="space-y-3 text-sm">
    <p>{record.job_title} at {record.company}</p>
    <p>Career Target · {[record.target_role ?? record.target_id, record.target_seniority].filter(Boolean).join(' · ')}</p>
    <p>Job description version {record.job_description.source_version} · Saved {new Date(record.recorded_at).toLocaleDateString()}</p>
    {record.availability === 'unavailable' ? (
      <p role="status">Some source materials are now unavailable. The submission reference is preserved.</p>
    ) : <>
      {resume.success && <details>
        <summary className="cursor-pointer font-medium">Submitted résumé</summary>
        <ResumeRenderer doc={resume.data} onBulletClick={() => undefined} />
      </details>}
      {record.job_description_text && <details>
        <summary className="cursor-pointer font-medium">Submitted job description</summary>
        <p className="whitespace-pre-wrap">{record.job_description_text}</p>
      </details>}
      <ul className="flex flex-wrap gap-3">
        {(record.evidence_revisions ?? []).map((ref, index) => (
          <li key={`${ref.evidence_id}:${ref.revision}`}>
            <Link className="underline underline-offset-2" prefetch={false}
              href={`/dashboard/evidence?evidence=${encodeURIComponent(ref.evidence_id)}&revision=${ref.revision}`}>
              Evidence {index + 1} · revision {ref.revision}
            </Link>
          </li>
        ))}
      </ul>
      {record.preparation ? <details>
        <summary className="cursor-pointer font-medium">Interview preparation · version {record.preparation.version}</summary>
        {record.preparation.omitted_entries > 0 && <p>Entries with unavailable evidence were removed.</p>}
        <PreparationContent version={record.preparation} />
      </details> : record.preparation_version != null && <p>The linked interview preparation is unavailable.</p>}
    </>}
  </div>;
}
