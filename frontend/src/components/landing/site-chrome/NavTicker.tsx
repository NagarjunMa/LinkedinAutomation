import { TICKER_MESSAGE } from './site-links'

type NavTickerProps = {
  message?: string
}

/** Static status line. It used to scroll, but motion that cannot be paused fails WCAG 2.2.2. */
export function NavTicker({ message = TICKER_MESSAGE }: NavTickerProps) {
  return (
    <div className="site-nav-ticker flex h-full items-center justify-center overflow-hidden px-4">
      <p className="truncate text-[12px] font-semibold uppercase tracking-[0.02em] text-foreground/90">{message}</p>
    </div>
  )
}
