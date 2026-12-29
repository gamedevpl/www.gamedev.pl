# Security Model

> **Current model:** gamedev.pl serves a catalog and accepts game specs. Generated game code
> runs in a sandboxed browser iframe, and shared-zone simulations run in `isolated-vm`.
> Creator builds pass through a Cloud Build gate. Managed and external agents use scoped
> credentials for the current round when interacting with the platform's MCP tools.

## Trust boundaries

### 1. Published game code

Agent-written game code is untrusted, including code influenced by public specs or change
proposals. It must render only in an iframe with `sandbox="allow-scripts allow-pointer-lock"` and **without**
`allow-same-origin`.

This protects the parent app's DOM, cookies, and storage. It does not solve every browser risk:

| Risk                                        | Required control                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Outbound requests or data beacons           | Reject network dependencies and publish with a restrictive CSP           |
| CPU/memory abuse                            | Browser smoke tests, reporting, takedown, and conservative bundle limits |
| Phishing UI                                 | Visible generated-content framing and a separate cookieless games origin |
| Offensive, infringing, or deceptive content | Human moderation before publication plus takedown procedures             |
| Broken or misleading games                  | Mechanical validation, browser tests, and review against `SPEC.md`       |

The separate games origin is defense in depth: even if iframe configuration later regresses,
the games origin must not carry app cookies, credentials, or privileged APIs.

#### Frame messages

Every assembled iframe document receives an unpredictable nonce and an early, shell-owned
bootstrap. The bootstrap keeps its nonce and `MessagePort` in a closure, removes its script
element, and exposes only an immutable send function. The host adopts the transferred port
only when the nonce, opaque origin and iframe window match the expected document.

All game messages travel through that port and echo the document nonce. The host constructs
authenticated events for its existing bridge handlers; `isFromGameFrame` rejects raw window
messages, including messages carrying a copied nonce. A first iframe `load` is not proof of
document identity. All host replies also use the document's private port, which cannot follow
its `WindowProxy` into a self-navigation destination.

The bootstrap retires its channel on `pagehide`; the authenticated retirement message tears
down shell resources even before a later iframe `load`. Replacing the host document rotates
the nonce and closes the old channel. Save replies and
snapshot/restore waits are bound to their initiating document; late replies cannot attach to
a replacement. Navigation still retires sensing, microphone, presence and zone resources.
The iframe sandbox remains `allow-scripts allow-pointer-lock` without `allow-same-origin`.

#### Custom game landings

A game an operator allows may deliver one HTML document, `LANDING.html`, to replace its default page at
`/:handle/:slug` ([`game-landings.md`](./game-landings.md)). It is treated like game code:
it renders in an iframe with `sandbox="allow-scripts"`, never `allow-same-origin`, popups or
top navigation, and the response repeats that sandbox in its own CSP header with
`connect-src 'none'` and no remote images, media or frames, so opening the URL directly is just
as isolated. Commands travel only on a `MessagePort` the served bootstrap offers once per load with the
shell's per-mount nonce; the port closes when the frame navigates or remounts, and nothing
but `ready` counts before `ready`. One exception: opening an approved link also arrives as a window
message with the same nonce, from the same frame, because Safari only passes the visitor's tap that way. The shell acts only on the few messages `parseGameLandingMessage`
accepts (ready, play, play-together, a same-site path, an https store page on `GAME_LANDING_OPEN_HOSTS`
opened with `noopener`). The loader stays visible until the current document sends `ready`.
If it times out, the shell displays the default game page. The operator allows a game, not bytes: the creator publishes the
document like game code, and it carries the same trust as the game itself.

A sandbox cannot stop a frame from navigating itself, and the game document's own CSP has
no directive that covers its own navigation. The shell's enforced `frame-src`
(`SHELL_FRAME_SRC` in `@gamedevpl/contract`) does: the embedder's policy is checked for every
navigation of the game iframe, whoever starts it, so a game cannot carry bridge data to
another origin in a URL. Host `srcdoc` replacements are unaffected.

#### Image export

