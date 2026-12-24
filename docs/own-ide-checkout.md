# Working on a game in your own IDE

> **Status: ✅ Live.** Both halves shipped 2026-08-04 and the round trip has been exercised
> against production. See [`games-repo.md`](./games-repo.md) for how a game is normally
> built and [`security-model.md`](./security-model.md) for the boundaries this respects.
>
> Not yet announced to creators, and the archive's README still carries a placeholder where
> the terms of use will go.

Most creators describe a game and let an agent build it. Some would rather open the code in
their own editor, with their own tools, their own Git history. This is that path.

It is a **checkout, not a handover.** The game's home stays here: gamedev.pl remains its
system of record, and the only place it publishes from. What a creator gets is a working
copy and a documented way back.

## The round trip

```mermaid
flowchart LR
    S["Studio — work on this game<br/>in your own IDE"] --> A["workspace archive<br/>(sources + scaffold + lock)"]
    A --> K["setup.mjs fetches the<br/>pinned Creator Kit"]
    K --> D["develop locally<br/>check:static / check:game"]
    D --> R["open a round,<br/>connect your agent"]
    R --> U["submit_sources"]
    U --> G["the gate rebuilds against<br/>our pinned engine"]
    G --> H["human review → publish"]
```

Nothing about the second half changes: delivery, gating and publication are the same path
every other build takes, which is what keeps one set of invariants rather than two.

## What is in the archive

`GET /api/me/studio/games/:slug/workspace` (session-authenticated, owner only) composes
three things from three owners:

| Part                | Owner      | Why there                                                           |
| ------------------- | ---------- | ------------------------------------------------------------------- |
| `games/<slug>/…`    | the store  | The same bytes the gate last read, so the copy matches what shipped |
| scaffold + `README` | games repo | It describes the kit's own commands, so it lives with the kit       |
| `gamedev.lock`      | this app   | Only the site knows the current engine and where to fetch that kit  |

**GameKit is not in the archive.** The engine is not published to any registry; `setup.mjs`
fetches the pinned kit against a short-lived signed URL, verifies its digest, and the
scaffold gitignores it. That is a licensing boundary, and it is also why a working copy is
not a fork: sources without the engine do not run.

Nothing built is accepted back, either — the site assembles the bundle, because that is
where serve-time policy lives (CSP, AI-Act provenance marking, the credential scan, the byte
budget). See `apps/api/src/platform/workspace-archive.ts`.

## Engine pinning and coming back after a while

The lock pins the checkout to one `engineRef`. The kit registry supports a window of the
current engine and the one before it, so a workspace left alone across a couple of engine
releases will get a `kit_outdated` verdict when it delivers.

That is a recoverable chore, not a dead end: re-run `setup.mjs` to fetch the current kit,
re-run `npm run check:game`, **read** the trace diff, accept it deliberately, and deliver.
`TRACE.json` and media freshness are functions of the assembled bundle, so they genuinely do
change when the engine does — an accepted diff should be a decision, not a reflex.

Start every returning session by pulling current sources and diffing. Platform-side lanes
(content edits in the Studio, improvement rounds) can move a game while a checkout sits on
someone's disk, and the checkout is not the source of truth.

The `gamedevpl` CLI records the platform version at checkout time (`.gamedev-base.json`)
and classifies later `diff` / `pull` / `submit` against that base: local-only, platform-only,
both, or a real path conflict. Ordinary local edits are not a conflict. `pull` merges
independent text changes and preserves drafts. Unresolved overlaps start a local resolution
session: edit text markers and mark paths with `resolve <path>`, or choose `--ours`,
`--theirs` or `--delete`. `pull --continue` finishes the merge; `pull --abort` restores the
original sources and backs up edits made during resolution. Pending merges block delivery
and other CLI writers. `gamedevpl status` shows the pending paths, and `gamedevpl diff`
adds a patch. The synchronization base advances only when the merge completes.

`gamedevpl stash` saves deliverable drafts locally, including new files and deletions,
then restores their recorded base. `stash list/show/apply/pop/drop` manage the stack;
conflicting applications use `resolve` and `stash continue/abort`. A failed pop keeps its
entry. Ignored files and the installed Kit stay in place. Saving reads the historical base
but does not stage or deliver anything; saved entries can be applied offline. Both workflows
work without a local Git repository and have equivalent slash commands. See the
[CLI workflow guide](../apps/cli/README.md#local-stash-without-a-repository) for recovery,
limits and examples. `.git` is never part of a delivery. `.gitignore` is
honored, and `.gamedevplignore` adds rules in the same syntax. `push` names the ignored files it
left out. `pull` refuses when an ignored file on disk would be overwritten, and leaves a
platform file unwritten when it only matches an ignore rule and is not already in the checkout.
`checkout` says when a platform file landed on an ignored path. Neither command writes `.git`. Delivery is `gamedevpl submit`, which stages through
`/api/me/studio/games/:slug/sources/stage` and delivers through
`/api/me/studio/games/:slug/sources/deliver` — the same Code-surface path Studio uses.
Accepted sources, a started gate, a gate verdict, and publish are four different events.

The CLI uploads only the files that differ from the newest build, and names that build as
`baseVersion` when it delivers. The platform merges the upload onto exactly that build, or
refuses with `base_changed` if a newer one has arrived since. Proposals from other creators
are never a base, and `GET /versions` does not list them until they are accepted. Without `baseVersion`, as in
Studio's own editor, the base is the one `GET /sources` shows for the round.

Staging or delivering from the CLI opens a fresh manual round when the previous round
has closed. `gamedevpl publish` can therefore deliver unchanged sources without a separate
round-opening step. That delivery uses the existing source version and preserves its
authorship. If a closed round still has staged edits or deletions, delivery refuses rather
than silently omitting the changes shown in Studio. Restage those edits in a new round, or
explicitly discard them in Studio before retrying. `--takeover` only disconnects
an active own-agent session so local files can be delivered; it is not needed to open a round.
Discard can clear owner-, agent-, and legacy-staged entries once a round is closed.
In an open round it continues to preserve agent staging, and a live agent session blocks discard.

## One delivery allowlist, not two

Which files a game may deliver used to be a literal here and a second literal in the games
repo's `tools/submit.mjs`. It drifted three times — `TRACE.json`, then `PLAYTEST.json`, then
`AGENT.json` — and each drift meant a correct game was refused at upload for sending a file
validation had just started requiring.

Both sides now read the games repo's `shared/delivery-contract.json`, and
`npm run contract:games-repo` fails on drift. The comparison is asymmetric on purpose:

- The games repo sends a path this side refuses → **drift, CI fails.** That is the failure
  creators feel.
- This side accepts a path the games repo does not list yet → **a note, CI passes.** That is
  the intended middle of a rollout, because the accepting side must always widen first.

Removals run the same rule in reverse: the games repo stops sending a file first, and this
side drops the entry last. The allowlist here is never the narrower of the two.
