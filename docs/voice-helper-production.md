# Voice helper ("🐷 Ayúdame"): production checklist

These steps are run by a person, not by CI. The helper is off by default for every kid, so nothing changes in production until a parent turns on "Asistente de voz" for a kid.

## Settings the code ships with

| Setting | Value |
| --- | --- |
| Provider | OpenAI Realtime only |
| Model | `gpt-realtime-2.1-mini` |
| Voice | `marin` |
| `max_output_tokens` | 250 |
| Sessions | 5 started per kid per day (day = America/Bogota), 5 minutes each (25 minutes a day), ends after 60 s of silence |
| Secret | `OPENAI_API_KEY` (Functions runtime only; never in the app bundle, Firestore or logs) |

No audio is stored. Only the text of each turn is saved (500 characters at most, 200 turns per session).

## Checklist

1. **Create the OpenAI API key** in a dedicated OpenAI project for Money Kids.
2. **Set a monthly spend limit** in that OpenAI project. This is the hard stop if usage runs away.
3. **Set the secret. Already done.** `OPENAI_API_KEY` version 1 is set in project `opsix-kids-money`. Run the command again only to rotate the key, and never paste the value anywhere else:
   ```bash
   firebase functions:secrets:set OPENAI_API_KEY --project opsix-kids-money
   ```
   `defineSecret` makes the deploy fail if the secret is missing, so it must exist before merging.
4. **IAM.** Two parts: one is done, one needs a person with project IAM rights before the first deploy.
   - **Done: Secret Manager.** `roles/secretmanager.secretAccessor` on secret `OPENAI_API_KEY` for the runtime service account `900542785224-compute@developer.gserviceaccount.com` (so `startHelperSession` can read the key), and `roles/secretmanager.viewer` on that secret for `github-deployer@opsix-kids-money.iam.gserviceaccount.com` (so the deploy can verify the secret exists).
   - **Done (2026-12-15): project-level bindings for the first Firestore-triggered function.** `onHelperTurn` is the project's first Firestore-triggered function (Eventarc). `firebase-tools` tries to add these bindings during deploy and the deployer cannot (it has no `setIamPolicy`), so they were added once by hand. For a new project, run:
     ```bash
     gcloud projects add-iam-policy-binding opsix-kids-money \
       --member="serviceAccount:service-900542785224@gcp-sa-pubsub.iam.gserviceaccount.com" \
       --role="roles/iam.serviceAccountTokenCreator"
     gcloud projects add-iam-policy-binding opsix-kids-money \
       --member="serviceAccount:900542785224-compute@developer.gserviceaccount.com" \
       --role="roles/run.invoker"
     gcloud projects add-iam-policy-binding opsix-kids-money \
       --member="serviceAccount:900542785224-compute@developer.gserviceaccount.com" \
       --role="roles/eventarc.eventReceiver"
     ```
     These are one-time: once the bindings exist, later deploys do not need to add them.
   - **`scripts/check-prod-iam.sh` does NOT check any of this.** Do not read a passing run as proof that the secret or these bindings are in place.
5. **Zero Data Retention for kids under 13. Not done yet.** OpenAI's under-18 API guidance says not to process personal data of children under 13 without ZDR in place. `/v1/realtime` is ZDR-eligible, but only OpenAI can enable it, after approving a request for the Money Kids OpenAI project. Until it is approved, a parent turning the helper on for a kid under 13 sends that kid's voice to OpenAI without ZDR. Parental consent does not replace this. Decision (2026-12-15, product owner): the helper stays on for all ages meanwhile.
6. **Kiwi legal review of the consent text** for children under 13 (COPPA and Colombian data protection law). The text is `helper.consent` in `app/src/i18n/es.json` and `en.json`. If the wording changes, bump `HELPER_CONSENT_VERSION` so every parent is asked again.
7. **Manual check on real phones**, one Android and one iPhone:
   - talk to the helper and get an answer;
   - interrupt the helper while it is talking;
   - tap "Terminar";
   - the answer is not cut mid-sentence by the 250-token cap;
   - helper audio plays on iOS.
8. **Cost per minute, for the PR description.** OpenAI's price list for `gpt-realtime-2.1-mini`, recorded at build time:
   - audio: $10 per 1M input tokens, $20 per 1M output tokens;
   - text: $0.60 per 1M input tokens, $2.40 per 1M output tokens.

   Cost per minute is an estimate only. It depends on how many audio tokens a minute of talking turns into and on how much of the minute the helper speaks, which is capped by `max_output_tokens`. Work it out for a worst case of continuous talk for the full 5 minutes, then multiply by 4 sessions and the number of kids for a daily ceiling. Confirm all prices on OpenAI's price page before relying on them: they change.

## Rotating or turning it off

- Rotate: re-run the `functions:secrets:set` command above and redeploy.
- Turn off for one kid: a parent flips "Asistente de voz" off in Niños.
- Turn off everywhere: revoke the key in the OpenAI project. Kids then see "El asistente no está disponible ahora" and the rest of the app is unaffected.
