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
  not spent: **at most 6 started sessions per kid per day** (day =
  America/Bogota), each capped at 5 minutes. My call: counting at start keeps the
  cap trustworthy (the server sees starts; it cannot see connections), and 6
  rather than 4 leaves room for a failed microphone or connection on a flaky phone
  without a refund path a kid could abuse.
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
  realtime events and appends them to its session doc as `turns: [{who: 'kid'|
  'helper', text, at}]`, in batches (after each completed turn).
- Rules: a kid may update **only their own open session**, only `turns`, only by
  appending (new list starts with the old list), at most 200 turns and 500 chars
  per text, only before `endsBy + 2 min`. No deletes. Parents read all sessions of
  their family; kids read only their own.
- **Linking to the invoice:** when the kid sends an invoice (first send or resend)
  for an activity, the app sets `invoiceId` on that kid's sessions for that
  activity with `invoiceId == null` (rules: a kid may set `invoiceId` once, from
  null, on their own session, and only to an invoice of theirs). Sessions for free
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
  `helperSessions` writes `flagged: true` (and `flagReasons`) when any turn is a
  `flag` turn or a helper turn contains the redirect line. Kids cannot write
  `flagged`/`flagReasons` (rules), and the trigger never unsets a flag.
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
- The server creates the session and enforces who, which activity and how much.
  The transcript itself is reported by the phone; rules make it append-only and
  time-boxed, but a kid could stop it reporting. Accepted for a family app; the
  parent sees "🐷 5 min, sin texto" when a session has no turns.

### Cost
- Each session is capped at 5 minutes and each kid at 20 minutes/day. The design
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
- App: "Ayúdame" hidden when off / visible when on; the sheet appends turns from
  mocked realtime events; sending an invoice links the sessions; InvoiceDetail
  shows the transcript; parent switch writes `helperEnabled`.
- No e2e against OpenAI; an e2e with the realtime client mocked covers the flow.
