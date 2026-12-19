# Custom game landings

Most games get the default page at `/:handle/:slug`. A game an operator chooses can show its
own landing instead: one self-contained HTML document with whatever HTML, CSS and JavaScript
its creator wants (animated scenes from the game, store badges, a section for parents).

## How a landing is approved

There is no self-service path. The allowlist is the ops config document
`opsConfig/landingPages`, written only from the operator console in the private ops repo:

1. The creator builds one HTML file. Everything is inline (images as `data:` URIs); it loads
   nothing from the network (`connect-src 'none'`, no remote images, media or frames).
   Limit: 4 MiB.
2. The operator uploads it from the console. The file is stored at
   `games/<slug>/landing/<sha256>.html` in the games store bucket, and the allowlist gets
   `{ sha256, bytes, updatedAt, updatedBy }` under the slug.
3. Instances re-read the allowlist every 60 s and attach it to each page response (it is not
   frozen into the page cache). If the read fails, no landing shows. Removing the slug brings
   the default page back within a minute; the document itself is cached for 60 s.

A new version is a new upload and a new approval: the allowlist names exact bytes, and the
server refuses a stored object whose hash does not match.

## How it is served

- `GET /api/games/:slug/page` carries `landing: { version }` when the game is published and
  approved.
- `GET /api/games/:slug/landing?v=<sha256>&lang=pl|en` returns the document with
  `GAME_LANDING_CSP_HEADER` (sandbox, no network, `frame-ancestors 'self'`). The beta wall
  treats it like `/page`.
- The web app loads it hidden, in an iframe with `GAME_LANDING_SANDBOX`, and keeps the default
  page on screen until the document posts `ready`. No `ready` within 8 s (or 3 s after load)
  means the default page stays. A language change loads a fresh document, which must say
  `ready` again. Once shown, it fills the viewport under the site header; a slim bar above it
  links to the default page (`?view=details`) and, for the owner, to Studio. Link previews still come from the game's SPEC and media.

## What a landing can ask of the site

A landing posts messages to `window.parent`; anything else it posts is ignored:

```js
parent.postMessage({ source: 'gamedev-landing', type: 'ready' }, '*'); // after the page is drawn
parent.postMessage({ source: 'gamedev-landing', type: 'play' }, '*'); // open the game
parent.postMessage({ source: 'gamedev-landing', type: 'play-together' }, '*'); // party mode, if the game has it
parent.postMessage({ source: 'gamedev-landing', type: 'details' }, '*'); // the default page
parent.postMessage({ source: 'gamedev-landing', type: 'navigate', path: '/privacy' }, '*');
parent.postMessage({ source: 'gamedev-landing', type: 'open', url: 'https://apps.apple.com/app/id…' }, '*');
```

The sandbox has no popups and no top navigation, so a landing cannot open links itself.
`open` opens an https page in a new tab with `noopener`, only on `GAME_LANDING_OPEN_HOSTS`
(App Store, Google Play, Epic Games Store). Messages from a document the frame navigated to
are ignored. The `lang` query parameter carries the site language.

## Local preview

`DEV_LANDINGS=cozycraft=/abs/path/landing.html npm run dev` uploads and approves the file in
the in-memory store.
