# Custom game landings

Most games get the default page at `/:handle/:slug`. A game an operator chooses can show its
own landing instead: one self-contained HTML document with whatever HTML, CSS and JavaScript
its creator wants (animated scenes from the game, store badges, a section for parents).

## How a landing is approved

There is no self-service path. The allowlist is the ops config document
`opsConfig/landingPages`, written only from the operator console in the private ops repo:

1. The creator builds one HTML file. Images go inline as `data:` URIs or come from `https:`;
   it makes no network requests (`connect-src 'none'`). Limit: 4 MiB.
2. The operator uploads it from the console. The file is stored at
   `games/<slug>/landing/<sha256>.html` in the games store bucket, and the allowlist gets
   `{ sha256, bytes, updatedAt, updatedBy }` under the slug.
3. Instances re-read the allowlist every 60 s. Removing the slug brings the default page back.

A new version is a new upload and a new approval: the allowlist names exact bytes, and the
server refuses a stored object whose hash does not match.

## How it is served

- `GET /api/games/:slug/page` carries `landing: { version }` when the game is published and
  approved.
- `GET /api/games/:slug/landing?v=<sha256>&lang=pl|en` returns the document with
  `GAME_LANDING_CSP_HEADER` (sandbox, no network, `frame-ancestors 'self'`). The beta wall
  treats it like `/page`.
- The web app renders it full width under the site header in an iframe with
  `GAME_LANDING_SANDBOX`. A small bar under it links to the default page (`?view=details`)
  and, for the owner, to Studio. Link previews still come from the game's SPEC and media.

## What a landing can ask of the site

A landing posts messages to `window.parent`; anything else it posts is ignored:

```js
parent.postMessage({ source: 'gamedev-landing', type: 'play' }, '*'); // open the game
parent.postMessage({ source: 'gamedev-landing', type: 'play-together' }, '*'); // party mode, if the game has it
parent.postMessage({ source: 'gamedev-landing', type: 'details' }, '*'); // the default page
parent.postMessage({ source: 'gamedev-landing', type: 'navigate', path: '/privacy' }, '*');
```

External links (stores, videos) use `target="_blank"`; popups leave the sandbox, top
navigation is not allowed. The `lang` query parameter carries the site language.

## Local preview

`DEV_LANDINGS=cozycraft=/abs/path/landing.html npm run dev` uploads and approves the file in
the in-memory store.
