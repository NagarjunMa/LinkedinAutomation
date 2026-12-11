# Career Coach live replies (compact record)

Status: implemented on `feature/career-coach-streaming-replies`; not committed, not released.
No PrismPro Linear issue exists yet (the `linear_prismpro` connection was unavailable).
Risk tier: Standard. This is a frontend presentation change inside the existing Career Coach boundary.
The API contract, backend, persistence, credits and auth are untouched. The existing turn recovery
state machine is a regression gate.

## Problem

- Before the coach replied, the transcript did not show the user's sent message; the text
  stayed in a disabled textarea.
- The server already streams the saved reply as an `assistant.message` SSE event. The client
  ignored it and only showed the reply after three follow-up requests (session, messages,
  session) had finished.
- The composer had no Enter-to-send and no visible waiting cue in the conversation.

Token-by-token model streaming was rejected. The coach question is a planner-selected template
validated before persistence, and the backend publishes a message only after it is saved
(see `backend/app/api/v1/endpoints/career_interviews.py` and
`backend/app/services/interview_turn_service.py`). Raw tokens would bypass both rules and would
not shorten the wait.

## Behaviour

1. On send, the reply appears in the transcript immediately and the composer clears.
   - If the server rejects the send, the draft returns to the composer for editing.
   - While a reply awaits recovery (interrupted, pending or stopped), it stays in the transcript
     marked "Not confirmed yet".
2. While the coach works, a typing indicator appears in the transcript. It is `aria-hidden`
   because the status region already announces the wait.
3. The saved reply from `assistant.message` (or the `message` on `turn.replayed`) is shown and
   announced as soon as it arrives. The transcript refresh still runs and stays authoritative
   for session version, recovery and evidence.
4. Live replies reveal word by word, then collapse to plain text:
   - pace is about 45ms per word, and long replies speed up to finish in about 1.2s;
   - assistive technology gets the full text at once;
   - reduced-motion visitors see the text immediately;
   - saved history and already-displayed recovered replies never animate;
   - the transcript follows the reveal only when the reader is already at the bottom.
5. Composer:
   - grows with its content up to 200px;
   - Enter sends and Shift+Enter adds a new line;
   - never sends while an input method (IME) is composing;
   - keeps the 4,000-character limit and shows a counter from 3,600;
   - uses theme tokens only (`input`, `ring`, `primary`, `muted`).
   - From the pasted prompt-bar design it deliberately omits the model picker, @ sources,
     / commands, dictation, attachments, the Slack/Gmail/Figma connectors and the `glimm`
     WebGL sweep. Those are not product features. The `glimm` npm package was 11 days old,
     with no repository listed.

Invariants kept:
- turn idempotency keys and recovery or retry payloads;
- the "Stop waiting" flow;
- focus restoration;
- the 409/413/422/429/503 handling;
- the owner checks on every response.

## Files

- `frontend/src/features/career-coach/api.ts`: validates `assistant.message`, adds an `onReply`
  callback, and keeps `message` on `turn.replayed`.
- `frontend/src/features/career-coach/use-career-coach.ts`: adds `outgoing`, `liveReply` and
  `revealKey` state.
- `frontend/src/features/career-coach/chat-parts.tsx` (new): `Composer`, `RevealText`,
  `TypingIndicator`.
- `frontend/src/features/career-coach/career-coach.tsx`: merges saved and live transcript rows,
  keyed by role + turn key.
- `frontend/src/app/globals.css`: `coach-word` and `coach-caret` keyframes.
- Tests:
  - `api.test.ts` (4 new cases);
  - `chat-parts.test.tsx` (13 new cases);
  - `frontend/tests/e2e/career-coach.spec.ts`: new live-reply and interrupted-reply tests, plus
    the 4 existing tests, on Chromium and Mobile Chrome.

## Verification (2026-12-11, local)

| Check | Result |
| --- | --- |
| New e2e test red before the hook change (sent text not in transcript) | failed as expected |
| `npx vitest run src/features/career-coach/` | 26 passed |
| `make verify-contracts` (system `python3.11`) | passed |
| `make lint-frontend`, `make typecheck` | passed |
| `make test-frontend-unit` | 340 passed, 50 files, 93.33% statements |
| `make build` | passed |
| `make audit-frontend` | passed: 0 production vulnerabilities; 8 moderate dev-only, below the `high` threshold |
| `npm run test:e2e` (MVP smoke) | 35 passed |
| CI-selected specs (career-coach, evidence-notebook, linkedin-review, jd-tailor) on chromium + Mobile Chrome | 26 passed |
| Mutation check: interrupted-reply e2e with the recovery row removed | failed; passes with the fix restored |
| Browser timeline probe of the reveal | one continuous reveal, plain text at about 420ms, no restart on transcript refresh |

Local environment notes:
- `backend/.venv-dev` lacks `jsonschema`, so contracts were run with the system `python3.11`.
- `node_modules` held Next.js 16.4.3 instead of the locked 16.4.6. `npm ci` restored the locked
  version, with no tracked file changes.
- E2E used the CI environment variables (`PRISM_PRO_PUBLIC_PREVIEW_ONLY=false` and the test
  Supabase URL).

## Independent review (fresh read-only reviewer, 2026-12-11)

Verdict: no blocking defects.

| ID | Finding | Disposition |
| --- | --- | --- |
| M1 | Sent text vanished on interrupted, pending or stopped turns | Confirmed. The old composer was also hidden during recovery. Fixed with a recovery row marked "Not confirmed yet"; covered by the new e2e test (mutation-checked). |
| M2 | A strict `message` schema could block `turn.replayed` recovery | Confirmed. Fixed with `.optional().catch(undefined)`; unit test added. |
| L1 | Scroll did not follow the reveal | Fixed with the `onProgress` callback, only when the reader is near the bottom; unit test added. |
| L2 | A restored draft could be measured while hidden | Not fixed. Rare: the rejection path clears recovery in the same batch. |
| L3 | A recovered reply already on screen re-animated | Fixed. |
| L4, L5 | Key collisions and duplicate announcements | No change needed. Keys are unique per (session, role, key) by DB constraint; no duplicate announcement. |
| L6 | Test gaps | Partly fixed: IME keyCode 229, maxLength, timer cleanup and onProgress tests added. Hook-level unit tests were not added; behaviour is covered by e2e. |

## Remaining

- L2 is accepted as a low-risk known gap.
- Commit and push need owner approval.
- Rollback: revert the commit. There is no data or contract change.
