'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldHelp } from '@/components/guide/field-help';
import { linkedInApi, type ReviewOwner, type Target } from '@/features/linkedin-review/api';
import { LIMITS, TARGET_FIELDS } from '@/lib/guide-content';

/** The one form that creates a career target. Target Views and LinkedIn Review both show it. */
export function TargetForm({ session, disabled, onCreated }: {
  session: ReviewOwner; disabled?: boolean; onCreated: (target: Target) => void;
}) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const off = disabled || saving;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const role_family = String(fields.get('role')).trim();
    const seniority = String(fields.get('seniority')).trim();
    const desired_work = String(fields.get('priorities')).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!role_family || !seniority || desired_work.length > LIMITS.targetPrioritiesMax
      || desired_work.some(line => line.length > LIMITS.evidenceLabelMax)) {
      setError(`Enter a role and seniority, with up to ${LIMITS.targetPrioritiesMax} priorities of ${LIMITS.evidenceLabelMax} characters each.`);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const deadline = setTimeout(() => controller.abort(), 60_000);
    setSaving(true);
    setError('');
    try {
      const target = await linkedInApi(session, controller.signal).createTarget({ role_family, seniority, desired_work });
      if (controller.signal.aborted) return;
      form.reset();
      onCreated(target);
    } catch {
      if (!controller.signal.aborted || request.current === controller) {
        setError('The target could not be verified. Check the target list before trying again.');
      }
    } finally {
      clearTimeout(deadline);
      if (request.current === controller) {
        request.current = null;
        setSaving(false);
      }
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium">Target role
            <Input className="mt-1" name="role" required maxLength={LIMITS.evidenceLabelMax} aria-describedby={`${id}-role`} disabled={off} />
          </label>
          <FieldHelp id={`${id}-role`}>{TARGET_FIELDS.role}</FieldHelp>
        </div>
        <div>
          <label className="block text-sm font-medium">Seniority
            <Input className="mt-1" name="seniority" required maxLength={LIMITS.evidenceLabelMax} aria-describedby={`${id}-seniority`} disabled={off} />
          </label>
          <FieldHelp id={`${id}-seniority`}>{TARGET_FIELDS.seniority}</FieldHelp>
        </div>
      </div>
      <label className="block text-sm font-medium">Target priorities
        <Textarea className="mt-1" name="priorities" placeholder="Optional, one per line" maxLength={4020} aria-describedby={`${id}-priorities`} disabled={off} />
      </label>
      <FieldHelp id={`${id}-priorities`}>{TARGET_FIELDS.priorities}</FieldHelp>
      <Button type="submit" variant="outline" size="sm" disabled={off}>{saving ? 'Creating target…' : 'Create target'}</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
