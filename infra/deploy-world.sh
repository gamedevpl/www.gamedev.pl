#!/usr/bin/env bash
#
# Deploy the gamedev-world zone host to Cloud Run (docs/p3-zone-host-infra.md).
# OWNER-RUN, and separate from deploy-api.sh on purpose: its own image, its own
# lifecycle, and its own origin.
#
# Prerequisites (both already exist for the app service):
#   - the `zone-ticket-secret` secret for zone tickets.
#   - the `github-token` secret: the host reads each game's sim.ts and shared/sim-math.ts
#     from the games repo at the published ref.
#
# After the first deploy, point the API at it so admission starts handing out tickets:
#   gcloud run services update gamedev-app --region <region> \
#     --update-env-vars ZONE_HOST_URL=$(gcloud run services describe gamedev-world \
#       --region <region> --format 'value(status.url)')
# Until that variable is set, /api/games/:slug/zone/ticket 404s and every game plays on
# exactly as it did — which is the right default, not a broken state.
#
# Then run:
#   PROJECT_ID=my-proj ./infra/deploy-world.sh
#
# Override via env: REGION, SERVICE, REPO, GAMES_REPO, RUNTIME_SA,
# ZONE_TICKET_PREV_SECRET (only while accepting tickets from an earlier key).
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID to your GCP project id}"
REGION="${REGION:-europe-west1}"
SERVICE="${SERVICE:-gamedev-world}"
REPO="${REPO:-gamedev}"
GAMES_REPO="${GAMES_REPO:-gamedevpl/www.gamedev.pl-games}"
# The host's own identity: Firestore for zone snapshots plus the two secrets above, and
# nothing else (infra/setup-runtime-sa.sh). deploy.yml pins the same value when it
# advances the image, so neither path can drop the host back onto the default compute
# account.
RUNTIME_SA="${RUNTIME_SA:-${SERVICE}@${PROJECT_ID}.iam.gserviceaccount.com}"

IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/world:$(date +%Y%m%d-%H%M%S)"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Building image via Cloud Build: ${IMAGE}"
gcloud builds submit "$REPO_ROOT" --config "$REPO_ROOT/infra/cloudbuild-world.yaml" \
  --substitutions "_IMAGE=${IMAGE}" --project "$PROJECT_ID"

SECRET_MAPPINGS=()
for secret in zone-ticket-secret github-token; do
  if ! gcloud secrets describe "$secret" --project "$PROJECT_ID" >/dev/null 2>&1; then
    echo "!! secret '${secret}' not found. The host cannot verify tickets or read sims without both." >&2
    exit 1
  fi
done
SECRET_MAPPINGS+=("ZONE_TICKET_SECRET=zone-ticket-secret:latest" "GITHUB_TOKEN=github-token:latest")
if [ -n "${ZONE_TICKET_PREV_SECRET:-}" ]; then
  gcloud secrets describe "$ZONE_TICKET_PREV_SECRET" --project "$PROJECT_ID" >/dev/null
  SECRET_MAPPINGS+=("ZONE_TICKET_SECRET_PREV=${ZONE_TICKET_PREV_SECRET}:latest")
fi
joined=$(IFS=,; echo "${SECRET_MAPPINGS[*]}")

WORLD_ARGS=(--set-env-vars "GAMES_REPO=${GAMES_REPO}")
if [ "${ZONE_SPECTATORS:-}" = 1 ]; then
  WORLD_ARGS=(--set-env-vars "GAMES_REPO=${GAMES_REPO},ZONE_SPECTATORS=1" --concurrency 180)
fi

echo "==> Deploying to Cloud Run (scale-to-zero)"
# --min-instances 0 is the whole cost model, and it is honest only because a zone with
# nobody in it hibernates: the last player leaving snapshots the world, drops the sim and
# closes the socket, so the instance drains with no further mechanism. See §4 of the doc.
#
# --max-instances 1 for the same reason mp.ts pins the app service: a zone lives in the
# memory of one process, and a second instance would mean two hosts believing they own
# the same world. Raising it needs the zone directory first (§5, "later, with named
# triggers") — the wire protocol already carries the host URL per zone, so the shell does
# not change when that lands.
#
# --timeout 3600 is Cloud Run's ceiling and it bounds a session, not a world: the client
# reconnects and the zone wakes where it stopped.
#
# --cpu 2 is about `isolated-vm`, not about throughput. The sim runs on its own thread, so
# on a single core it competes with the main thread's games-repo fetch, Firestore read and
# GC — and the cage's ceilings are wall-clock, so a descheduled isolate spends its budget
# without executing. That is the mechanism behind five A6 timeouts landing in five
# unrelated leaf functions (`sin`, `cos`, `reduce`, `loadSim`, `nextRandom`) between
# 2026-08-02 and 2026-08-06, none of which was doing anything expensive. A second core
# lets the sim run while the host is doing host work. The wide startup budget in
# zone-core/src/zone.ts is the other half; this is the half that treats the cause.
# Cost: CPU bills while a request is in flight, and a zone session holds its socket open,
# so an occupied zone costs roughly double. An empty one still scales to zero and costs
# nothing, which is where this service spends almost all of its time.
#
# --cpu-boost is stated here rather than inherited. The deployed service already carried
# `startup-cpu-boost: true` with nothing in this script asking for it — it survived only
# because `gcloud run deploy` preserves annotations it is not told to change, which is the
# same way a hand-set value quietly disappears the first time something does change it.
gcloud run deploy "$SERVICE" \
  --image "$IMAGE" \
  --region "$REGION" \
  --project "$PROJECT_ID" \
  --platform managed \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 1 \
  --cpu 2 \
  --cpu-boost \
  --memory 512Mi \
  --timeout 3600 \
  --port 8081 \
  --service-account "$RUNTIME_SA" \
  "${WORLD_ARGS[@]}" \
  --set-secrets "$joined"

echo "==> Done. The zone host is live at:"
gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT_ID" \
  --format 'value(status.url)'
