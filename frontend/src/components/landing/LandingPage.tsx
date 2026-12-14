"use client";

import React, { useEffect, useRef } from 'react';
import { motion, MotionConfig, type Variants } from 'framer-motion';
import {
  Check,
  Minus,
  FileText,
  MessagesSquare,
  ShieldCheck,
  Target,
  UserRoundCheck,
} from 'lucide-react';

import { Navigation } from '@/components/landing/Navigation';
import { SiteFooter } from '@/components/landing/site-chrome/SiteFooter';
import { FAQS } from '@/components/landing/landing-faq';
import { LANDING_SECTIONS, type LandingSectionCopy } from '@/components/landing/landing-sections';
import { BentoGrid } from '@/components/landing/BentoGrid';
import { WaitlistForm } from '@/components/landing/WaitlistForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/contexts/theme-context';
import { trackPublicPreviewEvent } from '@/lib/public-preview-analytics';
import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion';

/*
 * PrismPro landing direction
 * Purpose: introduce the in-development Career Evidence Coach and collect early interest.
 * Audience: students, new graduates, engineers, technical leaders, and career switchers.
 * Aesthetic: refined editorial minimalism — warm paper, ink, oversized condensed type,
 * asymmetric layouts, fine rules, and restrained motion.
 * Typography: Humane for the wordmark/display moments, editorial serif for section titles,
 * and a highly legible sans for body copy.
 * Motion: one staggered hero entrance, quiet scroll reveals, and reduced-motion parity.
 * Spatial system: generous whitespace with sticky editorial headings and structured proof panels.
 */

function useMotionVariants() {
  const reduce = useHydratedReducedMotion();

  const fadeIn: Variants = reduce
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.7, ease: [0.17, 0.55, 0.55, 1] },
        },
      };

  const fadeInUp: Variants = reduce
    ? { hidden: { opacity: 1, y: 0 }, visible: { opacity: 1, y: 0 } }
    : {
        hidden: { opacity: 0, y: 22 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.7, ease: [0.17, 0.55, 0.55, 1] },
        },
      };

  const staggerContainer: Variants = reduce
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { staggerChildren: 0.12, delayChildren: 0.05 },
        },
      };

  const scrollReveal: Variants = reduce
    ? { hidden: { opacity: 1, y: 0 }, visible: { opacity: 1, y: 0 } }
    : {
        hidden: { opacity: 0, y: 16 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.55, ease: 'easeOut' },
        },
      };

  return { fadeIn, fadeInUp, staggerContainer, scrollReveal };
}

const STAGES = [
  'Students and new graduates',
  'Early-career engineers',
  'Experienced and staff-level engineers',
  'Career switchers',
];

const PROBLEMS = [
  {
    marker: 'HIDDEN',
    title: 'Your documents capture only part of the work.',
    detail:
      'Ownership, decisions and constraints often surface only when someone asks the right follow-up question.',
  },
  {
    marker: 'GENERIC',
    title: 'Polished AI language can erase the person behind it.',
    detail:
      'When every candidate sounds strategic and high-impact, real technical evidence is harder to see.',
  },
  {
    marker: 'SPLIT',
    title: 'Resume, LinkedIn and interview stories drift apart.',
    detail:
      'They should all come from one truthful history, framed for each role.',
  },
];

const STEPS = [
  {
    icon: FileText,
    step: '01',
    title: 'Bring what you already have',
    desc: 'Upload a resume and, if you like, your LinkedIn profile PDF. Add a short introduction. Your documents are source material, not unquestioned truth.',
  },
  {
    icon: MessagesSquare,
    step: '02',
    title: 'Talk through the work behind the bullets',
    desc: 'PrismPro asks one focused question at a time about ownership, technical decisions, constraints, outcomes and proof.',
  },
  {
    icon: UserRoundCheck,
    step: '03',
    title: 'Decide what is true and usable',
    desc: 'Confirm, edit, reject, mark private or mark unavailable. Nothing becomes evidence until you approve it.',
  },
  {
    icon: Target,
    step: '04',
    title: 'Tailor to a real job.',
    desc: "Paste a job description. PrismPro shows which requirements your confirmed evidence supports and which it doesn't, then proposes resume changes you approve one by one. Export a PDF when you're done.",
  },
];

