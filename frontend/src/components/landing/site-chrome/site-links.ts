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
export const TICKER_MESSAGE = 'Interviews before it writes · You approve every fact · Resume, LinkedIn and interview prep from one history';

export const PRIMARY_LINKS: readonly SiteLink[] = [
  { label: "What's inside", href: '/#experience', section: 'experience' },
  { label: 'How it works', href: '/#how-it-works', section: 'how-it-works' },
  { label: "Will and won't", href: '/#principles', section: 'principles' },
  { label: 'Research', href: '/#research', section: 'research' },
  { label: 'FAQ', href: '/#faq', section: 'faq' },
];

// Mirrors isPublicPreviewOnly() but reads the NEXT_PUBLIC copy, which server and browser share.
const PREVIEW_ONLY = process.env.NEXT_PUBLIC_PRISM_PRO_PUBLIC_PREVIEW_ONLY !== 'false';

// /docs redirects to the landing page while the product is in public preview, so omit the dead link.
export const RESOURCE_LINKS: readonly SiteLink[] = [
  ...(PREVIEW_ONLY ? [] : [{ label: 'Docs', href: '/docs' }]),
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
