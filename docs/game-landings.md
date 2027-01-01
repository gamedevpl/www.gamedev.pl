# Custom game landings

Most games get the default page at `/:handle/:slug`. A game an operator chooses can show its
own landing instead: one self-contained HTML document with whatever HTML, CSS and JavaScript
its creator wants (animated scenes from the game, store badges, a section for parents).

## Link previews and browser icons

An approved game can deliver two optional files beside `LANDING.html`.

| Source        | Dimensions | Purpose                                         |
| ------------- | ---------- | ----------------------------------------------- |
| `OG.png`      | 1200 × 600 | Open Graph and X large-image cards              |
| `FAVICON.png` | 64 × 64    | Tab icon while the published landing is visible |

Use raw PNG files in the checkout. The CLI and Kit transport them as base64.
Each counts toward the source budget. The server validates the pixels and rejects
either file without a landing. The sandbox stays self-contained.

The server emits the tags in the initial HTML. The canonical share URL for a game
with a landing is `/games/<slug>`. Without a custom card the server still uses
a gameplay screenshot when available. Without an icon the site icon stays in place.
The two public URLs under `/api/games/<slug>/landing/` (`og.png`, `favicon.png`)
use the same approval, publication and visibility checks as the landing.
A version key refreshes these URLs on publication. No preview build supplies public art.

## How a landing is approved

A landing ships with the game. The creator puts `LANDING.html` next to `index.html` in the
game folder, and `npm run submit` delivers it with the other sources. It is one HTML file:
everything inline (images as `data:` URIs), nothing loaded from the network
(`connect-src 'none'`, no remote images, media or frames). It must start with
`<!doctype html>` and stay within 4 MiB; it also counts toward the delivery byte budget.
One check, `gameLandingProblem` in the contract, decides this for delivery, preview and the
public page alike, so a preview never shows a file the public page would refuse.

Showing it needs an operator. The allowlist is the ops config document
`opsConfig/landingPages`
(`{ version: 2, revision, pages: { <slug>: { updatedAt, updatedBy } } }`), written only from
the operator console in the private ops repo. It names games, not bytes:

1. A game that is not on the list never shows its `LANDING.html`, even if it delivers one.
2. For a game on the list, the site serves `LANDING.html` from the currently published
   version. A new publish brings the new landing; a version without the file brings the
   default page back.
3. Instances re-read the allowlist every 60 s and attach it to each page response (it is not
   frozen into the page cache). If the read fails, no landing shows. Removing the slug brings
   the default page back within a minute; the published document is cached for 60 s.

Writes are explicit allows and removals (`updateLandingPages`), applied in one transaction
that bumps `revision`. The console sends the revision it loaded; a stale one is refused with
a conflict (409), so an old tab can never re-add a game someone withdrew meanwhile.

A document without `version: 2`, or a row with `sha256`, comes from the first design, where an
allow named one file's bytes. Those rows grant nothing and are reported as `legacySlugs`; the
operator allows such a game again on purpose, which drops the old row.

A delivery that carries `LANDING.html` for a game off the list, or one the check above
refuses, is rejected at upload (`assertLandingDeliverable`) with the reason, so a creator
learns at submit time rather than wondering why the page never changes.

## Previews for members

Members of the game see a landing before visitors do:

- `GET /api/games/:slug/landing/status` reports `{ allowed, published, latest, pagePath }`,
  where `latest` is the newest build that carries `LANDING.html` and `pagePath` is the game's
  address under its owner's handle.
- `GET /api/games/:slug/landing/preview?version=<v|latest>&lang=` serves that build's file with
  the same CSP and bootstrap, `no-store`. Everyone else gets 404.
- `/:handle/:slug?landing=preview[&version=<v>]` shows any signed-in member (owner or
  editor) that preview on the real page, with a private preview label above the frame. The page asks the
  preview API. For anyone else it returns 404 and the site falls back to the default page.
