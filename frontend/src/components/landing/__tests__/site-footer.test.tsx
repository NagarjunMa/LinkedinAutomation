import { render, screen, within } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SiteFooter } from '@/components/landing/site-chrome/SiteFooter'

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

describe('SiteFooter', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is the contentinfo landmark with a headline and early-access call to action', () => {
    render(<SiteFooter />)

    const footer = screen.getByRole('contentinfo')
    expect(within(footer).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(footer).getByText('Start with the work behind your resume.')).toBeInTheDocument()
    expect(within(footer).getByRole('link', { name: /join the preview/i })).toHaveAttribute('href', '/#early-access')
  })

  it('groups links under Product, Resources, Legal and Contact', () => {
    render(<SiteFooter />)

    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(within(nav).queryAllByRole('heading')).toHaveLength(0)
    for (const label of ['Product', 'Resources', 'Legal', 'Contact']) {
      expect(within(nav).getByText(label).tagName).toBe('P')
    }
    expect(within(nav).getByRole('link', { name: 'How it works' })).toHaveAttribute('href', '/#how-it-works')
    expect(within(nav).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/#faq')
    expect(within(nav).queryByRole('link', { name: 'Docs' })).not.toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Early access' })).toHaveAttribute('href', '/#early-access')
    expect(within(nav).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(within(nav).getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms')
    expect(within(nav).getByRole('link', { name: 'support@prismpro.live' })).toHaveAttribute(
      'href',
      'mailto:support@prismpro.live',
    )
  })

  it('renders the PrismPro wordmark as one labelled image', () => {
    render(<SiteFooter />)

    expect(screen.getByRole('img', { name: 'PrismPro' })).toBeInTheDocument()
  })

  it('shows the current year in the copyright line', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-03-01T12:00:00Z'))

    render(<SiteFooter />)

    expect(screen.getByText('© 2027 PrismPro. All rights reserved.')).toBeInTheDocument()
  })

  it('does not expose account sign-in during public preview', () => {
    render(<SiteFooter />)

    expect(screen.queryByRole('link', { name: /sign in|log in|dashboard/i })).not.toBeInTheDocument()
  })
})
