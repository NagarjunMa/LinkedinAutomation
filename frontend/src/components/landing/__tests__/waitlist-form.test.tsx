import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { WaitlistForm } from '@/components/landing/WaitlistForm'


const submitWaitlistMock = vi.hoisted(() => vi.fn())
const trackPublicPreviewEventMock = vi.hoisted(() => vi.fn())

vi.mock('@/app/lib/api/waitlist', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/app/lib/api/waitlist')>()
  return { ...original, submitWaitlist: submitWaitlistMock }
})

vi.mock('@/lib/public-preview-analytics', () => ({
  trackPublicPreviewEvent: trackPublicPreviewEventMock,
}))

describe('WaitlistForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    submitWaitlistMock.mockResolvedValue({
      message: "You're on the list. We'll be in touch when there is a useful next step.",
    })
  })

  it('requires explicit contact consent before submitting', async () => {
    render(<WaitlistForm compact />)

    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'candidate@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: /join the preview/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/please confirm/i)
    expect(submitWaitlistMock).not.toHaveBeenCalled()
    expect(trackPublicPreviewEventMock).toHaveBeenCalledWith({
      event_name: 'form_validation_failure',
      form_location: 'hero',
      validation_category: 'consent',
    })
  })

  it('submits the compact form and shows a neutral confirmation', async () => {
    render(<WaitlistForm compact />)

    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'candidate@example.com' },
    })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /join the preview/i }))

    await waitFor(() => {
      expect(submitWaitlistMock).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'candidate@example.com',
          consent: true,
        }),
      )
    })
    expect(await screen.findByRole('status')).toHaveTextContent("You're on the list")
    expect(screen.getByText(/no account was created/i)).toBeInTheDocument()
    expect(trackPublicPreviewEventMock).toHaveBeenCalledWith({
      event_name: 'form_success',
      form_location: 'hero',
    })
  })

  it('submits optional research fields from the full form', async () => {
    render(<WaitlistForm />)

    fireEvent.change(screen.getByLabelText(/work email/i), {
      target: { value: 'candidate@example.com' },
    })
    fireEvent.change(screen.getByLabelText(/career stage/i), {
      target: { value: 'technical_leader' },
    })
    fireEvent.change(screen.getByLabelText(/target role/i), {
      target: { value: 'Engineering manager' },
    })
    fireEvent.change(screen.getByLabelText(/hardest part to communicate/i), {
      target: { value: 'Explaining organizational scope' },
    })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /join the private preview/i }))

    await waitFor(() => {
      expect(submitWaitlistMock).toHaveBeenCalledWith(
        expect.objectContaining({
          career_stage: 'technical_leader',
          target_role: 'Engineering manager',
          communication_challenge: 'Explaining organizational scope',
        }),
      )
    })
  })

  it('blocks an empty email without calling the API and ties the error to the field', async () => {
    render(<WaitlistForm compact />)

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /join the preview/i }))

    const email = screen.getByLabelText(/work email/i)
    expect(await screen.findByRole('alert')).toHaveTextContent(/enter your email/i)
    expect(submitWaitlistMock).not.toHaveBeenCalled()
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email.getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id)
    expect(email).toHaveFocus()
  })

  it('rejects a malformed email and clears the error once the visitor edits it', async () => {
    render(<WaitlistForm compact />)

    const email = screen.getByLabelText(/work email/i)
    fireEvent.change(email, { target: { value: 'not-an-email' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /join the preview/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/valid email/i)
    expect(submitWaitlistMock).not.toHaveBeenCalled()

    fireEvent.change(email, { target: { value: 'a@b.co' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(email).not.toHaveAttribute('aria-invalid')
  })

  it('marks the consent checkbox invalid and focuses it when only consent is missing', async () => {
    render(<WaitlistForm compact />)

    fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'candidate@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: /join the preview/i }))

    const box = screen.getByRole('checkbox')
    expect(await screen.findByRole('alert')).toHaveTextContent(/please confirm/i)
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(box).toHaveFocus()
  })
})
