import type { SVGProps } from 'react'

/**
 * Prism Pro mark: one beam enters the lit side face of a solid prism and leaves
 * the far face as ordered bands. Monochrome; tone stands in for the spectrum.
 *
 * Geometry is on a fixed grid (band 2 : gap 1, prism base = height, depth one
 * band pitch) and mirrors logos/final/*.svg. The mark paints with currentColor,
 * so it follows the surrounding text colour; tone classes swap the lit and
 * shaded faces between the light and dark themes.
 */

type Shape = { points: string; tone: string }
type Cut = { viewBox: string; width: number; height: number; side: Shape; front: Shape; beam: string; bands: Shape[] }

const SIDE_TONE = '[fill-opacity:0.5] dark:[fill-opacity:1]'
const FRONT_TONE = 'dark:[fill-opacity:0.58]'

const CUTS: Record<'full' | 'small', Cut> = {
  full: {
    viewBox: '0 0 60 33',
    width: 60,
    height: 33,
    side: { points: '33,3 27,0 12,30 18,33', tone: SIDE_TONE },
    front: { points: '33,3 48,33 18,33', tone: FRONT_TONE },
    beam: '0,17 16.264,17 14.264,21 0,21',
    bands: [
      { points: '36.236,5 60,5 60,9 38.236,9', tone: '' },
      { points: '39.236,11 60,11 60,15 41.236,15', tone: '[fill-opacity:0.84] dark:[fill-opacity:0.8]' },
      { points: '42.236,17 60,17 60,21 44.236,21', tone: '[fill-opacity:0.68] dark:[fill-opacity:0.62]' },
      { points: '45.236,23 60,23 60,27 47.236,27', tone: '[fill-opacity:0.52] dark:[fill-opacity:0.46]' },
      { points: '48.236,29 60,29 60,33 50.236,33', tone: '[fill-opacity:0.38] dark:[fill-opacity:0.32]' },
    ],
  },
  small: {
    viewBox: '0 0 20 10',
    width: 20,
    height: 10,
    side: { points: '11,1 9,0 4.5,9 6.5,10', tone: SIDE_TONE },
    front: { points: '11,1 15.5,10 6.5,10', tone: FRONT_TONE },
    beam: '0,5 5.382,5 4.382,7 0,7',
    bands: [
      { points: '12.618,2 20,2 20,4 13.618,4', tone: '' },
      { points: '14.118,5 20,5 20,7 15.118,7', tone: '[fill-opacity:0.7] dark:[fill-opacity:0.66]' },
      { points: '15.618,8 20,8 20,10 16.618,10', tone: '[fill-opacity:0.44] dark:[fill-opacity:0.4]' },
    ],
  },
}

type PrismMarkProps = Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'fill' | 'height' | 'width'> & {
  /** `full` for 48px and taller; `small` (three bands) for navigation sizes. */
  cut?: 'full' | 'small'
  /** Rendered height in pixels; width follows the cut's aspect ratio. Omit to size with CSS. */
  height?: number
  /** Accessible name. Omit when adjacent text already names the brand. */
  title?: string
}

export function PrismMark({ cut = 'full', height, title, ...props }: PrismMarkProps) {
  const shape = CUTS[cut]
  const size = height === undefined ? {} : { height, width: (height * shape.width) / shape.height }
  const a11y = title ? ({ role: 'img', 'aria-label': title } as const) : ({ 'aria-hidden': true } as const)

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={shape.viewBox} fill="currentColor" {...size} {...a11y} {...props}>
      <polygon data-part="side" points={shape.side.points} className={shape.side.tone} />
      <polygon data-part="front" points={shape.front.points} className={shape.front.tone} />
      {shape.bands.map((band) => (
        <polygon key={band.points} data-part="band" points={band.points} className={band.tone || undefined} />
      ))}
      <polygon data-part="beam" points={shape.beam} />
    </svg>
  )
}