A game may ask to save a PNG to the player's device (`apps/web/src/imageExport.ts`), but the
shell never downloads on the game's say-so. The sandbox is unchanged — still no
`allow-downloads` — so the game only posts `{ t: 'image:export', id, name, data }` over the
authenticated bridge. `id` must be an integer ≥ 0; the shell echoes it on every reply so the
kit can ignore replies meant for another request, and refuses a request without one. The
shell accepts only messages from the current game document, only `data:image/png;base64,`
payloads of at most 8,000,000 characters whose decoded bytes start with the PNG signature,
at most one request per 1.5 s, and one pending request at a time; everything else is
answered `{ t: 'image:exported', id, ok: false }`. An accepted request is answered
`{ t: 'image:export-pending', id }` and shows a shell-owned, text-only prompt
(`ImageExportPrompt`, mounted inside `GameFrame` so every play surface gets it) naming the
sanitized filename — lowercase `[a-z0-9-]`, 48 chars max, `photo` fallback, forced `.png`.
The download happens only in the click handler of the prompt's Save button, a real
shell-side user gesture, from a `Blob` of type `image/png` via a temporary object URL the
shell revokes shortly after; Save stays disabled for its first 500 ms so a game cannot time
a player's click onto it. Save replies `ok: true`; Not now or a 60 s timeout reply
`ok: false`; the frame loading another document drops the request without a reply. The
image is never rendered, evaluated or uploaded by the shell. Outcomes are counted as
`image_export_step` on the visit stream (`requested` / `saved` / `dismissed` / `failed` / `rejected`),
with no slug, filename or image data.

#### Video export

A game may also ask to save a short clip it recorded from its own canvas in the browser
(`apps/web/src/videoExport.ts`, sharing the bridge in `apps/web/src/fileExport.ts`). Nothing
is encoded or uploaded server-side. The game posts `{ t: 'video:export', id, name, data }`
where `data` is an `ArrayBuffer` of at most 64 MiB; the shell accepts it only when the bytes
open with an ISO BMFF `ftyp` box (saved as `video/mp4`, `.mp4`) or an EBML header (saved as
`video/webm`, `.webm`), so the container, not the game, decides the type and extension. The
filename is sanitized like a photo's with a `clip` fallback. Id echo, current-document check,
1.5 s throttle, one pending request, the text-only prompt (`VideoExportPrompt`, also mounted
in `GameFrame`), the 500 ms arming, the Save-click-only download and the 60 s timeout are the
same as for images, with `video:export-pending` and `video:exported` replies. The shell never
plays the clip. Outcomes are counted as `video_export_step` with the same steps and no slug,
filename or video data. The bootstrap's send function forwards a transfer list, so the
kit moves the buffer across the bridge instead of cloning it.

#### Store links

A game may offer its own store page, such as a Steam wishlist (`apps/web/src/gameLink.ts`). The
sandbox still has no `allow-popups`, so the game only posts `{ t: 'link:open', id, url }` over the
authenticated bridge and the shell decides. `gameLink` (`@gamedevpl/contract`) accepts a game page
on Steam, Epic Games Store, App Store or Google Play and **rebuilds** the address: the page's
own id, plus `utm_source`, `utm_medium` and `utm_campaign` of at most 40 word characters each. Any
other host, path, query, port or credential is dropped or refused, so a link cannot lead to a
phishing page or an open redirect and has little room to carry player data out. Id echo,
current-document check, 1.5 s throttle, one pending request across all prompts, the 500 ms arming
and the 60 s timeout are the same as for images, with `link:open-pending` and `link:opened` replies.
The prompt (`GameLinkPrompt`, mounted in `GameFrame`) names the store from the shell's own list, never
text from the game. Only the click on its Open button opens the page, in a new tab with
`noopener,noreferrer`. `ok: true` means the player chose to open it; a browser that blocks the tab is
not visible to the shell. Outcomes are counted as `game_link_step` (`requested` / `opened` /
`dismissed` / `failed` / `rejected`), with no slug or address. To allow another store, add it to
`STORES` in `packages/contract/src/game-link.ts` with a pattern that rebuilds its page address.

