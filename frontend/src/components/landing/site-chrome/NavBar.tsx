import React from 'react'
import Link from 'next/link'

import { NavTicker } from './NavTicker'

function PrismGlyph() {
  return (
    <span
      className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-foreground/50"
      aria-hidden="true"
    >
      <span className="absolute h-3.5 w-px bg-foreground/60" />
    </span>
  )
}

type MenuButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: React.ReactNode
}

export const MenuButton = React.forwardRef<HTMLButtonElement, MenuButtonProps>(function MenuButton(
  { icon, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`flex h-14 min-w-0 flex-1 items-center justify-between gap-3 pl-4 pr-4 text-[12px] font-semibold uppercase text-foreground transition-colors hover:bg-foreground/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground sm:pl-6 ${className ?? ''}`}
      {...props}
    >
      <span aria-hidden="true">Menu</span>
      {icon}
    </button>
  )
})

type NavBarProps = {
  menuControl: React.ReactNode
  themeControl: React.ReactNode
  onBrandClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void
}

export function NavBar({ menuControl, themeControl, onBrandClick }: NavBarProps) {
  return (
    <div className="grid grid-cols-2 border border-foreground/15 bg-background/85 backdrop-blur-md sm:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
      <Link
        href="/"
        aria-label="Prism Pro home"
        onClick={onBrandClick}
        className="flex h-14 min-w-0 items-center gap-3 px-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground sm:px-6"
      >
        <PrismGlyph />
        <span className="flex min-w-0 flex-col leading-none" aria-hidden="true">
          <span className="truncate text-[12px] font-semibold uppercase text-foreground">Prism Pro</span>
          <span className="mt-1 truncate text-[10px] text-foreground/60">Career Evidence Coach</span>
        </span>
      </Link>

      <div className="order-last col-span-2 h-14 min-w-0 border-t border-foreground/15 sm:order-none sm:col-span-1 sm:border-l sm:border-t-0">
        <NavTicker />
      </div>

      <div className="flex h-14 min-w-0 items-center border-l border-foreground/15">
        {themeControl}
        <span className="h-full w-px bg-foreground/15" aria-hidden="true" />
        {menuControl}
      </div>
    </div>
  )
}
