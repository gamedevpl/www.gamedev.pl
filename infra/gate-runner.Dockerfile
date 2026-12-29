# The image the quality gate runs in.
#
# Every gate run used to rebuild this environment from scratch inside the paid build:
# clone the platform, `apt-get install ffmpeg chromium`, `npm ci` the monorepo, then
# `npm run build:packages` — four phases identical on every run, before a single line of
# the candidate was looked at. Baking them here moves that work onto the GitHub runner,
# inside its free allowance, exactly as `deploy.yml` already does for the app image:
#
#   Built on this runner, not in Cloud Build. […] every master push was paying Cloud
#   Build to do it a second time — 627 builds and ~1,900 default-pool minutes in
#   August 2026, for work GitHub's runner does inside its free allowance.
#
# Same trade, second place. September 2026 was ~2 gate runs a day at roughly 12 paid
# minutes each, of which 4–5 were this setup; the budget alert that prompted the change
# fired on a month that would otherwise have finished just under its ceiling.
#
# HOSTILE-INPUT INVARIANT (BY-11): this image is CONFIG, not data. It is built from the
# platform repo at a reviewed commit and pinned by digest-bearing tag into the build
# spec. Candidate sources never enter it — they are fetched inside the run, as before.
# One consequence is a tightening rather than a cost saving: the paid step no longer
# runs `apt-get` in the same container that later executes agent-authored code.
#
# Build context is the repo ROOT (npm workspaces):
#   docker build -f infra/gate-runner.Dockerfile -t gate-runner .

# node:22 and not -slim, deliberately. Today's inline step installs on top of the full
# image and runs `npm ci` with scripts enabled, so zone-core's optional `isolated-vm`
# compiles against a toolchain that is present. Slimming the base here would change what
# the gate's dependency tree resolves to, which is a different change from making it
# faster — and one that would be discovered as a failing gate rather than a failing build.
FROM node:22

