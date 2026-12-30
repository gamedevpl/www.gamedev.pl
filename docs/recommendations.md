# Game recommendations (catalog sort order)

> Status: ✅ Built (2026-07-29). The home-page catalog grid can be sorted several
> ways. **Recommended** is the default; players can also pick Newest, Most played,
> Last played, or A–Z. **My games** and **Not played** are filters. A signed-in
> creator’s published games are pinned to the front of the same gallery when the
> My games filter is off.

## Sort modes

| Mode        | Signal                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Recommended | Scorecards + signed-in play affinity / anonymous recent hints, plus bake-time `effort` ([`recommend.ts`](../apps/api/src/catalog/recommend.ts), formula in [`catalog-effort.md`](./catalog-effort.md)) |
| Newest      | Submission `publishedAt` when known; otherwise reverse catalog order                                                                                                                                   |
| Most played | Scorecard session counts                                                                                                                                                                               |
| Last played | Signed-in play affinity timestamps, else device-local recent plays                                                                                                                                     |
| A–Z         | Title, case-insensitive                                                                                                                                                                                |

## Your games (merged into Games)

When signed in, the home **Games** gallery is one list:

1. **In-progress builds** (queued / building / …) as cards that open the status page
2. **Your published games** (pinned first among catalog entries, with a Yours badge)
3. **Everyone else’s games** under the current sort

There is no separate “Your games” section. Studio remains one click from the Games
heading when you have builds or published games. Published slugs come from
`/api/submissions/mine`; locally saved specs cover anonymous-era gaps.

## Filters

| Filter     | Effect                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| My games   | Show only the signed-in creator’s published games (plus in-progress builds). Hidden when signed out or when you have no builds/published games. |
| Not played | Show only games with no play affinity and no device-local recent open                                                                           |

Filters combine with AND. Sort preference is remembered in `localStorage`
(`gdpl.catalogSort`); filters in `gdpl.catalogFilters`. The last recommendations
payload is cached in `sessionStorage` (`gdpl.catalogSortSignals`) so a reload does
not flash catalog-default order before the network returns.

Controls sit on one row beside the Games heading: My games (when you have
games) + Not played + Sort ▾ (menu closes on outside tap / Escape).

## Signals & privacy

| Source                 | What                                                            | Identity                      |
| ---------------------- | --------------------------------------------------------------- | ----------------------------- |
| Scorecards             | Sessions, vote net, finish rate, median play time (28-day roll) | None — aggregates about games |
| Play affinity          | `users/{uid}/playAffinity/{slug}` — open count + last opened    | Signed-in humans only         |
| Recent plays (browser) | `localStorage` list, forwarded as `?recent=` hints              | Device-local                  |
| My submissions         | Published slugs pinned first in the gallery                     | Signed-in creator             |

Anonymous play telemetry (`playEvents`) and visit telemetry stay **unjoinable** and
**unattributed**. Affinity is an account feature like votes and saves, disclosed in the
privacy notice, and erased with the account (`erase-player-signals.ts`).

Automation accounts (`bot:` uids) do not write affinity and do not personalise.

When Recommended has no scorecard evidence, no personal signal, and no bake-time
`effort`, that mode keeps games-repo order rather than inventing a shuffle.

Effort is a 0..1 catalog field computed at snapshot bake from loc, TRACE /
ACCEPTANCE / PLAYTEST / media counts, and git history on `games/<slug>/`. It is
the primary Recommended term; community score, genre affinity, and the replay
penalty still apply, and continues still lead. Newest / most played / A–Z ignore
it. Store-lane games have no repo tree, so they omit `effort`; they are merged on
`/api/catalog` and are not rows in `/api/recommendations` (that list is the repo
snapshot). Builder round counts are not in v1 — see
[`catalog-effort.md`](./catalog-effort.md).

## API

- `POST /api/games/:slug/played` — session optional; writes affinity for signed-in
  non-bot users; `204` otherwise.
- `GET /api/recommendations?recent=slug1,slug2` — returns ranking plus sort helpers:

```json
{
  "items": [{ "slug": "…", "reason": "popular" }],
  "popularity": [{ "slug": "…", "sessions": 12 }],
  "lastPlayed": [{ "slug": "…", "lastPlayedAt": "…" }],
  "newest": ["slug-a", "slug-b"]
}
```

Community half (`scorecards` → popularity / recommended base, plus newest from
recent publishes) is cached in-process for ~5 minutes and coalesced while refreshing —
those Firestore reads otherwise run on every home-page load. Personal affinity and
`?recent=` hints are applied per request on top of that shared snapshot.

The browser also caches the last payload in `sessionStorage`, keyed to the signed-in
viewer (cleared on logout), so a reload can paint immediately without flashing the
wrong account's affinity.

## UI

The featured card's **More like this** picks match specific genre families, such as
rally/racing or shooter/shmup, rather than the broad browsing shelves. Exact genre
matches rank first; ties retain the current catalog order. Generic labels such as
`arcade` or `action`, shared multiplayer support, and the catch-all shelf do not
establish similarity. The card shows up to three matches and hides the section
when none qualify, without filling empty slots with unrelated games.

Selection lives in
[`catalogSimilarity.ts`](../apps/web/src/surfaces/catalog/catalogSimilarity.ts).
Links retain `via=featured_similar`, so existing `play_started` visit events measure
plays from these recommendations (first-minute and session-depth questions), without
adding game identifiers to the visit stream.

[`ArcadeCatalog`](../apps/web/src/surfaces/catalog/ArcadeCatalog.tsx) shows the My games / Not played
toggles and Sort dropdown beside the Games heading, pins the creator’s published
games first when My games is off, then filters/reorders the same grid. Logic lives
in [`catalogSort.ts`](../apps/web/src/surfaces/catalog/catalogSort.ts).

## From seeing a game to playing it

On catalog cards the poster launches the game. The title opens the game page.
The video button, screenshots, author and party controls keep their own targets.
A touch player sees the orientation before launching a landscape game.
For native touch games launched from the catalog, portrait mode starts with
the game fitted to the screen. The rotation suggestion sits below the frame.

When baking a catalog from the games archive, the service extracts the goal
and short opening instructions from each listed game's `GAME.json`.
Keep the first control useful to a new player. Put the simplest gesture first
in each language of `howToPlay.touch`. The loader shows the goal and first move
while the document downloads. The hint stays available under **How to play**.
Older catalogs can use a localized tagline and short controls.

Use the anonymous visit stream to compare discovery surfaces. For each
`via`, count distinct visits that reached each step in order.

| Event | Meaning |
| --- | --- |
| `play_shelf_seen` | A poster from that source intersected the viewport while the tab was visible. Counted once per source per visit. |
| `play_requested` | A user asked the site to play a game in the current tab. |
| `play_started` | The published document became available to the player. |
| `play_engaged` | The active frame reported its first pointer or keyboard input while focused. |
| `play_retained_30s` | After 30 foreground seconds from that input, the frame reported input in the last ten seconds or a held control. |

Use engaged visits divided by exposed visits for list conversion. Divide
retained visits by engaged visits for early retention. Compare the same
sources and device mix before and after the change. Track requests and
document loads to separate launch failures from exits before the first move.
A new tab can start partway through this sequence. Exclude these starts
from the same-tab conversion cohort. The activity measure includes menu
input and can miss reading or thinking time and gamepad-only sessions.
It cannot distinguish individual games within a visit. Keep game identity
and raw inputs out of the visit stream.
