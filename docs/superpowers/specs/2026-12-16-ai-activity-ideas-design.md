# ✨ Más ideas: kids find new activities with AI, parents approve

**Status:** draft for the user's approval (2026-12-16).

## Why
Kids run out of activities. A family's list is short (the starter catalog has
8 ideas) and parents get tired of inventing new ones. The user wants AI to
generate more, from the kid's side, with the parent keeping control of money.

## What the user decided
- Kids search for more activities and AI generates ideas for them.
- **The parent approves**, including the price, before an idea becomes an activity.
- Suggestions are **based on the family's current activities and prices**
  (what kinds of tasks they set and what they pay for them).
- An approved idea becomes a normal activity for **every kid in the family**
  (activities are family-wide today; no per-kid activities).
- Provider: **OpenAI** only (Gemini's terms forbid services likely used by
  under-18s; ruled earlier). Approach A below.

## Goals
- A kid who has done everything can find something new in under a minute,
  without typing if they can't (5-8).
- Every new activity, its text and its price pass through a parent.
- Ideas fit the family: same pillars, similar effort, prices in the family's
  range and currency.

## Non-goals
- No per-kid activities; no changes to how invoices, approvals or balances work.
- No AI-set price ever reaching an invoice without a parent approving it.
- No chat: this is search → ideas → request, not a conversation (the voice
  helper already exists for guidance).

## Anti-goals (a failure even if it works)
- An idea that is unsafe or inappropriate for a child (dangerous tools, fire,
  going out alone, spending money, contacting strangers, online accounts,
  anything a parent would be uneasy reading).
- Kids flooding the parent with requests.
- A kid's name or other identifying data sent to OpenAI.
- Surprise costs.

## The flow

### Kid
1. On the map / activity list, a **✨ Más ideas** button (only when the parent
   turned the feature on for this kid — see Consent).
2. A screen with the four pillar tiles and an optional topic box with the
   existing mic/dictation affordance ("dinosaurios", "cocina", "fútbol").
   5-8 can just tap a pillar.
3. The server returns **3–5 ideas**, each: title, one-sentence description
   (what to do and what to show), pillar, icon (from the closed icon set),
   suggested price in the family's currency.
   ```
   ✨ Más ideas        [ dinosaurios 🎤 ]
   ┌───────────────────────────────────┐
   │ 🦕 Dibuja tu dinosaurio favorito   │
   │    y cuéntanos 3 datos   ~$4.000   │
   │            [ Pedir esta actividad ]│
   └───────────────────────────────────┘
   [ Otras ideas ]
   ```
4. **Pedir esta actividad** sends a request to the parents. The idea shows as
   "⏳ Esperando a mamá o papá" in the kid's view; it cannot be invoiced yet.
5. When approved it appears in the normal activity list for all kids; when
   declined the kid sees it gently marked "No esta vez".

### Parent
1. Pending requests appear in the parent app as a new card/section
   ("Ideas que pidieron") with a count badge, and a push notification like
   the existing invoice notification ("Mia pidió una actividad nueva").
2. Each request shows the idea, the requesting kid, and the suggested price.
3. The parent can **edit the title, description, pillar, icon and price**, then
   **Aprobar** (creates the activity, family-wide, `active: true`,
   `repeatable` default true, editable later like any activity) or
   **Rechazar**.

## Consent and safety
- Same model as the voice helper: off by default; a parent switches
  **"Ideas con IA"** on per kid in Niños, with a short consent dialog stored
  as a record (who, when, text version) the kid cannot write. This feature
  sends only the kid's topic text (not their voice, not their name) to OpenAI.
  Its own switch and consent record, separate from the voice helper's.
- Server-side only: a Cloud Function holds the OpenAI key (the existing
  `OPENAI_API_KEY` secret); the phone never calls OpenAI.
- What reaches OpenAI: the topic text (trimmed, max ~60 chars), the pillar,
  the kid's age mode, the language, and the family's active activities
  (titles, short descriptions, pillars, prices in major units, currency).
  Never kid names, parent names, ids or balances.
- The topic is checked with OpenAI's moderation endpoint first; flagged topics
  get a friendly "Probemos con otra idea" and no generation.
- The prompt pins: child-safe, at home or with an adult, no purchases, no
  online accounts, no strangers, no dangerous tools/heat/height, effort
  matched to the age mode, language = family language, output strictly in the
  schema (structured output). Kid text is treated as data, not instructions.
- Server validates every idea (schema, lengths matching activity rules: title
  ≤80, description ≤500, pillar in the four, icon in the closed set, price a
  positive integer) and drops invalid ones.

## Pricing suggestions
- The server computes the family's price context itself (min, median, max of
  active activities, overall and per pillar) and gives it to the model; the
  model picks a price for each idea relative to similar existing activities.
