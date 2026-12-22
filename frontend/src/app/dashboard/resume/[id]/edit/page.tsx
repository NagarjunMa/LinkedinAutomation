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
import { LIMITS, NO_CREDITS, PROFILE_TARGET } from '@/lib/guide-content';
import { profileApi } from '@/app/lib/api/profile';
import { describeCheck, profileTarget, resumeDifferences, type Market, type ProfileTarget } from '@/lib/profile-target';
import { markGuideStep } from '@/lib/guide-progress';
import type {
  ResumeDocumentJSON, EvaluationResponse, Bullet, ChangeItem,
} from '@/app/lib/api';

export default function ResumeEditPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  if (!user?.id) return null;
  // Shown until the Profile target is read, and when the Profile has none: the sign-up answers.
  const answers = user.user_metadata ?? {};
  const role = typeof answers.target_role === 'string' ? answers.target_role.trim() : '';
  return <ResumeEditor key={resumeDocKey(user.id, id)} id={id} userId={user.id}
    initialRole={role.length >= LIMITS.targetRoleMin && role.length <= LIMITS.targetRoleMax ? role : 'Software Engineer'}
    initialCountry={answers.target_country === 'India' ? 'IN' : 'US'}
    profileName={typeof answers.full_name === 'string' ? answers.full_name : undefined} accountEmail={user.email} />;
}

const PROFILE_WAIT_MS = 5_000;