# Google Chrome stable from Google's apt repo rather than Debian's `chromium`, or a
# per-run Playwright/Puppeteer download: the capture harness expects a browser on PATH,
# and one install at image build time beats a fetch inside every gate run. Debian's
# package trails upstream security releases, sometimes by weeks; this image runs
# untrusted game code, so the browser follows Chrome stable on every rebuild. The .deb
# ships SwiftShader (libvk_swiftshader.so) and ANGLE, which software WebGL capture needs,
# and its own setuid chrome-sandbox, so chromium-sandbox is no longer needed.
# CHROME_MIN_MAJOR fails the build if the repo ever serves an older browser.
#
# iptables is for one rule: the runner refuses the sandbox user's traffic to the metadata
# server (apps/api/src/delivery/gate-sandbox.ts). chromium-sandbox is the setuid helper
# Chrome falls back to when the build host gives it no user namespaces; best effort,
# because the package name is the one part of this line a base-image bump can move.
# fonts-noto-color-emoji: games draw emoji in canvas text (a honey pot for a price, a
# heart for lives). Without a colour emoji font, headless Chrome draws them as empty
# boxes, so gate frames, thumbnails and the visual judge saw "35 ▯" where players see
# "35 🍯".
ARG CHROME_MIN_MAJOR=157
RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends ffmpeg git ca-certificates iptables curl gnupg fonts-noto-color-emoji \
 && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
 && apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends google-chrome-stable \
 && test -f /opt/google/chrome/libvk_swiftshader.so \
 && major="$(google-chrome --version | sed -E 's/[^0-9]*([0-9]+)\..*/\1/')" \
 && echo "google-chrome major ${major}" && [ "${major}" -ge "${CHROME_MIN_MAJOR}" ] \
 && rm -rf /var/lib/apt/lists/*

# The user candidate code runs as. The runner starts as root (Cloud Build runs steps that
# way) and keeps the credentials; `npm ci`, `check:game` and the browser run as this user,
# which cannot read root's /proc/<pid>/environ and lets Chrome keep its sandbox.
# See www.gamedev.pl-ops/infra/gate-hardening.md and apps/api/src/delivery/gate-sandbox.ts.
RUN useradd --uid 10001 --user-group --no-create-home --shell /usr/sbin/nologin gate

# A shim rather than the browser itself, for two reasons carried over verbatim from the
# inline step (keep the three in step — here, infra/cloudbuild-gate.yaml, and
# apps/api/src/delivery/gate-trigger.ts):
#
#   1. The capture harness defaults to spawning `google-chrome`; the shim keeps one
#      path (GAME_CAPTURE_CHROME) for every caller, whichever browser package is in.
#   2. Chrome refuses to start as root without --no-sandbox, and `tools/capture.ts`
#      neither adds that flag nor takes it from the environment. The gate now runs the
#      browser as the `gate` user, so the shim adds --no-sandbox only when it is still
#      root (a hand run of an older runner) or when the run probed the sandbox unusable
#      on this host and set GATE_CHROME_NO_SANDBOX=1. Fixed here rather than in the games
#      repo on purpose: capture.ts is hashed whole into `captureSourceHash`, so touching
#      it restages the media of every published game — a catalog-wide recapture.
RUN chrome_bin="$(command -v google-chrome || command -v chromium || command -v chromium-browser)" \
 && printf '#!/bin/sh\nif [ "$(id -u)" = 0 ] || [ "${GATE_CHROME_NO_SANDBOX:-}" = 1 ]; then exec "%s" --no-sandbox "$@"; fi\nexec "%s" "$@"\n' "$chrome_bin" "$chrome_bin" > /usr/local/bin/gate-chrome \
 && chmod +x /usr/local/bin/gate-chrome

# An explicit cache path, not the default under $HOME: Cloud Build sets HOME per step,
# so a cache baked into /root/.npm would simply not be found at run time.
ENV GAME_CAPTURE_CHROME=/usr/local/bin/gate-chrome \
    CHROME_PATH=/usr/local/bin/gate-chrome \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    npm_config_cache=/opt/npm-cache \
    GATE_SANDBOX_USER=gate

# Warm the npm cache with the harness's dependency set (phase 2).
#
# The harness is cloned per run at the version's own engine ref, so its node_modules
# cannot be baked. Its *packages* can: this fetches them once here and throws the tree
# away, leaving populated tarballs in the cache. At run time `npm ci` then resolves from
# disk instead of the network for everything that has not changed since this image was
# built, and npm verifies each one against the harness lockfile's integrity hashes — so a
# ref whose dependencies differ silently falls back to fetching the difference. A stale
# cache is a slower run, never a wrong one.
#
# Two deliberate choices, both load-bearing:
#
#   --ignore-scripts: the games repo is agent-authored. Fetching its declared third-party
#   packages is the same set the gate would fetch anyway, but running its install scripts
#   inside our image build would let candidate-adjacent content execute in the one place
#   this design treats as trusted. Never remove this flag.
#
#   A BuildKit secret, not an ARG or ENV: the token mounts for this layer only and is
#   never written into the image. The clone (with its `.git`, which holds the tokenised
#   remote) is removed inside the same RUN, so no layer carries it either.
#
# The cache is in the image and nowhere else, on purpose. The obvious alternative — a
# cache object in the games store bucket — would be writable by the gate service account,
# whose credentials are reachable from candidate code via the metadata server. That makes
# a node_modules cache a write-once-execute-everywhere hole: one hostile game poisons
# every later gate run. See www.gamedev.pl-ops/infra/gate-hardening.md (BY-11).
ARG GAMES_REPO=gamedevpl/www.gamedev.pl-games
# Best-effort, not `set -e`: a games-repo hiccup (rate limit, a 404 on one dependency)
# must cost a cold cache, not the whole image. Chromium, ffmpeg and the platform below
# are the parts this image cannot ship without.
RUN --mount=type=secret,id=games_token \
    set -u; \
    if [ -s /run/secrets/games_token ]; then \
      token="$(cat /run/secrets/games_token)"; \
      if git clone --depth 1 --filter=blob:none --sparse "https://x-access-token:${token}@github.com/${GAMES_REPO}.git" /tmp/harness-warm \
        && ( cd /tmp/harness-warm && npm ci --no-audit --no-fund --ignore-scripts ); then \
        echo "npm cache warmed from ${GAMES_REPO}"; \
      else \
        echo "npm cache warm-up failed — cache left cold or partial, gate runs fetch the rest as before"; \
      fi; \
      rm -rf /tmp/harness-warm; \
    else \
      echo "no games token supplied — npm cache left cold, gate runs fetch as before"; \
    fi

# The platform the gate runs *from*. Not the harness: that is the games repo at the
# version's own pinned engine ref, which only the manifest knows, so the runner still
# fetches it per run.
#
# Baking it changes one thing worth stating plainly. The gate used to clone `master` at
# the moment of the run; it now carries the platform from the image, which `deploy.yml`
# builds from the same commit it deploys. So a candidate is checked against the code that
# is actually serving the site rather than a master that may be minutes ahead of it —
# which is the stricter reading of what a gate verdict is supposed to mean.
WORKDIR /opt/platform
COPY . .

# Scripts left enabled, matching the inline step this replaces: see the base-image note
# above, and apps/api/Dockerfile's paragraph on why --omit=optional must stay off an
# esbuild-bearing install.
RUN npm ci --no-audit --no-fund

# Workspace packages resolve through `main: dist/index.js`, and `dist` is gitignored —
# `npm ci` symlinks them but leaves them unbuilt. The gate did not run this once, and the
# first `@gamedevpl/contract` import to reach its module graph took every run down at
# load: no verdict written, deliveries stuck in `submitted` reading as "verification
# hasn't started". Keep ahead of gate:run.
RUN npm run build:packages

# Last, after every root-run install has written to it: the harness `npm ci` runs as
# `gate` and writes here too. Copy-on-write per run, so nothing a run writes outlives it.
RUN mkdir -p /opt/npm-cache && chown -R gate:gate /opt/npm-cache

# No CMD: Cloud Build supplies the entrypoint and the command for each run.
