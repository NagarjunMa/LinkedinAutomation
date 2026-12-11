'use client';

import { useMemo, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { ApplicationsView } from './applications-view';
import { JobDetailsDialog } from './job-details-dialog';
import { filterApplications, summarizeApplications } from './model';
import { useApplicationDetails, useApplications } from './use-applications';

export function ApplicationsPageClient() {
  const { user } = useAuth();
  const applicationsQuery = useApplications(50, user?.id);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selection, setSelection] = useState<{ jobId: string; applicationId?: number; owner?: string } | null>(null);
  const selected = selection?.owner === user?.id ? selection : null;
  const selectedJobId = selected?.jobId ?? null;
  const detailsQuery = useApplicationDetails(selectedJobId, user?.id);
  const applications = applicationsQuery.data || [];

  const filteredApplications = useMemo(
    () => filterApplications(applications, searchTerm, statusFilter),
    [applications, searchTerm, statusFilter],
  );
  const stats = useMemo(() => summarizeApplications(applications), [applications]);

  return (
    <>
      <ApplicationsView
        error={applicationsQuery.error}
        filteredApplications={filteredApplications}
        isLoading={applicationsQuery.isLoading}
        loadingJobId={detailsQuery.isFetching ? selectedJobId : null}
        searchTerm={searchTerm}
        stats={stats}
        statusFilter={statusFilter}
        onRetry={() => applicationsQuery.refetch()}
        onSearchChange={setSearchTerm}
        onStatusChange={setStatusFilter}
        onViewJob={(application) => setSelection({ jobId: application.id, applicationId: application.applicationId, owner: user?.id })}
      />
      <JobDetailsDialog
        details={detailsQuery.data}
        error={detailsQuery.error}
        isLoading={detailsQuery.isFetching}
        open={selectedJobId !== null}
        owner={user?.id}
        applicationId={selected?.applicationId}
        onOpenChange={(open) => !open && setSelection(null)}
        onRetry={() => detailsQuery.refetch()}
      />
    </>
  );
}