const WILL_DO = [
  'Ask one focused question at a time about your real work.',
  'Save only the facts you confirm, edit or keep private.',
  'Show which target requirements your evidence supports, and what is missing.',
  'Review your own LinkedIn profile PDF and suggest copy for you to apply yourself.',
];

const RESEARCH_SIGNALS = [
  {
    label: 'SIGNAL 01',
    title: 'Polished is not the same as distinctive.',
    body: 'Resumes can look interchangeable when ownership and proof are missing.',
  },
  {
    label: 'SIGNAL 02',
    title: 'The strongest evidence starts as a conversation.',
    body: 'Decisions, trade-offs and recovery stories rarely survive the first resume draft.',
  },
  {
    label: 'SIGNAL 03',
    title: 'Broad careers need focus, not erasure.',
    body: 'Experienced candidates need a clear target while keeping the full history that supports interviews.',
  },
];

const BOUNDARIES = [
  'Invent metrics, technologies, employers, ownership or outcomes.',
  'Ask for LinkedIn credentials, scrape a live profile or publish changes.',
  'Reduce your career to an unexplained resume or ATS score.',
  'Promise profile views, interviews, offers or employment outcomes.',
];

const labelStyle = (
  size: number,
  weight: number = 500,
  tracking: string = '0',
): React.CSSProperties => ({
  fontFamily: 'var(--font-geist-sans), sans-serif',
  fontSize: `${size}px`,
  fontWeight: weight,
  letterSpacing: tracking,
  lineHeight: 1.2,
});

const serifStyle = (
  size: string,
  weight: number = 400,
  tracking: string = '-0.02em',
  lineHeight: number = 1.12,
): React.CSSProperties => ({
  fontFamily: 'var(--font-fraunces), Georgia, serif',
  fontSize: size,
  fontWeight: weight,
  letterSpacing: tracking,
  lineHeight,
});

interface SplitHeadingProps {
  section: LandingSectionCopy;
}

const SplitHeading: React.FC<SplitHeadingProps> = ({ section: { number, label, lead, emphasis, subtitle } }) => (
  <div className="self-start lg:sticky lg:top-32">
    <div className="mb-8 uppercase text-foreground/75" style={labelStyle(13, 700, '0.2em')}>
      {number} / {label}
    </div>
    <h2
      className="mb-8 font-normal text-foreground"
      style={serifStyle('clamp(36px, 4vw, 60px)', 400, '-0.02em', 1.08)}
    >
      {lead} <em className="font-normal">{emphasis}</em>
    </h2>
    <p className="max-w-md text-foreground/75" style={{ fontSize: '20px', lineHeight: 1.6 }}>
      {subtitle}
    </p>
  </div>
);

