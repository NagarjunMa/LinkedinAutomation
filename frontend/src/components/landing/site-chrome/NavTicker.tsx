import { TICKER_MESSAGE } from './site-links'

const REPEAT = 4

type NavTickerProps = {
  message?: string
}

export function NavTicker({ message = TICKER_MESSAGE }: NavTickerProps) {
  const group = (copy: 'a' | 'b') =>
    Array.from({ length: REPEAT }, (_, index) => (
      <span key={`${copy}-${index}`} className="px-6 sm:px-8">
        {message}
      </span>
    ))

  return (
    <div className="site-nav-ticker relative flex h-full items-center overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      <p className="sr-only">{message}</p>
      <div
        className="site-nav-ticker__track flex shrink-0 whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.02em] text-foreground/90"
        aria-hidden="true"
      >
        {group('a')}
        {group('b')}
      </div>
    </div>
  )
}
