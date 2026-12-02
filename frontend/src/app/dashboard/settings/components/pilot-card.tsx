import { useEffect, useRef, useState } from 'react'
import { APIError } from '@/app/lib/api/config'
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
    AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { useAuth } from '@/contexts/auth-context'
import { pilotReason, pilotReasonLabels, requestPilot, type PilotChange, type PilotState } from './pilot-api'

type Removal = 'delete_feedback' | 'revoke'
type PilotAction = Omit<Extract<PilotChange, { action: 'opt_in' }>, 'revision'>
    | Omit<Extract<PilotChange, { action: 'save_feedback' }>, 'revision'>
    | { action: Removal }

const confirmation = {
    delete_feedback: {
        label: 'Delete feedback',
        description: 'Your saved feedback category will be removed. You’ll stay opted in.',
    },
    revoke: {
        label: 'Revoke consent',
        description: 'Your participation will end and any saved feedback will be removed.',
    },
} satisfies Record<Removal, { label: string; description: string }>

const previousConsentConfirmation = {
    label: 'Clear previous pilot data',
    description: 'Any consent and feedback saved under a previous notice will be removed.',
}

const messages = {
    opt_in: 'Pilot consent saved.',
    save_feedback: 'Pilot feedback saved.',
    delete_feedback: 'Feedback deleted. You are still opted in.',
    revoke: 'Consent revoked and feedback cleared.',
} satisfies Record<PilotAction['action'], string>

function confirmsChange(before: PilotState, after: PilotState, change: PilotAction) {
    switch (change.action) {
        case 'opt_in':
            return !!after.consented_at && after.notice_version === change.notice_version && after.reason === null
        case 'save_feedback':
            return after.consented_at === before.consented_at && after.reason === change.reason
        case 'delete_feedback':
            return after.consented_at === before.consented_at && after.reason === null
        case 'revoke':
            return after.consented_at === null && after.reason === null
    }
}