- Studio has a Landing pane in the details rail (status, a preview laid out at 1280×800 and
- For a published game off the list, the pane offers a one-click request that mails the operator the game name (`/api/contact`). A draft sees a note that this comes after publishing.
  scaled to the rail, a link to the owner's address from `pagePath`), and the build list marks builds that carry a landing.

## Address

A game with a shown landing lives at `/games/<slug>`, whoever owns it: the slug is unique,
so the handle adds nothing. `games` is reserved against handle claims (API
`RESERVED_HANDLES`, web router). `/<handle>/<slug>` of such a game is replaced with
`/games/<slug>` once the page loads; `/games/<slug>` of a game without a landing goes to
its creator's address. Landing status reports `pagePath: /games/<slug>` for allowed games.

### Public slugs

A game can be renamed in its URLs without moving its data. `PUBLIC_GAME_SLUGS` in
`packages/contract/src/game-slug-alias.ts` maps a stored slug to a public one (changes by pull
request). The stored slug keeps keying sources, access, saves and stats, and stays the name in
Studio and the CLI. Everything the site writes uses the public slug: play, embed and game page
links, `og:url`, landing `pagePath` and notification links. API paths accept either slug
(Fastify `rewriteUrl`), and a page request under the stored slug (`/play/<old>`,
`/games/<old>`, `/<handle>/<old>`, `/embed/<old>`) gets a 301 to the public one with the query
kept. The web router resolves the public slug back to the stored one, so device saves keep
their keys.

## Page chrome

Game pages use a neutral loading screen while the site checks the session, fetches the
page and waits for the frame. The landing fills the viewport without the site header or
footer. The ☰ menu links home and offers the owner "Open in Studio". The PL / EN
switch next to the gamedev.pl link saves the site language and reloads the landing
with the selected `lang` in its URL. This also works in member previews. The expandable
legal section keeps the operator, legal links, illegal-content reporting, contact and
AI notice available without a second scroll area below the landing.

Public landings check for a changed publication or store link when the tab
returns to the foreground, reconnects, or stays visible for another minute.
Only changed landing data replaces the frame. If the controlling service
worker has a different application entry, the page reloads once per update.
Checks pause during play, sign-in and open landing menus or dialogs.
Studio previews keep the selected build.

### A menu button in the style of the game

To replace the floating button, include this element before sending `ready`.

```html
<button type="button" data-gamedev-menu hidden aria-label="Menu gamedev.pl">☰</button>
```

Style the visible button with `[data-gamedev-menu]:not([hidden])`. Keep it fixed at the top
right with a target at least 44 × 44 CSS pixels. Reserve that corner for the menu even
when the site supplies its own button. Leave keyboard focus visible.

The site enables the button through its existing port after `ready`. The bootstrap handles
real button activations and updates `aria-expanded`. No game script is required. The site
renders the panel, checks Studio access, and returns focus on Escape. Older pages keep
the standard button. It also comes back if the trigger is hidden, disabled, covered,
removed, or the frame stops reporting its availability for seven seconds.

The site gives the landing keyboard focus after `ready`, unless something else on the page
already has it, so keys work without a click.

## How it is served

- `GET /api/games/:slug/page` carries `landing: { version, og?, favicon? }` when the game is published and
  approved.
- `GET /api/games/:slug/landing?v=<sha256 of the published file>&lang=pl|en` returns the document with
  `GAME_LANDING_CSP_HEADER` (sandbox, no network, `frame-ancestors 'self'`). The beta wall
  treats it like `/page`.
- The web app loads a hidden iframe with `GAME_LANDING_SANDBOX` and reveals it when the
  document sends `ready` on its port. If no signal arrives within 8 s of mounting or 3 s of
  loading, whichever comes first, the app shows the default game page. A language change
  loads a fresh document that must signal readiness again. Link previews still come from
  the game's SPEC and media.

## What a landing can ask of the site

The server puts a small bootstrap script first in every landing it serves. The web app loads
the frame with a fresh nonce in the hash (`#gdpl-landing=<nonce>`); the bootstrap answers with
one `MessagePort` and that nonce, the same idea as the game frames' per-load channel. The site
accepts one port per frame load, only with that nonce, and closes it when the frame navigates
or remounts (language or version change). Nothing posted to `window` is a command, with one
exception: opening an approved link. Safari passes the visitor's tap along with a window message but
not with a port message, and without the tap it blocks the new tab and never hands the link to an
installed app such as TikTok. The bootstrap therefore sends `open` through `window` with the same nonce,
once the site says it understands that (`taps` in `menu-init`). Call `send` directly in the click handler.

A landing talks through the port with `window.gamedevLanding.send` (absent when opened outside
the site):

```js
gamedevLanding.send({ type: 'ready' }); // after the page is drawn; commands before it are ignored
gamedevLanding.send({ type: 'play' }); // open the game
gamedevLanding.send({ type: 'play-together' }); // party mode, if the game has it
gamedevLanding.send({ type: 'navigate', path: '/privacy' });
gamedevLanding.send({ type: 'open', url: 'https://apps.apple.com/app/id…' });
```

The sandbox has no popups and no top navigation, so a landing cannot open links itself.
The host accepts `open` only for an exact, approved product URL for this game on
a supported host. Live links embedded in the Trenchline Command and Neon Grand Prix
landings remain pinned in `embeddedProducts`. The `lang` query carries the site language.
A landing may also open the game's own YouTube Shorts (`https://www.youtube.com/shorts/<id>`,
no query or hash). Each one is pinned per game in `embeddedVideos` and changes by pull request.
Its TikTok Minis (`https://www.tiktok.com/minis/<id>`, no query or hash) work the same way,
pinned in `embeddedMinis`. Neither counts as a store visit.

