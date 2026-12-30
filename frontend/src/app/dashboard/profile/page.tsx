'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  MapPin,
  Mail,
  Briefcase,
  DollarSign,
  Edit3,
  Settings,
  ChevronRight,
  Terminal,
  ExternalLink,
  FileText,
  CheckCircle2,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { INITIAL_PROFILE_DATA } from './constants';
import { JobPreferences, ProfileData, WORK_FAMILIES, WorkFamily } from './types';
import { useAuth } from '@/contexts/auth-context';
import { profileApi } from '@/app/lib/api/profile';
import { resumeApi } from '@/app/lib/api/resume';
import { resumeV2Api } from '@/app/lib/api/resume-v2';
import type { components } from '@/generated/api/types';
import { TailoredResumeLibrary } from '@/components/tailored-resumes/library';
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CharCount, FieldHelp } from '@/components/guide/field-help';
import { LIMITS, PROFILE_TARGET, TARGET_FIELDS } from '@/lib/guide-content';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Typed for Framer Motion ease prop
const LeicaBezier: [number, number, number, number] = [0.22, 1, 0.36, 1];

function profilePreferences(profile: components['schemas']['JobPreferencesResponse']): JobPreferences {
  return {
    roles: profile.desired_roles ?? [],
    locations: profile.preferred_locations ?? [],
    salaryRange: profile.salary_range_min != null && profile.salary_range_max != null
      ? `$${profile.salary_range_min / 1000}k - $${profile.salary_range_max / 1000}k`
      : 'Not set',
    market: profile.target_market === 'US' || profile.target_market === 'IN' ? profile.target_market : '',
    family: WORK_FAMILIES.some(([value]) => value === profile.work_family) ? (profile.work_family as WorkFamily) : '',
    jobDescription: profile.target_job_description ?? '',
    seniority: profile.target_seniority ?? '',
    priorities: (profile.target_priorities ?? []).join('\n'),
  };
}

const lines = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

export default function ProfilePage() {
  const { user } = useAuth();
  return user ? <AccountProfile key={user.id} userId={user.id} /> : null;
}

