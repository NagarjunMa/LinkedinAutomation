"use client";

import { useMemo, useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { useExportPdf } from '@/hooks/use-export-pdf';
import { APIError } from '@/app/lib/api/config';
import { useAuth } from '@/contexts/auth-context';
import { markGuideStep } from '@/lib/guide-progress';
import { NO_CREDITS } from '@/lib/guide-content';

const TEMPLATE_OPTIONS = [
  { id: 'us-swe', label: 'USA — Software Engineer' },
  { id: 'us-ds', label: 'USA — Data Scientist' },
  { id: 'us-pm', label: 'USA — Product Manager' },
  { id: 'in-swe', label: 'India — Software Engineer' },
  { id: 'in-ds', label: 'India — Data Scientist' },
  { id: 'in-pm', label: 'India — Product Manager' },
];

interface PreviewPanelProps {
  versionId: string;
  previewHtml: string;
  suggestedTemplate: string;
  filenameHint: string;
  warning?: string;
  downloadOwner?: Parameters<typeof useExportPdf>[0];
}

function buildPreviewSrcDoc(html: string, template: string): string {
  if (!html) return html;
  const pageCss = template.startsWith('in-')
    ? 'body { padding: 0.55in 0.55in !important; }'
    : 'body { padding: 0.5in 0.55in !important; }';
  const style = `<style data-prism-preview-page>@media screen { html { background: #fff; } ${pageCss} }</style>`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${style}</head>`);
  }
  return `${style}${html}`;
}

export function PreviewPanel({
  versionId,
  previewHtml,
  suggestedTemplate,
  filenameHint,
  warning,
  downloadOwner,
}: PreviewPanelProps) {
  const [template, setTemplate] = useState(suggestedTemplate);
  const [filename, setFilename] = useState(filenameHint);
  const exportMut = useExportPdf(downloadOwner);
  const { user } = useAuth();
  const { toast } = useToast();
  const pageLabel = template.startsWith('in-') ? 'A4' : 'Letter';
  const pageAspect = template.startsWith('in-') ? 'aspect-[210/297]' : 'aspect-[8.5/11]';
  const previewSrcDoc = useMemo(
    () => buildPreviewSrcDoc(previewHtml, template),
    [previewHtml, template]
  );

  // Re-sync when a new Apply result lands
  useEffect(() => {
    setTemplate(suggestedTemplate);
    setFilename(filenameHint);
  }, [versionId, suggestedTemplate, filenameHint]);

  const onDownload = async () => {
    try {
      await exportMut.mutateAsync({
        resume_version_id: versionId,
        template_id: template,
        filename,
      });
      if (downloadOwner && !downloadOwner.isCurrentUser(downloadOwner.userId)) return;
      markGuideStep(user?.id ?? '', 'export');
      toast({ title: 'Downloaded', description: filename });
    } catch (err: unknown) {
      if (downloadOwner && !downloadOwner.isCurrentUser(downloadOwner.userId)) return;
      const isApiError = err instanceof APIError;
      const status = isApiError ? err.status : undefined;
      const message = err instanceof Error ? err.message : 'Export failed';

      if (status === 402 || message.toLowerCase().includes('credit')) {
        toast({ ...NO_CREDITS, variant: 'destructive' });
      } else {
        toast({ title: 'Export failed', description: message, variant: 'destructive' });
      }
    }
  };

  return (
    <aside className="sticky top-24 h-[calc(100vh-8rem)] min-h-[680px] flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">
            Resume Preview
          </p>
          <p className="text-sm text-muted-foreground">
            Scaled page view before download
          </p>
        </div>
        <Badge variant="outline">{pageLabel}</Badge>
      </div>

      <div className="flex-1 overflow-auto border border-border rounded-md bg-muted/30 p-4">
        {previewHtml ? (
          <div
            className={`mx-auto w-full max-w-[560px] overflow-hidden bg-white shadow-sm ring-1 ring-border ${pageAspect}`}
          >
            <iframe
              srcDoc={previewSrcDoc}
              sandbox="allow-same-origin"
              className="h-full w-full bg-white"
              title="Resume preview"
            />
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground p-6 text-center">
            {warning ?? 'Apply changes to see preview'}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <label htmlFor="export-template" className="text-xs uppercase tracking-wider text-muted-foreground">
            Template
          </label>
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger id="export-template" className="w-full mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TEMPLATE_OPTIONS.map((opt) => (
                <SelectItem key={opt.id} value={opt.id}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label htmlFor="export-filename" className="text-xs uppercase tracking-wider text-muted-foreground">
            Filename
          </label>
          <Input
            id="export-filename"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="firstname-lastname-company.pdf"
            className="mt-1"
          />
        </div>

        <Button
          onClick={onDownload}
          disabled={exportMut.isPending}
          className="w-full"
        >
          {exportMut.isPending ? 'Generating PDF…' : 'Download PDF'}
        </Button>
      </div>
    </aside>
  );
}
