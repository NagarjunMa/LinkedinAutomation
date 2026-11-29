'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchJobDetails, fetchRecentApplications } from '@/app/lib/api/jobs';
import { mapJobDetails, mapRecentApplication } from './model';

export const applicationQueryKeys = {
  all: ['applications'] as const,
  recent: (limit: number, owner?: string) => [...applicationQueryKeys.all, 'recent', owner, limit] as const,
  detail: (jobId: string | null, owner?: string) => [...applicationQueryKeys.all, 'detail', owner, jobId] as const,
};

export function useApplications(limit = 50, owner?: string) {
  return useQuery({
    queryKey: applicationQueryKeys.recent(limit, owner),
    queryFn: () => fetchRecentApplications(limit, owner),
    select: (applications) => applications.map(mapRecentApplication),
  });
}

export function useApplicationDetails(jobId: string | null, owner?: string) {
  return useQuery({
    queryKey: applicationQueryKeys.detail(jobId, owner),
    queryFn: () => fetchJobDetails(jobId as string, owner),
    select: mapJobDetails,
    enabled: Boolean(jobId),
  });
}
