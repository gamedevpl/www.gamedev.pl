# gamedevpl CLI changelog

One line per change, written for a creator reading `gamedevpl update`. The category
decides the next version — see [`.claude/skills/cli-release/SKILL.md`](../../.claude/skills/cli-release/SKILL.md):
**Breaking** and **Added** bump minor (major once 1.0 exists), **Fixed** bumps patch,
**Internal** never cuts a release. Merging the auto-opened `release(cli)` PR is the cutoff.

## Unreleased

## 0.75.2 — 2026-12-24

### Fixed

- `push` and `publish` now apply your changes to the version they were compared against, never to an older published one.

## 0.75.1 — 2026-12-22

### Fixed

- The npm page shows the workspace in action, example games and the main commands.

## 0.75.0 — 2026-12-22

### Added

- Run the CLI without installing it: `npx gamedevpl`. Each release is now published to npm as `gamedevpl`.

## 0.74.0 — 2026-12-20

### Added

- Publish a custom share card (`OG.png`) and browser tab icon (`FAVICON.png`) alongside `LANDING.html`. The CLI keeps both as PNG files in every checkout.

## 0.73.1 — 2026-12-19

### Fixed

- `gamedevpl publish` and `gamedevpl submit` deliver `LANDING.html`, a game's custom landing page, instead of keeping it local (#2255).

## 0.73.0 — 2026-12-06

### Added

- Inspect, download, and replace `wasm/*.wasm` binary modules directly in the Play Code panel (sections, exports, imports, and linear memory).
- Push, preview and restore MP3 clips declared in `GAME.json.audio.bank`, including sliced publishes.

### Fixed