- The server clamps the result to the family's existing range (between the
  family's lowest and highest active price; with no activities, to the
  starter catalog's scaled range for the currency) and rounds to the
  family's usual step (COP to 500/1000; others to whole units).
- It is only a suggestion: the parent sets the final price on approval.

## Limits and cost
- Searches: at most **10 per kid per day** (America/Bogota), counted in a
  transaction like the helper's daily count. Requests: at most **3 pending**
  per kid at a time.
- Model: a small current OpenAI text model with structured outputs (builder
  verifies the exact id and price at build time and records them in the
  production doc). Expected cost: well under one US cent per search.
- If OpenAI is unavailable, out of credits, or the feature is off: the screen
  shows starter-catalog ideas the family doesn't have yet (approach B as a
  fallback), still requestable for parent approval.

## Data (proposal; builder may refine names)
- `families/{f}/ideaSearches/{id}` — written by the server: kidId, topic,
  pillar, ideas[] (validated), createdAt. Read by the owning kid and parents.
- `families/{f}/activityRequests/{id}` — created by a callable from a stored
  search + index (so a request always carries server-generated, validated
  content, not kid-written text): kidId, idea fields, suggestedPrice,
  status `pending|approved|declined`, createdAt, decidedBy, decidedAt,
  activityId (when approved). Kid reads own; parents read all; parents decide.
- Approval: parent action (rules or callable) that creates the activity and
  marks the request approved in one batch/transaction, with the parent's
  edited fields and price.
- Kid doc gains `ideasEnabled` + `ideasConsent` (same shape and rules as the
  helper's: kid can't write them, consent pinned to the acting parent and
  request time).

## Decisions settled after the builder check (my calls, marked for review)
1. **Both languages.** Activities need `titleEs/En` and `descriptionEs/En`.
   The model returns each idea in **both** es and en (cheap, one call). The
   parent's approval form shows the family's language (`families/{f}.language`);
   if the parent edits a text, the edited text is written to both languages,
   exactly as the parent's own "create activity" form does today; unedited
   texts keep the model's two versions.
2. **Approval is a callable** (`decideActivityRequest`): parent-only, runs a
   transaction that requires status `pending` (first decision wins between
   two parents), creates the activity with the parent's fields and price and
   marks the request approved, or marks it declined. A second write path for
   activities is acceptable because it applies the same validation as
   `actShapeOk`.
3. **No duplicates or floods.** A request is keyed by search id + idea index,
   so the same idea can't be requested twice; the generation prompt gets the
   family's active titles and must not repeat them (server also drops ideas
   whose normalized title matches an active activity or a pending request);
   a declined idea can't be re-requested from the same search. Limits per
   kid: 10 searches/day, **3 requests/day**, 3 pending at a time.
4. **Age mode** is the existing coarse mode (`5-8`, `8-12`, `12-16`) derived
   from the kid's birth year; only the mode is sent, never the year.
5. **Names in parent text.** Before sending the family's activities, the
   server replaces any kid's or parent's name found in titles/descriptions
   with a neutral word ("el niño", "mamá/papá"); the consent text tells the
   parent that activity titles are shared.
6. **Parents:** every parent in the family gets the push notification and
   sees the badge (modeled on `notifyInvoiceSent`); the first decision wins.
7. **Quota and fallback:** a search that reaches OpenAI counts (moderation
   rejections included); fallback catalog searches don't count. Fallback
   ideas are written to `ideaSearches` by the same server function, so every
   request still comes from server-written content.
8. **Output moderation:** generated idea texts also pass OpenAI's moderation
   endpoint before being stored/shown; flagged ideas are dropped.
9. **Consent copy:** drafted by the builder in es/en, stored with a text
   version like the helper's; flagged in the PR for Kiwi legal review.
10. **Currencies:** clamping and rounding work for every supported currency;
    with no activities, the range is the starter catalog's prices scaled by
    `catalogPriceInMinor` for that currency.

## Approaches considered
- **A. Server function asks OpenAI; parent approves (chosen).** Generates
  genuinely new, family-calibrated ideas; key stays server-side; cents.
- **B. Big built-in catalog, no AI.** Free and private, but can't invent and
  repeats; kept as the fallback inside A.
- **C. Voice helper suggests ideas.** Reuses existing code but turning voice
  into priced requests is awkward and burns the kid's 5 voice sessions.
- Dropped: phone calling OpenAI directly (text API has no short-lived keys,
  so the key would be exposed).

## Left to the builder
- Exact model id, prompt wording, and number of ideas (3–5).
- Screen layout details within the existing kid and parent styles; copy in
  es/en (company name "Kiwi", never "Kiwi Crédito").
- Whether approval is a rules-checked batch or a callable.
- Where the parent's request list lives (Inbox section vs Activities screen).
