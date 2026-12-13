import type { LandingSectionId } from '../landing-sections';

export type SiteLink = {
  readonly label: string;
  readonly href: string;
  /** Landing section previewed in the menu side panel while this link is hovered or focused. */
  readonly section?: LandingSectionId;
};

export type SiteLinkGroup = {
  readonly heading: string;
  readonly links: readonly SiteLink[];
};

export const EARLY_ACCESS_HREF = '/#early-access';
export const CONTACT_EMAIL = 'support@prismpro.live';
export const TICKER_MESSAGE = 'Private preview · Product in development';

export const PRIMARY_LINKS: readonly SiteLink[] = [
  { label: 'How it works', href: '/#how-it-works', section: 'how-it-works' },
  { label: "What you'll get", href: '/#experience', section: 'experience' },
  { label: 'Principles', href: '/#principles', section: 'principles' },
  { label: 'Research', href: '/#research', section: 'research' },
  { label: 'FAQ', href: '/#faq', section: 'faq' },
];

export const RESOURCE_LINKS: readonly SiteLink[] = [
  { label: 'Docs', href: '/docs' },
  { label: 'Early access', href: EARLY_ACCESS_HREF },
];

export const LEGAL_LINKS: readonly SiteLink[] = [
  { label: 'Privacy policy', href: '/privacy-policy' },
  { label: 'Terms of service', href: '/terms' },
];

export const FOOTER_GROUPS: readonly SiteLinkGroup[] = [
  { heading: 'Product', links: PRIMARY_LINKS },
  { heading: 'Resources', links: RESOURCE_LINKS },
  { heading: 'Legal', links: LEGAL_LINKS },
];
