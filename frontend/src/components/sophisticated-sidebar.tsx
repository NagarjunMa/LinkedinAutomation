"use client";

import React, { useState, createContext, useContext } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
    Briefcase,
    PanelLeft,
    LayoutGrid,
    Settings,
    LogOut,
    ChevronDown,
    FileText,
    LibraryBig,
    Wand2,
    MessageSquare,
    NotebookPen,
    FileSearch,
    Coins,
    Target,
    Search,
    type LucideIcon,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from "@/contexts/auth-context";
import { careerWorkspaceEnabled } from '@/lib/career-workspace';

type Destination = [path: string, label: string, icon: LucideIcon];
type NavigationGroup = { label: string; items: (keyof typeof destinations)[] };

const destinations = {
    dashboard: ['/dashboard', 'Dashboard', LayoutGrid],
    coach: ['/dashboard/career', 'Career Coach', MessageSquare],
    evidence: ['/dashboard/evidence', 'Evidence Notebook', NotebookPen],
    targets: ['/dashboard/targets', 'Target Views', Target],
    resume: ['/dashboard/resume', 'Resume', FileText],
    tailor: ['/dashboard/resume/tailor', 'Tailor', Wand2],
    linkedin: ['/dashboard/linkedin-review', 'LinkedIn Review', FileSearch],
    library: ['/dashboard/library', 'Library', LibraryBig],
    applications: ['/dashboard/applications', 'Applications', Briefcase],
    jobs: ['/dashboard/jobs', 'Jobs', Search],
    credits: ['/dashboard/credits', 'Credits', Coins],
    settings: ['/dashboard/settings', 'Settings', Settings],
    profile: ['/dashboard/profile', 'Profile', FileText],
} satisfies Record<string, Destination>;

const careerGroups: NavigationGroup[] = [
    { label: 'Workspace', items: ['dashboard'] },
    { label: 'Career Evidence', items: ['coach', 'evidence', 'targets'] },
    { label: 'Resume and LinkedIn', items: ['resume', 'tailor', 'linkedin', 'library'] },
    { label: 'Job search', items: ['applications', 'jobs'] },
];
const legacyGroup: NavigationGroup = {
    label: 'Workspace',
    items: ['dashboard', 'resume', 'tailor', 'library', 'coach', 'evidence', 'linkedin', 'applications'],
};
const groups: NavigationGroup[] = [
    ...(careerWorkspaceEnabled ? careerGroups : [legacyGroup]),
    { label: 'Account', items: ['credits', 'settings', 'profile'] },
];

// Sidebar State Management
const SidebarContext = createContext<{
    isCollapsed: boolean;
    toggle: () => void;
}>({ isCollapsed: false, toggle: () => { } });

export const SidebarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isCollapsed, setIsCollapsed] = useState(false);
    const toggle = () => setIsCollapsed(!isCollapsed);
    return (
        <SidebarContext.Provider value={{ isCollapsed, toggle }}>
            {children}
        </SidebarContext.Provider>
    );
};

export const useSidebar = () => useContext(SidebarContext);