function AccountProfile({ userId }: { userId: string }) {
  const { isCurrentUser } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<ProfileData>(INITIAL_PROFILE_DATA);
  const [loading, setLoading] = useState(true);
  const latestLoad = useRef(0);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [preferenceMessage, setPreferenceMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [isEditingPrefs, setIsEditingPrefs] = useState(false);
  const [editedPrefs, setEditedPrefs] = useState<JobPreferences>(INITIAL_PROFILE_DATA.preferences);
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; resumeId: string | null; fileName: string }>({
    open: false,
    resumeId: null,
    fileName: ''
  });

  const fetchData = useCallback(async (loadPreferences = true) => {
    const load = ++latestLoad.current;
    if (loadPreferences) setLoading(true);
    const resumes = resumeV2Api.list().then(resumeData => {
      if (load !== latestLoad.current) return;
      setData(prev => ({
        ...prev,
        resumes: resumeData.resumes.map((r) => ({
          id: r.id,
          fileName: r.filename,
          uploadDate: r.uploaded_at ? new Date(r.uploaded_at).toLocaleDateString() : 'Date unavailable',
          isActive: r.is_primary,
        })),
      }));
    }).catch(error => {
      if (load !== latestLoad.current) return;
      console.error('Error fetching uploaded résumés:', error);
      toast({ title: 'Error', description: 'Failed to load uploaded résumés', variant: 'destructive' });
    });

    try {
      const userProfile = await profileApi.getProfile(userId);
      if (load !== latestLoad.current) return;
      const preferences = loadPreferences ? profilePreferences(userProfile) : undefined;
      setData(prev => ({
        ...prev,
        user: {
          name: userProfile.full_name || 'User',
          email: userProfile.email || '',
          location: userProfile.location || 'Remote',
          title: userProfile.career_level || 'Professional'
        },
        stats: {
          applications: userProfile.total_resume_evaluations || userProfile.total_applications || 0,
          experiences: userProfile.work_experiences?.length || userProfile.job_titles?.length || 0
        },
        preferences: preferences ?? prev.preferences,
      }));
      if (preferences) {
        setEditedPrefs(preferences);
        setProfileLoaded(true);
      }

    } catch (error) {
      if (load !== latestLoad.current) return;
      console.error('Error fetching profile data:', error);
      toast({
        title: "Error",
        description: "Failed to load profile data",
        variant: "destructive"
      });
    } finally {
      if (loadPreferences && load === latestLoad.current) setLoading(false);
    }
    await resumes;
  }, [userId, toast]);

  useEffect(() => {
    void fetchData();
    return () => { latestLoad.current++; };
  }, [fetchData]);

  const handleSavePrefs = async () => {
    if (!profileLoaded || savingPrefs || !isCurrentUser(userId)) return;

    const patch: components['schemas']['JobPreferencesUpdate'] = {};
    if (JSON.stringify(editedPrefs.roles) !== JSON.stringify(data.preferences.roles)) {
      patch.desired_roles = editedPrefs.roles.filter(Boolean);
    }
    if (JSON.stringify(editedPrefs.locations) !== JSON.stringify(data.preferences.locations)) {
      patch.preferred_locations = editedPrefs.locations.filter(Boolean);
    }
    if (editedPrefs.salaryRange !== data.preferences.salaryRange) {
      const range = editedPrefs.salaryRange.trim();
      const match = range.match(/^\$?(\d+(?:\.\d{1,3})?)k?\s*-\s*\$?(\d+(?:\.\d{1,3})?)k?$/i);
      if (range && !/^not set$/i.test(range) && !match) {
        setPreferenceMessage({ text: 'Use a salary range like 100k - 120k, or leave it blank.', error: true });
        return;
      }
      const min = match ? Math.round(Number(match[1]) * 1000) : null;
      const max = match ? Math.round(Number(match[2]) * 1000) : null;
      if (min !== null && max !== null && (min > max || max > 2147483647)) {
        setPreferenceMessage({ text: 'Enter a valid salary minimum and maximum in thousands.', error: true });
        return;
      }
      patch.salary_range_min = min;
      patch.salary_range_max = max;
    }
    if (editedPrefs.market !== data.preferences.market) {
      patch.target_market = editedPrefs.market || null;
    }
    if (editedPrefs.family !== data.preferences.family) {
      patch.work_family = editedPrefs.family || null;
    }
    if (editedPrefs.jobDescription.trim() !== data.preferences.jobDescription.trim()) {
      patch.target_job_description = editedPrefs.jobDescription.trim() || null;
    }
    // The role, seniority and priorities are saved together as the one career target.
    const savedSeniority = data.preferences.seniority.trim();
    // A saved target cannot lose its seniority, so a cleared box keeps the saved one.
    const keptSeniority = !editedPrefs.seniority.trim() && !!savedSeniority;
    const seniority = editedPrefs.seniority.trim() || savedSeniority;
    const priorities = lines(editedPrefs.priorities);
    const seniorityChanged = seniority !== savedSeniority;
    const prioritiesChanged = JSON.stringify(priorities) !== JSON.stringify(lines(data.preferences.priorities));
    const role = editedPrefs.roles.find(Boolean) ?? '';
    if ((seniorityChanged || prioritiesChanged) && (!role || !seniority)) {
      setPreferenceMessage({ text: TARGET_FIELDS.incomplete, error: true });
      return;
    }
    // With a target, the server holds the role to the target's limits on every save.
    if (seniority && (priorities.length > LIMITS.targetPrioritiesMax
      || [role, seniority, ...priorities].some(text => text.length > LIMITS.evidenceLabelMax))) {
      setPreferenceMessage({ text: TARGET_FIELDS.tooLong, error: true });
      return;
    }
    if (seniorityChanged) patch.target_seniority = seniority;
    if (prioritiesChanged) patch.target_priorities = priorities;
    const done = { text: keptSeniority ? `Preferences updated. ${TARGET_FIELDS.seniorityKept}` : 'Preferences updated successfully' };
    if (!Object.keys(patch).length) {
      setEditedPrefs(data.preferences);
      setIsEditingPrefs(false);
      setPreferenceMessage(keptSeniority ? done : null);
      return;
    }

    setSavingPrefs(true);
    setPreferenceMessage(null);
    try {
      const saved = await profileApi.savePreferences(userId, patch);
      if (!isCurrentUser(userId)) return;
      const preferences = profilePreferences(saved);
      setData(prev => ({ ...prev, preferences }));
      setEditedPrefs(preferences);
      setIsEditingPrefs(false);
      setPreferenceMessage(done);
    } catch {
      if (isCurrentUser(userId)) {
        setPreferenceMessage({ text: 'Failed to update preferences. Try again.', error: true });
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      await resumeApi.uploadResume(file);
      await fetchData(false);
      toast({
        title: "Success",
        description: "Resume uploaded successfully!",
      });
    } catch (error) {
      console.error('Error uploading resume:', error);
      toast({
        title: "Error",
        description: "Failed to upload resume.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteResume = (resumeId: string, fileName: string) => {
    setDeleteDialog({
      open: true,
      resumeId,
      fileName
    });
  };

  const confirmDeleteResume = async () => {
    if (!deleteDialog.resumeId) return;

    try {
      await resumeApi.deleteResume(deleteDialog.resumeId);
      await fetchData(false);
      toast({
        title: "Success",
        description: "Uploaded resume deleted successfully",
      });
    } catch (error) {
      console.error('Error deleting resume:', error);
      const message = error instanceof Error ? error.message : "Failed to delete uploaded resume";
      toast({
        title: "Error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setDeleteDialog({ open: false, resumeId: null, fileName: '' });
    }
  };

  const cancelDeleteResume = () => {
    setDeleteDialog({ open: false, resumeId: null, fileName: '' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-pulse text-foreground/60 text-sm font-mono uppercase tracking-widest">Loading System Data...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground font-sans selection:bg-foreground selection:text-background relative overflow-hidden transition-colors duration-300">
      {/* Grain Overlay */}
      <div className="grain-overlay fixed inset-0 w-full h-full pointer-events-none z-50 opacity-[0.04] mix-blend-overlay" style={{ backgroundImage: 'url("https://grainy-gradients.vercel.app/noise.svg")' }}></div>

      <div className="max-w-5xl mx-auto px-6 py-12 md:py-24 relative z-10">
        {/* Utility Navigation */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: LeicaBezier }}
          className="flex justify-between items-center mb-16 border-b border-foreground/5 pb-4"
        >
          <div className="flex items-center gap-2 text-xs tracking-[0.2em] uppercase font-bold text-foreground/70">
            <span>Prism Pro</span>
            <ChevronRight size={10} strokeWidth={3} />
            <span className="text-foreground">Profile_v2.5</span>
          </div>
          <div className="flex gap-6">
            <button className="text-foreground/60 hover:text-foreground transition-colors">
              <Settings size={16} />
            </button>
          </div>
        </motion.div>

        {/* Identity Header */}
        <motion.header
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 1, ease: LeicaBezier, delay: 0.1 }}
          className="mb-20"
        >
          <h2 className="text-xs tracking-[0.4em] uppercase font-bold mb-3 text-foreground/60">Profile</h2>
          <h1 className="text-6xl md:text-8xl font-serif-italic text-foreground tracking-tight">
            {data.user.name}
          </h1>
        </motion.header>

        {/* System Stats Section */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: LeicaBezier, delay: 0.3 }}
          className="grid grid-cols-1 md:grid-cols-3 gap-12 mb-24 border-y border-foreground/5 py-10"
        >
          <StatItem label="Resume Evaluations" value={data.stats.applications} />
          <StatItem label="Uploaded Resumes" value={data.resumes.length} />
          <StatItem label="Work Experience Entries" value={data.stats.experiences} />
        </motion.section>

        {/* DNA Modules Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-24 mb-32">
          {/* Column 1: Personal Data */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: LeicaBezier, delay: 0.4 }}
          >
            <SectionLabel icon={<User size={14} />} label="Contact" />
            <div className="space-y-8 mt-8">
              <InfoRow label="Email" value={data.user.email} icon={<Mail size={14} />} />
              <InfoRow label="Location" value={data.user.location} icon={<MapPin size={14} />} />
              <InfoRow label="Current Title" value={data.user.title} icon={<Briefcase size={14} />} />
            </div>
          </motion.div>

          {/* Column 2: Job Preferences */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: LeicaBezier, delay: 0.5 }}
            className="relative"
          >
            <div className="flex justify-between items-center border-b border-foreground/5 pb-4">
              <SectionLabel icon={<Settings size={14} />} label="Job Preferences" noBorder />
              {profileLoaded && !isEditingPrefs && (
                <button
                  aria-label="Edit job preferences"
                  onClick={() => {
                    setPreferenceMessage(null);
                    setEditedPrefs(data.preferences);
                    setIsEditingPrefs(true);
                  }}
                  className="text-foreground/70 hover:text-foreground transition-colors"
                >
                  <Edit3 size={14} />
                </button>
              )}
            </div>

            <AnimatePresence mode="wait">
              {!isEditingPrefs ? (
                <motion.div
                  key="prefs-view"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="space-y-8 mt-8"
                >
                  <InfoRow
                    label="Target Roles"
                    value={data.preferences.roles.join(' / ')}
                    icon={<Terminal size={14} />}
                  />
                  <>
                    <InfoRow
                      label="Seniority"
                      value={data.preferences.seniority || 'Not set'}
                      icon={<Terminal size={14} />}
                    />
                    <InfoRow
                      label="Target Priorities"
                      value={lines(data.preferences.priorities).join(' / ') || 'Not set'}
                      icon={<Terminal size={14} />}
                    />
                  </>
                  <InfoRow
                    label="Target Locations"
                    value={data.preferences.locations.join(', ')}
                    icon={<MapPin size={14} />}
                  />
                  <InfoRow
                    label="Salary Range"
                    value={data.preferences.salaryRange}
                    icon={<DollarSign size={14} />}
                  />
                  <InfoRow
                    label="Target Market"
                    value={data.preferences.market === 'US' ? 'US' : data.preferences.market === 'IN' ? 'India' : 'Not set'}
                    icon={<MapPin size={14} />}
                  />
                  <InfoRow
                    label="Type of Work"
                    value={WORK_FAMILIES.find(([value]) => value === data.preferences.family)?.[1] ?? 'Not set'}
                    icon={<Briefcase size={14} />}
                  />
                  <InfoRow
                    label="Target Posting"
                    value={data.preferences.jobDescription.trim()
                      ? `Job description: ${data.preferences.jobDescription.trim().length.toLocaleString('en-US')} characters`
                      : 'Job description: Not set'}
                    icon={<FileText size={14} />}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="prefs-edit"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className="mt-8 bg-card/40 dark:bg-card/20 p-6 border border-foreground/5 rounded-sm backdrop-blur-sm"
                >
                  <div className="space-y-6">
                    <div>
                      <label htmlFor="profile-roles" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Roles (comma separated)</label>
                      <input
                        id="profile-roles"
                        disabled={savingPrefs}
                        className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                        value={editedPrefs.roles.join(', ')}
                        aria-describedby="profile-roles-help"
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, roles: e.target.value.split(',').map(s => s.trim()) })}
                      />
                      <FieldHelp id="profile-roles-help">{PROFILE_TARGET.role}</FieldHelp>
                    </div>
                    <>
                      <div>
                        <label htmlFor="profile-seniority" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Seniority</label>
                        <input
                          id="profile-seniority"
                          disabled={savingPrefs}
                          maxLength={LIMITS.evidenceLabelMax}
                          className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                          value={editedPrefs.seniority}
                          aria-describedby="profile-seniority-help"
                          onChange={(e) => setEditedPrefs({ ...editedPrefs, seniority: e.target.value })}
                        />
                        <FieldHelp id="profile-seniority-help">{TARGET_FIELDS.seniority}</FieldHelp>
                      </div>
                      <div>
                        <label htmlFor="profile-priorities" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Target priorities</label>
                        <Textarea
                          id="profile-priorities"
                          disabled={savingPrefs}
                          rows={4}
                          className="font-mono"
                          placeholder="Optional, one per line"
                          value={editedPrefs.priorities}
                          aria-describedby="profile-priorities-help"
                          onChange={(e) => setEditedPrefs({ ...editedPrefs, priorities: e.target.value })}
                        />
                        <FieldHelp id="profile-priorities-help">{TARGET_FIELDS.priorities}</FieldHelp>
                      </div>
                    </>
                    <div>
                      <label htmlFor="profile-locations" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Locations (comma separated)</label>
                      <input
                        id="profile-locations"
                        disabled={savingPrefs}
                        className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                        value={editedPrefs.locations.join(', ')}
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, locations: e.target.value.split(',').map(s => s.trim()) })}
                      />
                    </div>
                    <div>
                      <label htmlFor="profile-salary" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Salary Range (e.g. 100k - 120k)</label>
                      <input
                        id="profile-salary"
                        disabled={savingPrefs}
                        className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                        value={editedPrefs.salaryRange}
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, salaryRange: e.target.value })}
                      />
                    </div>
                    <div>
                      <label htmlFor="profile-market" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Target market</label>
                      <select
                        id="profile-market"
                        disabled={savingPrefs}
                        className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                        value={editedPrefs.market}
                        aria-describedby="profile-market-help"
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, market: e.target.value as JobPreferences['market'] })}
                      >
                        <option value="">Not set</option>
                        <option value="US">US</option>
                        <option value="IN">India</option>
                      </select>
                      <FieldHelp id="profile-market-help">{PROFILE_TARGET.market}</FieldHelp>
                    </div>
                    <div>
                      <label htmlFor="profile-family" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Type of work</label>
                      <select
                        id="profile-family"
                        disabled={savingPrefs}
                        className="w-full bg-transparent border-b border-foreground/10 py-2 focus:border-foreground outline-hidden text-sm font-mono text-foreground"
                        value={editedPrefs.family}
                        aria-describedby="profile-family-help"
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, family: e.target.value as JobPreferences['family'] })}
                      >
                        <option value="">Not set</option>
                        {WORK_FAMILIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <FieldHelp id="profile-family-help">{PROFILE_TARGET.family}</FieldHelp>
                    </div>
                    <div>
                      <label htmlFor="profile-target-jd" className="text-xs uppercase tracking-widest font-bold text-foreground/70 mb-2 block">Job description</label>
                      <Textarea
                        id="profile-target-jd"
                        disabled={savingPrefs}
                        rows={6}
                        className="font-mono"
                        value={editedPrefs.jobDescription}
                        aria-describedby="profile-target-jd-help profile-target-jd-count"
                        onChange={(e) => setEditedPrefs({ ...editedPrefs, jobDescription: e.target.value })}
                      />
                      <FieldHelp id="profile-target-jd-help">{PROFILE_TARGET.jobDescription}</FieldHelp>
                      <CharCount id="profile-target-jd-count" value={editedPrefs.jobDescription.trim().length} max={LIMITS.targetJdMax} />
                    </div>
                    <div className="flex gap-4 pt-4">
                      <button
                        onClick={handleSavePrefs}
                        disabled={savingPrefs || editedPrefs.jobDescription.trim().length > LIMITS.targetJdMax}
                        className="bg-foreground text-background px-4 py-2 text-xs uppercase tracking-widest font-bold hover:bg-foreground/90 transition-colors"
                      >
                        Commit Changes
                      </button>
                      <button
                        onClick={() => {
                          setPreferenceMessage(null);
                          setIsEditingPrefs(false);
                        }}
                        disabled={savingPrefs}
                        className="text-foreground/70 hover:text-foreground px-4 py-2 text-xs uppercase tracking-widest font-bold transition-colors"
                      >
                        Abort
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            {preferenceMessage && (
              <p className="mt-4 text-sm" role={preferenceMessage.error ? 'alert' : 'status'}>
                {preferenceMessage.text}
              </p>
            )}
          </motion.div>
        </div>

        {/* Tailored Resume Library */}
        <motion.section
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: LeicaBezier, delay: 0.55 }}
          className="mb-32"
        >
          <TailoredResumeLibrary
            title="Library"
            description="Company-specific versions saved from JD tailoring. Review the exact resume, source JD, and accepted changes before interviews."
          />
        </motion.section>

        {/* Resume Ledger Section */}
        <motion.section
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: LeicaBezier, delay: 0.6 }}
          className="mb-32"
        >
          <div className="flex justify-between items-end mb-8">
            <SectionLabel icon={<FileText size={14} />} label="Uploaded Resumes" />
            <div className="relative">
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                onChange={handleFileUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                id="resume-upload"
              />
              <button className="flex items-center gap-2 text-xs tracking-widest uppercase font-bold text-foreground/60 hover:text-foreground transition-colors">
                <Plus size={12} /> Upload Revision
              </button>
            </div>
          </div>

          <div className="border border-foreground/5 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-foreground/5 bg-foreground/[0.02]">
                  <th className="py-4 px-6 text-xs uppercase tracking-widest font-bold text-foreground/70">Version ID</th>
                  <th className="py-4 px-6 text-xs uppercase tracking-widest font-bold text-foreground/70">Asset Name</th>
                  <th className="py-4 px-6 text-xs uppercase tracking-widest font-bold text-foreground/70">Timestamp</th>
                  <th className="py-4 px-6 text-xs uppercase tracking-widest font-bold text-foreground/70 text-right">Status</th>
                  <th className="py-4 px-6 text-xs uppercase tracking-widest font-bold text-foreground/70 w-12"></th>
                </tr>
              </thead>
              <tbody>
                {data.resumes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs uppercase tracking-widest text-foreground/70">No resumes found</td>
                  </tr>
                ) : (
                  data.resumes.map((resume) => (
                    <tr
                      key={resume.id}
                      className={`border-b border-foreground/5 hover:bg-card/40 dark:hover:bg-card/20 transition-colors group ${resume.isActive ? 'bg-card/20 dark:bg-card/10' : ''}`}
                    >
                      <td className="py-5 px-6 font-mono text-xs text-foreground/60">{resume.id.substring(0, 8)}</td>
                      <td className="py-5 px-6 text-sm font-medium text-foreground flex items-center gap-2">
                        {resume.fileName}
                        <ExternalLink size={10} className="opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer" />
                      </td>
                      <td className="py-5 px-6 font-mono text-xs text-foreground/70">{resume.uploadDate}</td>
                      <td className="py-5 px-6 text-right">
                        {resume.isActive ? (
                          <span className="inline-flex items-center gap-1 text-xs uppercase tracking-widest font-bold text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/20 px-2 py-1 rounded-sm">
                            <CheckCircle2 size={10} /> Active
                          </span>
                        ) : (
                          <span className="text-xs uppercase tracking-widest font-bold text-foreground/70">
                            Archived
                          </span>
                        )}
                      </td>
                      <td className="py-5 px-6 text-right w-12">
                        <button
                          onClick={() => handleDeleteResume(resume.id, resume.fileName)}
                          className="text-foreground/20 hover:text-red-500 transition-colors p-2"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </motion.section>

        {/* Footer Branding */}
        <footer className="mt-32 pt-12 border-t border-foreground/5 flex flex-col md:flex-row justify-between items-center gap-8">
          <div className="flex items-center gap-4">
            <div className="w-8 h-8 rounded-full border border-foreground flex items-center justify-center font-bold text-xs">PP</div>
            <p className="text-xs tracking-widest text-foreground/70 uppercase">Prism Pro — Recruiter-Grade Resume Intelligence</p>
          </div>
          <p className="text-xs tracking-widest text-foreground/70 uppercase">© 2026 Prism Pro</p>
        </footer>
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialog.open} onOpenChange={(open) => !open && cancelDeleteResume()}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-500" />
              Delete Uploaded Resume
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Are you sure you want to delete <strong>{deleteDialog.fileName}</strong>? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={cancelDeleteResume}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDeleteResume}
              className="w-full sm:w-auto"
            >
              Delete Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/* Sub-components */

const StatItem: React.FC<{ label: string, value: number }> = ({ label, value }) => (
  <div className="flex flex-col gap-2">
    <div className="font-mono text-5xl font-medium tracking-tighter text-foreground">
      {value.toString().padStart(2, '0')}
    </div>
    <div className="text-xs tracking-[0.3em] uppercase font-bold text-foreground/70">
      {label}
    </div>
  </div>
);

const SectionLabel: React.FC<{ icon: React.ReactNode, label: string, noBorder?: boolean }> = ({ icon, label, noBorder }) => (
  <div className={`flex items-center gap-3 text-foreground/60 ${!noBorder ? 'border-b border-foreground/5 pb-4' : ''}`}>
    {icon}
    <span className="text-xs tracking-[0.3em] uppercase font-bold">{label}</span>
  </div>
);

const InfoRow: React.FC<{ label: string, value: string, icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="group">
    <div className="text-xs tracking-widest uppercase font-bold text-foreground/70 mb-1 flex items-center gap-2">
      {icon}
      {label}
    </div>
    <div className="text-lg md:text-xl font-light tracking-tight text-foreground group-hover:pl-2 transition-all duration-300">
      {value}
    </div>
  </div>
);