export default function PilotCard({ userId }: { userId: string }) {
    const { isCurrentUser } = useAuth()
    const [state, setState] = useState<PilotState | null>(null)
    const [readAttempt, setReadAttempt] = useState(0)
    const [accepted, setAccepted] = useState(false)
    const [category, setCategory] = useState('')
    const [saving, setSaving] = useState(false)
    const [feedback, setFeedback] = useState<{ text: string; error?: true } | null>(null)
    const lifecycle = useRef<AbortController | null>(null)
    const pending = useRef(false)
    const heading = useRef<HTMLHeadingElement>(null)

    useEffect(() => {
        const controller = new AbortController()
        lifecycle.current = controller
        requestPilot(userId, controller.signal).then(
            loaded => {
                if (controller.signal.aborted) return
                setState(loaded)
                setCategory(loaded.reason ?? '')
            },
            () => {
                if (!controller.signal.aborted) setFeedback({ text: 'Could not load pilot settings.', error: true })
            },
        )
        return () => controller.abort()
    }, [readAttempt, userId])

    function reload() {
        setAccepted(false)
        setCategory('')
        setState(null)
        setFeedback(null)
        setReadAttempt(attempt => attempt + 1)
    }

    async function save(action: PilotAction) {
        const controller = lifecycle.current
        if (!state || !controller || controller.signal.aborted || pending.current || !isCurrentUser(userId)) return
        pending.current = true
        setSaving(true)
        setFeedback(null)
        try {
            const updated = await requestPilot(userId, controller.signal, { ...action, revision: state.revision })
            if (controller.signal.aborted || !isCurrentUser(userId)) return
            if (!confirmsChange(state, updated, action)) throw new Error('Pilot change was not confirmed')
            heading.current?.focus()
            setState(updated)
            setCategory(updated.reason ?? '')
            setAccepted(false)
            setFeedback({
                text: action.action === 'revoke' && state.consented_at === null
                    ? 'Previous pilot consent and feedback cleared.'
                    : messages[action.action],
            })
        } catch (error) {
            if (controller.signal.aborted || !isCurrentUser(userId)) return
            heading.current?.focus()
            setState(null)
            setAccepted(false)
            setFeedback({
                text: error instanceof APIError && error.status === 409
                    ? 'Pilot settings changed. Reload them before trying again.'
                    : 'Could not confirm the pilot change. Reload settings before trying again.',
                error: true,
            })
        } finally {
            pending.current = false
            if (!controller.signal.aborted) setSaving(false)
        }
    }

    const reason = pilotReason.safeParse(category)
    const optedIn = state?.consented_at != null
    // The API masks prior-notice consent but retains a revision for revocation.
    const removals: Removal[] = optedIn ? ['delete_feedback', 'revoke'] : state?.revision ? ['revoke'] : []

    if (!isCurrentUser(userId)) return null

    return (
        <section aria-labelledby="pilot-settings-title">
            <Card className="premium-card bg-card border-border">
                <CardHeader>
                    <h2 id="pilot-settings-title" ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight">
                        Career Coach pilot
                    </h2>
                    {state && <p className="text-sm text-muted-foreground">{state.notice}</p>}
                </CardHeader>
                <CardContent className="space-y-4">
                    {state && !optedIn && (
                        <label className="flex items-start gap-2 text-sm">
                            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                                checked={accepted} disabled={saving} onChange={event => setAccepted(event.target.checked)} />
                            <span>I agree to participate in the Career Coach pilot</span>
                        </label>
                    )}
                    {optedIn && (
                        <>
                            <p className="text-sm font-medium">You’re opted in.</p>
                            <label className="grid max-w-sm gap-1 text-sm font-medium">
                                Feedback category
                                <select className="min-h-11 min-w-0 rounded-md border border-input bg-background px-3 focus-visible:outline-2"
                                    value={category} disabled={saving} onChange={event => {
                                        setCategory(event.target.value)
                                        setFeedback(null)
                                    }}>
                                    <option value="">Choose a category</option>
                                    {Object.entries(pilotReasonLabels).map(([code, label]) => (
                                        <option key={code} value={code}>{label}</option>
                                    ))}
                                </select>
                            </label>
                        </>
                    )}
                    {state && (
                        <div className="flex flex-wrap gap-2">
                            {optedIn ? (
                                <Button type="button" disabled={saving || !reason.success || reason.data === state.reason}
                                    onClick={() => { if (reason.success) void save({ action: 'save_feedback', reason: reason.data }) }}>
                                    Save feedback
                                </Button>
                            ) : (
                                <Button type="button" disabled={!accepted || saving}
                                    onClick={() => void save({ action: 'opt_in', accepted: true, notice_version: state.notice_version })}>
                                    Opt in
                                </Button>
                            )}
                            {removals.map(action => {
                                const copy = optedIn ? confirmation[action] : previousConsentConfirmation
                                return (
                                    <AlertDialog key={action}>
                                        <AlertDialogTrigger asChild>
                                            <Button type="button" variant="outline"
                                                disabled={saving || (action === 'delete_feedback' && state.reason === null)}>
                                                {copy.label}
                                            </Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent onCloseAutoFocus={event => {
                                            if (pending.current) {
                                                event.preventDefault()
                                                heading.current?.focus()
                                            }
                                        }}>
                                            <AlertDialogHeader>
                                                <AlertDialogTitle>{copy.label}?</AlertDialogTitle>
                                                <AlertDialogDescription>{copy.description}</AlertDialogDescription>
                                            </AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                <AlertDialogAction onClick={() => void save({ action })}>
                                                    {copy.label}
                                                </AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                )
                            })}
                        </div>
                    )}
                    <p role="status" className="text-sm">
                        {saving ? 'Saving pilot settings…' : !state && !feedback ? 'Loading pilot settings…' :
                            feedback && !feedback.error ? feedback.text : ''}
                    </p>
                    {feedback?.error && (
                        <div className="space-y-2">
                            <p role="alert" className="text-sm text-destructive">{feedback.text}</p>
                            <Button type="button" variant="outline" onClick={reload}>Reload pilot settings</Button>
                        </div>
                    )}
                </CardContent>
            </Card>
        </section>
    )
}