const NavItem: React.FC<{
    to: string;
    label: string;
    icon: React.ReactNode;
    isCollapsed: boolean;
    onNavigate?: () => void;
}> = ({ to, label, icon, isCollapsed, onNavigate }) => {
    const pathname = usePathname();
    const isActive =
        to === '/dashboard'
            ? pathname === '/dashboard'
            : to === '/dashboard/resume'
                ? pathname === '/dashboard/resume' || /^\/dashboard\/resume\/[^/]+\/edit/.test(pathname)
                : pathname === to || pathname.startsWith(to + '/');

    return (
        <Link
            href={to}
            onNavigate={onNavigate}
            aria-label={label}
            aria-current={isActive ? 'page' : undefined}
            className={`
          flex items-center gap-4 py-3 px-4 transition-all duration-500 group relative rounded-md mx-2
          focus-visible:outline-2 focus-visible:outline-offset-2
          ${isActive ? 'text-app-text bg-app-text/5 font-extrabold shadow-sm' : 'text-app-text/75 hover:text-app-text hover:bg-app-text/5 font-bold'}
        `}
        >
            <span className={`shrink-0 transition-transform duration-500 group-hover:scale-110 ${isActive ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'}`}>
                {icon}
            </span>
            {!isCollapsed && (
                <motion.span
                    initial={{ opacity: 0, x: -5 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="text-xs tracking-wider uppercase truncate"
                >
                    {label}
                </motion.span>
            )}
            {isActive && !isCollapsed && (
                <motion.div
                    layoutId="active-nav-indicator"
                    className="ml-auto"
                    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                >
                    <div className="w-1.5 h-1.5 bg-app-accent rounded-full" />
                </motion.div>
            )}
            {isCollapsed && isActive && (
                <div className="absolute left-0 top-0 bottom-0 w-1 bg-app-accent rounded-r-full" />
            )}
        </Link>
    );
};

export function SophisticatedSidebar({ onClose }: { onClose?: () => void }) {
    const { isCollapsed: desktopCollapsed, toggle } = useSidebar();
    const { user, signOutUser } = useAuth();
    const isCollapsed = !onClose && desktopCollapsed;
    const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';

    return (
        <motion.nav
            aria-label="Workspace"
            animate={onClose ? undefined : { width: isCollapsed ? 80 : 280 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className={`h-full border-r border-app-text/5 flex flex-col bg-app-bg overflow-hidden ${onClose ? 'w-full' : 'fixed left-0 top-0 z-50 shadow-2xl shadow-black/5'}`}
        >
            {/* Header */}
            <div className="p-6 flex items-center justify-between border-b border-app-text/5 h-24 shrink-0 bg-app-bg/50 backdrop-blur-sm">
                <Link href="/dashboard" onNavigate={onClose} className="flex items-center gap-4 overflow-hidden">
                    <div className="shrink-0 w-10 h-10 border border-app-text/20 flex items-center justify-center bg-app-card shadow-sm rounded-sm">
                        <LayoutGrid className="w-5 h-5 text-app-text" />
                    </div>
                    {!isCollapsed && (
                        <motion.h1
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="text-base font-extrabold tracking-tight text-app-text uppercase whitespace-nowrap"
                        >
                            PRISM <span className="font-serif italic lowercase font-medium text-app-accent">pro</span>
                        </motion.h1>
                    )}
                </Link>
                {!onClose && !isCollapsed && (
                    <button
                        type="button"
                        aria-label="Collapse sidebar"
                        onClick={toggle}
                        className="text-app-text opacity-40 hover:opacity-100 transition-colors p-2 hover:bg-app-text/5 rounded-full"
                    >
                        <PanelLeft className="w-5 h-5" />
                    </button>
                )}
            </div>

            {/* Main Content */}
            <div className={`flex-1 px-2 py-8 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar ${careerWorkspaceEnabled ? 'space-y-5' : 'space-y-10'}`}>
                {groups.map(({ label, items }) => (
                    <div key={label} role="group" aria-label={label}>
                        {!isCollapsed && (
                            <p className="px-6 mb-4 text-[10px] font-extrabold tracking-[0.2em] uppercase text-app-text/70">{label}</p>
                        )}
                        <div className="space-y-1">
                            {items.map(item => {
                                const [to, name, Icon] = destinations[item];
                                return <NavItem key={to} to={to} label={name} icon={<Icon aria-hidden="true" className="size-5" />}
                                    isCollapsed={isCollapsed} onNavigate={onClose} />;
                            })}
                            {label === 'Account' && (
                                <button
                                    type="button"
                                    aria-label="Sign Out"
                                    onClick={() => {
                                        onClose?.();
                                        void signOutUser().catch(error => console.error('Error signing out:', error));
                                    }}
                                    className="mx-2 flex min-h-11 w-[calc(100%-1rem)] items-center gap-4 rounded-md px-4 py-3 text-app-text/70 hover:bg-app-text/5 hover:text-app-text focus-visible:outline-2 focus-visible:outline-offset-2"
                                >
                                    <LogOut aria-hidden="true" className="size-5 shrink-0" />
                                    {!isCollapsed && <span className="truncate text-xs font-bold uppercase tracking-wider">Sign Out</span>}
                                </button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            {/* Footer */}
            <div className="p-5 border-t border-app-text/5 bg-app-card/30 shrink-0 backdrop-blur-md">
                <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-4'}`}>
                    <div className="w-12 h-12 border border-app-text/10 flex items-center justify-center bg-app-bg text-sm font-bold shrink-0 rounded-full shadow-sm text-app-text">
                        {userName.charAt(0).toUpperCase()}
                    </div>
                    {!isCollapsed && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="flex-1 overflow-hidden"
                        >
                            <p className="text-xs font-extrabold uppercase tracking-tight truncate text-app-text">{userName}</p>
                            <p className="text-[10px] text-app-text opacity-50 italic truncate font-medium">Professional Account</p>
                        </motion.div>
                    )}
                    {!onClose && !isCollapsed && (
                        <button type="button" aria-label="Collapse sidebar" onClick={toggle} className="text-app-text opacity-30 hover:opacity-100 transition-opacity">
                            <ChevronDown className="w-4 h-4" />
                        </button>
                    )}
                </div>
                {isCollapsed && (
                    <button
                        type="button"
                        aria-label="Expand sidebar"
                        onClick={toggle}
                        className="mt-6 w-full flex justify-center text-app-text opacity-30 hover:opacity-100 transition-opacity"
                    >
                        <PanelLeft className="w-5 h-5" />
                    </button>
                )}
            </div>
        </motion.nav>
    );
}