- Preview audio, video, images and WebAssembly modules in the Play code editor. Other game assets show file details (#2204).
- Read and write `wasm/*.wasm` modules as raw binary bytes in `games/<slug>/` checkouts.

## 0.72.0 — 2026-12-06

### Added

- Support `wasm/*.wasm` binary game modules and `'wasm-unsafe-eval'` in local preview CSP.

## 0.71.0 — 2026-11-23

### Breaking

- The CLI now needs Node 22.5 or newer.

### Added

- `gamedevpl push`, `publish` and `submit` default to slicing `publish.ts` (plus `publish/` overrides) whenever a non-empty `publish.ts` exists — pass `--full` to upload the entire game tree, `--entry <file>` to pick another entry, or `--dry-run` to preview the exact file list offline.
- Play: when the agent asks you to choose (Claude's questions, Codex in Plan mode), the browser shows a card with the options and the terminal offers them as a pick; answering in either place answers both.
- Play: Codex, agy and other agents without built-in questions can ask you too, through the same card and terminal pick.

### Fixed

- `gamedevpl push [dir]` resolves an explicit directory directly instead of climbing to an unrelated parent `.gamedev-slug`.

### Internal

- genaicode 3.1.0.

## 0.70.0 — 2026-11-19

### Added

- Capture plans accept `repeat.until`: the loop stops once the condition holds and the capture fails if it never does, matching the Creator Kit.

### Fixed

- Play chat shows outgoing messages immediately, accepts screenshots without a caption, and clears sent attachments from the composer (#2134).

### Internal

- genaicode 2.34.0 (#2132).

## 0.69.0 — 2026-11-15

### Added

- `gamedevpl publish`, `push` and `submit` accept `--summary "changes"` to describe the version in Studio history (#2113).

## 0.68.0 — 2026-11-12

### Added

- `gamedevpl fallback codex agy` (or `/fallback`) picks agents that take over a Play turn when Play's agent hits its plan limit, is signed out, missing or crashes; the next agent is briefed with the conversation and Play stays with it. `fallback off` turns it off, which is the default (#2103).
- What the Play agent shows in the browser conversation can be a sound or a video with a player, or a page that asks you something: fill it in, confirm what is sent, and the agent gets your answers (#2104).
- The Play agent can show a report, a comparison or a small page as a card in the browser conversation; a page it writes opens in a sandbox with no network and no access to Play (#2101).

### Fixed

- Local Play hot-swaps game behavior bundles up to 4 MB instead of refusing them past 1 MB, matching the Creator Kit's new cap (#2107).
- Plugin status, installation and CLI updates distinguish detected MCP configuration from plugin files, explain unchanged installations, and show the next command; missing client names explicitly report that nothing was installed (#2105).

## 0.67.3 — 2026-11-09

### Fixed

- Pull, stash, resolve and blocked delivery offer local-agent conflict repair; merge resolution and validation repair work while the platform builder owns the round, and checkout repair requests in chat reach a local agent (#2093).

## 0.67.2 — 2026-11-08

### Fixed

- Play agents check Studio status and source differences through host tools when their shell has restricted network or account access (#2088).
- CLI errors preserve programming and invalid-request details instead of reporting every TypeError as an offline or proxy failure; fetch failures include the transport error code when available (#2088).

## 0.67.1 — 2026-11-08

### Fixed

- Checkout, pull and push preserve game unit tests named `*.test.ts` and `*.spec.ts` alongside the game sources (#2086).

## 0.67.0 — 2026-11-07

### Added

- `gamedevpl update` refreshes unchanged managed coding-agent plugins with the newly installed CLI, preserving customized, external, incomplete and disabled installations (#2080).

### Fixed

- Plugin updates preserve Gemini disablement rules for other workspaces (#2080).

## 0.66.1 — 2026-11-07

### Fixed

- `connect` and `checkout` accept a destination containing only `.git`, preserving the existing Git metadata (#2079).

## 0.66.0 — 2026-11-07

### Added

- Install and safely uninstall Muse Code and Mistral Vibe plugins; inspect package versions and explicitly refresh owned integrations with `gamedevpl plugins update` (#2076).
- Agent output warns when the agent's plan limit (Claude 5-hour/weekly, Codex) is nearly used up or reached, with the reset time; Play's chat header shows the limits too (#2074).

## 0.65.0 — 2026-11-07

### Added

- Install, inspect and uninstall the Gamedev.pl integration for Claude Code, Codex, Copilot, Antigravity, Cursor, Gemini CLI and OpenCode with `gamedevpl plugins`, preserving existing connections and customized files (#2072).

## 0.64.0 — 2026-11-04

### Added

- Antigravity (`agy` 1.5.0+) can drive Play in a self-built game, like Claude Code, Codex and Copilot (#2066).
- Antigravity runs in Auto-approve by default (sandboxed, `--dangerously-skip-permissions`) and supports YOLO; Ask keeps the sandbox preset and terminal handoff (#2066).

## 0.63.2 — 2026-11-03

### Fixed

- Play agents preserve HMR-ready game structure when editing gameplay and HUD, and verify the shown update before reporting success. (#2064)

## 0.63.1 — 2026-10-31

### Fixed

- Play shows whether messages sent during an agent task are awaiting confirmation, received, or may have been lost, and keeps finished actions compact (#2060).

## 0.63.0 — 2026-10-31

### Added

- Send messages in Play with Cmd+Enter or Ctrl+Enter; Enter adds a new line.

## 0.62.4 — 2026-10-31

### Fixed

- In local Play for a published game, your local agent can play and inspect the running game, and opens an improvement round before editing.

## 0.62.3 — 2026-10-31

### Fixed

- Play agents push committed branches through an approved SSH/HTTPS host action when their shell sandbox blocks SSH, without running checkout Git hooks or executable configuration (#2028).

## 0.62.2 — 2026-10-31

### Fixed

- `gamedevpl push` says when a delivery was paused because the platform content check is down, instead of showing only `internal` (#2048).
- `gamedevpl push` warns before sending when this checkout's GameKit pin is not the Kit the platform will typecheck, and mentions `gamedevpl kit update` only when that Kit is current (#2048).

## 0.62.1 — 2026-10-28

### Fixed

- Play arranges pasted images and other attachments in compact cards with consistent previews, readable file details and separate resend and remove controls (#2026).
- Play explains why a code update cannot use HMR when the running game also cannot transfer its state (#2023).
- Play shows delivery approval once in the browser, keeping Approve/Reject on the action card and preserving terminal approval (#2025).
- Play shows pasted images as clickable thumbnails in agent conversation history instead of raw attachment metadata (#2021).
- Play keeps the agent's latest status update visible while it runs tools with steps collapsed (#2027).

## 0.62.0 — 2026-10-28

### Added

- Play updates opted-in images, themes and native effects without resetting the running game, and keeps resource revisions in its local journal (#2019).

## 0.61.3 — 2026-10-28

### Fixed

- Play focuses the game after loading or refreshing so keyboard controls work immediately (#2015).
- Play agents work from the checkout root so requested Git operations can write repository metadata, update or repair the Creator Kit through an approved host action, and identify blocking delivery sessions (#2016).
- Play lets you dismiss completed action cards, including old errors, and keeps them hidden after a refresh.
- Play keeps the conversation full height when build errors appear beside it, and gives the chat a simpler layout (#2011).
- Play shows the questions and choices from Claude's AskUserQuestion calls in the conversation history (#2011).
- Play and verification warn when an installed GameKit differs from a source repository's pin; unknown module errors identify the pin and setup step.

## 0.61.2 — 2026-10-27

### Fixed

- Play's Code file tree shows file names inside their folders instead of repeating full paths (#2010).

## 0.61.1 — 2026-10-27

### Fixed

- `gamedevpl play` passes gamepads to the game; the workbench and preview used to ignore them (#2008).

## 0.61.0 — 2026-10-26

### Added

- Browser Play applies compatible GameKit behavior edits without restarting the game, preserving agent control and linking journal segments to code versions (#2002).

## 0.60.2 — 2026-10-26

### Fixed

- Run Play heuristic scripts without shell network access on macOS and Linux, and guide agents to write strategies in their writable workspace (#1999).

## 0.60.1 — 2026-10-26

### Fixed

- Play keeps your message visible while the agent starts, without flashing the empty conversation (#2001).
- In Play, the agent can commit and push game changes when you ask; Claude uses the selected approval mode (#1996).

## 0.60.0 — 2026-10-26

### Added

- Play agents can run and refine reusable Node heuristics through a task-scoped script client, reducing model turns during sustained play (#1988).

## 0.59.0 — 2026-10-26

### Added

- Local Play journals retain the built code for each recorded revision; agents can inspect earlier code with `game_journal_code` after files change or a tab closes (#1981).
- In browser Play, a message sent while the agent works goes straight to it ("Send to agent") instead of waiting in the queue, when the agent can take input mid-task; with genaicode 2.23.0 this includes Claude, which reads it between tool calls of the running turn (#1987).

### Fixed

- Keep journal batches within the host limit during large log bursts so recording continues (#1982).

### Internal

- Extract the browser journal recorder for explicit Studio attachments (#1982).

## 0.58.1 — 2026-10-26

### Fixed

- Live Play keeps control during slow frame-counted actions, lets you interrupt them between frames, and explains response timeouts (#1979).

## 0.58.0 — 2026-10-25

### Added

- In a self-built game your installed Claude Code, Codex or Copilot now drives Play by default, so a message goes straight to your agent; `--brain repl` keeps the workshop (#1978).

## 0.57.0 — 2026-10-25

### Added

- Journal tools report missing snapshots and requested fields, with guidance for agents to instrument the game, verify a new build and reproduce without rewriting old history (#1976).
- Local Play keeps a queryable session journal: agents can search earlier inputs, errors and saved game states, sample any recorded frame range, and revisit history across tasks and build changes (#1976).
- In local Play, agents can inspect your running game, take control for frame-counted moves, and return it without restarting. Take back control at any time; task cancellation and lost connections release it automatically (#1976).
- Preview: `--brain app-agent` lets Claude Code, Codex or Copilot drive Play with its steps as tools; the browser shows its chat, and deliveries still ask you first (#1974).

### Fixed

- A game mounted before its iframe has a size no longer keeps an invisible zero-size canvas; resizing refits it automatically (#1976).
- Live Play resolves key aliases and codes, attributes control cleanup correctly, keeps reclaim controls clear of drawers and editor views, and permits repeated release after reclaim. A full journal stops accepting new recording metadata (#1976).

### Internal

- Upgrade `zod` to 4.6.7 and use namespace imports so esbuild tree-shakes unused schemas and locales from the CLI bundle.
- Bump `genaicode` to 2.21.0 for `app-agent` tool registration (#1971).
- Play agent on `genaicode/app-agent` behind `GAMEDEVPL_BRAIN=app-agent`; the workshop stays the default (#1972).
- Flagged Play agent also runs in the browser panel: one session with the terminal (#1973).

## 0.56.0 — 2026-10-21

### Added

- Play's resize handles (panel width, preview height, file list width) also reset with Enter, and run on the shared resize and follow-scroll pieces from `genaicode/react` (genaicode 2.14.0) (#1929).

## 0.55.1 — 2026-10-20

### Fixed

- Saved sign-ins are encrypted with a random key kept in the macOS Keychain or Secret Service (a private key file beside the credentials otherwise); existing sign-ins move over on first use (#1922).

## 0.55.0 — 2026-10-19

### Added

- Local `capture_game` can replay a named `CAPTURE.json` mark or a custom inline plan before taking a screenshot, without editing the plan or publishing media (#1906).

### Fixed

- Local screenshots wait for the game document, GameKit renderer and painted frames instead of capturing after a fixed delay, avoiding blank images from slower game startup (#1906).
- Local capture supports recorded `CAPTURE.json` files up to 2 MiB, preserves startup time for games without GameKit and inserts its bridge without changing script literals or comments (#1906).

## 0.54.0 — 2026-10-18

### Breaking

- Overlapping `pull` edits now leave conflict markers and a pending resolution session; use `pull --continue` or `pull --abort` instead of retrying an untouched checkout (#1904).

### Added

- Local `stash` saves, lists and reapplies drafts without delivery or a Git repository, preserving ignored files and retaining failed pops (#1904).
- Conflicting `pull` and stash merges persist local resolutions: use `resolve`, then continue or abort; recovery copies preserve drafts and pending merges block delivery (#1904).

## 0.53.0 — 2026-10-17

### Breaking

- New checkouts use gamedev.pl history without creating a local Git repository; opt in with `checkout --git` or `git init` (#1895).

### Added

- Optional Git setup imports delivered history, preserves existing repositories and supports source repositories, consistent raster files and commit-based delivery synchronization (#1895).

### Fixed

- Local delegation advertises `capture_game` and the connected screenshot tools, and directs agents to host-side captures when their shell cannot open a local port. No-change tasks no longer receive an assumed browser-access failure (#1893).
- A disconnected capture browser reports an error without terminating the local task tools (#1893).

## 0.52.0 — 2026-10-17

### Added

- `pull` and `/pull` merge independent text edits within the same file, preserve local drafts when already up to date, and refuse conflicting changes before writing sources (#1890).

## 0.51.0 — 2026-10-17

### Added

- `restore <version>` and `checkout --version <version>` restore delivered sources locally; `revert <version>` undoes one delivery while preserving later changes, with conflict checks, dry-run plans, recovery copies and interrupted-edit recovery (#1887).

## 0.50.0 — 2026-10-17

### Added

- `log` reads full history by default, streams into a terminal pager with `PAGER` and `--no-pager` controls, and filters by `--since`, `--until`, `--grep`/`-i` and changed files after `--`; `--limit` counts matching versions (#1861).

## 0.49.2 — 2026-10-16

### Fixed

- `log` and `show` display readable Git-style version blocks, with terminal colors, local dates and wrapped change summaries; `log --oneline` offers a compact view while `--json` keeps full data (#1856).
- Text typed while `gamedevpl connect` starts, restores history or checks Kit updates now shows in a "Next message" box and opens the first prompt; the live preview opens with Ctrl+O so typing `o` no longer launches the browser (#1853).

## 0.49.1 — 2026-10-16

### Fixed

- The prompt cursor highlights the character under it in soft gray, like Claude Code, instead of inserting a block, so text no longer shifts while moving the cursor; mouse selections use the same gray (#1849).

## 0.49.0 — 2026-10-15

### Added

- The terminal prompt supports the usual editing shortcuts: Option/Ctrl+arrows move by word, Ctrl+A/E and Home/End jump to line edges, Option+Backspace/Ctrl+W, Option+D, Fn+Delete, Ctrl+U/K delete, Ctrl+Y pastes the last cut and Ctrl+_ undoes. Option+Enter, Ctrl+J or a trailing `\` add a new line, pasted line breaks stay in the draft, Ctrl+R searches sent prompts, and Ctrl+C clears a typed draft (#1840).

## 0.48.1 — 2026-10-15

### Fixed

- Raw preview starts its first build immediately, shows a loading state, and displays ready games with the first page response. Preview settings use the shared design system instead of the old controls overlay (#1841).

## 0.48.0 — 2026-10-15

### Added

- In a checkout at 120×16 or larger the interactive terminal runs full screen even with the sidebar hidden, so the wheel scrolls the conversation instead of the whole terminal history, and drag-to-copy works without opening the sidebar; Ctrl+B only shows or hides the sidebar. Set `GAMEDEV_TUI=inline` to keep the conversation in terminal scrollback instead (#1837).
- `log`, `show`, version-to-version `diff` and `blame` read the game's delivered source history, including older versions, from a checkout or with `--slug`; the same commands work in interactive sessions and support `--json` (#1838).

### Fixed

- Git fetch imports platform versions into private refs, supports SHA-1 and SHA-256 repositories, preserves local branches and edits, keeps image bytes intact, and downloads only versions not already imported (#1838).
- Raw local preview opens at the port's root without a token in the link, supports the current Codespaces host, and retains host/origin checks for reload and stop. Existing token-path previews are restarted; additional tunnel hosts use `GAMEDEVPL_PREVIEW_ALLOWED_HOSTS` (#1835).

## 0.47.0 — 2026-10-14

### Added

- The workspace sidebar opens on the terminal's alternate screen with its own text selection: drag to select (double-click a word, triple-click a line), and the selection is copied on release (pbcopy on macOS, OSC 52 elsewhere, including over SSH and tmux). Dragging past the top or bottom edge scrolls the conversation. Ctrl+T is gone; hold Option/Fn/Shift for the terminal's native selection or set `GAMEDEV_DISABLE_MOUSE=1` to turn mouse capture off (#1833).

### Fixed

- Interactive terminal restores native mouse text selection and terminal scrollback by default; mouse capture is enabled only while the workspace sidebar is open and is released when it closes (#1833).

## 0.46.1 — 2026-10-13

### Fixed

- Missing-base warnings in `status`, `diff` and refused pulls explain `pull --force`, its overwrite and backup requirement, and `push --force` for delivering local sources, instead of sending existing repositories to another checkout (#1831).

## 0.46.0 — 2026-10-13

### Added

- Connect offers a standard checkout alongside an existing project, with a choice of a new directory or the current directory (`.`). An explicit checkout destination must be empty (#1824).

### Fixed

- Existing source repositories such as Airtime are detected from their root, source and generated runtime directories, including quoted SPEC slugs. Editing, preview, verification and delivery use src/ and preserve PNG/WebP bytes, including images returned after delivery, and ignored mirror deletions. Invalid metadata and changed game identity are refused; direct agents bind the original slug before launch (#1824).

## 0.45.2 — 2026-10-13

### Fixed

- Back off build status watches beyond 30s up to 5 minutes when progress is unchanged.

## 0.45.1 — 2026-10-13

### Fixed

- Interactive terminal stays in full-screen mode when toggling the workspace sidebar with Ctrl+B, preventing terminal scrolling and keeping conversation scrolling smooth (#1821).

## 0.45.0 — 2026-10-13

### Added

- `gamedevpl login --device-flow` selects the link-and-code sign-in explicitly (#1818).

### Fixed

- `gamedevpl login` and Play sign-in use the local browser callback again on your own machine; the link-and-code flow is kept for Codespaces, SSH and headless shells (#1818).

## 0.44.3 — 2026-10-13

### Fixed

- Interactive terminal defaults to sequential streaming (like Claude Code) so native text selection and terminal scrollback work out of the box, activating mouse reporting and the split layout only when the workspace sidebar is opened with Ctrl+B (#1817).

## 0.44.2 — 2026-10-13

### Fixed

- Interactive terminal workspace keeps full-screen conversation scrolling pinned with cached row measurements and microtask batching, restores Ctrl+T native text selection pause, and keeps the sidebar hidden by default until opened with Ctrl+B (#1813).

## 0.44.1 — 2026-10-13

### Fixed

- Interactive workspace disables mouse reporting by default to preserve native text selection and normal scrolling, and keeps the sidebar hidden until opened with Ctrl+B (#1810).

## 0.44.0 — 2026-10-12

### Added

- `gamedevpl login` and Play sign-in use a link and approval code that work in Codespaces and SSH; `--no-browser` keeps the browser closed and `--loopback` selects local callback sign-in (#1808).

### Fixed

- Local live preview opens through forwarded ports (GitHub Codespaces, Gitpod, tunnels) instead of answering 403; its secret URL token still gates access and cross-origin calls are refused (#1802).

## 0.43.1 — 2026-10-12

### Fixed

- Publication checks allow extended play plans to finish and report timeouts explicitly; `GAMEDEV_CHECK_GAME_TIMEOUT_SECONDS` sets an optional limit (#1801).

## 0.43.0 — 2026-10-12

### Added

- Local Play shows live agent activity, progress, errors and task completion in the launching terminal; tool activity is limited to one update per ten seconds, and `--detach` records the same output in a private local log and prints its path (#1800).

## 0.42.0 — 2026-10-12

### Added

- `gamedevpl --version` (or `-V`) prints the installed version without opening a session; `--json` returns a version object (#1796).

### Fixed

- Claude Auto approves ordinary Bash permission requests inside its sandbox, including local diagnostic scripts, while refusing sandbox overrides and writes outside the game directory; policy refusals identify the sandbox rather than blaming the creator (#1796).

## 0.41.1 — 2026-10-12

### Fixed

- Interactive `/push`, `/submit` and `/publish` offer “Fix with agent” when platform source validation rejects delivery, including missing imports and exports (#1794).

## 0.41.0 — 2026-10-12

### Added

- Ctrl+T switches the terminal workspace to native text selection, pausing display updates until copying is finished (#1791).

### Fixed

- `gamedevpl connect` shows the terminal workspace before waiting for account and Studio requests (#1791).
- Typing in a long terminal conversation renders only the visible messages, keeping input responsive (#1791).

## 0.40.0 — 2026-10-12

### Added

- Delivery progress shows the current step out of eight and local check counts for `publish`, `push` and `submit` (#1789).

## 0.39.1 — 2026-10-12

### Fixed

- Mouse-wheel and trackpad scrolling stays inside the terminal workspace conversation, questions, diffs and diagnostics; delivery choices keep check output visible (#1786).

## 0.39.0 — 2026-10-11

### Added

- `gamedevpl publish [dir]` is a shell shortcut for `gamedevpl push [dir] --publish`, with the same checks and delivery options (#1777).

## 0.38.0 — 2026-10-11

### Added

- `/publish` is an interactive shortcut for `/push --publish`, with the same checks and delivery options (#1774).

### Fixed

- Local verification passes the game slug to Creator Kit checks, so `push --publish` runs the publication check instead of failing with a usage error (#1774).

## 0.37.0 — 2026-10-11

### Added

- Terminal sessions show a toggleable workspace sidebar with task, Studio status and local file changes, plus a scrollable conversation on wide terminals (#1767).

### Fixed

- `gamedevpl push` and `submit` show live progress like `update`, including elapsed time, local checks and file upload counts; interactive delivery shows the current stage too (#1769).

## 0.36.0 — 2026-10-11

### Added

- Local Play supports GameKit packages containing minified JavaScript and TypeScript declarations without engine sources (#1765).

## 0.35.0 — 2026-10-11

### Added

- Local Play resizes Code’s conversation/preview rail, game preview height and Files sidebar with draggable, keyboard-accessible dividers, retaining sizes after reload (#1763).

## 0.34.0 — 2026-10-11

### Added

- Local Play independently toggles Conversation and game preview beside Code, including an editor with game preview and no chat (#1751).

### Fixed

- Local Play uses the Studio file-tree sidebar with left-aligned rows, hides Creator Kit modules from navigation, and replaces the layout selector with panel toggles and maximize controls (#1751).

## 0.33.1 — 2026-10-11

### Fixed

- Local Play's Code editor loads read-only GameKit declarations from node_modules, preserving TypeScript help after npm Kit migration (#1757).

## 0.33.0 — 2026-10-11

### Added

- Local Play supports GameKit and its tools in node_modules; kit update migrates compatible Kits while preserving game sources (#1755).

### Fixed

- Interactive diffs open in a separate browser flyout or a scrollable TUI viewer, keeping patches out of the conversation (#1754).
- Interactive `/status` shows the same working-copy report as `gamedevpl status`, with round status below; status and diff use grouped paths and Git-like colors (#1754).
- `/status` and the live Studio status explain an invalid server response instead of printing `undefined` (#1754).

## 0.32.1 — 2026-10-11

### Fixed

- `gamedevpl play` keeps phone controls in a compact row above the game, including landscape; hiding them leaves a small edge handle (#1750).

## 0.32.0 — 2026-10-10

### Added

- Local Play includes the Studio code editor with local TypeScript help, drafts and undo history, guarded checkout saves, and optional AI suggestions available by default for signed-in members after consent, or using your own provider account (#1735).
- Local Play offers full-window editor, editor with chat, editor with chat and a small game preview, and game-only views; switching keeps the running game, drafts and undo history (#1735).

### Fixed

- Selecting compiler diagnostics when clipboard access fails now survives Play's status refresh (#1735).
- Local Play recovers unsaved code and undo after a tab refresh, warns before leaving, shows AI quota failures, and refreshes changed files without reloading the whole project (#1735).

## 0.31.0 — 2026-10-10

### Breaking

- Local agents default to Auto with a sandbox; agents without sandbox support keep asking, and `/permissions ask` restores prompts (#1740).

### Added

- `gamedevpl update` also updates the current project's npm CLI package, so `npm exec -- gamedevpl` uses the new version (#1740).

### Fixed

- Updated CLI versions restart old raw previews and explain how to restart an older browser workspace after active work finishes (#1740).

## 0.30.0 — 2026-10-10

### Added

- `!<command>` runs local shell commands from the terminal session, with live output, exit codes and Ctrl+C cancellation (#1736).

### Fixed

- Typing `!` immediately opens a clearly marked Shell input; Esc or Backspace on an empty command returns to conversation (#1737).
- Misspelled shell commands suggest the closest command, for example `conect` → `gamedevpl connect` (#1734).
- `gamedevpl update` shows a spinner, elapsed time and the current step instead of going silent; stalled downloads time out with a retry hint (#1732).

## 0.29.1 — 2026-10-10

### Fixed

- Choosing Auto in a Claude permission prompt resumes the current conversation in a sandbox, instead of repeatedly asking until the next task (#1729).

## 0.29.0 — 2026-10-09

### Breaking

- Browser Play and raw local previews stay in the terminal by default; Ctrl+C ends the session and cancels local work. Use `gamedevpl --detach`, `play --detach` or `create --detach` to run in the background (#1723).

### Added

- `gamedevpl update` shows what changed since your previous version, including skipped releases, and links to the full changelog; `/update` shows the same notes (#1726).

### Fixed

- Running Play and terminal commands share one token refresh, so concurrent sessions no longer accidentally revoke your sign-in; credential updates are saved atomically (#1727).

## 0.28.0 — 2026-10-09

### Added

- Play ends automatically 60 seconds after its last browser or paired phone tab closes, once active work finishes; reopening cancels the countdown, and unused local preview processes also stop (#1722).
- Claude permission prompts offer Allow once, Deny, Always allow and a shortcut to sandboxed Auto for the next tasks; full commands appear first, and PgUp/PgDn scrolls long terminal requests without hiding the choices (#1720).

## 0.27.2 — 2026-10-09

### Fixed

- Failed `/push`, `/submit` and `/verify` show the diagnostic report and offer Fix with agent, Check again or Back; repairs receive the actual errors, and sending a repaired checkout remains an explicit choice (#1718).

## 0.27.1 — 2026-10-09

### Fixed

- Play build errors replace endless loading with readable diagnostics, Copy error, Retry build and a repair request prepared in Chat with the error attached; the last working game stays playable (#1716).

### Internal

- genaicode 2.13.2: approvals work on Node 20.0–20.2, and Codex permission profiles are denied without asking under a sandbox (#1715).

## 0.27.0 — 2026-10-08

### Added

- Claude command approvals offer “Always allow this exact command (this session)”; matching commands in the same checkout no longer ask again until the CLI exits or `/permissions ask` clears remembered approvals (#1711).

## 0.26.0 — 2026-10-08

### Breaking

- Default `stop` targets the current checkout; an explicit game slug with sessions in multiple directories requires `--session <id>` or `--all` (#1703).

### Added

- `play` shows running local sessions; `play --list` lists their IDs, games, directories and URLs, and `play --stop --session <id>` or `--all` stops one or all (#1703).
- Choose how local agents handle permissions: Ask (default), Auto-approve (sandboxed) or YOLO (full access, no questions), with `--permissions <mode>` or `/permissions`; the active mode is shown before each task, and Auto-approve or YOLO also run unattended (#1687).

### Fixed

- Push verification skips copying working-tree ignore files before reading the pushed commit’s rules, so a dangling ignore symlink does not abort setup (#1703).

### Internal

- Agent approval protocols (Claude prompt tool, Codex and Muse approvals) now come from genaicode 2.13.0 instead of local copies (#1687).

## 0.25.0 — 2026-10-08

### Added

- `gamedevpl stop` (and `/stop`) stops any running browser Play session or local preview from the terminal (#1680).

### Fixed

- The Play browser tab displays the mascot favicon instead of falling back to a missing icon (#1680).
- Local Claude, Codex and Muse tasks ask for tool approval in the Play panel or terminal (one invocation, or explicitly the current turn for Codex permission profiles) and continue after your decision; Stop cancels pending approvals (#1679).

## 0.24.1 — 2026-10-06

### Fixed

- Keys typed in the terminal session at the moment its screen changes (a prompt appearing, a local task starting) are no longer dropped or read against the previous screen (#1648).

## 0.24.0 — 2026-10-05

### Added

- The Play conversation panel can be resized: drag its inner edge (or focus it and use the arrow keys), double-click to reset; the width is kept across reloads (#1631).

### Fixed

- A local Claude Code task can read (but not change) the Creator Kit at the checkout root, and no longer reaches for your claude.ai gamedev.pl connector or other ambient MCP servers mid-task, and your user-level Claude plugins, hooks and settings stay out of it (#1629).
- Local capture progress shows in the status line instead of flooding the task transcript, and a local task stops after 12 screenshots instead of capturing in a loop (#1632).
- A mistyped slash command now says so and suggests the nearest one, instead of doing nothing (#1632).
- Picking an agent or another option no longer lands in the chat transcript as your message or in ↑ history (#1632).

## 0.23.1 — 2026-10-02

### Fixed

- Local preview uses the same full bleed game embedding as the workbench, with preview controls overlaid instead of a permanent header (#1609).

## 0.23.0 — 2026-09-29

### Added

- `gamedevpl model` offers the `xhigh` effort for Claude Code, between `high` and `max` (#1590).

### Fixed

- Muse runs show real tool names (`bash` instead of `toolCall` or `tool:bash`) and no longer list Muse's internal reminder subagents as unfinished tool calls; `genaicode` is bumped to 2.6.0 in the CLI and API (#1586).
- OpenCode runs list every tool call, including ones that fail, before the failure itself; `genaicode` is bumped to 2.9.1 in the CLI and API (#1595).

### Internal

- `genaicode` is bumped to 2.7.0 in the CLI and API; it sends request shapes Claude Sonnet 5.5 and Opus 5.5 accept (#1590).

## 0.22.1 — 2026-09-26

### Fixed

- Local capture prevents WebRTC UDP and direct TCP traffic through a restricted browser proxy, while screenshots remain available (#1558).
- `gamedevpl diff` strips carriage returns and C1 terminal controls from patch lines and file paths, so hostile source or filenames cannot disguise the report (#1546).
- Conversation history no longer stores MCP authorization keys printed by `/connect` (#1545).
- Verification scripts no longer receive creator credentials from the CLI environment (#1544).
- Preview shortcuts follow the CLI-owned local server; agent transcript URLs and spoofed stop messages cannot change them (#1559).

### Internal

- `genaicode` is bumped to 2.5.3 in the CLI and API; it drops `temperature` for Luna models itself (#1515).

## 0.22.0 — 2026-09-25

### Added

- Creator Kit checkouts can install the CLI from a pinned GitHub Release archive (#1496).

## 0.21.0 — 2026-09-24

### Added

- In a checkout, `/builder` offers a choice menu, and `/delegate` offers to switch to a local builder before editing (#1483).

### Fixed

- `gamedevpl status --watch` slows down on a job that has stopped changing, up to one check every 30 seconds, and never polls faster than the server asks; a watch left open for hours no longer hits the server every few seconds (#1485).
- A failed local delegate keeps its request for `/retry`, so you can resume the same task with the same agent and partial edits (#1481).
- Play shows your prompt and attachment names instead of the agent-only evidence block, in the conversation, queue and prompt history (#1465).
- Attachments are marked Sent after a request is accepted and are no longer re-attached to the next one; Attach again re-sends them (#1465).
- Codex receives staged screenshots as images rather than only as file paths (#1465).
- Paths such as `image/png` are no longer highlighted as slash commands (#1465).
- Starting Play says that the session runs in the background and how to end it (#1465).
- Play loads again in Safari 16.0–16.3, which could not parse the 0.20.0 transcript colouring (#1465).
- Notes and other non-game files in the game folder (for example `NOTATKI-I-POMYSLY.md`) stay local instead of failing the whole push: push prints `Kept local (not game files): …`, and diff and pull leave them alone (#1469).

### Internal

- Live codex and muse sessions and the agent environment scrub run on `genaicode/agents` 2.4.0 (#1468).
- Local headless agents run through `genaicode/agents` 2.5.0: its drivers decode each agent's events, the per-vendor event readers are gone, and the verify-and-repair loop uses `runWithVerify` (#1472).
- `genaicode` is bumped to 2.5.2 in the CLI and API (#1480).

## 0.20.0 — 2026-09-23

### Added

- Play's conversation and session output use the terminal's colours and labels (YOU, AGENT, CHECK, PASS, !), link URLs, and open failing output blocks automatically (#1455).
- `status` inside a checkout lists the working copy, and `diff` prints a patch against the platform (#1456).
- Checkouts skip `.git`, follow `.gitignore`, and also read `.gamedevplignore`. Push names ignored files it left out. Pull refuses when an ignored file on disk would be overwritten, and leaves a platform file unwritten when it is not already in the checkout (#1456).

## 0.19.0 — 2026-09-17

### Breaking

- Interactive `gamedevpl`, `play [slug]` and `create [idea]` open a browser workspace. Use `--terminal` or explicit `repl` for terminal chat and `play --preview` for raw preview; JSON, redirected and stop flows retain their existing behavior (#1396).

### Added

- Start from an Open/Create browser screen, enter intake without dispatching an agent, and open the game automatically after checkout; new-game launches remain separate from existing-game sessions (#1396).
- Play offers command search, slash completion and shared prompt history (#1396).

### Fixed

- Make the Play browser type-check reject undeclared side-effect imports (#1396).
- Keep tool logs collapsed, name agent replies, and keep update notices and the composer accessible on short phone screens (#1396).
- Play keeps the game interactive alongside a React conversation panel, separates attachments and commands, explains prompt routing, and distinguishes session access failures from an empty workspace (#1396).

## 0.18.0 — 2026-09-17

### Added

- Local agents with MCP can report meaningful task progress even without a running preview (#1392).
- Create and edit in a detached Play workbench with state-preserving updates, local evidence attachments, phone playtesting, and guarded CLI/platform controls (#1388).

### Fixed

- Recover Play after session changes without replaying uncertain operations, and remove expired phone links (#1388).
- Keep Play usable after preparation timeouts, preserve staged evidence while answering questions, and ignore superseded reloads (#1388).
- Keep technical activity out of every agent conversation; view live diagnostics with Ctrl+L or /logs during a task (#1392).

## 0.17.0 — 2026-09-16

### Added

- Interactive `/play` opens an editing panel beside the game: send prompts, queue follow-ups, answer choices and stop tasks while keeping the terminal session open (#1383).
- Delegate local tasks to OpenCode and show Windsurf manual MCP setup alongside Cursor discovery (#1386).
- Send messages into a running Codex or Muse task with Enter, or queue a separate follow-up with Ctrl+Q; failed sends retain your text (#1381).

### Fixed

- Hide Copilot protocol chatter while preserving replies, tool activity, and errors (#1386).

### Internal

- Share the interactive session state and guarded command receipts between client adapters, preserving terminal queue and history behavior (#1378).

## 0.16.0 — 2026-09-16

### Added

- Local Codex, Claude, and Copilot tasks receive MCP screenshot tools for the current preview without needing a browser inside the agent sandbox (#1375).
- Type follow-up requests while a local agent works; Enter queues them for after the current task without interrupting it (#1369).
- Interactive sessions restore recent conversation output and prompt history after restarting, separately for each account, server, and game (#1369).

### Fixed

- Interactive `/update` distinguishes the installed version from the running session and explains that a restart is required (#1369).
- Delegated agents explicitly consider browser automation through shell commands and scripts without requiring a specific automation library (#1369).

## 0.15.3 — 2026-09-15

### Fixed

- Delegated agents continue implementation without a connected browser and can use isolated temporary Playwright tooling for visual checks (#1364).

## 0.15.2 — 2026-09-13

### Fixed

- Say how to clear a refused `pull` or `push` — which command to run, and what `--force` would discard (#1336).

## 0.15.1 — 2026-09-13

### Fixed

- Recover a game whose `GAME.json` title is localized, instead of refusing the request outright.
- Say which field a refused recovery names, rather than reporting `invalid recovery request` alone.
- Start a recovery over when its saved key is damaged, instead of sending a key the server refuses.

## 0.15.0 — 2026-09-13

### Added

- Say when a finished round has AI concept directions waiting, naming them and linking to Studio, where the two frames can be compared and picked (#1321).
- Recover canceled or deleted games from local checkout sources with `recover`, keeping local edits and supporting a new slug when needed (#1305).

### Fixed

- Say which file is damaged when recovery metadata cannot be read, instead of showing a parser error.
- Stop reporting a damaged local file as a network problem.
- Name `GAME.json` when it is not valid JSON, rather than failing part-way through a recovery.
- Keep the previous recovery metadata when a write is interrupted, so the next `push` still works.
- Offer recovery when starting or connecting in a canceled or deleted local checkout, then continue in the same session without losing local edits (#1317).

## 0.14.2 — 2026-09-12

### Fixed

- Pass the running preview to local agents, retain startup diagnostics, and skip success and delivery prompts when no game files changed (#1295).
- Move the prompt cursor with the left and right arrow keys and edit long messages in place (#1290).
- Show each local agent's model and reasoning effort in the task picker, with an inline path to change them (#1292).

## 0.14.1 — 2026-09-12

### Fixed

- Recover Muse tasks waiting for approval by offering to resume the same session interactively (#1271).
- Open a running local preview with `o` when terminal links cannot be clicked (#1277).

## 0.14.0 — 2026-09-11

### Added

- Configure remembered sandboxed headless permissions before starting local Antigravity tasks (#1267).

### Fixed

- Recalling slash commands keeps arrow keys available for history and restores your unfinished input (#1233).
- Agent output hides empty Codex item lifecycle events instead of printing `item.completed` (#1233).
- Explain a delivery refused for its wording, and tell a paused content check apart from a rejection.

## 0.13.1 — 2026-09-11

### Fixed

- Explain how to retry uploads when source storage is busy (#1263).
- Distinguish interactive takeover commands from shell commands (#1263).

## 0.13.0 — 2026-09-10

### Added

- Use `/push` or `gamedevpl push` to deliver local changes as a preview; `/submit` remains supported (#1255).

### Fixed

- Notify about newer CLI releases when an interactive session starts, without blocking work (#1260).

- Make terminal conversations easier to scan with colored roles, checks, links and clearer spacing (#1259).
- Summarize repeated tool activity while preserving every operation in `/logs` (#1259).
- Wrap clickable preview links within narrow terminals (#1259).
- Recover preview delivery from an open own-agent session with explicit takeover confirmation (#1256).
- Continue existing local checkouts from connect instead of silently using platform sources (#1252).
- Show meaningful Codex MCP and file activity instead of item.completed (#1252).
- Open Codex MCP interactively so permission requests can be answered (#1252).

## 0.12.0 — 2026-09-08

### Added

- Show local agent activity and lost CLI contact in the Studio connection guide (#1243).
- Keep interactive Antigravity terminal output in /logs on macOS and Linux (#1243).
- Resume blocked Antigravity tasks interactively in the terminal to answer permission prompts, then return to verification (#1243).
- Choose and remember delegated agent model and reasoning effort with `/model` or `gamedevpl model` (#1243).
- Open the full local task transcript with `/logs` while the main view shows concise progress (#1243).

### Fixed

- Wait for the final local task status before exiting the CLI (#1243).
- Show model command help without changing saved settings (#1243).
- Show Claude session resume instructions once instead of repeating them on every system event (#1243).
- Group local task output and reduce setup and shell-command noise in the terminal (#1243).
- Return local validation errors to the selected agent for up to two automatic repairs before offering delivery (#1243).
- Keep Ctrl+C responsive while local validation runs (#1243).
- Show local agent ownership separately from Studio status while editing and verifying (#1243).
- Preserve complete agent responses instead of truncating them to 240 characters (#1243).
- Stream Muse responses and tool activity instead of waiting silently for its final answer (#1243).
- Show time since the last output when a running task stops reporting progress (#1243).
- Keep terminal history stable while the activity spinner updates, so preview URLs can be selected and copied (#1243).
- Render preview URLs as clickable hyperlinks in terminals that support them (#1243).

## 0.11.0 — 2026-09-08

### Added

- Detect Muse Code and delegate local checkout tasks with `--agent muse` (#1234)

## 0.10.1 — 2026-09-08

### Fixed

- `gamedevpl update` sorts release versions by semver instead of tag list order (#1238).

## 0.10.0 — 2026-09-08

### Added

- Interactive slash-command suggestions filter as you type; arrows select and Tab completes without running the command (#1231).

### Fixed

- Agent failures explain model capacity errors and offer reconnection to the existing MCP round instead of suggesting submit (#1231).

## 0.9.0 — 2026-09-08

### Added

- Connect opens an interactive game session with local checkout, chat and agent choices; `--manual` prints MCP setup (#1223).

### Fixed

- Missing-game errors explain how to start creating a new game (#1223).
- `/checkout` opens the downloaded game in the current session and supports games before their first delivery (#1223).
- Checkout refuses non-empty destinations to preserve existing files (#1223).

## 0.8.0 — 2026-09-07

### Added

- The pilot funnel records signing in, a first turn, a publish it watched happen, and one install per machine — the operator page reads them (#1222).

## 0.7.0 — 2026-09-07

### Added

- Game checkouts offer Creator Kit updates at startup; `/kit` installs the new tools and dependencies while preserving local game edits (#1213).

## 0.6.1 — 2026-09-07

### Fixed

- Custom adapter names no longer block conversational requests; oversized optional agent metadata is omitted (#1189).

## 0.6.0 — 2026-09-07

### Breaking

- Claude delegation requires a verified Claude.ai subscription login; inherited API and cloud-provider credentials are no longer used (#1201).

### Fixed

- Claude subscription checks accept setup-token logins, stay responsive and explain incompatible CLI versions (#1201).
- Local agent choices survive failed requests (#1201).
- Live status follows new rounds and reports the active agent and tool (#1201).
- Verification errors retain filenames and full diagnostic details (#1201).
- Antigravity events are readable and an empty run with denied permissions cannot claim success (#1201).
- Partial Claude tool refusals do not prevent verification of completed edits (#1201).
- Session resume instructions identify the correct agent (#1201).

## 0.5.1 — 2026-09-07

### Fixed

- Short edit requests are accepted and conversational improvement replies appear directly in the CLI (#1190).
- Published-game edits open an improvement round with the selected builder instead of targeting a closed round (#1190).

## 0.5.0 — 2026-09-06

### Added

- The TUI shows animated activity, elapsed time and current steps while working, with persistent controls in compact terminals (#1193).

## 0.4.1 — 2026-09-06

### Fixed

- The conversational assistant interprets play, status and edit requests using the active game context, including published checkouts (#1187).

### Internal

- Release packaging builds the shared contract before bundling the CLI (#1186).

## 0.4.0 — 2026-09-06

### Added

- `gamedevpl play` and `/play` open a game with local live reload; “chcę zagrać” opens the current game without dispatching a build (#1184)

- Choose an installed agent before creating a game or dispatching a revision; all seven bundled agents support local builds, with automatic checkout preparation when needed (#1181)
- Copilot gains temporary MCP setup; launches validate required flags and report anonymous delegation funnel events (#1181)
- `gamedevpl agents` lists installed tools and local-file/MCP support; the REPL offers every available checkout agent and an agent picker for `/connect` (#1181)
- Started in a game checkout, `gamedevpl` opens that game instead of asking what to make
- In a checkout, saying what to change runs `claude` / `codex` / `gemini` / `vibe` from your machine on the game, verifies the tree and offers to deliver; `/delegate <task>` skips the chat, `/builder self|platform` picks who builds, and `gamedevpl delegate "<task>" [--submit]` does the same non-interactively

### Fixed

- Live preview rejects unsafe session files, cancels startup, handles concurrent starts and large bundles, and stays off during unattended delegation (#1184)
- Boolean flags preserve positional arguments; CLI play telemetry has an operator label (#1184)

- Cancelling connection stops before handoff; pending handoffs preserve the selected agent and task for `/retry` (#1181)
- MCP agents run without a checkout in a scratch directory that remains available afterwards (#1181)
- `gamedevpl` prints the version it actually is; every release so far reported 0.1.0 in the banner, footer and `help`

## 0.3.0 — 2026-09-05

### Added

- Checkout, OAuth refresh and the delivery loop are closed end to end (#1173)
- A device that signs in again reuses its OAuth grant instead of minting another (#1168)

## 0.2.0 — 2026-09-04

### Added

- `gamedevpl help` describes every verb, and the REPL paints an idle mascot (#1164)

### Fixed

- `gamedevpl login` no longer crashes when the browser hand-off fails (#1164)

## 0.1.0 — 2026-09-04

First public release: the `gamedevpl` REPL on Ink, OAuth `creator` login with keychain
storage, delegation to `claude` / `codex` / `gemini` / `vibe` behind the static ladder,
verb mode with `--json` and exit codes, checkout `pull` / `diff`, and `gamedevpl update`.
