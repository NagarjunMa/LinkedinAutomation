"use client"

import * as Dialog from '@radix-ui/react-dialog'
import { Menu, Moon, Sun, X } from 'lucide-react'
import React, { useRef, useState } from 'react'

import { useTheme } from '@/contexts/theme-context'
import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion'

import { MenuButton, NavBar } from './site-chrome/NavBar'
import { MenuOverlay, type NavigateHandler } from './site-chrome/MenuOverlay'

const SITE_WIDTH = 'mx-auto sm:w-[84%] lg:w-[80%] lg:max-w-[1600px]'

function samePageHash(href: string): string | null {
  const hashIndex = href.indexOf('#')
  if (hashIndex < 0) return null
  const path = href.slice(0, hashIndex) || '/'
  return path === window.location.pathname ? href.slice(hashIndex + 1) : null
}

export const Navigation: React.FC = () => {
  const [open, setOpen] = useState(false)
  const pendingHash = useRef<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { isDark, toggleTheme } = useTheme()
  const reduceMotion = useHydratedReducedMotion()

  const handleNavigate: NavigateHandler = (href, event) => {
    // Leave modified clicks (new tab or window) to the browser and keep the menu open.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    const hash = samePageHash(href)
    if (hash) {
      // Radix keeps the page scroll-locked until the dialog unmounts, so defer the scroll.
      event.preventDefault()
      pendingHash.current = hash
    }
    setOpen(false)
  }

  const handleCloseAutoFocus = (event: Event) => {
    const hash = pendingHash.current
    if (!hash) return
    pendingHash.current = null
    event.preventDefault()
    window.requestAnimationFrame(() => {
      window.history.pushState(null, '', `#${hash}`)
      document.getElementById(hash)?.scrollIntoView?.({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      })
      triggerRef.current?.focus({ preventScroll: true })
    })
  }

  const themeControl = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle theme"
      className="flex h-14 w-12 shrink-0 items-center justify-center text-foreground/60 transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
    >
      {isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
    </button>
  )

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <header className="fixed inset-x-0 top-4 z-[100] px-4 sm:top-6 sm:px-0 lg:top-12">
        <div className={SITE_WIDTH}>
          <NavBar
            themeControl={themeControl}
            menuControl={
              <Dialog.Trigger asChild>
                <MenuButton
                  ref={triggerRef}
                  aria-label="Open menu"
                  icon={<Menu size={18} aria-hidden="true" />}
                />
              </Dialog.Trigger>
            }
          />
        </div>
      </header>

      <MenuOverlay
        onNavigate={handleNavigate}
        onCloseAutoFocus={handleCloseAutoFocus}
        bar={
          <NavBar
            themeControl={themeControl}
            onBrandClick={event => handleNavigate('/', event)}
            menuControl={
              <Dialog.Close asChild>
                <MenuButton aria-label="Close menu" icon={<X size={18} aria-hidden="true" />} />
              </Dialog.Close>
            }
          />
        }
      />
    </Dialog.Root>
  )
}
