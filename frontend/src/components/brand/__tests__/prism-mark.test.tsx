import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PrismMark } from '@/components/brand/prism-mark'
import { Logo } from '@/components/logo'

describe('PrismMark', () => {
  it('draws the full cut as a prism, five bands and one beam', () => {
    const { container } = render(<PrismMark />)
    const svg = container.querySelector('svg')

    expect(svg).toHaveAttribute('viewBox', '0 0 60 33')
    expect(svg?.querySelectorAll('[data-part="band"]')).toHaveLength(5)
    expect(svg?.querySelectorAll('[data-part="beam"]')).toHaveLength(1)
    expect(svg?.querySelectorAll('[data-part="side"], [data-part="front"]')).toHaveLength(2)
  })

  it('draws the small cut with three bands', () => {
    const { container } = render(<PrismMark cut="small" />)
    const svg = container.querySelector('svg')

    expect(svg).toHaveAttribute('viewBox', '0 0 20 10')
    expect(svg?.querySelectorAll('[data-part="band"]')).toHaveLength(3)
  })

  it('is decorative by default and named when given a title', () => {
    const { container, rerender } = render(<PrismMark />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')

    rerender(<PrismMark title="Prism Pro" />)
    expect(screen.getByRole('img', { name: 'Prism Pro' })).toBeInTheDocument()
  })

  it('inherits the surrounding text colour', () => {
    const { container } = render(<PrismMark />)
    expect(container.querySelector('svg')).toHaveAttribute('fill', 'currentColor')
  })
})

describe('Logo', () => {
  it('renders the vector mark, not the legacy raster image', () => {
    const { container } = render(<Logo size={48} showText={false} />)

    expect(screen.getByRole('img', { name: 'Prism Pro' })).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).toHaveAttribute('height', '48')
  })

  it('shows the wordmark when asked', () => {
    render(<Logo />)
    expect(screen.getByText('Prism Pro')).toBeInTheDocument()
  })
})
