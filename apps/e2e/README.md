# @gamedevpl/e2e

A signed-in walk through the **deployed** site in a real browser.

Everything else in this repo tests code in isolation. This suite tests the thing users
actually get: the built bundle, served by the real API, with a generated game booting in
a sandboxed iframe. It exists for the failures that only appear there — a game whose
canvas never starts, a route that renders blank instead of a state, a missing tab icon
costing every visit a 404.

## Running it

```bash
GAMEDEV_ACCESS_TOKEN=gdpl_pat_… npm run e2e
```

Note the script is `e2e`, not `test`. That is deliberate: the root `npm run test` fans out
across workspaces with `--if-present`, and a browser suite pointed at a real deployment does
not belong in a run people expect to be offline, fast, and about the working tree. Anyone
holding a token would otherwise put every local `npm test` on the network — and see it fail
whenever the deployed site lags their branch.

Both prerequisites are environmental, and a miss **skips loudly** rather than failing —
same reasoning as the optional authenticated smoke in `.github/workflows/deploy.yml`: a
skipped check is absence of signal, and reporting it as a pass is the actual harm.

| Requirement            | Why                                                                                                    | If missing  |
| ---------------------- | ------------------------------------------------------------------------------------------------------ | ----------- |
| `GAMEDEV_ACCESS_TOKEN` | Signs in as a `bot:` identity — see [`docs/agent-access-tokens.md`](../../docs/agent-access-tokens.md) | Suite skips |
| A Playwright Chromium  | Driven headless; found under `PLAYWRIGHT_BROWSERS_PATH` (default `/opt/pw-browsers`)                   | Suite skips |

Overrides: `E2E_BASE_URL` (default `https://www.gamedev.pl`) to point at a candidate
revision, `E2E_CHROMIUM_PATH` to name a browser binary explicitly.

Because it needs a credential, this suite **does not run in normal PR CI** — it skips
there. Run it against a candidate URL before promoting a deploy, or by hand while
working on the front end.

The exception is the **hermetic** files — `frame-document`, `editor-sensing`, `play-telemetry`,
`cli-diff-view`, `studio-journal`, `game-artifact-gate`, and `kit-browser-archive`. They serve their own fixtures and never touch a deployment or a
token, so CI runs them on every PR (`npm run e2e:hermetic -w @gamedevpl/e2e`, job
_Hermetic browser tests_ in `ci.yml`). A new file that needs neither belongs in that script.

The same job also runs `framed-play` (`npm run e2e:framed-local`), against the API serving
the branch's own web build on loopback, so an embedding regression fails the PR rather than
the deploy.

`draft-play-link` (`npm run e2e:draft-play-local`, same job, after the web build) mints an
app play link for a seeded draft and opens it in a fresh browser. It puts a small proxy in
front of the API that forwards only the `__session` cookie, as Firebase Hosting does in
production. One case first installs the service worker against an older shell, then
opens the link: a worker from the previous deploy must not answer it.

### Do not put `GAMEDEV_ACCESS_TOKEN` in `ci.yml`

This is a public repo, and making the suite run in CI is the obvious next thought. It is
the one change here that would actually be dangerous.

`ci.yml` triggers on `pull_request`, which runs **code authored by the pull request** —
`npm run lint`, `npm run test`, and `npm run build` all execute whatever the branch says
they execute. Today that is harmless, because the only secret it can see is
`GAMES_REPO_TOKEN` and fork PRs get no secrets at all. Add `GAMEDEV_ACCESS_TOKEN` to that
workflow and any PR raised from a branch _inside_ the repo could exfiltrate it by editing
a test file.

`deploy.yml` is the safe home, and already holds the secret: it triggers only on
`push: branches: [master]`, so nothing runs there until it has been reviewed and merged.
Wire the suite in next to the existing authenticated smoke, pointed at `CANDIDATE_URL`
before traffic is promoted.

## One token exchange per run

`POST /api/auth/session` is rate limited to **20 per hour**, and that budget is shared
with anything else using the same token. `src/globalSetup.ts` therefore exchanges once per
run and hands the session state to every test file; nothing else may call that endpoint.

This is worth knowing because of how the limit fails: it answers `429`, which reads as an
expired or revoked credential. If a run suddenly cannot sign in, check the status code
before reaching for `token:mint` — minting a second token does not buy more budget and
leaves you with two credentials to revoke.

## It talks to production

The default `E2E_BASE_URL` is the live site. The tests are read-only by design: they
browse, play, and inspect, but never submit an idea (which would spend real generation
quota) and never write catalog state. Keep it that way — if you need to exercise the
creation flow, point `E2E_BASE_URL` at a candidate revision first.

## The proxy gotcha

In a sandboxed environment that routes egress through a CONNECT proxy (Claude Code on
the web, among others), Chromium needs two launch settings or **every** navigation fails
`net::ERR_CONNECTION_RESET` — including `https://example.com`, while `curl` to the same
host succeeds. That asymmetry reads as a site outage and is not one.