A landing stays loaded while the game plays over it. The site dispatches `gamedev-cover` on the
landing's `window` when that starts and ends, so it can stop its sound and its drawing:

```js
addEventListener('gamedev-cover', (e) => (e.detail.on ? pause() : resume()));
```

## Store release alerts

A landing can offer one reminder per upcoming store. Add a hidden button to each relevant row before sending `ready`. Give the button an accessible name that includes the store. Keep the existing “coming soon” text visible as a fallback until the host enables the button.

```html
<button type="button" hidden data-gamedev-release="steam">
  Steam <span data-release-label="Saved">Notify me</span>
</button>
```

Localize both labels. The injected bootstrap enables only the reviewed keys for this game (`appStore`, `googlePlay`, `tiktok`, `steam`, `epic`). It uses the same private port as the menu and listens for a real click. A plain `send` call cannot open the dialog. The host restores the label and `data-saved` for each upcoming store after a reload. Signed-in visitors get their own pending stores from a private, uncached request. For visitors verifying without a session, the host remembers only confirmed game and store choices in that tab. Opening the dialog always verifies the current subscription before a change. Previews never load personal choices or subscribe.

### One button for every store

A landing can place one main button that covers all upcoming stores at once:

```html
<button type="button" hidden data-gamedev-release="all">
  <span data-release-label="Saved">Notify me when it’s out</span>
</button>
```

The host enables it only while at least one published store is still upcoming. The dialog names those stores and saves one reminder for each. A visitor gets one message per store when the game launches there. The button shows the saved label once every upcoming store has a reminder, whichever button saved it. Opening it again then turns all of the game's reminders off. A store enabled later is not covered by an earlier sign-up, so the button returns to its original label. Per-store buttons keep working next to it. The host still adds a button for each enabled store missing from the HTML.

The host owns the dialog, the account and browser permissions. Visitors can verify a Google or Apple identity without joining the beta or its waitlist. Existing sessions work directly. A second confirmation selects email, Web Push on this browser, or both. The bell opens the same dialog to cancel. The frame receives no credentials, address or push endpoint. Studio members see pending totals per store.

### Releasing to a store

1. Open **Studio → Landing → Stores** as the owner of an approved landing.
   Members can read counts. Only the owner in a browser session may save changes.
   New store listings start hidden. Manage them in Studio. The landing only receives the stores published by the API.
   **Coming soon** enables reminders. **Hidden** removes the card when nobody is waiting.
   A pending reminder blocks hiding so players can still cancel.
2. Optionally propose a direct product URL with **Coming soon** or choose **Available**
   and propose the live URL. The server validates the host and product path. The current
   approved link stays in use during review. An operator checks the publisher and
   product ID on the store page. A pre-release link keeps the bell, while a live link
   closes new signups. This step sends no messages. Players can use the landing menu
   to cancel between link approval and sending. The landing refreshes after its cache expires.
3. An operator separately previews and confirms delivery for that exact approved product.
   The sweep handles up to 25 pending contacts per released market. Existing accounts also
   receive an inbox item. Email uses a provider idempotency key and includes the product URL.
   Push and inbox open the public game page. Cancelled, completed or exhausted reminders
   are deleted. Reminders expire after 365 days. The sweep periodically clears expired
   contacts, including games without a launch date. Old sessions without verified email
   status must sign in again to select email. Push and cancellation remain available.

For custom layouts, wrap each button in a `data-gamedev-store-card` element and group
the cards with `data-gamedev-stores`. The host hides inactive cards and supplies a button
for enabled markets missing from the HTML. Without a group it inserts a compact row
above the footer. The parent owns approved URLs, confirmation and message templates.
Studio sends the listing revision with each edit. Concurrent changes require a refresh.

## Landing analytics

Open **Studio → Landing → Landing analytics** to see today, seven days or thirty days, including the current UTC day. The owner saves a campaign in Studio before sharing its link with `utm_source`, `utm_medium` and `utm_campaign`. Use short public labels, never personal information. For example, `/games/cozycraft?utm_source=x&utm_medium=social&utm_campaign=demo`.

