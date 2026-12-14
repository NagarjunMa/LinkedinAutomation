import { makeAPIRequest } from './config';
import type { TailoredResumeDetail, TailoredResumeListItem } from './types-v2';

export const tailoredResumesApi = {
  list: (): Promise<TailoredResumeListItem[]> =>
    makeAPIRequest<TailoredResumeListItem[]>('/api/v1/tailored-resumes'),

  get: (versionId: string): Promise<TailoredResumeDetail> =>
    makeAPIRequest<TailoredResumeDetail>(`/api/v1/tailored-resumes/${versionId}`),

  downloadPdf: (
    versionId: string,
    body: { template_id?: string; filename?: string } = {},
    expectedUserId?: string,
  ): Promise<Blob> => downloadTailored(versionId, { ...body, format: 'pdf' }, expectedUserId),

  downloadDocx: (
    versionId: string,
    body: { template_id?: string; filename?: string } = {},
    expectedUserId?: string,
  ): Promise<Blob> => downloadTailored(versionId, { ...body, format: 'docx' }, expectedUserId),
};

function downloadTailored(
  versionId: string,
  body: { template_id?: string; filename?: string; format: 'pdf' | 'docx' },
  expectedUserId?: string,
): Promise<Blob> {
  return makeAPIRequest<Blob>(
    `/api/v1/tailored-resumes/${versionId}/download`,
    {
      method: 'POST',
      body: JSON.stringify(body),
      expectedUserId,
    },
    (response) => response.blob(),
  );
}