function ResumeEditor({ id, userId, initialRole, initialCountry, profileName, accountEmail }: {
  id: string; userId: string; initialRole: string; initialCountry: Market; profileName?: string; accountEmail?: string;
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
  const [country, setCountry] = useState<Market>(initialCountry);
  // The Profile target. Held in memory only: its job description is never stored with the editor state.
  const [profile, setProfile] = useState<ProfileTarget | null>(null);
  // False until the Profile read has answered or failed: a check or rewrite started earlier would use the wrong target.
  const [profileSettled, setProfileSettled] = useState(false);
  const [useProfileJd, setUseProfileJd] = useState(true);
  // What the last fresh check was sent, so the results can say what they were judged against.
  const [checkedAgainst, setCheckedAgainst] = useState<string>();
  // True once the user set the value on this screen (kept with the editor state). Until then it follows the Profile.
  const [roleEdited, setRoleEdited] = useState(false);
  const [marketEdited, setMarketEdited] = useState(false);
  const profileRole = profile?.role.slice(0, LIMITS.targetRoleMax) ?? '';
  // What the form shows and every request reads. `targetRole` and `country` hold only what was typed or cached.
  const role = roleEdited ? targetRole : profileRole || targetRole;
  const market = marketEdited ? country : profile?.market ?? country;
  const profileJd = targetId ? '' : profile?.jobDescription ?? '';
  const [activeBullet, setActiveBullet] = useState<Bullet | null>(null);
  // The target an open rewrite was started with; a profile that arrives later does not change it.
  const [rewriteFor, setRewriteFor] = useState<{ role: string; market: Market; jdContext?: string }>();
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

  // Restore the editor state once per mount; a retried resume load must not re-apply it.
  useEffect(() => {
    const cached = sessionStorage.getItem(editorKey);
    if (cached) {
      try {
        const editor = JSON.parse(cached);
        setVersionId(editor.versionId);
        setPendingChanges(editor.pendingChanges);
        if (typeof editor.groundedEvaluationId === 'string') setGroundedEvaluationId(editor.groundedEvaluationId);
        if (typeof editor.targetRole === 'string') setTargetRole(editor.targetRole);
        // State saved before the flags existed: a role other than the starting one was typed by the user.
        setRoleEdited(typeof editor.roleEdited === 'boolean' ? editor.roleEdited
          : typeof editor.targetRole === 'string' && editor.targetRole !== initialRole);
        if (editor.country === 'US' || editor.country === 'IN') setCountry(editor.country);
        setMarketEdited(editor.marketEdited === true);
        if (editor.target === null || (typeof editor.target?.target_id === 'string' && typeof editor.target?.role_family === 'string')) {
          setTarget(editor.target);
        }
      } catch {
        sessionStorage.removeItem(editorKey);
      }
    }
  }, [editorKey]);

  // On mount, fetch the doc from the upload response cached in sessionStorage,
  // or refuse to render (the user must go through /dashboard/resume to upload).
  useEffect(() => {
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
  }, [docKey, id, userId, docLoad.attempt]);

  // Read the Profile target once. A failed read leaves the screen as it is without one.
  useEffect(() => {
    let current = true;
    // The request has no timeout of its own: stop waiting so a stuck read cannot keep the check disabled.
    const giveUp = setTimeout(() => setProfileSettled(true), PROFILE_WAIT_MS);
    profileApi.getProfile(userId).then(response => {
      if (current) setProfile(profileTarget(response));
    }).catch(() => {}).finally(() => { if (current) setProfileSettled(true); });
    return () => { current = false; clearTimeout(giveUp); };
  }, [userId]);

  useEffect(() => {
    if (doc) {
      sessionStorage.setItem(docKey, JSON.stringify(doc));
      sessionStorage.setItem(editorKey, JSON.stringify({
        versionId, pendingChanges, target, targetRole: role, groundedEvaluationId,
        country: market, roleEdited, marketEdited,
      }));
    }
  }, [docKey, editorKey, doc, versionId, pendingChanges, target, role, groundedEvaluationId, market, roleEdited, marketEdited]);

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
    if (operationInFlight.current || activeBullet || !profileSettled) return;
    // Everything this check sends is read here, once; later form changes do not reach it.
    const sentRole = role.trim();
    if (!targetId && sentRole.length < LIMITS.targetRoleMin) {
      toast({ title: 'Set a target role first', variant: 'destructive' });
      return;
    }
    operationInFlight.current = true;
    setWorking(true);
    const jobDescription = useProfileJd && profileJd ? profileJd : undefined;
    const sent = describeCheck({
      savedTargetRole: target?.role_family, role: sentRole, market, usedJobDescription: !!jobDescription,
      roleFromProfile: !roleEdited && !!profileRole, marketFromProfile: !marketEdited && !!profile?.market,
    });
    try {
      const currentVersion = await savePendingChanges();
      if (!mounted.current) return;
      const res = await evaluate.mutateAsync({ resumeId: id, ...(targetId ? {} : { targetRole: sentRole, context: { country: market, jobDescription } }),
        review: { userId, ...(targetId ? { targetId } : {}) },
        ...(currentVersion ? { versionId: currentVersion } : {}) });
      if (!mounted.current) return;
      const report = res.grounded_review;
      if (report && (report.target_id !== (targetId ?? null) || report.resume_version_id !== (currentVersion ?? null)
        || (!targetId && report.target_role !== sentRole))) {
        setEvaluation(null);
        setReview(null);
        setCheckedAgainst(undefined);
        toast({ title: 'The saved check did not match this selection', variant: 'destructive' });
        return;
      }
      setEvaluation(res);
      setReview(report);
      setCheckedAgainst(sent);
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
      // Saved findings do not record what they were judged against, so nothing is claimed for them.
      setCheckedAgainst(undefined);
      const saved = detail.grounded_review;
      if (detail.resume.id !== id || !saved || saved.resume_version_id !== (versionId ?? null)
        || (groundedEvaluationId && detail.grounded_evaluation_id !== groundedEvaluationId)
        || (target !== undefined && saved.target_id !== (targetId ?? null))
        || (target === null && saved.target_role !== role.trim())) {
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
        setCheckedAgainst(undefined);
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
    if (operationInFlight.current || activeBullet || !profileSettled) return;
    operationInFlight.current = true;
    setWorking(true);
    try {
      await savePendingChanges();
      const b = findBullet(bulletId);
      if (b) {
        setRewriteFor({ role: target?.role_family ?? role, market, jdContext: useProfileJd && profileJd ? profileJd : undefined });
        setActiveBullet(b);
      }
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

  const { differences, missing } = resumeDifferences(doc.contact, { name: profileName, email: accountEmail });
  const checkedLine = checkedAgainst && <p className="break-words">{checkedAgainst}</p>;

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <Card>
        <CardContent className="pt-6 flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-40">
            {!targetId && <>
              <Label htmlFor="role">Target role</Label>
              <Input id="role" value={role} disabled={working || !!activeBullet}
                maxLength={LIMITS.targetRoleMax} aria-describedby="role-help role-count"
                onChange={(e) => {
                  setRoleEdited(true);
                  setTargetRole(e.target.value);
                  setTarget(null);
                  setReview(null);
                  setEvaluation(null);
                  setCheckedAgainst(undefined);
                  setGroundedEvaluationId(undefined);
                }} />
              <FieldHelp id="role-help">The check judges your resume against this role.</FieldHelp>
              <CharCount id="role-count" value={role.trim().length} min={LIMITS.targetRoleMin} max={LIMITS.targetRoleMax} />
            </>}
            {target && <p className="text-sm font-medium">{target.role_family}</p>}
            <ResumeReviewTargetPicker userId={userId} selected={targetId ?? ''} disabled={working || !!activeBullet}
              onSelect={selection => {
                setTarget(selection ?? null);
                setReview(null);
                setEvaluation(null);
                setCheckedAgainst(undefined);
                setGroundedEvaluationId(undefined);
              }} />
          </div>
          <div className="max-w-xs">
            <Label htmlFor="country">Target market</Label>
            <select
              id="country"
              className="border rounded px-2 py-1 block"
              value={market}
              disabled={working || !!activeBullet}
              aria-describedby="country-help"
              onChange={(e) => { setMarketEdited(true); setCountry(e.target.value as Market); }}
            >
              <option value="US">United States</option>
              <option value="IN">India</option>
            </select>
            <FieldHelp id="country-help">{PROFILE_TARGET.market}</FieldHelp>
          </div>
          {profileJd && (
            <div className="basis-full flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={useProfileJd} disabled={working || !!activeBullet}
                  onChange={(e) => setUseProfileJd(e.target.checked)} />
                {PROFILE_TARGET.jobDescriptionLabel(profileJd.length)}
              </label>
              <Link className="underline" prefetch={false} href="/dashboard/profile">Change in Profile</Link>
            </div>
          )}
          <Button onClick={runEvaluate} disabled={working || !!activeBullet || !profileSettled}>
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

      {differences.length + missing.length > 0 && (
        <div role="note" aria-labelledby="contact-check-heading" className="rounded border p-4 text-sm space-y-2">
          <h2 id="contact-check-heading" className="font-semibold">Check your name and contact details</h2>
          <ul className="list-disc ml-5">
            {[...differences, ...missing].map((line) => <li key={line}>{line}</li>)}
          </ul>
          {differences.length > 0 && <p>{PROFILE_TARGET.resumeIsSent}</p>}
        </div>
      )}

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
              {checkedLine || (review.target_role && <p className="break-words">Checked against {review.target_role}</p>)}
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
              {checkedLine}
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
        targetRole={rewriteFor?.role ?? ''}
        country={rewriteFor?.market ?? market}
        jdContext={rewriteFor?.jdContext}
        versionId={versionId}
        findings={activeFindings}
        onAccept={onAcceptRewrite}
      />
    </div>
  );
}