A public landing counts when its frame has reported ready and the tab is visible. A new game page counts another view. Language switches, refreshed store metadata and sign-in can reload the frame without counting another view. A visit starts on the first opening of that game in the tab or after a 30-minute gap between openings. With storage disabled each opening counts as a visit. Visits estimate sessions, not distinct people. Tags describe the opening URL. Reloads and later links can contribute views without starting another visit.

The bootstrap reports the highest fraction of scrollable distance reached. The host batches each threshold and action at most once per view. Play and store clicks measure intent. Notify counts opening the dialog. See Stores for actual pending reminders. Each campaign row counts views, visits, plays and store clicks. Days recorded before store clicks were split keep them only in the total, and Studio shows that remainder separately.

After `ready`, an opening with UTM tags also reaches the landing: the bootstrap dispatches a `gamedev-visit` event on `window` with `detail` `{ utmSource, utmMedium, utmCampaign }` (only the tags present, sanitized like the analytics). A landing can use it to put the store first for paid traffic:

```js
addEventListener('gamedev-visit', (e) => {
  if (e.detail.utmMedium === 'cpc') showStoreFirst();
});
```

A store click to Google Play from a tagged opening adds the page's `utm_source`, `utm_medium` and `utm_campaign` as Play's `referrer` (`storeHandoffHref`). Play Console then reports installs for that campaign under acquisition. Only those three labels leave the site. Other stores get the plain approved URL.

Each public page response carries a fresh signed measurement ticket for that game. The parent keeps it in memory for up to 30 minutes. The iframe never receives it. Opening the page costs no extra network round trip. A burst limit admits at most 15 opening requests per game and IP per minute on each server instance.

Daily documents contain counts, bounded campaign groups and a rolling Bloom filter for duplicate suppression. The store updates the filter and counters in one transaction across server instances. A later action must match an opening and its campaign group. The filter keeps five-minute buckets for the ticket lifetime and drops expired buckets on subsequent writes. Filter collisions can reduce accuracy at high volumes. No raw landing event collection, shared visit or play ID, account identifier, IP, full URL or referrer goes into the aggregate. The API filters known bots and reviewers, checks public landing availability and limits writes. The browser skips automation, previews and fallback pages. Collection is best effort. A missed send, sampling or a blocked browser can reduce counts. Only an exact match against the game's saved source, medium and campaign can name a row. Other tagged traffic shares one bucket. The saved spelling comes from the owner's list (up to 32 entries). Removing a campaign preserves its previous totals. Game entries in the separate site-wide visit stream keep only fixed source and medium categories. UTM links are public and can be copied, so attribution is an estimate. The Studio report reads up to 30 daily documents and one configuration document on demand.

## Local preview

`DEV_LANDINGS=cozycraft=/abs/path/landing.html npm run dev` allows the slug in the in-memory
store and serves that file in place of the published one.

## First-party browser demos

A standalone demo can use the regular player without delivering a Creator Kit project.
This is a release process for reviewed first-party builds. It adds no upload endpoint.

1. Check that the slug is unused in the catalog, submissions and publication registry.
   Review the demo and its landing. Keep the full edition and project sources private.
2. Run `CHROME_PATH=/path/to/chromium npx tsx apps/api/scripts/stage-browser-demo.ts <slug> <project.json> <landing-dir> <new-output-dir>`.
   Supply a GameProject, the three landing files and a gameplay screenshot named
   `cover.png`. The script assembles restricted HTML, runs the player browser check,
   validates the art and prints SHA-256 digests. Test the resulting bytes signed out.
3. Keep the approved metadata and hashes in the private release registry. Never
   put game-specific entries, binaries or credentials in this repository. Use a
   dedicated private bucket for standalone releases. The API only reads it.
   Configure `BROWSER_RELEASES_BUCKET` in both deployment paths after staging
   and approving the initial manifest. Unset means standalone demos are disabled.
4. Stage immutable files at `browser-releases/<slug>/<sha256>` and the reviewed
   JSON at `browser-releases/manifests/<sha256>.json`. Only the release operator
   can switch `browser-releases/current.sha256`, a 64-byte lowercase hex digest.
   Check the current generation before replacing it. The API verifies the
   manifest and files, keeps each landing and its images together, and refreshes
   the selection within the snapshot cache interval. Page caches expire separately.
5. The public-play and landing approvals still apply. Verify the page, preview,
   menu and play path signed out. A rollback selects a previously verified
   manifest. The ordinary snapshot pointer stays untouched.
