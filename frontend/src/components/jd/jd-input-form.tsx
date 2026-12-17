// frontend/src/components/jd/jd-input-form.tsx
"use client";
import { useState } from 'react';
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
  const [uploaded, setUploaded] = useState<UploadResponse | null>(null);
  const [jdText, setJdText] = useState('');
  const length = jdText.trim().length;
  // No maxLength on the field: the browser would cut a long paste without telling the user.
  const outOfRange = length < LIMITS.jdMin || length > LIMITS.jdMax;

  return (
    <div className="space-y-4">
      {!uploaded ? (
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
        disabled={!uploaded || outOfRange || pending}
        onClick={() => uploaded && onSubmit({ resumeDocumentId: uploaded.resume_document_id, jdText: jdText.trim() })}
      >
        {pending ? 'Analyzing…' : `Analyze (${CREDITS.tailor} credits)`}
      </Button>
    </div>
  );
}
