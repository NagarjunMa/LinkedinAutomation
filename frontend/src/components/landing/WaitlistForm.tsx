"use client"

import React, { FormEvent, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2 } from 'lucide-react'

import {
  CAREER_STAGES,
  submitWaitlist,
  type CareerStage,
  WaitlistError,
} from '@/app/lib/api/waitlist'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
  trackPublicPreviewEvent,
  type PublicPreviewFormLocation,
  type PublicPreviewValidationCategory,
} from '@/lib/public-preview-analytics'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CONSENT_ERROR = 'Please confirm that we may contact you about PrismPro research and early access.'
// Visible focus on the landing page: the shared Button/Input only draw a 1px low-contrast ring.
const FOCUS =
  'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:ring-0'

type FieldErrors = { email?: string; consent?: string }

interface WaitlistFormProps {
  compact?: boolean
  className?: string
  formLabel?: string
}

export function WaitlistForm({
  compact = false,
  className,
  formLabel = 'Join the PrismPro private preview',
}: WaitlistFormProps) {
  const fieldId = useId()
  const [careerStage, setCareerStage] = useState<CareerStage | ''>('')
  const [consent, setConsent] = useState(false)
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success'>('idle')
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const emailRef = useRef<HTMLInputElement>(null)
  const consentRef = useRef<HTMLButtonElement>(null)
  const formStarted = useRef(false)
  const formLocation: PublicPreviewFormLocation = compact ? 'hero' : 'final_cta'

  const handleFormStart = () => {
    if (formStarted.current) return
    formStarted.current = true
    trackPublicPreviewEvent({
      event_name: 'form_start',
      form_location: formLocation,
    })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage('')

    if (compact) {
      trackPublicPreviewEvent({
        event_name: 'hero_cta',
        form_location: formLocation,
      })
    }

    const form = event.currentTarget
    const data = new FormData(form)
    const email = String(data.get('email') || '').trim()

    // Validate on the client first so an empty or malformed email never reaches the API.
    const nextErrors: FieldErrors = {}
    if (!email) nextErrors.email = 'Enter your email address.'
    else if (!EMAIL_PATTERN.test(email)) nextErrors.email = 'Enter a valid email address, like you@example.com.'
    if (!consent) nextErrors.consent = CONSENT_ERROR
    setErrors(nextErrors)

    if (nextErrors.consent) {
      trackPublicPreviewEvent({
        event_name: 'form_validation_failure',
        form_location: formLocation,
        validation_category: 'consent',
      })
    }
    if (nextErrors.email || nextErrors.consent) {
      // Move focus to the first invalid field so keyboard and screen-reader users land on it.
      if (nextErrors.email) emailRef.current?.focus()
      else consentRef.current?.focus()
      return
    }

    setStatus('submitting')

    try {
      const result = await submitWaitlist({
        email,
        career_stage: careerStage || undefined,
        target_role: String(data.get('target_role') || '') || undefined,
        communication_challenge:
          String(data.get('communication_challenge') || '') || undefined,
        consent: true,
        company_website: String(data.get('company_website') || ''),
      })
      trackPublicPreviewEvent({
        event_name: 'form_success',
        form_location: formLocation,
      })
      setMessage(result.message)
      setStatus('success')
      form.reset()
      setErrors({})
      setCareerStage('')
      setConsent(false)
    } catch (error) {
      const validationCategory: PublicPreviewValidationCategory =
        error instanceof WaitlistError
          ? error.kind === 'validation'
            ? 'server_validation'
            : error.kind
          : 'unavailable'
      trackPublicPreviewEvent({
        event_name: 'form_validation_failure',
        form_location: formLocation,
        validation_category: validationCategory,
      })
      setMessage(
        error instanceof WaitlistError
          ? error.message
          : 'The waitlist is temporarily unavailable. Please try again later.',
      )
      setStatus('idle')
    }
  }

  if (status === 'success') {
    return (
      <div
        className={cn(
          'bg-background/70 p-6 text-left',
          compact && 'border border-foreground/20',
          className,
        )}
        role="status"
        aria-live="polite"
      >
        <CheckCircle2 className="mb-4 h-7 w-7" strokeWidth={1.4} aria-hidden="true" />
        <p className="font-serif text-2xl leading-snug text-foreground">{message}</p>
        <p className="mt-3 text-sm leading-relaxed text-foreground/70">
          No account was created. Your information is used only for PrismPro research and
          private-preview contact.
        </p>
      </div>
    )
  }

  return (
    <form
      className={cn('relative space-y-5 text-left', className)}
      onSubmit={handleSubmit}
      onFocusCapture={handleFormStart}
      aria-label={formLabel}
      noValidate
    >
      <div
        className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden"
        aria-hidden="true"
      >
        <Label htmlFor={`${fieldId}-company-website`}>Company website</Label>
        <Input
          id={`${fieldId}-company-website`}
          name="company_website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <div className={cn('grid gap-5', compact ? 'xl:grid-cols-[1fr_auto]' : '')}>
        <div className="space-y-2">
          <Label
            htmlFor={`${fieldId}-email`}
            className="text-xs font-bold uppercase tracking-[0.14em] text-foreground/70"
          >
            Work email <span aria-hidden="true">*</span>
          </Label>
          <Input
            ref={emailRef}
            id={`${fieldId}-email`}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            placeholder="you@example.com"
            className={cn('min-h-12 rounded-none border-foreground/45 bg-background/60 px-4 shadow-none', FOCUS)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={cn(errors.email && `${fieldId}-email-error`, `${fieldId}-privacy`)}
            onChange={() => errors.email && setErrors((prev) => ({ ...prev, email: undefined }))}
          />
          {errors.email && (
            <p id={`${fieldId}-email-error`} className="text-sm font-medium text-destructive" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        {compact && (
          <Button
            type="submit"
            disabled={status === 'submitting'}
            className="min-h-12 self-end rounded-none bg-foreground px-6 uppercase tracking-[0.12em] text-background hover:bg-foreground/90 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:ring-0"
          >
            {status === 'submitting' ? 'Joining…' : 'Join the preview'}
            {status !== 'submitting' && <ArrowRight aria-hidden="true" />}
          </Button>
        )}
      </div>

      {!compact && (
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label
              htmlFor={`${fieldId}-career-stage`}
              className="text-xs font-bold uppercase tracking-[0.14em] text-foreground/70"
            >
              Career stage <span className="font-normal normal-case tracking-normal">(optional)</span>
            </Label>
            <select
              id={`${fieldId}-career-stage`}
              name="career_stage"
              value={careerStage}
              onChange={(event) => setCareerStage(event.target.value as CareerStage | '')}
              className="flex min-h-12 w-full rounded-none border border-foreground/45 bg-background/60 px-4 text-base text-foreground outline-hidden focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <option value="">Select your stage</option>
              {CAREER_STAGES.map((stage) => (
                <option key={stage.value} value={stage.value}>
                  {stage.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label
              htmlFor={`${fieldId}-target-role`}
              className="text-xs font-bold uppercase tracking-[0.14em] text-foreground/70"
            >
              Target role <span className="font-normal normal-case tracking-normal">(optional)</span>
            </Label>
            <Input
              id={`${fieldId}-target-role`}
              name="target_role"
              type="text"
              maxLength={120}
              placeholder="e.g. Staff platform engineer"
              className={cn('min-h-12 rounded-none border-foreground/45 bg-background/60 px-4 shadow-none', FOCUS)}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label
              htmlFor={`${fieldId}-challenge`}
              className="text-xs font-bold uppercase tracking-[0.14em] text-foreground/70"
            >
              Hardest part to communicate{' '}
              <span className="font-normal normal-case tracking-normal">(optional)</span>
            </Label>
            <Textarea
              id={`${fieldId}-challenge`}
              name="communication_challenge"
              maxLength={1000}
              rows={4}
              placeholder="What important work is missing or hard to explain?"
              className={cn('rounded-none border-foreground/45 bg-background/60 px-4 py-3 text-base shadow-none', FOCUS)}
            />
          </div>
        </div>
      )}

      <div className="flex items-start gap-3">
        <Checkbox
          ref={consentRef}
          id={`${fieldId}-consent`}
          checked={consent}
          onCheckedChange={(checked) => {
            setConsent(checked === true)
            if (checked === true) setErrors((prev) => ({ ...prev, consent: undefined }))
          }}
          className={cn('mt-0.5 h-5 w-5 rounded-none border-foreground/60 data-[state=checked]:bg-foreground data-[state=checked]:text-background', FOCUS)}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={cn(errors.consent && `${fieldId}-consent-error`, `${fieldId}-privacy`)}
        />
        <Label
          htmlFor={`${fieldId}-consent`}
          className="cursor-pointer text-sm font-normal leading-relaxed text-foreground/70"
        >
          PrismPro may contact me about product research and private-preview access.
        </Label>
      </div>
      {errors.consent && (
        <p id={`${fieldId}-consent-error`} className="text-sm font-medium text-destructive" role="alert">
          {errors.consent}
        </p>
      )}

      {!compact && (
        <Button
          type="submit"
          disabled={status === 'submitting'}
          className="min-h-14 w-full rounded-none bg-foreground px-8 uppercase tracking-[0.14em] text-background hover:bg-foreground/90 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:ring-0 sm:w-auto"
        >
          {status === 'submitting' ? 'Joining the preview…' : 'Join the private preview'}
          {status !== 'submitting' && <ArrowRight aria-hidden="true" />}
        </Button>
      )}

      <p id={`${fieldId}-privacy`} className="text-xs leading-relaxed text-foreground/70">
        No account will be created. We will only use this information for PrismPro research
        and early access. Read our{' '}
        <Link href="/privacy-policy" className="underline underline-offset-4 hover:text-foreground">
          Privacy Policy
        </Link>
        .
      </p>

      {message && (
        <p className="text-sm font-medium text-destructive" role="alert" aria-live="assertive">
          {message}
        </p>
      )}
    </form>
  )
}