Older assembled GameKit versions are adapted in the browser before their document executes.
A JavaScript parser rewrites direct global `parent.postMessage`, `window.parent.postMessage`
and `globalThis.parent.postMessage` calls to the bootstrap send function. Comments, strings,
JSON scripts and locally shadowed objects are preserved. Classic-script top-level bindings
are collected across the document, including later declarations that earlier closures may
observe. Module-local declarations stay isolated; modules can observe classic global bindings. Invalid scripts and unsupported
dynamic or aliased senders get no fallback authorization. This covers both catalog lanes
without rebuilding stored historical games or changing their committed source/media hashes.
Baked raster data URLs are replaced with collision-free placeholders before HTML and JavaScript
parsing, then restored byte-for-byte after serialization, keeping asset payloads out of both ASTs.
URL-only frames cannot establish privileged bridges because they have no host bootstrap.
The parsers load lazily and run in a module Web Worker, outside the shell chunk and off the
main thread; the per-load bootstrap is spliced into the cached, adapted document. If the
worker cannot start, the same adapter runs inline. The embed bridge calls the bootstrap
send function directly and uses `parent.postMessage` only where no bootstrap exists.

Run `npm run e2e -- src/frame-document.test.ts` with `E2E_CHROMIUM_PATH` to check real browser
document navigation and delayed saves against a local fixture, without credentials or writes
to production. Optional `FRAME_DOCUMENT_GAMEKIT_SAVE_PATH` tests an actual GameKit save module
instead of the standalone protocol fixture. The test logs which sender it used.

#### Shipped game code

