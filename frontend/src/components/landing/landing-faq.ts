export interface LandingFaq {
  q: string
  a: string
}

export const FAQS: readonly LandingFaq[] = [
  {
    q: 'What is PrismPro?',
    a: 'PrismPro is a career-evidence coach for technical candidates. It interviews you about your work, saves only the facts you confirm, and uses them to tailor your resume, review your LinkedIn PDF and prepare interview stories.',
  },
  {
    q: 'Can I create an account or enter the dashboard today?',
    a: 'Not yet. The product is built, but public account creation and dashboard access are closed during the private preview.',
  },
  {
    q: 'Who is it for?',
    a: 'Engineers and technical job seekers, from students to staff level, including career switchers and people returning to work. The questions adapt to your career stage and target role.',
  },
  {
    q: 'Do I need a finished resume to use it?',
    a: 'No. A resume gives the interview useful context, but a short introduction and a target role can start the conversation.',
  },
  {
    q: 'How does the LinkedIn review work?',
    a: 'You upload the PDF exported from your own LinkedIn profile. PrismPro compares it with your confirmed evidence and target role, then suggests copy for you to review. It never asks for your LinkedIn login and never touches your live account.',
  },
  {
    q: 'What if the AI gets something wrong?',
    a: 'Every proposed fact starts as a suggestion. You confirm it, edit it or reject it before it can appear in anything PrismPro writes. Nothing you reject or mark private is used.',
  },
  {
    q: 'Will PrismPro generate achievements for me?',
    a: 'It can help express approved facts more clearly, but it does not manufacture achievements. Factual career material uses only evidence you have confirmed and kept non-private.',
  },
  {
    q: 'Will it guarantee that I pass an ATS or get interviews?',
    a: 'No. PrismPro can help with truthful communication, role alignment and defensibility. Hiring outcomes also depend on role fit, market conditions, timing and employer decisions.',
  },
  {
    q: 'What happens when I join the preview?',
    a: 'You join the research and early-access list. No application account is created. We may contact you about product interviews, feedback or preview availability.',
  },
];
