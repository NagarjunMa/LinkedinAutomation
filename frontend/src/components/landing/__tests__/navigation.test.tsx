import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Navigation } from '@/components/landing/Navigation'
import { LANDING_SECTIONS } from '@/components/landing/landing-sections'

const toggleThemeMock = vi.hoisted(() => vi.fn())

vi.mock('@/contexts/theme-context', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: toggleThemeMock }),
}))

vi.mock('@/hooks/use-hydrated-reduced-motion', () => ({
  useHydratedReducedMotion: () => true,
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const PRIMARY = [
  ["What's inside", '/#experience'],
  ['How it works', '/#how-it-works'],
  ["Will and won't", '/#principles'],
  ['Research', '/#research'],
  ['FAQ', '/#faq'],
] as const

describe('Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the bar with brand, ticker and a closed menu trigger', () => {
    render(<Navigation />)

    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'PrismPro home' })).toHaveAttribute('href', '/')
    expect(
      within(banner).getByText('Interviews before it writes · You approve every fact · Resume, LinkedIn and interview prep from one history'),
    ).toBeInTheDocument()
    expect(within(banner).getByRole('button', { name: 'Open menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the prism mark in the brand link without adding to its name', () => {
    render(<Navigation />)
    const brand = within(screen.getByRole('banner')).getByRole('link', { name: 'PrismPro home' })
    const mark = brand.querySelector('svg')

    expect(mark).toHaveAttribute('aria-hidden', 'true')
    expect(mark?.querySelectorAll('[data-part="band"]')).toHaveLength(3)
  })

  it('shows one static ticker message with no moving track (WCAG 2.2.2)', () => {
    const { container } = render(<Navigation />)

    expect(container.querySelector('.site-nav-ticker__track')).toBeNull()
    expect(container.querySelectorAll('.site-nav-ticker p')).toHaveLength(1)
  })

  it('opens a labelled full-screen menu with every site link', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })

    for (const [name, href] of PRIMARY) {
      expect(within(menu).getByRole('link', { name })).toHaveAttribute('href', href)
    }
    // /docs is closed during public preview, so the menu must not link to it.
    expect(within(menu).queryByRole('link', { name: 'Docs' })).not.toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Early access' })).toHaveAttribute('href', '/#early-access')
    expect(within(menu).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(within(menu).getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms')
    expect(within(menu).getByRole('link', { name: 'support@prismpro.live' })).toHaveAttribute(
      'href',
      'mailto:support@prismpro.live',
    )
    expect(within(menu).getByRole('link', { name: /join the preview/i })).toHaveAttribute('href', '/#early-access')
    expect(within(menu).getByRole('button', { name: 'Close menu' })).toBeInTheDocument()
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('dialog', { name: 'Site menu' })
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus())
  })

  it('closes after a menu link is chosen', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    await user.click(within(menu).getByRole('link', { name: 'FAQ' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('closes when the brand link inside the menu is chosen', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    await user.click(within(menu).getByRole('link', { name: 'PrismPro home' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('leaves modified clicks to the browser so a section can open in a new tab', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    const faq = within(menu).getByRole('link', { name: 'FAQ' })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })
    faq.dispatchEvent(click)

    expect(click.defaultPrevented).toBe(false)
    expect(screen.getByRole('dialog', { name: 'Site menu' })).toBeInTheDocument()
  })

  it('shows the default message in the side panel until a section is pointed at', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const panel = within(await screen.findByRole('dialog', { name: 'Site menu' })).getByRole('complementary', { name: 'Section preview' })

    expect(panel).toHaveTextContent('Make the work behind your resume visible.')
  })

  it('previews each section in the side panel while its link is hovered', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    const panel = within(menu).getByRole('complementary', { name: 'Section preview' })

    await user.hover(within(menu).getByRole('link', { name: "Will and won't" }))
    expect(panel).toHaveTextContent(LANDING_SECTIONS.principles.subtitle)
    expect(panel).toHaveTextContent(LANDING_SECTIONS.principles.label)

    await user.hover(within(menu).getByRole('link', { name: 'FAQ' }))
    expect(panel).toHaveTextContent(LANDING_SECTIONS.faq.subtitle)
    expect(panel).not.toHaveTextContent(LANDING_SECTIONS.principles.subtitle)

    // Leaving the list for the panel returns it to the default (Radix disables pointer events outside the dialog).
    await user.hover(panel)
    expect(panel).toHaveTextContent('Make the work behind your resume visible.')
    expect(within(panel).getByRole('link', { name: /join the preview/i })).toHaveAttribute('href', '/#early-access')
  })

  it('previews a section for keyboard users when its link receives focus', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    const panel = within(menu).getByRole('complementary', { name: 'Section preview' })

    within(menu).getByRole('link', { name: 'How it works' }).focus()
    await waitFor(() => expect(panel).toHaveTextContent(LANDING_SECTIONS['how-it-works'].subtitle))
    within(menu).getByRole('link', { name: 'Early access' }).focus()
    await waitFor(() => expect(panel).toHaveTextContent('Make the work behind your resume visible.'))
  })

  it('keeps account access closed during public preview', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('dialog', { name: 'Site menu' })

    expect(screen.queryByRole('link', { name: /sign in|log in|dashboard/i })).not.toBeInTheDocument()
  })

  it('toggles the theme from the bar', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Toggle theme' }))

    expect(toggleThemeMock).toHaveBeenCalledTimes(1)
  })
})
