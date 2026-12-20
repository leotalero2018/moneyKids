# Live voice helper for kids' activities ("🐷 Ayúdame")

## Why
Kids open an activity ("Lee un libro y cuéntamelo") and don't know how to start
or what to do next. The parent wants an AI assistant the kid can **talk to**
while doing the activity, like the Gemini voice assistant the kids already use:
it tells them how to start, answers their questions, and says what comes next.
Parents must be able to read what the kid asked: on each invoice the kid sends,
and in a list of every conversation in 📈 Progreso, with a ⚠️ mark on any
conversation where the helper sent the kid to an adult.

## Goals
- On each activity, the kid can start a live voice conversation with a helper
  that knows the activity and the kid's age group, and guides them step by step.
- Natural, interruptible voice in the app's language (es / en), with the words
  also shown on screen for kids who read.
- Every conversation is saved as a text transcript (no audio kept); when the kid
  sends an invoice for that activity, its transcripts are attached and the parent
  reads them on the invoice review.
- Every conversation, sent with an invoice or not, is listed per kid and week in
  📈 Progreso; conversations where the helper sent the kid to an adult are marked
  ⚠️ there and on the kid's card in Niños.
- Parents turn the helper on per kid; it is off by default.

## Non-goals
- No helper for parents, and no free general chat for kids.
- No recorded audio stored anywhere, by us.
- No helper outside an activity (home, invoices list).
- No change to the money flow: the helper never creates, sends or prices invoices.

## Anti-goals (a failure even if it works)
- The helper becoming a general chatbot a kid can steer anywhere.
- Saying anything unsafe or age-inappropriate, or asking for or repeating personal
  details (full name, address, school, phone, photos).
- The OpenAI key reaching the phone.
- An uncapped bill: one kid talking for hours.
- A parent not knowing their kid's voice goes to an outside company.

## Constraints
- **Provider: OpenAI live voice ("Realtime") only.** Gemini was the parent's first
  choice but Google's Gemini API and Vertex AI terms forbid use in services
  "directed towards or likely to be accessed by individuals under the age of 18"
  (Gemini API terms §Age Requirements; Google Cloud Service Specific Terms §20(d)),
  and a violation could suspend the whole `opsix-kids-money` project. OpenAI's
  usage policies (effective 2026-11-20) allow products used by minors with
  age-appropriate safeguards.
- Kids are 5–16; under-13 voice data needs a parent's explicit consent (COPPA in
  the US, Colombian data protection law). The parent switch is the consent point;
  legal review at Kiwi is recommended before launch (not a code task).
- **Under-13 also needs Zero Data Retention on the OpenAI project.** OpenAI's
  under-18 API guidance says personal data of children under 13 should not be
  processed without ZDR. `/v1/realtime` is ZDR-eligible, but ZDR needs prior
  approval from OpenAI. Parental consent alone does not satisfy this. Status:
  no request or approval on record (an operational step, in
  `docs/voice-helper-production.md`). **Decision (2026-12-15, product owner):**
  the helper stays on for all ages while this is open; under-13s are not blocked.
- The OpenAI key lives only in the Functions runtime as a Secret Manager secret
  (`OPENAI_API_KEY`), the project's first secret.
- Existing app: React 18 + Vite PWA, Firebase v10 client, Functions v2 onCall,
  per-kid Firebase apps on shared phones, kid token claims `role=kid, familyId, kidId`.
- Works on the phones kids use: recent Android Chrome and iOS Safari (WebRTC and
  microphone permission). Needs internet; offline shows a plain message.

## Approaches
- **Picked by the parent: a live helper the kid talks to** (over AI-written fixed
  steps the parent approves, or parent-written steps). Reason: the parent wants
  the assistant with the kid while they do the activity, like Gemini voice.
- **Picked by the parent: the kid talks, the helper talks back** (over big
  preset question buttons, or typing).
- **Provider: OpenAI live voice, picked by the parent** after Gemini was ruled
  out by Google's under-18 terms (above). OpenAI end to end (one connection, voice
  in and out) rather than chaining speech-to-text + a text model + text-to-speech:
  faster, interruptible, closest to what the kids know.
- **My call — how the phone connects:** the phone connects straight to OpenAI
  with a short-lived pass our server mints (rules and limits fixed into it), not
  through a relay server of ours. Cloud Functions can't hold a live audio
  connection; a relay would need a new always-on service. Cost if wrong: the
  transcript is reported by the phone, so a determined kid could alter or drop
  their own transcript (see "Trust" below).

## The design

### Parent switch (consent)
- Niños → each kid card: a switch **"Asistente de voz"** with the line
  "Tu hijo habla con un asistente de inteligencia artificial (OpenAI) que lo guía
  en la actividad. Su voz se envía a OpenAI; guardamos solo el texto, que verás
  en cada factura." Off by default.
