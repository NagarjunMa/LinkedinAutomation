import { z } from 'zod'
import { makeAPIRequest } from '@/app/lib/api/config'
import type { components } from '@/generated/api/types'

type Schemas = components['schemas']
export type PilotState = Schemas['PilotState']
export type PilotReason = Schemas['PilotFeedback']['reason']
export type PilotChange = Schemas['PilotOptIn'] | Schemas['PilotFeedback'] | Schemas['PilotRemoval']

export const pilotReasonLabels = {
    already_answered: 'Already answered',
    incorrect_assumption: 'Incorrect assumption',
    irrelevant_to_target: 'Unrelated to my target role',
    too_vague: 'Too vague',
    too_personal: 'Too personal',
    repeated_question: 'Repeated question',
    candidate_does_not_know: 'I did not know the answer',
    inaccurate_evidence: 'Inaccurate evidence',
    poorly_worded_question: 'Unclear wording',
} satisfies Record<PilotReason, string>

export const pilotReason = z.enum(Object.keys(pilotReasonLabels) as PilotReason[])
const pilotState = z.object({
    notice_version: z.string().min(1),
    notice: z.string().min(1),
    revision: z.uuid().nullable(),
    consented_at: z.iso.datetime({ offset: true }).nullable(),
    reason: pilotReason.nullable(),
}).refine(state => state.consented_at ? state.revision !== null : state.reason === null)

export function requestPilot(owner: string, signal: AbortSignal, change?: PilotChange): Promise<PilotState> {
    return makeAPIRequest('/api/v1/career/pilot', {
        expectedUserId: owner,
        signal,
        cache: 'no-store',
        ...(change && { method: 'PATCH', body: JSON.stringify(change) }),
    }, async response => pilotState.parse(await response.json()))
}
