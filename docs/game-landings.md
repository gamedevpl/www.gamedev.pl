# Custom game landings

Most games get the default page at `/:handle/:slug`. A game an operator chooses can show its
own landing instead: one self-contained HTML document with whatever HTML, CSS and JavaScript
its creator wants (animated scenes from the game, store badges, a section for parents).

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
  editor) that preview on the real page, with a "preview" mark in the bar. The page asks the
  preview API; for anyone else it 404s and the default page stays.
- Studio has a Landing pane in the details rail (status, a preview laid out at 1280×800 and
  scaled to the rail, a link to the owner's address from `pagePath`), and the build list marks builds that carry a landing.

## Address

A game with a shown landing lives at `/games/<slug>`, whoever owns it: the slug is unique,
so the handle adds nothing. `games` is reserved against handle claims (API
`RESERVED_HANDLES`, web router). `/<handle>/<slug>` of such a game is replaced with
`/games/<slug>` once the page loads; `/games/<slug>` of a game without a landing goes to
its creator's address. Landing status reports `pagePath: /games/<slug>` for allowed games.

## Page chrome

While a landing is shown, the site header is hidden and the site footer shrinks to one
line: operator, legal links, the illegal-content report route and the AI notice stay, the
project links go. A small pill floats over the landing's top-right corner with a link home,
"Game details" and, for the owner, "Open in Studio". All of it is CSS on `.app--game:has(...)`,
so the pending and fallback states keep the normal page.

## How it is served

- `GET /api/games/:slug/page` carries `landing: { version }` when the game is published and
  approved.
- `GET /api/games/:slug/landing?v=<sha256 of the published file>&lang=pl|en` returns the document with
  `GAME_LANDING_CSP_HEADER` (sandbox, no network, `frame-ancestors 'self'`). The beta wall
  treats it like `/page`.
- The web app loads it hidden, in an iframe with `GAME_LANDING_SANDBOX`, and keeps the default
  page on screen until the document says `ready` on its port. No `ready` within 8 s (or 3 s after load)
  means the default page stays. A language change loads a fresh document, which must say
  `ready` again. Once shown, it fills the viewport under the site header; a slim bar above it
  links to the default page (`?view=details`) and, for the owner, to Studio. Link previews still come from the game's SPEC and media.

## What a landing can ask of the site

The server puts a small bootstrap script first in every landing it serves. The web app loads
the frame with a fresh nonce in the hash (`#gdpl-landing=<nonce>`); the bootstrap answers with
one `MessagePort` and that nonce, the same idea as the game frames' per-load channel. The site
accepts one port per frame load, only with that nonce, and closes it when the frame navigates
or remounts (language or version change). Nothing posted to `window` is ever a command.

A landing talks through the port with `window.gamedevLanding.send` (absent when opened outside
the site):

```js
gamedevLanding.send({ type: 'ready' }); // after the page is drawn; commands before it are ignored
gamedevLanding.send({ type: 'play' }); // open the game
gamedevLanding.send({ type: 'play-together' }); // party mode, if the game has it
gamedevLanding.send({ type: 'details' }); // the default page
gamedevLanding.send({ type: 'navigate', path: '/privacy' });
gamedevLanding.send({ type: 'open', url: 'https://apps.apple.com/app/id…' });
```

The sandbox has no popups and no top navigation, so a landing cannot open links itself.
`open` opens an https page in a new tab with `noopener`, only on `GAME_LANDING_OPEN_HOSTS`
(App Store, Google Play, Epic Games Store). The `lang` query parameter carries the site language.

## Local preview

`DEV_LANDINGS=cozycraft=/abs/path/landing.html npm run dev` allows the slug in the in-memory
store and serves that file in place of the published one.