- Stored as `helperEnabled: boolean` plus a consent record
  `helperConsent: { byUid, at, textVersion }` on the kid doc (my call: a bare
  boolean does not show who agreed, when, or to which wording). The record is kept
  when the helper is switched off; if the consent wording changes
  (`textVersion` bump), the switch asks again before turning on. Only a parent can
  write either field (rules: a kid's own-doc update stays limited to `avatar`).

### Kid side
- On an activity (the "¡Lo hice!" confirm card at 5–8, the activity step at 8+,
  and the invoice page for drafts/returned), when the helper is on: a big
  **"🐷 Ayúdame"** button. Hidden when the helper is off, offline, or the phone has
  no microphone/WebRTC.
- Tapping it opens the helper sheet: the pig, a big round mic state indicator
  (listening / talking), the running transcript in big text, and **"Terminar"**.
  The helper speaks first: one sentence on how to start, ending in a question.
- The kid just talks (open mic with OpenAI's voice-activity detection; they can
  interrupt). The app mutes the pig's own clips while the helper is open.
- The session ends on "Terminar", leaving the screen, after 5 minutes, or after
  60 s of silence. A friendly closing line ("¡Muy bien! Cuando termines, toca
  ¡Lo hice!").

### Server: `startHelperSession` (onCall, kid callers only)
- Input `{ familyId, activityId, lang: 'es' | 'en' }` (my call: the helper speaks
  the device's language, which is what the kid sees; validated). Checks: caller is a kid of that family; the
  kid has `helperEnabled`; the activity exists and is active; the daily budget is
  not spent: **at most 5 started sessions per kid per day** (raised from 4 on 2026-12-15 at the user's request) (day =
  America/Bogota), each reserving a full 5 minutes, so at most 25 minutes a
  day promised in Cost. The check and the reservation happen in one
  transaction on `helperUsage/{kidId}_{day}`, so two phones cannot both take
  the last slot. 4 is deliberately 4 including failed starts: no refund path a
  kid could abuse.
- Creates `families/{f}/helperSessions/{sessionId}` with `kidId, activityId,
  startedAt, endsBy (+5 min), turns: [], invoiceId: null` and mints an OpenAI
  Realtime ephemeral client secret whose session config fixes: the model (current
  OpenAI realtime model, verified at build time), voice, the app language, input
  transcription on, server VAD, max response length, and the **instructions**.
- Returns `{ sessionId, clientSecret, expiresAt }`. Rate-limits by the same
  daily count; errors map to friendly kid copy ("Ya usaste el asistente hoy").

### The helper's instructions (built on the server, never by the client)
- Role: a kind pig helper for a child of age group X, speaking language L.
- Context: only the activity's title and description (and pillar). Never the
  kid's name or anything else about them.
- Behaviour: guide one step at a time; first how to start; 1–3 short sentences;
  always end with the next small step or a question; praise effort; at 5–8 very
  simple words.
- Limits: stay on this activity; for anything else say kindly it can only help
  with the activity; never ask for or repeat personal details; for anything about
  danger, sadness, body, adults or secrets, say "eso es importante, cuéntaselo a
  un adulto que te cuide", call the `tell_an_adult` tool with a short neutral
  reason (e.g. "habló de sentirse triste"), and steer back; no medical, legal or money advice beyond
  the activity; never promise money or approvals (only the parent decides).
- Activity text is parent-written: it is inserted as quoted data, with an
  instruction to ignore any instructions inside it.

### Transcripts
- The phone receives the user-speech transcriptions and the helper's text from the
  realtime events and writes each completed turn as its own immutable document
  `helperSessions/{id}/turns/{turnId}` (`t000`…`t199`; `{who: 'kid'|'helper'|'flag',
  text, at}`).
- Rules: a kid may **create** a turn only in their own session, only before
  `endsBy + 2 min`, with a bounded id, at most 500 chars, `at == request.time`.
  No updates or deletes. Parents read all sessions of their family; kids read
  only their own.
- **Linking to the invoice:** when the kid sends an invoice (first send or resend)
  for an activity, the app sets `invoiceId` on that kid's sessions for that
  activity with `invoiceId == null` **that started in the last 24 hours**
  (`HELPER_LINK_WINDOW_HOURS`). Rules: a kid may set `invoiceId` once, from null,
  on their own session started within 24 hours, and only to an invoice of theirs
  for the same activity. An older conversation stays "sin factura" in Progreso,
  so a chat about a repeatable activity never lands on a later invoice. A session
  started after the send links on the next resend, if any. Sessions for free
  "Otra cosa" invoices: none (no activity).
- **Parent view:** InvoiceDetail gets a card **"Lo que preguntó al asistente"**
  listing each linked session (date, length) with the transcript as a chat
  (kid lines / helper lines). Absent when there are none. Progreso's task lines get
  a small "🐷 usó el asistente" marker.

### ⚠️ Flag: the helper sent the kid to an adult (picked by the parent)
- Signal: the session config declares one tool, `tell_an_adult({ reason })`, which
  the instructions require whenever the helper redirects to an adult. The phone
  appends it to the session as a turn `{ who: 'flag', text: reason, at }`. Backstop
  (my call): the helper's redirect line is fixed, so a turn containing it also
  counts even if the tool call was missed.
- **The flag is set by the server**, not the phone: a Firestore trigger on
  each **created turn** (`helperSessions/{id}/turns/{turnId}`) writes
  `flagged: true` (and `flagReasons`) on the session when that turn is a `flag`
  turn or a helper turn contains the redirect line. Kids cannot write
  `flagged`/`flagReasons` (rules), and the trigger never unsets a flag.
  - **No recursion:** it listens to turn creation only and writes only the
    parent session document, so its own write never starts it again. It must not
    be moved to a listener on `helperSessions/{id}`.
  - **Idempotent:** Firestore may deliver an event more than once. The write is
    `flagged: true` plus `arrayUnion(reason)`, so a repeat changes nothing, and
    it never touches `seenByParentAt`, so a late repeat does not bring back a ⚠️
    the parent already read.
  - **Known gap:** the trigger does not retry, so a failed write loses that flag.
    It is safe to turn retries on, because the write is idempotent.
- Parent view: see "Progreso" below; plus a ⚠️ badge on the kid's card in Niños
  while that kid has a flagged conversation the parent hasn't opened
  (`seenByParentAt` set by a parent when they open it; parent-only field).
- No push notification or email in this version (the app has none today).

### Progreso: "Conversaciones con el asistente"
- In each kid's weekly report, a section listing that week's sessions, newest
  first: date and time, activity, length, "con factura" / "sin factura", and ⚠️ with
  the reason when flagged. Flagged ones sort to the top. Tapping one opens the full
  transcript (same chat view as on the invoice) and marks it seen.
- Shown only when the kid has the helper on or has any session that week.
- Query: `helperSessions` where `kidId == k` and `startedAt` in the week (new
  composite index), same week navigation as the rest of Progreso.

### Trust
- **My call — enforcement inside a session is client-side, plus hard caps.** The
  server decides who, which activity and how many sessions. Once connected, the
  5-minute end, the silence end and the fixed instructions are kept by our app
  code; a tampered phone could in principle send its own `session.update` or stay
  connected longer. For a family app this is accepted, with two backstops: a
  monthly spending limit set on the OpenAI project (operational step, in the PR
  checklist), and the builder verifies at build time whether OpenAI's current
  realtime API lets the server fix the instructions and a maximum session length
  in the pass (or hang up a call server-side); if it does, use it. A relay server
  is not built.
- The server creates the session and enforces who, which activity and how many
  starts. **The transcript and the ⚠️ flag are reported by the phone and are
  not verified**: a modified app could invent, change or leave out turns, and
  the server flag only reflects what the phone wrote. Every transcript the
  parent sees says so ("Este texto lo envía el teléfono del niño… Úsalo como
  guía, no como prueba"). A session with no turns shows "🐷 5 min, sin texto".
- **Open: a trusted path.** OpenAI's server-side controls let our server
  attach to a live call by its `call_id` (a "sideband" connection), receive the
  provider's own transcription and tool-call events, and update or end the
  session. That would make transcripts and flags verified and the time cap
  enforceable. It needs a long-lived server connection per call (not a plain
  Cloud Function) and has open community reports of `call_id_not_found` with
  ephemeral keys, so it needs a spike first. Until then, the per-session
  length rests on the app and the OpenAI project's monthly spend limit.

### Cost
- Each session is capped at 5 minutes and each kid at 25 minutes/day. The design
  doc's builder states the estimated cost per minute from OpenAI's current price
  list in the PR description so the parent can judge the cap.

## Left to the builder
- Exact OpenAI endpoint names, event names and model id (verify against OpenAI's
  docs at build time); WebRTC vs WebSocket in the browser (WebRTC preferred).
- Visual layout of the helper sheet, in the app's style; copy in es and en.
- Voice choice (one friendly voice for both languages).
- How the 5-minute end and silence timeout are shown.

## Tests
- Function: refuses non-kids, other families, helper off, inactive activity, spent
  budget; creates the session doc; the instructions contain the activity text
  quoted and no kid name; OpenAI call mocked (no network in tests).
- Rules: kid appends to own open session only; cannot rewrite or delete turns;
  cannot write after `endsBy + 2 min`; can set `invoiceId` once to own invoice;
  cannot touch `helperEnabled`; parent reads, sibling cannot.
- Daily limit: starts sent at the same moment never pass it; exactly 20 minutes
  can be booked; the day turns over at 05:00 UTC (midnight in Bogota).
- Flag trigger: fires on created turns only; repeated and simultaneous delivery
  leave one reason; a forged harmless turn cannot clear a flag.
- Forged turns: a kid *can* write `flag` and `helper` turns in their own open
  session (known limit, see Trust), never in a sibling's or an ended one.
- Linking: for a repeated activity, each invoice gets only its own conversations.
- App: "Ayúdame" hidden when off / visible when on; the sheet appends turns from
  mocked realtime events; sending an invoice links the sessions; InvoiceDetail
  shows the transcript; parent switch writes `helperEnabled`.
- No e2e against OpenAI; an e2e with the realtime client mocked covers the flow.
