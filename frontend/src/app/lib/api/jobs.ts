import type { JobApiResponse, RecentApplicationResponse, RecentApplication } from './types';
import { makeAPIRequest } from './config';

// The Applications tracker is read-only history; job search and listing management were removed.
export async function fetchRecentApplications(limit: number = 5, expectedUserId?: string): Promise<RecentApplication[]> {
    const url = `/api/v1/jobs/recent-applications?limit=${limit}`;
    const data = await makeAPIRequest<RecentApplicationResponse[]>(url, { expectedUserId });

    // Map backend response to frontend interface
    return data.map((app) => ({
        id: String(app.id),
        applicationId: typeof app.application_id === 'number' ? app.application_id : undefined,
        title: app.title ?? 'Unknown Position',
        company: app.company ?? 'Unknown Company',
        appliedAt: app.applied_date || '',
        extracted_date: app.extracted_date || '',
        status: app.status || 'Applied',
        companyLogo: app.company_logo,
        location: (typeof app.location === 'string' ? app.location : 'Remote') || 'Remote',
        salary: (typeof app.salary_range === 'string' ? app.salary_range : 'Not specified') || 'Not specified',
        applicationSource: (typeof app.application_source === 'string' ? app.application_source : 'Manual') || 'Manual',
        sourceUrl: (typeof app.source_url === 'string' ? app.source_url : undefined),
        compatibilityScore: (typeof app.compatibility_score === 'number' ? app.compatibility_score : 0) || 0
    }));
}

export async function fetchJobDetails(jobId: string, expectedUserId?: string): Promise<JobApiResponse> {
    return makeAPIRequest<JobApiResponse>(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { expectedUserId });
}
