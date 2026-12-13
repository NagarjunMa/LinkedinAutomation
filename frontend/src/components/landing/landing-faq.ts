export interface LandingFaq {
  q: string
  a: string
}

export const FAQS: readonly LandingFaq[] = [
  {
    q: 'What is Prism Pro becoming?',
    a: 'Prism Pro is becoming a career-evidence coach for technical candidates. It is designed to uncover truthful work evidence, help you confirm what may be used, and create role-aligned resume, LinkedIn, and interview material from that confirmed evidence.',
  },
  {
    q: 'Can I create an account or enter the dashboard today?',
    a: 'Not yet. Prism Pro is currently in product development, and public account creation and dashboard access are intentionally closed. This site is a preview of the product direction.',
  },
  {
    q: 'Who is it being built for?',
    a: 'The first experience is being designed for students, new graduates, engineers, technical professionals, career switchers, and returning professionals. The questions and evidence priorities will adapt to career stage and target role.',
  },
  {
    q: 'Do I need a finished resume to use it?',
    a: 'No. A resume will be recommended because it gives the interview useful context, but it will not be required. A short introduction and a target role can start the evidence conversation.',
  },
  {
    q: 'How will the LinkedIn review work?',
    a: 'You will be able to upload the PDF generated from your own LinkedIn profile. Prism Pro will compare that snapshot with confirmed evidence and a target role, then prepare copy-ready recommendations for you to review. It will not access or edit your live account.',
  },
  {
    q: 'Will Prism Pro generate achievements for me?',
    a: 'It may help express approved facts more clearly, but it is not designed to manufacture achievements. Evidence starts as proposed, and factual career material can use only evidence that you have confirmed and kept non-private.',
  },
  {
    q: 'Will it guarantee that I pass an ATS or get interviews?',
    a: 'No. Prism Pro can help with truthful communication, role alignment, defensibility, and document parseability. Hiring outcomes also depend on role fit, market conditions, timing, application channel, and employer decisions.',
  },
  {
    q: 'What happens when I join the private preview?',
    a: 'You will join the research and early-access list. No application account will be created. We may contact you about product interviews, prototype feedback, or private-preview availability.',
  },
];
