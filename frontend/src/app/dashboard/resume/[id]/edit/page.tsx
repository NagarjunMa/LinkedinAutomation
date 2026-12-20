// frontend/src/app/dashboard/resume/[id]/edit/page.tsx
"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { ResumeRenderer } from '@/components/resume/resume-renderer';
import { RewriteModal } from '@/components/resume/rewrite-modal';
import { AtsTab } from '@/components/resume/ats-tab';
import { GroundedFindings, ResumeReviewTargetPicker } from '@/components/resume/grounded-findings';
import { resumeV2Api } from '@/app/lib/api/resume-v2';
import { useEvaluateResume, useCreateVersion } from '@/hooks/use-resume';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { resumeDocKey, resumeEditorKey } from '@/lib/resume-cache';
import { CharCount, FieldHelp } from '@/components/guide/field-help';
import { CheckAreas } from '@/components/guide/check-areas';
import { LIMITS, NO_CREDITS } from '@/lib/guide-content';
import { markGuideStep } from '@/lib/guide-progress';
import type {
  ResumeDocumentJSON, EvaluationResponse, Bullet, ChangeItem,
} from '@/app/lib/api';

export default function ResumeEditPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  if (!user?.id) return null;
  // Start from the sign-up answers; the person can still change both.
  const answers = user.user_metadata ?? {};
  const role = typeof answers.target_role === 'string' ? answers.target_role.trim() : '';
  return <ResumeEditor key={resumeDocKey(user.id, id)} id={id} userId={user.id}
    initialRole={role.length >= LIMITS.targetRoleMin && role.length <= LIMITS.targetRoleMax ? role : 'Software Engineer'}
    initialCountry={answers.target_country === 'India' ? 'IN' : 'US'} />;
}

