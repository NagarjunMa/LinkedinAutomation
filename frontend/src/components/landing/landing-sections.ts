/**
 * Copy for the landing section headings. The landing page renders every heading from here, and
 * the site menu previews the sections it links to, so both read from this single source.
 */
export type LandingSectionCopy = {
  readonly number: string;
  readonly label: string;
  /** Heading text before the emphasised ending. */
  readonly lead: string;
  /** Emphasised ending of the heading, rendered in italics on the landing page. */
  readonly emphasis: string;
  readonly subtitle: string;
};

export const LANDING_SECTIONS = {
  'product-vision': {
    number: '01',
    label: 'THE GAP',
    lead: 'Your experience is not the same as what your application',
    emphasis: 'shows.',
    subtitle: 'PrismPro helps you explain the work you did, using only facts you have confirmed.',
  },
  experience: {
    number: '02',
    label: "WHAT'S INSIDE",
    lead: 'A workspace for the evidence behind the',
    emphasis: 'document.',
    subtitle: 'Screens from the current build. Public sign-up is closed.',
  },
  'how-it-works': {
    number: '03',
    label: 'HOW IT WORKS',
    lead: 'From scattered details to a story you can',
    emphasis: 'defend.',
    subtitle: 'PrismPro interviews you before it writes, and you decide what counts as evidence.',
  },
  principles: {
    number: '04',
    label: "WILL AND WON'T",
    lead: 'Useful AI needs a clear line it will',
    emphasis: 'not cross.',
    subtitle: 'Some limits are features. They protect your credibility, your privacy and the work you actually did.',
  },
  research: {
    number: '05',
    label: 'WHAT SHAPED IT',
    lead: 'Built from real problems, not invented',
    emphasis: 'proof.',
    subtitle: 'Shaped by conversations with candidates and recruiters. Join the preview to be one of them.',
  },
  faq: {
    number: '06',
    label: 'FAQ',
    lead: 'The product is early. The answers should still be',
    emphasis: 'clear.',
    subtitle: 'What PrismPro does today, what is closed, and what it will never promise.',
  },
} as const satisfies Record<string, LandingSectionCopy>;

export type LandingSectionId = keyof typeof LANDING_SECTIONS;
