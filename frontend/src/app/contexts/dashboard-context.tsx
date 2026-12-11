"use client"

import React, { createContext, useContext, useCallback, useEffect, useState } from 'react'
import { profileApi } from '../lib/api/profile'
import type { UserProfile } from '../lib/api/types'
import { useAuth } from '../../contexts/auth-context'

interface DashboardContextType {
    userProfile: UserProfile | null
    loading: boolean
    error: string | null
    refreshData: () => Promise<void>
}

const DashboardContext = createContext<DashboardContextType | undefined>(undefined)

// Refresh the profile every five minutes while the tab is visible.
const REFRESH_INTERVAL_MS = 300_000

export function DashboardProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth()
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const refreshData = useCallback(async () => {
        if (!user?.id) {
            setLoading(false)
            return
        }

        try {
            setError(null)
            setLoading(true)
            const profile = await profileApi.getProfile(user.id).catch(profileError => {
                console.warn('Profile fetch failed:', profileError)
                return null
            })
            setUserProfile(profile)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to fetch data')
        } finally {
            setLoading(false)
        }
    }, [user?.id])

    useEffect(() => {
        refreshData()

        let interval: ReturnType<typeof setInterval> | null = null
        const startRefresh = () => {
            if (interval) clearInterval(interval)
            interval = setInterval(refreshData, REFRESH_INTERVAL_MS)
        }
        const stopRefresh = () => {
            if (interval) {
                clearInterval(interval)
                interval = null
            }
        }
        const handleVisibilityChange = () => {
            if (document.hidden) {
                stopRefresh()
            } else {
                refreshData()
                startRefresh()
            }
        }

        startRefresh()
        document.addEventListener('visibilitychange', handleVisibilityChange)
        return () => {
            stopRefresh()
            document.removeEventListener('visibilitychange', handleVisibilityChange)
        }
    }, [refreshData])

    return (
        <DashboardContext.Provider value={{ userProfile, loading, error, refreshData }}>
            {children}
        </DashboardContext.Provider>
    )
}

export function useDashboard() {
    const context = useContext(DashboardContext)
    if (context === undefined) {
        throw new Error('useDashboard must be used within a DashboardProvider')
    }
    return context
}
