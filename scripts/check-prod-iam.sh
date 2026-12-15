#!/usr/bin/env bash
# Checks the four IAM grants production needs but that no deploy creates.
# Each one, when missing, breaks the live app with no error in the code:
#
#   1. every callable function lets anyone invoke it (allUsers run.invoker);
#      the functions check the Firebase sign-in themselves. Missing: the app
#      gets 403 on every button that calls a function.
#   2. the functions' runtime service account may sign tokens as itself
#      (iam.serviceAccountTokenCreator), so mintKidToken can sign a kid in.
#      Missing: every kid code reads "Ese código no sirve".
#   3. the Storage service agent may read Firestore from rules
#      (firebaserules.firestoreServiceAgent). Missing: every photo and voice
#      upload is denied.
#   4. the functions' runtime service account may send push messages, and the
#      three notification APIs are on. Missing: parents are never notified.
#
# Usage: scripts/check-prod-iam.sh <project-id> [region]
# Exits non-zero if a grant is missing or cannot be checked. A check the
# caller has no permission to READ is reported as a warning, not a failure.
set -uo pipefail

PROJECT="${1:?usage: check-prod-iam.sh <project-id> [region]}"
REGION="${2:-us-central1}"
GCLOUD="${GCLOUD:-gcloud}"
failed=0

fail() { echo "::error::$*"; failed=1; }
warn() { echo "::warning::$*"; }
ok()   { echo "ok: $*"; }

number=$("$GCLOUD" projects describe "$PROJECT" --format='value(projectNumber)') \
  || { fail "cannot read project $PROJECT"; exit 1; }

# 1. callable functions are publicly invokable
services=$("$GCLOUD" run services list --project "$PROJECT" --region "$REGION" \
  --filter='metadata.labels.deployment-callable=true' --format='value(metadata.name)') \
  || { fail "cannot list Cloud Run services"; exit 1; }
[ -n "$services" ] || fail "no callable functions found in $REGION"
runtime_sa=""
for svc in $services; do
  policy=$("$GCLOUD" run services get-iam-policy "$svc" --project "$PROJECT" --region "$REGION" --format=json) \
    || { fail "cannot read IAM policy of $svc"; continue; }
  if jq -e '.bindings[]? | select(.role=="roles/run.invoker") | .members[] | select(.=="allUsers")' \
      <<<"$policy" >/dev/null; then
    ok "$svc is invokable"
  else
    fail "$svc has no allUsers run.invoker binding: the app will get 403. Fix: gcloud run services add-iam-policy-binding $svc --project $PROJECT --region $REGION --member=allUsers --role=roles/run.invoker"
  fi
  [ -n "$runtime_sa" ] || runtime_sa=$("$GCLOUD" run services describe "$svc" --project "$PROJECT" \
    --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
done

# 2. the runtime service account can sign custom tokens as itself
if [ -n "$runtime_sa" ]; then
  if sa_policy=$("$GCLOUD" iam service-accounts get-iam-policy "$runtime_sa" --project "$PROJECT" --format=json 2>/dev/null); then
    if jq -e --arg m "serviceAccount:$runtime_sa" \
        '.bindings[]? | select(.role=="roles/iam.serviceAccountTokenCreator") | .members[] | select(.==$m)' \
        <<<"$sa_policy" >/dev/null; then
      ok "$runtime_sa can sign kid tokens"
    else
      fail "$runtime_sa cannot sign tokens: kid codes will fail. Fix: gcloud iam service-accounts add-iam-policy-binding $runtime_sa --project $PROJECT --member=serviceAccount:$runtime_sa --role=roles/iam.serviceAccountTokenCreator"
    fi
  else
    warn "could not read the IAM policy of $runtime_sa (the deployer needs iam.serviceAccounts.getIamPolicy), so token signing was not checked"
  fi
fi

# 3. Storage rules can read Firestore
storage_agent="serviceAccount:service-${number}@gcp-sa-firebasestorage.iam.gserviceaccount.com"
project_policy=$("$GCLOUD" projects get-iam-policy "$PROJECT" --format=json) \
  || { fail "cannot read the project IAM policy"; exit 1; }
if jq -e --arg m "$storage_agent" \
    '.bindings[]? | select(.role=="roles/firebaserules.firestoreServiceAgent") | .members[] | select(.==$m)' \
    <<<"$project_policy" >/dev/null; then
  ok "Storage rules can read Firestore"
else
  fail "Storage rules cannot read Firestore: photo and voice uploads will be denied. Fix: gcloud projects add-iam-policy-binding $PROJECT --member=$storage_agent --role=roles/firebaserules.firestoreServiceAgent --condition=None"
fi

# 4. the functions can send notifications
if [ -n "$runtime_sa" ]; then
  can_send=""
  for role in $(jq -r --arg m "serviceAccount:$runtime_sa" \
      '.bindings[]? | select(any(.members[]; .==$m)) | .role' <<<"$project_policy"); do
    case "$role" in
      projects/*) perms=$("$GCLOUD" iam roles describe "${role##*/}" --project "$PROJECT" --format='value(includedPermissions)' 2>/dev/null) ;;
      *) perms=$("$GCLOUD" iam roles describe "$role" --format='value(includedPermissions)' 2>/dev/null) ;;
    esac || { can_send="${can_send:-unknown}"; continue; }
    case ";$perms;" in *";cloudmessaging.messages.create;"*) can_send=yes; break ;; esac
  done
  case "$can_send" in
    yes) ok "$runtime_sa can send notifications" ;;
    unknown) warn "could not read every role of $runtime_sa, so sending notifications was not checked" ;;
    *) fail "$runtime_sa cannot send notifications. Fix: gcloud projects add-iam-policy-binding $PROJECT --member=serviceAccount:$runtime_sa --role=roles/firebasecloudmessaging.admin --condition=None" ;;
  esac
fi
# the first sends; the other two are what a parent's phone calls to register
if enabled=$("$GCLOUD" services list --enabled --project "$PROJECT" --format='value(config.name)' 2>/dev/null); then
  for api in fcm firebaseinstallations fcmregistrations; do
    if grep -qx "$api.googleapis.com" <<<"$enabled"; then ok "$api API is on"
    else fail "$api API is off: notifications cannot work. Fix: gcloud services enable $api.googleapis.com --project $PROJECT"; fi
  done
else
  warn "could not list enabled APIs (the deployer needs serviceusage.services.list), so the notification APIs were not checked"
fi

exit "$failed"
