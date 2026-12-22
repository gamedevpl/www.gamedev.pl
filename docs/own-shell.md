# Games that draw their own shell

The player normally floats a bar over the game and, once play starts, folds it into a small
reveal button in the top-right corner. A game with a full-screen interface of its own can take
that over: it draws one menu button in its own style, and the site shows nothing over the
playfield until the player taps it. It is the in-game counterpart of the
[landing menu button](game-landings.md#a-menu-button-in-the-style-of-the-game).

## Turning it on

Two things have to be true for a published game:

1. The published version declares it in `GAME.json`: `"shell": "own"`.
2. An operator approved the game. The allowlist is the ops config document
   `opsConfig/ownShellGames`, in the same shape as the landing allowlist
   (`{ version: 2, revision, pages: { <slug>: { updatedAt, updatedBy } } }`) and written the
   same way, with explicit changes and a revision check (`store.ownShellGames.update`).

`GET /api/games/:slug` then carries `ownShell: true`. Instances re-read the allowlist every
60 s and check it on each response, so a withdrawal does not wait for the game cache. A failed
read approves nothing. Drafts, previews and review builds always get the standard bar.

Store-lane games only, like the `publisher` field: the repo-lane snapshot does not carry the
declaration, so those games keep the standard bar.

A declaration without approval is harmless: the game is never offered the shell, so it should
not draw the button, and the player keeps the standard bar.

## The protocol

Messages use the player bridge (`gdpl-host` and `gdpl-player`), like the rest of
`gamePlayer.ts`. Games do not post them by hand; the Creator Kit does.

| Direction    | Message                          | Meaning                                              |
| ------------ | -------------------------------- | ---------------------------------------------------- |
| site to game | `{ type: 'own-shell' }`          | Approved: draw your button. Repeated until answered. |
| game to site | `{ type: 'own-shell', visible }` | Whether the button is on screen and works right now. |
| game to site | `{ type: 'site-menu' }`          | The player used the button: open or close the menu.  |

The game repeats `visible: true` about once a second, from the same frame loop that draws the
button. A timer would keep reporting after the drawing stopped.

## What the player always has

- The standard bar stays until the first `visible: true`, so loading and a failed start
  look the same as in any other game.
- The bar returns when the game reports `visible: false`, or after seven seconds without a
  report (`OWN_SHELL_LAPSE_MS`). A background tab is not silence. A game that recovers takes
  over again.
- The menu is the site's own. It keeps the title, author, AI label, votes, sound, fullscreen,
  how to play, sharing, reporting, the link to the game page and the exit.
- Motion, camera and hand tracking permissions need a tap on the bar, so the bar shows while a
  game waits for motion permission or uses the camera.

## Drawing the button

Put it in the top-right corner, at least 44 × 44 CSS pixels, inside the safe area, on every
screen including races, pause and results. The menu opens below it, 56 px from the top edge.
A second tap closes the menu.

Code: `apps/api/src/catalog/own-shell.ts`, `apps/web/src/useOwnShell.ts`,
`apps/web/src/OwnShellMenuHeader.tsx`, `apps/web/src/own-shell.css`.
