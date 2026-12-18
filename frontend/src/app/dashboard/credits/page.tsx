"use client";
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCreditsBalance } from '@/hooks/use-credits';
import { GuideItems, GuideNotes, GuidePanel } from '@/components/guide/guide-panel';
import { CREDIT_COSTS, CREDIT_NOTES } from '@/lib/guide-content';

export default function CreditsPage() {
  const { data, isLoading, error } = useCreditsBalance();

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Credits</h1>
      </header>
      <Card>
        <CardHeader><CardTitle>Balance</CardTitle></CardHeader>
        <CardContent>
          {isLoading && <p className="text-sm opacity-60">Loading…</p>}
          {error && <p className="text-sm text-red-500">{(error as Error).message}</p>}
          {data && (
            <p className="text-4xl font-bold" data-testid="credits-balance">{data.balance}</p>
          )}
        </CardContent>
      </Card>
      <GuidePanel id="credits" title="What uses credits">
        <GuideItems items={CREDIT_COSTS} />
        <GuideNotes notes={CREDIT_NOTES} />
      </GuidePanel>
    </div>
  );
}
