"use client"

import { type ReactNode } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
    Bell,
    Settings,
    User,
    ChevronDown,
    Sun,
    Moon,
    LogOut
} from "lucide-react"
import { useAuth } from "@/contexts/auth-context"
import { useTheme } from "@/contexts/theme-context"
import { CreditsBalanceBadge } from '@/components/credits/credits-balance-badge'
import { PrismMark } from '@/components/brand/prism-mark';

interface SophisticatedHeaderProps {
    notificationCount?: number
    navigationControl?: ReactNode
}

const iconControl = "inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-app-text/70 hover:bg-app-text/5 hover:text-app-text focus-visible:outline-2 focus-visible:outline-offset-2"

export function SophisticatedHeader({
    notificationCount = 2,
    navigationControl
}: SophisticatedHeaderProps) {
    const { user, loading, signOutUser } = useAuth()
    const { isDark, toggleTheme } = useTheme()
    const router = useRouter()

    const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'
    const userEmail = user?.email || ''

    const handleProfileClick = () => {
        router.push('/dashboard/profile')
    }

    const handleSettingsClick = () => {
        router.push('/dashboard/settings')
    }

    return (
        <header className="sticky top-0 z-40 flex h-24 items-center justify-between gap-1 border-b border-app-text/5 bg-app-bg/80 px-2 backdrop-blur-md transition-colors duration-300 @min-[540px]:px-4 @min-[900px]:gap-6 @min-[900px]:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3 @min-[900px]:gap-6">
                {navigationControl}
                <div className="hidden shrink-0 items-center gap-3 @min-[540px]:flex">
                    <div className="w-10 h-10 border border-app-text/10 flex items-center justify-center bg-app-card shadow-sm rounded-sm">
                        <PrismMark cut="small" className="h-3.5 w-7 text-app-text" />
                    </div>
                    <Link href="/dashboard">
                        <h1 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-app-text">Prism Pro</h1>
                    </Link>
                </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 @min-[540px]:gap-2">
                <div className="flex items-center gap-1 @min-[540px]:gap-2">
                    <CreditsBalanceBadge />
                    {/* Notifications */}
                    <div className="relative hidden @min-[540px]:block" aria-label={`${notificationCount} notifications`}>
                        <Bell className="w-5 h-5 text-app-text opacity-40 group-hover:opacity-100 transition-opacity" />
                        {notificationCount > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-app-text text-app-bg text-[8px] flex items-center justify-center font-bold rounded-sm shadow-sm">
                                {notificationCount}
                            </span>
                        )}
                    </div>

                    <Link
                        href="/dashboard/settings"
                        aria-label="Settings"
                        className={`${iconControl} hidden @min-[420px]:inline-flex`}
                    >
                        <Settings aria-hidden="true" className="size-5" />
                    </Link>

                    {/* Theme Toggle Wrapper */}
                    <button
                        type="button"
                        onClick={toggleTheme}
                        className={`${iconControl} relative`}
                        aria-label="Toggle theme"
                    >
                        <Sun className={`w-5 h-5 absolute transition-all duration-500 ${isDark ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'}`} />
                        <Moon className={`w-5 h-5 absolute transition-all duration-500 ${isDark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0'}`} />
                    </button>
                </div>

                {/* User Dropdown */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button type="button" aria-label="Account menu" className="group flex min-h-11 shrink-0 items-center gap-2 rounded-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2">
                            <span className="hidden max-w-36 text-right @min-[900px]:block">
                                <span className="block truncate text-xs font-extrabold uppercase tracking-tighter text-app-text">
                                    {loading ? 'Loading...' : userName}
                                </span>
                                <span className="block text-[10px] text-app-text opacity-50 italic font-medium">Professional Account</span>
                            </span>
                            <span className="flex size-11 shrink-0 items-center justify-center rounded-sm border border-app-text/10 bg-app-card text-xs font-bold text-app-text shadow-sm transition-colors group-hover:bg-app-text group-hover:text-app-bg">
                                {user?.email?.[0].toUpperCase() || 'U'}
                            </span>
                            <ChevronDown aria-hidden="true" className="hidden size-3 text-app-text/60 @min-[900px]:block" />
                        </button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end" className="w-56 bg-card text-card-foreground backdrop-blur-xl border border-border shadow-xl rounded-sm p-0">
                        <div className="p-4 border-b border-border bg-muted">
                            <p className="text-xs font-bold text-foreground uppercase tracking-wider [overflow-wrap:anywhere]">{userName}</p>
                            <p className="mt-1 text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{userEmail}</p>
                        </div>
                        <div className="p-2">
                            <DropdownMenuItem
                                onClick={handleProfileClick}
                                className="text-xs font-bold tracking-wide text-foreground/80 hover:text-foreground hover:bg-muted focus:bg-muted cursor-pointer py-3 rounded-sm mb-1 uppercase"
                            >
                                <User className="mr-3 h-4 w-4 opacity-70" />
                                PROFILE
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={handleSettingsClick}
                                className="text-xs font-bold tracking-wide text-foreground/80 hover:text-foreground hover:bg-muted focus:bg-muted cursor-pointer py-3 rounded-sm mb-1 uppercase"
                            >
                                <Settings className="mr-3 h-4 w-4 opacity-70" />
                                SETTINGS
                            </DropdownMenuItem>
                            <DropdownMenuSeparator className="bg-border my-1" />
                            <DropdownMenuItem
                                onClick={async () => {
                                    try {
                                        await signOutUser()
                                    } catch (error) {
                                        console.error('Error signing out:', error)
                                    }
                                }}
                                className="text-xs font-bold tracking-wide text-destructive/85 hover:text-destructive hover:bg-destructive/10 focus:bg-destructive/10 cursor-pointer py-3 rounded-sm uppercase"
                            >
                                <LogOut className="mr-3 h-4 w-4" />
                                <span>LOG OUT</span>
                            </DropdownMenuItem>
                        </div>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </header>
    )
}
