"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useDashboard } from '@/app/contexts/dashboard-context';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { TargetCoverage } from '@/features/career-workspace/target-coverage';
import { careerWorkspaceEnabled } from '@/lib/career-workspace';
import { useAuth } from '@/contexts/auth-context';
import { GettingStarted } from '@/components/guide/getting-started';

const LeicaBezier: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function DashboardPage() {
    const { userProfile } = useDashboard();
    const { user } = useAuth();

    const userName = userProfile?.full_name
        ? userProfile.full_name.split(' ')[0]
        : null;

    return (
        <div className="min-h-screen bg-app-bg text-app-text max-w-[1400px] mx-auto pb-24 px-4 md:px-8 transition-colors duration-300">
            {/* Welcome Header */}
            {!careerWorkspaceEnabled && (
                <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.7, ease: LeicaBezier }}
                    className="mb-12 md:mb-16"
                >
                    <p className="text-xs font-extrabold tracking-[0.2em] uppercase text-app-text/70 mb-3">
                        Prism Pro — Resume Intelligence
                    </p>
                    <h1 className="text-4xl md:text-5xl font-serif-italic text-app-text tracking-tight">
                        {userName ? `Welcome back, ${userName}.` : 'Welcome back.'}
                    </h1>
                    <p className="mt-4 text-sm text-app-text/70 font-medium max-w-xl">
                        Your resume workspace. Review content suggestions separately from document checks; neither predicts a hiring outcome.
                    </p>
                </motion.div>
            )}

            {/* The guide is the one starting point; the sidebar lists every section. */}
            {user?.id && <GettingStarted key={user.id} userId={user.id} showCareerSections={careerWorkspaceEnabled} />}

            {careerWorkspaceEnabled && (
                <div className="mb-10 grid min-w-0 gap-4 xl:grid-cols-2">
                    <section aria-labelledby="career-workspace-title" className="min-w-0 space-y-4 rounded-lg border border-app-text/10 bg-app-card p-4 sm:p-6">
                        <h1 id="career-workspace-title" className="text-3xl font-serif-italic tracking-tight">
                            Career Evidence
                        </h1>
                        <p className="max-w-prose text-sm text-app-text/75">
                            Talk through a project, how you handled it, and what changed because of your work. Review the proposed evidence before using it.
                        </p>
                        <Button asChild className="min-h-11">
                            <Link href="/dashboard/career">Open Career Coach <ArrowRight aria-hidden="true" /></Link>
                        </Button>
                    </section>
                    <TargetCoverage />
                </div>
            )}

            <footer className="mt-32 pt-16 border-t border-app-text/10 flex flex-col sm:flex-row gap-4 justify-between items-center text-center sm:text-left">
                <p className="text-xs font-mono text-app-text/70 tracking-[0.2em] uppercase font-medium">Prism Pro — Recruiter-Grade Resume Intelligence</p>
                <p className="text-xs font-mono text-app-text/70 italic">Every bullet point earned.</p>
            </footer>
        </div>
    );
}
