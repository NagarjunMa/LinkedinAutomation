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
    subtitle: 'Prism Pro is being built to close the communication gap without crossing the truth boundary.',
  },
  'how-it-works': {
    number: '02',
    label: 'PLANNED EXPERIENCE',
    lead: 'From scattered details to a',
    emphasis: 'defensible story.',
    subtitle: 'The product will interview before it writes, and the candidate—not the model—will decide what becomes career evidence.',
  },
  experience: {
    number: '03',
    label: 'PRODUCT PREVIEW',
    lead: 'A workspace for the evidence behind the',
    emphasis: 'document.',
    subtitle: 'These concept panels show the planned experience. They are product direction—not a claim that public access is already available.',
  },
  principles: {
    number: '04',
    label: 'PRODUCT PRINCIPLES',
    lead: 'Useful AI needs a clear line it will',
    emphasis: 'not cross.',
    subtitle: 'The differentiator is not more generated text. It is better evidence, explicit candidate control, and transparent boundaries.',
  },
  research: {
    number: '05',
    label: 'WHAT SHAPED IT',
    lead: 'Built from observed problems, not invented',
    emphasis: 'proof.',
    subtitle: 'Prism Pro is being shaped by qualitative candidate and recruiter discovery. These are directional research signals, not customer results or hiring statistics.',
  },
  boundary: {
    number: '06',
    label: 'THE BOUNDARY',
    lead: 'Career support without career',
    emphasis: 'fiction.',
    subtitle: 'Some product limits are features. They protect your credibility, your privacy, and the value of the work you actually did.',
  },
  faq: {
    number: '07',
    label: 'FAQ',
    lead: 'The product is early. The answers should still be',
    emphasis: 'clear.',
    subtitle: 'What Prism Pro is becoming, what is deliberately unavailable today, and what the product will never promise.',
  },
} as const satisfies Record<string, LandingSectionCopy>;

export type LandingSectionId = keyof typeof LANDING_SECTIONS;