export function LandingPage() {
  const { isDark } = useTheme();
  const { fadeInUp, staggerContainer, scrollReveal } = useMotionVariants();
  const reportedScrollDepths = useRef(new Set<number>());
  const viewport = { once: true, margin: '-80px' } as const;
  const borderFaint = 'border-foreground/10';

  useEffect(() => {
    let scheduled = false;
    const thresholds = [25, 50, 75, 100] as const;

    const reportScrollDepth = () => {
      scheduled = false;
      const scrollableHeight = document.documentElement.scrollHeight;
      if (scrollableHeight <= 0) return;

      const depth = Math.min(
        100,
        Math.round(((window.scrollY + window.innerHeight) / scrollableHeight) * 100),
      );
      thresholds.forEach((threshold) => {
        if (depth >= threshold && !reportedScrollDepths.current.has(threshold)) {
          reportedScrollDepths.current.add(threshold);
          trackPublicPreviewEvent({
            event_name: 'scroll_depth',
            scroll_depth: threshold,
          });
        }
      });
    };

    const onScroll = () => {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(reportScrollDepth);
    };

    reportScrollDepth();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Framer's media-query read can differ between SSR and hydration. Motion
  // reduction is applied through useHydratedReducedMotion after hydration.
  return (
    <MotionConfig reducedMotion="never">
      <div data-landing className="relative min-h-screen overflow-hidden bg-background text-foreground">
      <Navigation />

      <main>
        <section id="hero" className="relative min-h-screen pt-[var(--site-nav-offset)]">
          <div className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:28px_28px]" aria-hidden="true" />
          <div className="relative mx-auto grid min-h-[calc(100vh-var(--site-nav-offset))] max-w-[1400px] grid-cols-1 px-6 sm:px-8 lg:grid-cols-[0.92fr_1.08fr]">
            <motion.div
              initial={false}
              animate="visible"
              variants={staggerContainer}
              className="flex flex-col justify-center pb-4 pt-12 lg:order-2 lg:py-16 lg:pl-20"
            >
              <motion.span variants={fadeInUp} className="mb-5 uppercase text-foreground/70" style={labelStyle(12, 700, '0.22em')}>
                For engineers and technical job seekers
              </motion.span>
              <motion.h1
                variants={fadeInUp}
                className="mb-8 uppercase text-foreground [--hero-h1-size:clamp(88px,24vw,168px)] lg:[--hero-h1-size:clamp(76px,10.5vw,168px)]"
                style={{
                  fontFamily: 'var(--font-humane), sans-serif',
                  fontSize: 'var(--hero-h1-size)',
                  fontWeight: 540,
                  fontVariationSettings: '"wght" 540',
                  letterSpacing: '0.02em',
                  lineHeight: 0.77,
                }}
              >
                MAKE THE WORK<br />BEHIND YOUR<br />RESUME VISIBLE.
              </motion.h1>
              <motion.p
                variants={fadeInUp}
                className="max-w-xl border-l border-foreground/25 pl-5 text-foreground/70"
                style={{ fontSize: 'clamp(17px, 1.4vw, 21px)', lineHeight: 1.55 }}
              >
                Talk through your projects once. PrismPro turns the facts you approve into a
                tailored resume, LinkedIn suggestions and interview stories.
              </motion.p>
            </motion.div>
            <motion.div
              initial={false}
              animate="visible"
              variants={staggerContainer}
              className="flex flex-col justify-center border-foreground/10 py-12 lg:order-1 lg:border-r lg:py-16 lg:pr-12"
            >
              <motion.div variants={fadeInUp} className="mb-9 flex flex-wrap items-center gap-3">
                <Badge
                  variant="outline"
                  className="rounded-none border-foreground/25 px-3 py-1.5 uppercase text-foreground"
                  style={labelStyle(11, 700, '0.18em')}
                >
                  Private preview · Public access closed
                </Badge>
              </motion.div>

              <motion.p
                variants={fadeInUp}
                className="mb-10 max-w-[620px] text-foreground max-lg:order-1 max-lg:mb-7"
                style={{ fontSize: 'clamp(21px, 1.8vw, 28px)', lineHeight: 1.5 }}
              >
                PrismPro is the career-evidence coach for technical candidates. It uncovers
                the work your resume and LinkedIn miss, lets you verify every fact, and prepares
                role-aligned career material without inventing experience.
              </motion.p>

              <motion.div variants={fadeInUp} className="mb-7 max-w-[640px] max-lg:mt-2">
                <WaitlistForm compact formLabel="Join the PrismPro preview from the hero" />
              </motion.div>

              <motion.div variants={fadeInUp} className="mb-8 max-lg:order-1">
                <Button
                  asChild
                  variant="outline"
                  className="h-auto min-h-12 rounded-none border-foreground/45 bg-transparent px-7 py-3.5 text-foreground shadow-none hover:bg-foreground/5 hover:text-foreground focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:ring-0"
                  style={labelStyle(13, 700, '0.13em')}
                >
                  <a href="#how-it-works">See how it works</a>
                </Button>
              </motion.div>
            </motion.div>

          </div>
        </section>

        <section aria-label="People PrismPro is built for" className={`overflow-hidden border-y ${borderFaint} py-8`}>
          <div className="flex items-center gap-10">
            <span className="shrink-0 pl-8 uppercase text-foreground/70" style={labelStyle(11, 700, '0.2em')}>
              BUILT FOR
            </span>
            <div className="overflow-hidden">
              <div className="flex w-max gap-12 whitespace-nowrap pr-12 motion-safe:animate-[marquee_32s_linear_infinite] motion-safe:hover:[animation-play-state:paused]">
                {[...STAGES, ...STAGES].map((stage, index) => (
                  // The second pass only makes the loop seamless; keep it out of the accessibility tree.
                  <span
                    key={`${stage}-${index}`}
                    aria-hidden={index >= STAGES.length ? true : undefined}
                    className="uppercase text-foreground/70"
                    style={labelStyle(15, 700, '0.08em')}
                  >
                    {stage}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="product-vision" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS['product-vision']} />
              </motion.div>

              <div className="divide-y divide-foreground/10 border border-foreground/10">
                {PROBLEMS.map(({ marker, title, detail }, index) => (
                  <motion.div
                    key={marker}
                    data-reveal
                    initial="hidden"
                    whileInView="visible"
                    variants={scrollReveal}
                    viewport={viewport}
                    transition={{ delay: index * 0.08 }}
                    className="p-8 transition-colors hover:bg-foreground/[0.025] sm:p-10"
                  >
                    <span className="mb-5 block text-foreground/70" style={labelStyle(11, 700, '0.2em')}>{marker}</span>
                    <h3 className="mb-4 max-w-2xl text-foreground" style={serifStyle('clamp(25px, 2.8vw, 40px)', 400)}>{title}</h3>
                    <p className="max-w-2xl text-foreground/70" style={{ fontSize: '18px', lineHeight: 1.7 }}>{detail}</p>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="experience" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS.experience} />
              </motion.div>
              <BentoGrid isDark={isDark} />
            </div>
          </div>
        </section>

        <section id="how-it-works" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS['how-it-works']} />
              </motion.div>

              <div className="divide-y divide-foreground/10 border border-foreground/10">
                {STEPS.map(({ icon: Icon, step, title, desc }, index) => (
                  <motion.div
                    key={step}
                    data-reveal
                    initial="hidden"
                    whileInView="visible"
                    variants={scrollReveal}
                    viewport={viewport}
                    transition={{ delay: index * 0.08 }}
                    className="group flex flex-col items-start gap-4 p-7 transition-colors hover:bg-foreground/[0.025] sm:flex-row sm:gap-7 sm:p-9"
                  >
                    <div className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center border border-foreground/20 group-hover:border-foreground/40">
                      <Icon size={19} strokeWidth={1.35} aria-hidden="true" />
                    </div>
                    <div className="w-full flex-1">
                      <div className="mb-3 flex items-start justify-between gap-5">
                        <h3 className="text-foreground" style={serifStyle('clamp(21px, 2vw, 29px)', 400)}>{title}</h3>
                        <span className="text-foreground/70" style={serifStyle('32px', 400)}>{step}</span>
                      </div>
                      <p className="text-foreground/70" style={{ fontSize: '18px', lineHeight: 1.7 }}>{desc}</p>
                    </div>
                  </motion.div>
                ))}
                <div className="p-7 sm:p-9">
                  <a
                    href="#early-access"
                    className="inline-flex min-h-11 items-center gap-2 text-foreground underline underline-offset-4 hover:no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    style={labelStyle(14, 700, '0.08em')}
                  >
                    Join the preview <span aria-hidden="true">→</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="principles" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS.principles} />
              </motion.div>

              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport} className="grid grid-cols-1 border border-foreground/10 md:grid-cols-2">
                <div className="border-b border-foreground/10 md:border-b-0 md:border-r">
                  <span className="block border-b border-foreground/10 p-6 uppercase text-foreground/70 sm:px-8" style={labelStyle(11, 700, '0.2em')}>PRISMPRO WILL</span>
                  <ul className="divide-y divide-foreground/10">
                    {WILL_DO.map((item) => (
                      <li key={item} className="flex items-start gap-4 p-6 sm:px-8">
                        <Check size={17} className="mt-1 shrink-0 text-foreground/70" strokeWidth={1.5} aria-hidden="true" />
                        <span className="text-foreground/75" style={{ fontSize: '17px', lineHeight: 1.6 }}>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <span className="block border-b border-foreground/10 p-6 uppercase text-foreground/70 sm:px-8" style={labelStyle(11, 700, '0.2em')}>PRISMPRO WON&apos;T</span>
                  <ul className="divide-y divide-foreground/10">
                    {BOUNDARIES.map((boundary) => (
                      <li key={boundary} className="flex items-start gap-4 p-6 sm:px-8">
                        <Minus size={17} className="mt-1 shrink-0 text-foreground/60" strokeWidth={1.5} aria-hidden="true" />
                        <span className="text-foreground/75" style={{ fontSize: '17px', lineHeight: 1.6 }}>{boundary}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        <section id="research" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS.research} />
              </motion.div>

              <div className="grid grid-cols-1 border-l border-t border-foreground/10 lg:grid-cols-3">
                {RESEARCH_SIGNALS.map(({ label, title, body }, index) => (
                  <motion.div
                    key={label}
                    data-reveal
                    initial="hidden"
                    whileInView="visible"
                    variants={scrollReveal}
                    viewport={viewport}
                    transition={{ delay: index * 0.06 }}
                    className="border-b border-r border-foreground/10 p-8 transition-colors hover:bg-foreground/[0.025]"
                  >
                    <div>
                      <span className="mb-8 block text-foreground/70" style={labelStyle(11, 700, '0.2em')}>{label}</span>
                      <h3 className="mb-5 text-foreground" style={serifStyle('clamp(23px, 2.2vw, 31px)', 400)}>{title}</h3>
                      <p className="text-foreground/70" style={{ fontSize: '17px', lineHeight: 1.7 }}>{body}</p>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className={`scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} py-16 sm:py-28 lg:py-32`}>
          <div className="mx-auto max-w-[1400px] px-6 sm:px-8">
            <div className="grid grid-cols-1 gap-16 lg:grid-cols-[480px_1fr] lg:gap-24">
              <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport}>
                <SplitHeading section={LANDING_SECTIONS.faq} />
              </motion.div>

              <div className="divide-y divide-foreground/10 border-y border-foreground/10">
                {FAQS.map(({ q, a }, index) => (
                  <motion.details
                    key={q}
                    data-reveal
                    initial="hidden"
                    whileInView="visible"
                    variants={scrollReveal}
                    viewport={viewport}
                    transition={{ delay: index * 0.04 }}
                    className="group py-7"
                  >
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 text-foreground marker:content-none">
                      <span style={serifStyle('clamp(20px, 1.8vw, 26px)', 400)}>{q}</span>
                      <span className="relative h-5 w-5 shrink-0" aria-hidden="true">
                        <span className="absolute left-0 top-1/2 h-px w-5 bg-foreground/50" />
                        <span className="absolute left-1/2 top-0 h-5 w-px bg-foreground/50 transition-transform group-open:rotate-90" />
                      </span>
                    </summary>
                    <p className="max-w-3xl pb-2 pt-5 text-foreground/70" style={{ fontSize: '17px', lineHeight: 1.75 }}>{a}</p>
                  </motion.details>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="early-access" className={`relative scroll-mt-[var(--site-nav-offset)] border-t ${borderFaint} bg-foreground/[0.025] px-6 py-32 sm:px-8 lg:py-40`}>
          <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(to_right,currentColor_1px,transparent_1px),linear-gradient(to_bottom,currentColor_1px,transparent_1px)] [background-size:48px_48px]" aria-hidden="true" />
          <motion.div data-reveal initial="hidden" whileInView="visible" variants={scrollReveal} viewport={viewport} className="relative mx-auto max-w-[1100px] text-center">
            <Badge variant="outline" className="mb-8 rounded-none border-foreground/25 px-3 py-1.5 uppercase text-foreground" style={labelStyle(11, 700, '0.18em')}>
              Private preview
            </Badge>
            <h2 className="mb-8 text-foreground" style={serifStyle('clamp(46px, 7vw, 104px)', 400, '-0.025em')}>
              Your career is bigger than the document trying to explain it.
            </h2>
            <p className="mx-auto mb-10 max-w-2xl text-foreground/70" style={{ fontSize: 'clamp(18px, 1.8vw, 23px)', lineHeight: 1.6 }}>
              Tell us your target role, career stage and the part of your experience that is hardest to communicate. We use that context to shape the preview.
            </p>
            <div className="mx-auto max-w-3xl border border-foreground/15 bg-background/75 p-6 backdrop-blur-sm sm:p-9">
              <WaitlistForm formLabel="Join the PrismPro preview from the final call to action" />
            </div>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-foreground/70" style={labelStyle(11, 650, '0.08em')}>
              <span className="inline-flex items-center gap-2"><ShieldCheck size={14} aria-hidden="true" /> You approve every fact</span>
            </div>
          </motion.div>
        </section>
      </main>

      <SiteFooter />

      <style jsx global>{`
        @keyframes marquee {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }

        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
        }
      `}</style>
      </div>
    </MotionConfig>
  );
}
