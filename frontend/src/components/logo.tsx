import Link from "next/link"

import { PrismMark } from "@/components/brand/prism-mark"

interface LogoProps {
  /** Mark height in pixels. */
  size?: number
  showText?: boolean
  className?: string
  href?: string
}

export function Logo({
  size = 32,
  showText = true,
  className = "",
  href
}: LogoProps) {
  const logoElement = (
    <div className={`flex items-center gap-3 text-foreground ${className}`}>
      <PrismMark
        cut={size >= 48 ? "full" : "small"}
        height={size}
        title={showText ? undefined : "Prism Pro"}
        className="shrink-0"
      />
      {showText && (
        <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-foreground">
          Prism Pro
        </span>
      )}
    </div>
  )

  if (href) {
    return (
      <Link href={href}>
        {logoElement}
      </Link>
    )
  }

  return logoElement
}