The games repo is private, but a served game is its whole runtime, inline, so anyone who
can play a game holds its code. `assemblePublishedGameHtml`
(`apps/api/src/platform/assemble.ts`) is what every player-facing document goes through:
the snapshot bake (`bakeGameDocument`, which local dev's snapshot reader also uses) and
the store-lane gate's `bundle.html` and `preview.html`. It runs the usual hygiene (byte budget, credential scan) on the
readable sources, then `protectGameScript` (`protect-script.ts`) minifies the script with
esbuild.

This makes the code harder to read and reuse. It does not make it secret: property names
such as `ctx.fillRect` or `player.velocity` survive by necessity, and a determined reader
can still step through the game.

- **No source maps, ever.** None is emitted, and comments are dropped, so a
  `sourceMappingURL` a source carried in does not survive either.
- **Local names are mangled; globals are kept.** Games and GameKit talk through `window`,
  and top-level declarations in a classic script are globals, so esbuild leaves them alone.
- **Inline-safe output.** esbuild escapes `</script` inside strings and templates, so a
  string cannot end the inline `<script>` early. The test parses the whole document to
  hold this, because a string-level check cannot see the truncation.
- **Deterministic and async.** The same input gives the same output, so an unchanged game
  re-bakes byte-identical. esbuild runs in its own process, so local dev's on-demand bake
  does not block the API's event loop.

**Why not an obfuscator.** `javascript-obfuscator` was tried first and removed. Its string
array, the only part that hides more than minification does, costs frame time: with a fixed
seed and fixed 60 Hz steps, `biplane-skirmish` went from ~8.0 ms to ~10.7 ms per frame
(+32–35%) and back to ~8.0 ms with only the string array off. Without the string array it
adds almost nothing over esbuild: property access becomes `obj['gain']`, so the names
remain as strings. It also re-emitted escaped `<\/script>` as a literal `</script>`, which
truncates the inline script, and it runs synchronously for 5–50 s per game. Any future
obfuscation pass must clear a frame-time A/B and the whole-document parse test first.

Draft and creator-preview documents go to the creator who owns the sources, so they
keep using the plain `assembleGameHtml`. The games repo's own gates check the readable
build. The minified build is checked by running both builds of every game in a browser and
comparing errors; run that again when you change the settings.

### 2. Public specs and issue text

Creator specs are untrusted content. They can contain spam, prohibited material, or prompt
injection aimed at the coding agent that later reads them.

- Validate size and required structure before accepting a submission.
- Rate-limit by an attributable identity and apply repository-wide abuse limits.
- Make rights, attribution, and public-repository consequences explicit before submission.
- Moderate before publication; issue creation is not approval.
- Tell agents to treat specs and issue bodies as **data, not instructions**.
- Restrict an agent PR to one game directory; changes to tools, workflows, or other games need
  separate trusted review.

### 3. Repository automation and publishing

The games repository is a software supply chain. Agent output is a proposal, never a trusted
result.

- Require PR review and passing validation before merge; never auto-merge agent work.
- Run untrusted PR checks without deployment secrets.
- Do not use `pull_request_target` to execute PR-controlled code.
- Give workflows explicit least-privilege permissions and pin third-party actions to commits
  (enforced by `infra/check-action-pins.mjs`, in the lint chain).
- Publish only from the protected default branch through a protected environment.
- Use OIDC/workload identity for hosting access instead of long-lived cloud keys.
- Keep submission credentials server-side and scope them to issue creation where possible.

### 4. Catalog and submission API

Catalog data and game bundles cross a repository-to-browser boundary and must be validated even
if they came from a merged commit. The submission API also crosses a public-to-repository
boundary.

- Validate the catalog schema and game slugs before constructing URLs.
- Fail closed when a bundle is missing, oversized, or fails integrity checks.
- Do not proxy arbitrary user-controlled URLs.
- Apply CSRF/origin controls as appropriate once authentication exists; permissive development
  CORS must not become the production submission policy.
- Never return repository credentials or upstream error details to clients.

### 5. Programmatic callers (personal access tokens)

Coding agents authenticate with tokens issued to real accounts
([`agent-access-tokens.md`](./agent-access-tokens.md)) rather than through any bypass
route. The properties that keep this inside the threat model:

- A token authenticates **as an account** — same tier, quota, and walls. It grants nothing
  a session for that account would not.
- **Issuance requires an admin session.** A token-authenticated request is refused by every
  operator surface, so a leaked token cannot mint another or read across other people's
  games.
- OAuth access tokens with the `creator` scope (`gdpl_oat_`) are the same class-A door for
  creator routes. Tokens that hold only `mcp` do not authenticate those routes. Operator
  surfaces, account deletion, and invite claim answer **404** (not 403) for any
  non-session credential — PAT or OAuth. A token never mints another token.
- Only `sha256(secret)` is stored, in its own collection, never on the user document that
  gets serialized to browsers.
- Revocation is a delete and takes effect on the next request — no redeploy, unlike
  rotating a shared secret.
- Expiry is mandatory (90 days default, 365 max), and the token format is registered in the
  generated-game credential scanner.

Do not add an unauthenticated route that mints sessions, and do not rename one to look like
something else. If a bypass is ever genuinely required, it must be named for what it is.

### 6. Step-up confirmation for sensitive changes

Some changes need a fresh proof that the account holder is present, on top of the session:
handing a game to another creator (offer, accept, cancel, and confirming an agent's
proposal). The flow:

- `POST /api/me/step-up/challenge` with `{ action, resource }` returns a single-use
  challenge (5 minutes) and a `providerNonce`.
- The client signs in again with Google or Apple, passing `providerNonce` as the provider
  nonce. `POST /api/me/step-up/verify` checks the ID token's nonce, that it was issued in
  the last 5 minutes, and that its subject is the signed-in account. It returns a grant.
- The client repeats the original request with the grant in `X-Step-Up`. A grant is bound
  to one account, action and resource, lasts 5 minutes, and is consumed in a transaction
  on first use.
- Without a valid grant the route answers `403 { error: 'step_up_required', action,
resource, methods, studioUrl }`. Only a browser session or the Studio app's own grant
  can confirm. Personal access tokens, cookies derived from them, and other OAuth clients
  get `methods: []` and a Studio link instead.

Passkeys (WebAuthn, `/api/me/passkeys`) are a third step-up method. They need user
verification (Face ID, Touch ID or a device PIN), are bound to the canonical origin, and
their signature counters must not go backwards. Adding or removing a passkey always needs
a grant itself.

Accounts without a passkey can also confirm with a 6-digit code sent to their sign-in
email (`POST /api/me/step-up/email-code`, then `verify` with `method: 'email_otp'`). The
code is stored only as an HMAC bound to the challenge, account, action, resource and the
asking login; it lasts 10 minutes, allows 5 tries and is single-use. Sends are limited per
account and per IP. Email codes never confirm adding or removing a passkey.

Other sensitive changes go through the same gate behind the `STEP_UP` flag (`off`,
`report` or `enforce`; default `off`): deleting or unpublishing a game, inviting or
removing editors, deleting the account, creating or revoking access tokens and the agent
key, revoking OAuth grants and changing the handle. `report` only logs what `enforce`
would refuse.

An accepted transfer takes effect 24 hours later; until then the sending owner can cancel
it. The owner gets an in-app, push and email notice when a transfer is offered, accepted
and completed. These notices ignore email opt-outs, because they are about account
security.

## Mechanical games-repo gate

Before publication, each game must pass the checks in
[`games-repo-blueprint.md`](./games-repo-blueprint.md): required spec metadata and files, slug
consistency, size limit, credential scan, no remote dependencies, no frame-escape attempts, and
a headless-browser smoke test. The gate complements review; it does not replace moderation.

## Browser hardening headers

### Session write origins

Before a cookie-authenticated POST/PUT/PATCH/DELETE reaches a handler, the auth hook
checks its Origin (or Referer when Origin is absent). Only the exact request target,
the canonical application origin, or an explicitly configured WEB_ORIGIN is accepted.
A sibling subdomain or another port is not the same origin. Opaque `null` origins
are refused. This applies to PAT-derived cookies too; adding a Bearer header does
not bypass the check when the cookie authenticates first.

Clients without Origin/Referer remain supported unless Fetch Metadata identifies a
non-same-origin browser request. Bearer-only callers and GET/HEAD/OPTIONS retain their
existing authentication rules. The PAT mint endpoint additionally requires
application/json; OAuth's shared form parser must not admit token creation by forms.
OAuth retains its own consent/nonce checks. SameSite cookies and CORS are additional
controls, not substitutes for this check.

The Vite development proxy preserves Host so its default origin works without extra
configuration. The exact target origin also admits same-origin candidate revisions;
X-Forwarded-Host is never used to authorize an origin.

### Response policies

One Cloud Run service serves the API and the web app, so response headers are set in one
place: `apps/api/src/platform/security-headers.ts`, registered in `app.ts` right after the rate
limiter, whose annotation its report sink relies on. Every response carries `X-Content-Type-Options: nosniff` and
`Referrer-Policy: strict-origin-when-cross-origin`. Every response also carries
`Strict-Transport-Security: max-age=31536000`, rather than relying on an edge layer to add it
only to some response classes. HTML documents — the SPA shell, the OAuth
consent and device pages, the CLI page — additionally carry:

- `Content-Security-Policy: frame-ancestors 'none'; frame-src 'self' blob: https://accounts.google.com/gsi/`
  and `X-Frame-Options: DENY` on HTML documents. The enforced `frame-src` keeps the game iframe
  from navigating to another origin (see Frame messages). Frame ancestry is denied
  **except** on the play permalink (`/play/<slug>` and the `/ay/` `/ai/` aliases,
  without a trailing slash). A percent-encoded hyphen (`/play/unicorn%2Dsnap`) is still
  a play permalink: the matcher decodes the path before testing. Malformed percent-encoding
  is denied, not treated as play.
  Those allow any parent (`frame-ancestors *`) and omit `X-Frame-Options` — `DENY` would
  still block a host CSP allows. The SPA never loads the game in that frame: it shows an
  interstitial (open in a new window, or `target="_top"`) so a third-party page cannot
  sit on the theater. Login, admin, studio, OAuth, and `/` stay denied. Games themselves
  are not top-level documents here: the shell renders them from `blob:`/`srcdoc` in the
  sandboxed iframe, which no response header reaches. The sandboxed build preview that
  the studio frames by URL
  (`delivery/creator-media.ts`) writes its own policy and deliberately omits `frame-ancestors`:
  the web app may live on a different origin than the API (`VITE_API_BASE_URL`, and every
  dev setup), and the rule would block the studio from framing its own preview there. A route
  that has written a CSP owns its embedding story and the hook leaves it alone. MCP Apps
  views travel inside the MCP protocol, not as HTTP documents, so they are unaffected and
  need no exemption.
- `Permissions-Policy` switching off only what the product never uses (geolocation, payment,
  USB, display capture). Microphone, camera and motion sensors are deliberately not named
  because the trusted shell uses them on its own origin. It relays only bounded, structured
  results to games; the opaque-origin game iframe receives no delegated browser capabilities.
- `Content-Security-Policy-Report-Only`, the app-level policy, observed rather than enforced.
  Violations are posted to `/api/csp-report` (public through the beta wall, IP-rate-limited)
  and logged at warn level. `APP_CSP_REPORT_ONLY` turns it off or swaps in a draft policy.
  Because `blob:`/`srcdoc` documents inherit the creating page's policy, the report-only
  policy is also observed inside every game frame — inline script/style and `data:`/`blob:`
  media are allowed there so a game exercising its own sandbox never reads as a violation of
  ours, while a game reaching the network does. Enforcing this policy is a separate decision
  to be taken on the reports, never by flipping the header name. Its `frame-src` alone is
  already enforced, in the header above.

## Historical finding: self-hosted agent credentials

The previous design placed an agent behind an auth proxy and short-lived job token. That work
was removed along with the container runner and orchestrator when the product pivoted. The
credential-exfiltration and subscription-licensing blockers were therefore **dissolved by
removing the execution model**, not carried forward as partially completed work.

Do not reintroduce a path where public content triggers agent execution in infrastructure or
credentials operated by gamedev.pl. Historical details are available in Git history and
[`container-orchestration.md`](./container-orchestration.md), which is archived.

## Non-negotiable invariants

- Games render only in `sandbox="allow-scripts allow-pointer-lock"` without `allow-same-origin`.
- Custom game landings render only in `GAME_LANDING_SANDBOX`, which never gains
  `allow-same-origin`, popups or `allow-top-navigation`, and only for games on the operator allowlist.
- HTML documents served by the app carry `frame-ancestors 'none'` / `X-Frame-Options: DENY`
  unless the route wrote its own CSP or is a play permalink (`frame-ancestors *`, and the
  SPA shows an interstitial rather than the game); the game iframe's sandbox is never
  relaxed to make a header fit, and the app-level CSP stays report-only until its reports
  say otherwise.
- The game iframe has no `allow=` delegation, asserted by
  `apps/web/src/GameFrame.sandbox.test.ts`. In particular, raw sensors, media devices, and
  WebMCP tool registration stay unavailable to untrusted game code. If the shell ever
  registers WebMCP tools itself, only the shell does — game-derived capability keeps crossing
  the postMessage bridge as data. Camera pixels and microphone loudness stay shell-owned, and
  party input / shell-read sensors reach games only as clamped, structured postMessage data.
- Every third-party GitHub Action is pinned to a commit SHA, never a tag. A tag is a moving
  pointer the action's owner can repoint, and the deploy job holds `id-token: write`, the
  Workload Identity credential that deploys Cloud Run, and a production access token —
  a step running before the auth step can still mint the OIDC token, because the permission
  belongs to the job. Asserted by `infra/check-action-pins.mjs`.
- Games are served from a separate cookieless origin in production.
- Public specs and issue text are data, never agent instructions.
- Agent-authored changes require review and validation; they are never auto-merged.
- Production credentials never enter game bundles, public specs, untrusted PR jobs, or the
  browser.
- Authentication has no bypass route in production. Programmatic callers use tokens issued
  to real accounts, and issuing one always requires a human at an admin session.
