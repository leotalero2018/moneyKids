# AI activity ideas ("✨ Más ideas"): production checklist

These steps are run by a person, not by CI. The feature is off by default for every kid, so nothing changes in production until a parent turns on "Ideas con IA" for a kid. Until then a kid who searches only gets the starter (catalog) ideas, and OpenAI is never called.

## Settings the code ships with

| Setting | Value |
| --- | --- |
| Provider | OpenAI Responses API (Structured Outputs) plus the Moderations endpoint |
| Model | `gpt-5.4-mini` (`IDEAS_MODEL` in `functions/src/openaiIdeas.ts`) |
| Price | $0.75 per 1M input tokens, $4.50 per 1M output tokens (verified on OpenAI's price page 2026-12-16) |
| `store` | `false`: OpenAI is asked not to keep the request for later use |
| Limits per kid (day = America/Bogota) | 10 searches a day, 3 activity requests a day, 3 requests pending at a time |
| Ideas per search | 3 to 5 |
| Secret | `OPENAI_API_KEY`, the same one the voice helper uses (Functions runtime only; never in the app bundle, Firestore or logs) |

Catalog (fallback) searches do not count toward the 10 searches a day. AI searches count even if moderation rejects the topic.

## What is sent to OpenAI

- the topic the kid typed or dictated (trimmed, 60 characters at most) and the chosen pillar, if any;
- the kid's age group (`5-8`, `8-12` or `12-16`), the language (`es` or `en`) and the family currency;
- the family's active activities: title, description (160 characters at most), pillar and price, with kid and parent names replaced by "the kid" and "mom or dad".

Never sent: names, ids, birth year, balances. Every idea comes back as text only; nothing becomes an activity until a parent approves it and sets the price.

## Checklist

1. **Secret. Nothing to do.** `OPENAI_API_KEY` already exists in project `opsix-kids-money` and the runtime service account `900542785224-compute@developer.gserviceaccount.com` already has `roles/secretmanager.secretAccessor` on it (see [`voice-helper-production.md`](voice-helper-production.md)). Only the new callable `searchIdeas` lists it in `secrets` (the deploy binds it there); `requestActivity`, `decideActivityRequest` and the trigger `onActivityRequest` never call OpenAI and do not get it. `defineSecret` fails the deploy if the secret is missing.
2. **New Eventarc trigger. Prerequisites already granted.** `onActivityRequest` is a Firestore-triggered function like `onHelperTurn` and `onInvoiceEvent`. The project-level bindings (Pub/Sub `serviceAccountTokenCreator`, compute SA `run.invoker` and `eventarc.eventReceiver`) were added once by hand for those, so the deploy needs nothing more. For a new project, run the commands in step 4 of the voice helper checklist first. `scripts/check-prod-iam.sh` does not check them.
3. **Spend limit and auto-recharge.** The owner sets these in the OpenAI dashboard, on the same OpenAI project as the voice helper: a monthly spend limit (the hard stop if usage runs away) and, if wanted, auto-recharge. Code limits per kid bound the cost, but they are not a budget. Confirm the prices above on OpenAI's price page before relying on them: they change.
4. **Kiwi legal review of the consent text.** The consent copy is a draft pending review by Kiwi's legal team (children's data: COPPA and Colombian data protection law). The text is `ideas.parent.consent` in `app/src/i18n/es.json` and `en.json`. If the wording changes, bump `IDEAS_CONSENT_VERSION` in `packages/shared/src/ideas.ts` so every parent is asked again; a kid whose consent is stale gets catalog ideas only.
5. **Indexes.** The deploy adds new composite indexes for `activityRequests` (`firestore.indexes.json`). They take a few minutes to build after the deploy; until they are ready the kid's "Mis pedidos" list and the parent's "Ideas que pidieron" can fail to load. Check they show "Enabled" in the Firebase console (Firestore → Indexes) before the checks below.
5b. **TTL policy on searches (once per project).** Each `ideaSearches` doc holds the kid's topic and carries `expiresAt`, 30 days after the search (`SEARCH_KEEP_MS` in `functions/src/searchIdeas.ts`). A Firestore TTL policy deletes it then, usually within a day of `expiresAt`. Requests copy the idea they need, so nothing breaks when a search goes. Turn it on with:
   ```
   gcloud firestore fields ttls update expiresAt --collection-group=ideaSearches --enable-ttl --project opsix-kids-money
   ```
   Check it with `gcloud firestore fields ttls list --project opsix-kids-money`: `ideaSearches` should be listed next to `notificationDeliveries`. Searches written before this change have no `expiresAt` and are never deleted by the policy.
6. **Live smoke test, right after the deploy.** With a kid whose parent switched on "Ideas con IA", run one real search (a pillar or a topic). It must show AI ideas, without the note "Estas son ideas para empezar": that note means the search fell back to the catalog. Then read the function logs (`firebase functions:log --only searchIdeas`, or Cloud Logging) and look for `searchIdeas fallback`. Each line carries only the stage (`generate`, `moderate-topic` or `moderate-ideas`) and the status (an HTTP code such as 401 or 429, `timeout` or `error`), never the topic or the ideas. A 401 points at the key, 429 at the spend limit or rate limit.
7. **Manual check on real phones**, one Android and one iPhone:
   - a parent turns on "Ideas con IA" in Niños and accepts the consent;
   - the kid opens "✨ Más ideas", taps a pillar and asks for an idea;
   - the parent sees "Ideas que pidieron (N)" in the Inbox (and the push, if notifications are on), changes the price and approves;
   - the new activity shows on the kid's Home.

## Turning it off

- For one kid: a parent flips "Ideas con IA" off in Niños. The kid's next search returns catalog ideas only.
- For everyone: revoke or rotate the key in OpenAI (see the voice helper doc for rotating). This also stops the voice helper, which shares the key.
