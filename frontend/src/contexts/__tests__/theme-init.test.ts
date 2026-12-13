import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveInitialTheme } from '@/contexts/theme-context'
import { THEME_INIT_SCRIPT } from '@/lib/theme-init-script'

function mockSystem(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: dark && query.includes('dark') }))
  window.matchMedia = globalThis.matchMedia
}

function runInitScript(): string[] {
  document.documentElement.className = ''
  new Function(THEME_INIT_SCRIPT)()
  return [...document.documentElement.classList]
}

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
  vi.unstubAllGlobals()
})

describe.each([
  ['stored light beats system dark', 'light', true, 'light'],
  ['stored dark beats system light', 'dark', false, 'dark'],
  ['no stored value follows system dark', null, true, 'dark'],
  ['no stored value follows system light', null, false, 'light'],
  ['junk stored value falls back to system', 'blue', false, 'light'],
] as const)('%s', (_name, stored, systemDark, expected) => {
  it('React helper and inline head script agree', () => {
    if (stored) localStorage.setItem('prism-theme', stored)
    mockSystem(systemDark)

    expect(resolveInitialTheme()).toBe(expected)
    const classes = runInitScript()
    expect(classes).toContain(expected)
    expect(classes).toContain('js')
    expect(document.documentElement.getAttribute('data-theme')).toBe(expected)
  })
})
