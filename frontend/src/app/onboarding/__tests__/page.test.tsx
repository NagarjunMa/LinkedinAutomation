import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
const mocks = vi.hoisted(() => ({
  user: { id: 'user-1' as string | undefined, user_metadata: { full_name: 'Synthetic Person' } },
  router: { push: vi.fn() },
  updateUser: vi.fn(),
  savePreferences: vi.fn(),
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: mocks.user, refreshUser: vi.fn() }) }));
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }));
vi.mock('@/lib/supabase', () => ({ createClient: () => ({ auth: { updateUser: mocks.updateUser } }) }));
vi.mock('@/app/lib/api/profile', () => ({ profileApi: { savePreferences: mocks.savePreferences } }));
import OnboardingPage from '../page';

it('keeps step navigation while explaining factual limits instead of keyword-density or ATS-score promises', () => {
  const { container } = render(<OnboardingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(/does not predict employer screening rules/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Target Role *'), { target: { value: 'Engineer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(/does not establish skills or seniority/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Degree *'), { target: { value: 'Computer Science' } });
  fireEvent.change(screen.getByLabelText('Institution *'), { target: { value: 'Synthetic University' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(/Accept only suggestions supported by your actual experience/)).toBeInTheDocument();
  expect(container).not.toHaveTextContent(/ATS score|keyword density/);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Degree *')).toHaveValue('Computer Science');
});

function finishOnboarding(market: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.change(screen.getByLabelText('Target Role *'), { target: { value: '  Staff Engineer ' } });
  fireEvent.change(screen.getByLabelText('Target Market'), { target: { value: market } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.change(screen.getByLabelText('Degree *'), { target: { value: 'Computer Science' } });
  fireEvent.change(screen.getByLabelText('Institution *'), { target: { value: 'Synthetic University' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByLabelText(/I agree to the Terms/));
  fireEvent.click(screen.getByRole('button', { name: 'Enter Prism Pro' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.id = 'user-1';
  mocks.updateUser.mockResolvedValue({ error: null });
  mocks.savePreferences.mockResolvedValue({});
});

it('saves the target role and market to the profile after onboarding', async () => {
  render(<OnboardingPage />);
  finishOnboarding('India');
  await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/dashboard'));
  expect(mocks.savePreferences).toHaveBeenCalledWith('user-1', { desired_roles: ['Staff Engineer'], target_market: 'IN' });
});

it('leaves the market out of the profile save when Both is chosen', async () => {
  render(<OnboardingPage />);
  finishOnboarding('Both');
  await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/dashboard'));
  expect(mocks.savePreferences).toHaveBeenCalledWith('user-1', { desired_roles: ['Staff Engineer'] });
});

it('still finishes without an error when the profile save fails', async () => {
  mocks.savePreferences.mockRejectedValue(new Error('down'));
  render(<OnboardingPage />);
  finishOnboarding('USA');
  await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/dashboard'));
  expect(screen.queryByText(/Failed to complete setup/)).not.toBeInTheDocument();
});

it('says what the name and the target are used for', () => {
  render(<OnboardingPage />);
  expect(screen.getByText('Your name is shown in the app. It is compared with the name on your resume so we can point out a difference. It is not sent to the AI.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(/The resume check judges your resume against this role and market\. Change them any time in Profile\./)).toBeInTheDocument();
});

it('explains that Both saves no single market, only for Both', () => {
  render(<OnboardingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  const select = screen.getByLabelText('Target Market');
  const help = /Both: no single market is saved\. The resume check starts with US; choose one any time in Profile\./;
  expect(screen.queryByText(help)).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: 'Both' } });
  const line = screen.getByText(help);
  expect(select).toHaveAttribute('aria-describedby', line.id);
  fireEvent.change(select, { target: { value: 'India' } });
  expect(screen.queryByText(help)).not.toBeInTheDocument();
  expect(select).not.toHaveAttribute('aria-describedby');
});

it('still finishes and skips the profile save when there is no user id', async () => {
  mocks.user.id = undefined;
  render(<OnboardingPage />);
  finishOnboarding('India');
  await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/dashboard'));
  expect(mocks.savePreferences).not.toHaveBeenCalled();
});