`src/browser.ts` applies both:

- `proxy: { server: HTTPS_PROXY }` — Chromium does not read the env var the way curl does.
- `--ssl-version-max=tls1.2` — the non-obvious one. Chromium's default TLS 1.3
  ClientHello (large, carries post-quantum key shares) gets its tunnel reset by the proxy.

Never work around this by disabling TLS verification or unsetting `HTTPS_PROXY`. See
[`.claude/skills/browse-live-site/SKILL.md`](../../.claude/skills/browse-live-site/SKILL.md)
for driving the same setup by hand.

## Studio shell layout gate

`src/studio-shell.test.ts` checks that an open Creator Studio thread owns the window
(no page scroll, transcript scroller of its own, bottom bars never cover the composer)
at every CSS band — and that the same window claim holds **while the shelf is still
loading**, so the marketing footer cannot flash before a game opens. It **stubs**
`/api/me/studio` and the fixture game's status response rather than borrowing whatever
happens to sit on `bot:e2e`'s shelf: an empty shelf used to make all four widths skip
while the deploy still went green (#392). The loading-state cases hold the shelf JSON
deliberately. The real React tree and stylesheet still run; only the JSON is replaced,
so the suite stays read-only against production.

## Framed play against a local build

`src/framed-play.test.ts` frames `/play/<slug>` from a routed cross-site host and reloads
once the service worker controls the frame. It needs no token, and it runs against a local
server as well as a candidate:

`npm run e2e:framed-local -w @gamedevpl/e2e` does the last two steps after a web build
(`npm run build -w @gamedevpl/web`), which is what CI runs. By hand:

```bash
npm run build
```

```bash
WEB_DIST_DIR=$PWD/apps/web/dist PORT=3099 node apps/api/dist/platform/server.js
```

```bash
env -u GAMEDEV_ACCESS_TOKEN -u HTTPS_PROXY E2E_BASE_URL=http://localhost:3099 npm run e2e -w @gamedevpl/e2e -- src/framed-play.test.ts
```

Both variables go: a token makes globalSetup exchange it against the local server, which
refuses it, and Playwright sends even loopback traffic through a configured proxy. The test grants `local-network-access`; without it Chromium holds a public-looking host's
iframe of a loopback URL at a permission prompt and the page never loads.

To see the reload case fail, serve a worker that answers framed navigations with the cached
shell (drop the `request.destination` line from `dist/sw.js`). **Delete `dist/sw.js.br`
and `dist/sw.js.gz` too.** The server prefers the precompressed files, so a browser keeps
getting the untouched worker while `curl` shows your edit, and the case passes for a reason
that has nothing to do with the fix. That is how this check was first judged unable to fail.
A genuine failure reads `Refused to frame ... frame-ancestors 'none'`, the same message the
js13kgames.com embed showed.

## This suite cannot see WebKit-only bugs

Everything here runs on the pre-installed Playwright **Chromium**, with `isMobile`/
`hasTouch`/a phone `viewport` used to approximate an iPhone. That approximation has a
real ceiling: Chromium does not implement `env(safe-area-inset-*)` (always resolves to
`0px`, notch or not) and cannot enter `display-mode: standalone` the way an installed iOS
PWA does — no browser chrome, no back gesture, no way out of a stuck screen except
whatever the page itself offers.

This was not a theoretical gap. A session ran an extensive phone-viewport sweep of
Studio — hit-tests, drag gestures, a full state-transition map — and it all passed,
while the actual failure a real iPhone PWA user hit (a full-screen chat sheet with no
way back out) was invisible to every one of those checks: the bug lived specifically in
how the sheet's top offset falls back to `0px` under the status bar, and in an iOS
WebKit pointer-capture quirk Chromium doesn't reproduce. It only surfaced once someone
described what happened on their actual device.

Treat a green run here as "the DOM, layout, and JS are sound in Chromium" — not as "this
works on an iPhone." For anything touching `env(safe-area-inset-*)`, PWA standalone
behavior, or WebKit-specific touch/pointer quirks, the only real check is a real device
(or asking someone who has one), not a wider sweep of this suite.

## Adding a test

Two rules, both learned the hard way:

**Assert what you can actually verify.** The games are AI-generated; their HUD copy, art,
and scoring are not a contract. "The canvas keeps producing frames" is checkable across
any game. "The score went up when I pressed a key" is not — most of these games animate
on their own, so that assertion passes on idle drift and proves nothing.

**Explain every entry you add to `EXPECTED_NOISE`.** It is an assertion about intent, so
each pattern needs the code that produces it. The bar matters: a `Failed to load
resource` line carries no URL in its text, and allowlisting the whole shape — the
tempting shortcut — is what hid the missing-favicon 404 through an entire manual
walkthrough. `collectProblems` now folds in the console message's location URL so these
stay triageable.