function ResumeEditor({ id, userId, initialRole, initialCountry }: {
  id: string; userId: string; initialRole: string; initialCountry: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [doc, setDoc] = useState<ResumeDocumentJSON | null>(null);
  // 'checking' until the browser copy and the server have both been tried.
  const [docLoad, setDocLoad] = useState<{ state: 'checking' | 'missing' | 'failed'; attempt: number }>({ state: 'checking', attempt: 0 });
  const [evaluation, setEvaluation] = useState<EvaluationResponse | null>(null);
  const [review, setReview] = useState<EvaluationResponse['grounded_review']>();
  const [groundedEvaluationId, setGroundedEvaluationId] = useState<string>();
  const [targetRole, setTargetRole] = useState(initialRole);
  const [target, setTarget] = useState<{ target_id: string; role_family: string } | null>();
  const targetId = target?.target_id;
  const [country, setCountry] = useState(initialCountry);
  const [activeBullet, setActiveBullet] = useState<Bullet | null>(null);
  const [pendingChanges, setPendingChanges] = useState<ChangeItem[]>([]);
  const [versionId, setVersionId] = useState<string>();
  const [working, setWorking] = useState(false);
  const operationInFlight = useRef(false);
  const mounted = useRef(false);
  const activeFindings = useMemo(() => evaluation?.bullet_flags.filter(
    (flag) => flag.bullet_id === activeBullet?.id,
  ) ?? [], [evaluation, activeBullet?.id]);

  const evaluate = useEvaluateResume();
  const createVersion = useCreateVersion();
  const docKey = resumeDocKey(userId, id);
  const editorKey = resumeEditorKey(userId, id);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // On mount, fetch the doc from the upload response cached in sessionStorage,
  // or refuse to render (the user must go through /dashboard/resume to upload).
  useEffect(() => {
    const cached = sessionStorage.getItem(editorKey);
    if (cached) {
      try {
        const editor = JSON.parse(cached);
        setVersionId(editor.versionId);
        setPendingChanges(editor.pendingChanges);
        if (typeof editor.groundedEvaluationId === 'string') setGroundedEvaluationId(editor.groundedEvaluationId);
        if (typeof editor.targetRole === 'string') setTargetRole(editor.targetRole);
        if (editor.target === null || (typeof editor.target?.target_id === 'string' && typeof editor.target?.role_family === 'string')) {
          setTarget(editor.target);
        }
      } catch {
        sessionStorage.removeItem(editorKey);
      }
    }
    const raw = sessionStorage.getItem(docKey);
    if (raw) { setDoc(JSON.parse(raw)); return; }
    // No browser copy (new device, or sign-out cleared it): load the saved resume from the server.
    let current = true;
    resumeV2Api.document(id, userId)
      .then(({ version_id, ...saved }) => {
        if (!current) return;
        if (saved.resume_document_id !== id) { setDocLoad(load => ({ ...load, state: 'missing' })); return; }
        setVersionId(version_id ?? undefined);
        setDoc(saved);
      })
      // Only "not found" means there is nothing to reopen; anything else may work on a retry.
      .catch(error => { if (current) setDocLoad(load => ({ ...load, state: error?.status === 404 ? 'missing' : 'failed' })); });
    return () => { current = false; };
  }, [docKey, editorKey, id, userId, docLoad.attempt]);

  useEffect(() => {
    if (doc) {
      sessionStorage.setItem(docKey, JSON.stringify(doc));
      sessionStorage.setItem(editorKey, JSON.stringify({ versionId, pendingChanges, target, targetRole, groundedEvaluationId }));
    }
  }, [docKey, editorKey, doc, versionId, pendingChanges, target, targetRole, groundedEvaluationId]);

  const savePendingChanges = async () => {
    if (pendingChanges.length === 0) return versionId;
    const result = await createVersion.mutateAsync({
      resumeId: id,
      body: {
        ...(versionId ? { parent_version_id: versionId } : {}),
        change_set: pendingChanges,
        // These edits are the person's own typing in the editor, so the server records them as user-authored.
        source: 'editor',
      },
    });
    setVersionId(result.version_id);
    setPendingChanges([]);
    setGroundedEvaluationId(undefined);
    return result.version_id;
  };

  const runEvaluate = async () => {
    if (operationInFlight.current || activeBullet) return;
    if (!targetId && targetRole.trim().length < LIMITS.targetRoleMin) {
      toast({ title: 'Set a target role first', variant: 'destructive' });
      return;
    }
    operationInFlight.current = true;
    setWorking(true);
    try {
      const currentVersion = await savePendingChanges();
      if (!mounted.current) return;
      const res = await evaluate.mutateAsync({ resumeId: id, ...(targetId ? {} : { targetRole: targetRole.trim() }),
        review: { userId, ...(targetId ? { targetId } : {}) },
        ...(currentVersion ? { versionId: currentVersion } : {}) });
      if (!mounted.current) return;
      const report = res.grounded_review;
      if (report && (report.target_id !== (targetId ?? null) || report.resume_version_id !== (currentVersion ?? null)
        || (!targetId && report.target_role !== targetRole.trim()))) {
        setEvaluation(null);
        setReview(null);
        toast({ title: 'The saved check did not match this selection', variant: 'destructive' });
        return;
      }
      setEvaluation(res);
      setReview(report);
      setGroundedEvaluationId(report ? res.evaluation_id : undefined);
      markGuideStep(userId, 'check');
    } catch (e: any) {
      if (e?.status === 402) {
        toast({ ...NO_CREDITS, variant: 'destructive' });
      } else {
        toast({ title: 'Check failed', description: e?.message, variant: 'destructive' });
      }
    } finally {
      operationInFlight.current = false;
      setWorking(false);
    }
  };

  const loadSavedFindings = async () => {
    if (operationInFlight.current) return;
    operationInFlight.current = true;
    setWorking(true);
    try {
      const detail = await resumeV2Api.get(id, userId, groundedEvaluationId);
      if (!mounted.current) return;
      const saved = detail.grounded_review;
      if (detail.resume.id !== id || !saved || saved.resume_version_id !== (versionId ?? null)
        || (groundedEvaluationId && detail.grounded_evaluation_id !== groundedEvaluationId)
        || (target !== undefined && saved.target_id !== (targetId ?? null))
        || (target === null && saved.target_role !== targetRole.trim())) {
        setReview(null);
        setEvaluation(null);
        toast({ title: 'No saved check for this resume version and role' });
        return;
      }
      setReview(saved);
      setGroundedEvaluationId(detail.grounded_evaluation_id ?? undefined);
      setEvaluation(null);
    } catch {
      if (mounted.current) {
        setReview(null);
        setEvaluation(null);
        toast({ title: 'The last check could not be loaded', variant: 'destructive' });
      }
    } finally {
      operationInFlight.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  const findBullet = (bulletId: string): Bullet | null => {
    if (!doc) return null;
    for (const exp of doc.experience) for (const b of exp.bullets) if (b.id === bulletId) return b;
    for (const p of doc.projects) for (const b of p.bullets) if (b.id === bulletId) return b;
    return null;
  };

  const onBulletClick = async (bulletId: string) => {
    if (operationInFlight.current || activeBullet) return;
    operationInFlight.current = true;
    setWorking(true);
    try {
      await savePendingChanges();
      const b = findBullet(bulletId);
      if (b) setActiveBullet(b);
    } catch (error: any) {
      toast({ title: 'Save failed', description: error?.message, variant: 'destructive' });
    } finally {
      operationInFlight.current = false;
      setWorking(false);
    }
  };

  const onAcceptRewrite = (bulletId: string, newText: string) => {
    setPendingChanges((prev) => [
      ...prev.filter((c) => !(c.type === 'bullet_update' && c.bullet_id === bulletId)),
      { type: 'bullet_update', bullet_id: bulletId, new_text: newText },
    ]);
    // Optimistically update the rendered doc.
    setDoc((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev) as ResumeDocumentJSON;
      for (const exp of next.experience)
        for (const b of exp.bullets) if (b.id === bulletId) b.text = newText;
      for (const p of next.projects)
        for (const b of p.bullets) if (b.id === bulletId) b.text = newText;
      return next;
    });
  };

  const onSaveVersion = async () => {
    if (operationInFlight.current || activeBullet || pendingChanges.length === 0) return;
    operationInFlight.current = true;
    setWorking(true);
    try {
      await savePendingChanges();
      toast({ title: 'Version saved' });
    } catch (e: any) {
      toast({ title: 'Save failed', description: e?.message, variant: 'destructive' });
    } finally {
      operationInFlight.current = false;
      setWorking(false);
    }
  };

  if (!doc && docLoad.state === 'checking') return <p role="status" className="max-w-3xl mx-auto p-6 text-sm opacity-70">Loading resume…</p>;
  if (!doc && docLoad.state === 'failed') {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <p role="alert" className="text-sm mb-3">Your resume could not be loaded. It is still saved.</p>
        <Button onClick={() => setDocLoad(load => ({ state: 'checking', attempt: load.attempt + 1 }))}>Try again</Button>
      </div>
    );
  }
  if (!doc) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <p className="text-sm opacity-70 mb-3">No resume loaded.</p>
        <Button onClick={() => router.push('/dashboard/resume')}>Upload one</Button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <Card>
        <CardContent className="pt-6 flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-40">
            {!targetId && <>
              <Label htmlFor="role">Target role</Label>
              <Input id="role" value={targetRole} disabled={working || !!activeBullet}
                maxLength={LIMITS.targetRoleMax} aria-describedby="role-help role-count"
                onChange={(e) => {
                  setTargetRole(e.target.value);
                  setTarget(null);
                  setReview(null);
                  setEvaluation(null);
                  setGroundedEvaluationId(undefined);
                }} />
              <FieldHelp id="role-help">The check judges your resume against this role.</FieldHelp>
              <CharCount id="role-count" value={targetRole.trim().length} min={LIMITS.targetRoleMin} max={LIMITS.targetRoleMax} />
            </>}
            {target && <p className="text-sm font-medium">{target.role_family}</p>}
            <ResumeReviewTargetPicker userId={userId} selected={targetId ?? ''} disabled={working || !!activeBullet}
              onSelect={selection => {
                setTarget(selection ?? null);
                setReview(null);
                setEvaluation(null);
                setGroundedEvaluationId(undefined);
              }} />
          </div>
          <div>
            <Label htmlFor="country">Resume style</Label>
            <select
              id="country"
              className="border rounded px-2 py-1 block"
              value={country}
              disabled={working || !!activeBullet}
              aria-describedby="country-help"
              onChange={(e) => setCountry(e.target.value)}
            >
              <option value="US">United States</option>
              <option value="IN">India</option>
            </select>
            <FieldHelp id="country-help">Bullet rewrites follow this country’s resume conventions.</FieldHelp>
          </div>
          <Button onClick={runEvaluate} disabled={working || !!activeBullet}>
            {evaluate.isPending ? 'Checking…' : evaluation || review ? 'Check again (1 credit)' : 'Check resume (1 credit)'}
          </Button>
          <Button variant="outline" onClick={loadSavedFindings} disabled={working || !!activeBullet || pendingChanges.length > 0}>
            {review ? 'Refresh last check' : 'Show last check'}
          </Button>
          {/* Nothing to save until a rewrite is accepted, so the button stays out of the way. */}
          {pendingChanges.length > 0 && <Button variant="outline" onClick={onSaveVersion} disabled={working || !!activeBullet}>
            Save edits ({pendingChanges.length})
          </Button>}
        </CardContent>
      </Card>

      <CheckAreas />

      <Tabs defaultValue="resume">
        <TabsList>
          <TabsTrigger value="resume">Resume</TabsTrigger>
          <TabsTrigger value="ats" disabled={!evaluation && !review}>Document checks</TabsTrigger>
        </TabsList>
        <TabsContent value="resume">
          {review ? (
            <section aria-label="Check findings" className="text-sm mb-6 space-y-3">
              <h2 className="font-semibold">Check findings</h2>
              {review.target_role && <p className="break-words">Checked against {review.target_role}</p>}
              <p>These findings describe the version that was checked. Check again after editing.</p>
              <GroundedFindings review={review} />
              {groundedEvaluationId && review.target_id && review.resume_version_id === (versionId ?? null)
                && pendingChanges.length === 0 && <Link className="underline" prefetch={false}
                  href={`/dashboard/resume/tailor?${new URLSearchParams({
                    resumeDocument: id, careerTarget: review.target_id,
                    ...(versionId ? { resumeVersion: versionId } : {}),
                    groundedReview: groundedEvaluationId,
                  })}`}>Tailor with this review</Link>}
            </section>
          ) : evaluation && (
            <section aria-label="Content findings" className="text-sm mb-6 space-y-3">
              <h2 className="font-semibold">Content findings</h2>
              <p>Model-assisted feedback, not a hiring assessment. Verify suggestions against your actual experience; document checks are separate.</p>
              <p>Findings describe the last check. Check again after editing. Document checks describe the uploaded file.</p>
              {evaluation.summary_critique && (
                <p>{evaluation.summary_critique}</p>
              )}
              {evaluation.score_explanation.length > 0 && (
                <ul className="space-y-3">
                  {evaluation.score_explanation.map((finding, index) => (
                    <li key={`${finding.category}-${index}`}>
                      <h3 className="font-semibold capitalize">{finding.category.replaceAll('_', ' ')}</h3>
                      <p>{finding.reason}</p>
                      <p>{finding.before_applying_action}</p>
                    </li>
                  ))}
                </ul>
              )}
              {evaluation.top_actions_before_applying.length > 0 && (
                <div>
                  <h3 className="font-semibold">Suggested next steps</h3>
                  <ul className="list-disc ml-5">
                    {evaluation.top_actions_before_applying.map((action, index) => <li key={index}>{action}</li>)}
                  </ul>
                </div>
              )}
              {!evaluation.summary_critique && evaluation.score_explanation.length === 0 && evaluation.top_actions_before_applying.length === 0 && (
                <p>No content findings returned. This is not a hiring assessment.</p>
              )}
            </section>
          )}
          <p className="mb-2 text-sm opacity-80">
            Select any bullet to rewrite it. Rewrites are free. After a check, a coloured dot marks a bullet with an issue and the reason is shown under it.
          </p>
          <ResumeRenderer
            doc={doc}
            flags={evaluation?.bullet_flags ?? []}
            onBulletClick={onBulletClick}
          />
        </TabsContent>
        <TabsContent value="ats">
          {review ? (
            <section aria-label="Document findings" className="space-y-3">
              <h2 className="font-semibold">Document findings</h2>
              <p>These checks describe the uploaded file and its extracted text.</p>
              <GroundedFindings review={review} document />
              {evaluation?.ats_raw_text && <details>
                <summary>Extracted text</summary>
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-xs">{evaluation.ats_raw_text}</pre>
              </details>}
            </section>
          ) : evaluation && <AtsTab evaluation={evaluation} />}
        </TabsContent>
      </Tabs>

      <RewriteModal
        open={!!activeBullet}
        onOpenChange={(o) => { if (!o) setActiveBullet(null); }}
        resumeId={id}
        bullet={activeBullet}
        targetRole={target?.role_family ?? targetRole}
        country={country}
        versionId={versionId}
        findings={activeFindings}
        onAccept={onAcceptRewrite}
      />
    </div>
  );
}
