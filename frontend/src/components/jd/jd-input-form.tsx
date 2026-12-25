// frontend/src/components/jd/jd-input-form.tsx
"use client";
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { resumeV2Api } from '@/app/lib/api/resume-v2';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ResumeUploadDropzone } from '@/components/resume/resume-upload-dropzone';
import type { UploadResponse } from '@/app/lib/api';
import { CharCount, FieldHelp } from '@/components/guide/field-help';
import { CREDITS, LIMITS } from '@/lib/guide-content';

export interface JdInputFormProps {
  onSubmit: (args: { resumeDocumentId: string; jdText: string }) => void;
  pending: boolean;
}

export function JdInputForm({ onSubmit, pending }: JdInputFormProps) {
  const { user, loading: signingIn } = useAuth();
  const [uploaded, setUploaded] = useState<UploadResponse | null>(null);
  // undefined: no choice made yet, so the first saved resume is used. '': upload a different file.
  const [choice, setChoice] = useState<string>();
  const [jdText, setJdText] = useState('');
  const length = jdText.trim().length;
  // No maxLength on the field: the browser would cut a long paste without telling the user.
  const outOfRange = length < LIMITS.jdMin || length > LIMITS.jdMax;
  // Same key as the Resume page, so the list is fetched once for both.
  const saved = useQuery({
    queryKey: ['resumes', user?.id], enabled: !!user?.id, queryFn: () => resumeV2Api.list(user?.id),
  });
  const resumes = saved.data?.resumes ?? [];
  const savedId = choice ?? resumes[0]?.id ?? '';
  const resumeDocumentId = savedId || uploaded?.resume_document_id;

  return (
    <div className="space-y-4">
      {resumes.length > 0 && (
        <div>
          <Label htmlFor="tailor-resume">Resume</Label>
          <select id="tailor-resume" value={savedId} disabled={pending} aria-describedby="tailor-resume-help"
            onChange={(e) => setChoice(e.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.original_filename ?? r.filename ?? 'Resume'}{r.uploaded_at && ` — ${new Date(r.uploaded_at).toLocaleDateString()}`}
              </option>
            ))}
            <option value="">Upload a different file</option>
          </select>
          <FieldHelp id="tailor-resume-help">Resumes you uploaded before. No need to upload again.</FieldHelp>
        </div>
      )}
      {/* Only the first load hides the upload box. A later refetch (an upload triggers one) must not unmount it mid-upload.
          The sign-in check counts as that first load: showing the box before it ends would drop a file chosen in between. */}
      {signingIn || (saved.isPending && !saved.isFetched && user?.id) ? (
        <p role="status" className="text-sm opacity-70">Loading your resumes…</p>
      ) : savedId ? null : !uploaded ? (
        <ResumeUploadDropzone onUploaded={setUploaded} />
      ) : (
        <div className="text-sm">
          Using resume for <strong>{uploaded.contact.name || 'uploaded resume'}</strong>{' '}
          <button
            onClick={() => setUploaded(null)}
            className="underline text-xs opacity-70 ml-2"
          >
            change
          </button>
        </div>
      )}

      <div>
        <Label htmlFor="jd">Job description</Label>
        <Textarea
          id="jd"
          rows={10}
          aria-describedby="jd-help jd-count"
          placeholder="Paste the full job description here…"
          value={jdText}
          onChange={(e) => setJdText(e.target.value)}
        />
        <FieldHelp id="jd-help">{`Paste the full posting. Each requirement is matched to your resume. Minimum ${LIMITS.jdMin} characters.`}</FieldHelp>
        <CharCount id="jd-count" value={length} min={LIMITS.jdMin} max={LIMITS.jdMax} />
      </div>

      <Button
        disabled={!resumeDocumentId || outOfRange || pending}
        onClick={() => resumeDocumentId && onSubmit({ resumeDocumentId, jdText: jdText.trim() })}
      >
        {pending ? 'Analyzing…' : `Analyze (${CREDITS.tailor} credits)`}
      </Button>
    </div>
  );
}
