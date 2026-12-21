# Managed agent backend — running the builder ourselves, on a swappable vendor

> Status: ✅ **Anthropic, Gemini and OpenAI drivers are implemented, and all three
> dispatch over MCP.** GitHub Copilot was a fourth vendor and has been removed; stored jobs
> whose `dispatch.backend` is `managed:copilot` resolve to no backend (`isRetiredBackend`), so
> no other vendor is asked to observe, cancel or clean them. Every managed round runs the
> same MCP-only, no-checkout contract `buildPrompt` produces. All three run through the
> managed lifecycle and record their native usage units. Production
> cutover has happened — managed dispatch serves live platform builds. Which vendor is
> serving them is a deploy-time value (`MANAGED_AGENT_VENDOR`, or the runtime override
> below) and is deliberately not recorded in this repo; read the env on the revision.
>
> OpenAI is wired for side-by-side evaluation, not as the default: `MANAGED_AGENT_VENDOR`
> stays on its existing value after deploy, and a fresh dispatch reaches OpenAI only
> through the admin panel's per-runtime vendor override (`managedAgentVendorOverride`,
> `docs/managed-agent-backend.md#how-to-exercise-it`). That override is global, not
> per-job — flipping it changes the vendor for every fresh dispatch from that moment on,
> not a random split.
>
> **Why this is not the execution model that was removed for legal reasons.** The thing
> [`games-repo.md`](./games-repo.md) abandoned was agent compute _we operate_ — containers
> of ours running untrusted prompts against credentials we hold. Here the sandbox is the
> vendor's, and the credential is a metered first-party API key rather than a seat on a
> subscription licensed to a human. No container of ours runs a creator's prompt, so the
> credential-exfiltration and subscription-terms findings do not apply. Whether to run a
> builder on the platform's own account at all remains a business decision, taken outside
> this doc.

## Why this exists

The platform builder has always been one vendor's integration: an agent task on GitHub,
a branch, a premium request we cannot see inside. A _managed_ backend is the other shape —
we start a coding agent on a hosted agent platform, hand it a workspace, and read the
files back out. It is the option that makes per-build attribution, hard caps and enforced
cancellation possible, because we own the session rather than assigning it.

The risk in building it is picking a vendor and discovering the vendor is the design. So
the vendor is behind a seam narrow enough to be re-implemented in an afternoon.

## GM-01 Gemini Managed Agents research findings

This is the written vendor gate for the Gemini driver. It records the five questions that
had to be answered before implementation, with links to the primary Google documentation.

| Question                                                        | Finding                                                                                                                                                                                                                                           | Evidence and implementation consequence                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can a background interaction call a remote MCP server mid-loop? | Yes. Remote `mcp_server` tools are part of the managed-agent interaction shape, and tool-call/result steps are represented in the interaction record.                                                                                             | [Managed Agents](https://ai.google.dev/gemini-api/docs/antigravity-agent) and the [Interactions API](https://ai.google.dev/api/interactions-api). Gemini declares the platform MCP endpoint as a tool and uses the MCP prompt lane.                                                                                                |
| How does a round authenticate its MCP call?                     | MCP tool headers can carry an interaction-specific `Authorization` header. A static connector-tier secret is therefore not a prerequisite for this provider.                                                                                      | [Managed Agents authentication](https://ai.google.dev/gemini-api/docs/antigravity-agent). The adapter matches the current round's MCP URL and places its bearer only in that interaction's tool definition.                                                                                                                        |
| Can remote egress be restricted to the MCP host?                | Yes. A remote environment accepts a network allowlist; the adapter derives it from MCP endpoint hostnames plus configured allowed hosts.                                                                                                          | [Agent environments](https://ai.google.dev/gemini-api/docs/agent-environment). Named environments are refreshed with the allowlist; inline seed files are rejected for named environments rather than silently ignored.                                                                                                            |
| Is there a native token ceiling and usage ledger?               | Yes. `agent_config.max_total_tokens` is the native interaction ceiling, and usage exposes input, output, thought, cached, tool-use, and total token fields.                                                                                       | [Custom agents](https://ai.google.dev/gemini-api/docs/custom-agents) and the [Interactions API](https://ai.google.dev/api/interactions-api). The shared backend represents the ceiling as `ManagedUsageBudget` with `unit: 'tokens'`, while the provider forwards the same value natively.                                         |
| What are the lifecycle, cancellation, and output boundaries?    | Background interactions expose lifecycle states including running, completed, failed, incomplete, and budget-exceeded; cancellation is a dedicated interaction endpoint. The API does not provide a session file-listing surface for this driver. | [Background execution](https://ai.google.dev/gemini-api/docs/background-execution) and the [Interactions API](https://ai.google.dev/api/interactions-api). The adapter maps incomplete/budget-exceeded to a finished state, reports `enforced` only after a non-empty cancel response, and deliberately exposes no output harvest. |

The conclusions above remove the assumed MP-05 static connector dependency for Gemini, while
preserving the platform's existing round-scoped MCP capability and the shared cancellation
and budget-stop record.

## The seam

[`managed-agent.ts`](../apps/api/src/agent-surface/managed-agent.ts) is three capabilities and nothing
else:

| Capability | Method          | Why it is the whole surface            |
| ---------- | --------------- | -------------------------------------- |
| Start      | `startSession`  | A prompt, a model, an MCP endpoint     |
| Observe    | `getSession`    | One normalized state plus native usage |
| Stop       | `cancelSession` | With an honest `enforced` answer       |

Delivery is not part of the seam: every managed round submits its own work over MCP
(`submit_sources`), the same way an external agent does. There is nothing to pull, so
there is nothing here shaped like a harvest.

`deleteSession` is optional, because releasing sandbox state is a courtesy some vendors
do for you.

**What deliberately does not appear:** HTTP shapes, beta headers, SDK types, polling
intervals, credential handling, per-vendor state words, file-layout assumptions. Anything
a second vendor would spell differently belongs in its adapter.

### The four things that make it swappable

1. **State vocabulary is ours, not theirs.** `normalizeManagedState` maps every vendor
   spelling we have seen — `running`, `status_idle`, `succeeded`, `expired`, `canceled` —
   onto the `AgentTaskState` the job machine already understands. An unknown word reads as
   `in_progress`, never `failed`: a vendor adding a state is not a reason to abandon a live
   build.
2. **Usage keeps native units.** Token observations are discriminated and carry their
   vendor/model identity. No driver converts one unit into another.
3. **The shared parts are shared, and live in neutral files.** The state vocabulary is
   `agent-state.ts`, not GitHub's client; the brief is `build-prompt.ts`, not the first
   backend's. Both used to sit inside the first backend that needed them, which made a second
   backend look like it depended on the first.
4. **The vendor is a variable.** `MANAGED_AGENT_VENDOR` selects a registered adapter.
   Adding one is a `registerManagedProvider` line and a file; replacing one is an
   environment change and a deploy.

## Anthropic under the seam

Anthropic rounds defer optional MCP tool definitions at the provider layer so the context starts
with the round-start, source-read and delivery path. The server's shared MCP behavioural contract
is carried once in `initialize.instructions`; it must not be repeated in every tool description.

**Advisor.** `infra/managed-agent.json` gives the Agent an advisor: a stronger model the
builder's primary thread can consult mid-turn, with subagents and workflows switched off so the
builder still does all the work itself. The setting lives on the Agent's `multiagent` block and
survives the session's model override; the pairing is checked again at session creation, so a
`MANAGED_AGENT_MODEL` more capable than the advisor makes dispatch fail with a 400. A consultation
is billed at the advisor's rates, counts against the session budget, and is sent the primary
thread's conversation so far — so its cost grows through the round. The kickoff therefore numbers
one consultation, for a plan, as the opening step right after the first progress report of a new
game, and the system prompt allows none later, on a revision or on a gate repair. With the rule in
the system prompt alone the builder skipped it, and it skipped a numbered step too while that step
waited on the creator's images and the kickoff framed the time limit as a race; the kickoff now
calls a long limit a safety net. The advisor plans before anyone has opened the kit, so both prompts
call its plan a starting point that the brief, the kit and the captured frames outrank. The advice reaches the
client as `redacted`, and the usage ledger records the session's tokens under the builder's
model, advisor tokens included.

## Gemini under the seam

Gemini uses the MCP lane and starts a background interaction with the documented
`antigravity` agent configuration. Each MCP endpoint is declared as an `mcp_server` tool;
the current round's bearer is attached to that tool's `Authorization` header, so no static
connector secret is copied into the environment or persisted in the session. The remote
environment carries the allowlist derived from the endpoint hostnames and configured
additional hosts.

An unnamed remote environment may receive the round's seed files as inline sources. A named
environment cannot accept those files through this path, so the adapter rejects that mixed
configuration before dispatch. Delivery is by MCP `submit_sources`, same as every other
managed vendor.

The backend budget is the shared unit-tagged shape:

```ts
{ unit: 'tokens', max: 50_000 }
```

The provider forwards that same value as Gemini's native `max_total_tokens`. If measured usage
passes the ceiling, the backend records a `ManagedBudgetStop` and reports the round as
`cancelled` with `stopReason: 'budget_reached'`; a wall-clock expiry remains `timed_out`.

## OpenAI under the seam

OpenAI dispatches on the Responses API's background lane
(`POST /v1/responses`, `background: true, store: true`), not a dedicated agent-platform
resource — there is no environment or agent id to preconfigure, which is why
`supportsSeedFiles` is `false`: there is no checkout for a seed to land in, matching
Anthropic's own no-seed answer.

The MCP endpoint is declared as a `type: 'mcp'` tool with `server_url` and the round's
bearer on that tool's own `authorization` field — the same per-round pattern as Gemini,
no static connector secret copied into the environment. **This field is easy to get
wrong: `headers: { Authorization: ... }` is also a real, accepted field on this tool
type, but it is silently dropped on the actual tool-call request** — confirmed by
fetching two live rounds' raw stored Response objects and finding `start()` reaching
the round-key-scoped MCP server with no Authorization header despite the field being
present in the request. `authorization` (a bare token string, no `Bearer ` prefix, per
OpenAI's own documented example) is the field that is actually forwarded on every call,
not just on `tools/list`. `require_approval: 'never'` is set on every MCP tool and is
never omitted: the API's default requires a human to approve each tool call, which a
background, unattended round has nobody to grant. Without it a round would sit stuck on
the first `stage_source_file` call until the wall clock killed it.

`effort` maps straight to `reasoning.effort` — unlike Gemini, which throws on any effort
override, and unlike Anthropic, which configures effort on the Agent resource instead of
per-session.

**The budget is a partial belt, not the ceiling Gemini gets.** `max_output_tokens` caps
one response's output tokens; it is not a running total across the whole agent loop the
way Gemini's `max_total_tokens` is. The provider forwards
`{ unit: 'tokens', max }` as `max_output_tokens` when a token budget is configured, but
the real enforcement is still the backend's own observed-usage `ManagedBudgetStop` —
comparing the response's reported `usage.total_tokens` against the ceiling on each poll,
same as Gemini. Both layers matter here more than they do for Gemini, because only one of
them is native.

Usage is a distinct shape (`ManagedOpenAiTokenUsage`) carrying `reasoningTokens` and
`cachedTokens` rather than Gemini's `thoughtTokens`/`toolUseTokens` — the vendor's own
units are kept, not converted to look like Gemini's. `incomplete_details.reason` decides
whether an `incomplete` status is a budget stop: only `max_output_tokens` (or the legacy
alias `max_tokens`) is treated as one, so a content-filter stop is reported plainly and
never misread as the round running out of budget.

## Delivery is always the agent's own submit_sources

A managed round delivers the way every other round does: give the session our MCP
endpoint and it runs the same session loop an external agent runs today, ending in
`submit_sources`. Nothing about delivery, validation or the gate is new, because none of
it is ours to reinvent — and there is nothing here shaped like a pull, a harvest, or an
output directory to read back. `createManagedBackend` refuses a configuration with no MCP
endpoint, because a session with nowhere to submit to can only produce work that is
discarded.

The prompt matches that contract for every vendor: `buildPrompt` always renders the
no-checkout, MCP-tool-only instructions (`docs/build-brief.md`), because there is no other
delivery shape left for it to disagree with.

After a red preview or publish gate, reconciliation may dispatch one repair session for
the current platform round. It claims the latest failed version transactionally before
dispatch, then gives the replacement session that version and the gate report. The agent
reads the delivered sources and submits a new candidate through MCP. The claim limits paid
repair to one session per round; a later red verdict remains visible for creator or operator
action. Self-build rounds do not receive an automatic platform dispatch.

### An idle session is not necessarily a stalled one

The backend nudges a session that has gone idle without delivering, because a model that
stops mid-round otherwise burns the whole wall clock doing nothing. The trap is that the
provider cannot see the build channel at all. The agent submits and calls
`end` through the channel, so by the time the vendor reports `idle` the round may already be
finished — and a preview submit sets `previewVersion`, not `deliveredVersion`, so the job's
own `hasCandidate` flag is still false. A nudge at that moment opens a second round on a job
that is already gating, and the agent has to be interrupted by hand.

So the guard reads the round, not just the session, through an injected `readSignals`. That
is the same seam the self backend takes — a reader handed in by the reconciler rather than a
store dependency inside the backend — but not the same payload: `ManagedRoundSignals` also
carries `previewVersion` and `agentEndedAt`, neither of which the self backend consults. Two
conditions independently suppress the nudge: a delivery exists, or the agent
called `end`. The second one is the important one. An agent that ended has made a decision,
and re-entering it is the damage; a round with no delivery at all still must not be restarted
behind the agent's back.

The read is taken only when a nudge is otherwise about to fire. Every cheap condition — idle,
no candidate, nudging enabled, not budget-stopped, not already nudged — is evaluated first,
so a healthy polling loop does not pay a store round trip per observation.

The message matters too. It used to assert "You have not delivered a candidate", which was
simply false in the case above. It now says what the host can actually see — that no
delivery is recorded — so a nudge that does fire cannot mislead the agent about its own
round.

## How to exercise it

`registerSubmissionRoutes` builds the platform registry via
`createAgentBackendRegistryFromEnv`. A managed adapter is selected only when
`MANAGED_AGENT_VENDOR` and its required configuration are valid — **since MP-04, that is
the only way to get a platform backend**; without it platform dispatch is unavailable
regardless of which secrets are present. An explicit `agentBackends.platform`
still wins over the environment registry.

There are four levels of test:

**1. The suites.** Fake provider, no network:

```bash
npx vitest run apps/api/src/agent-surface/managed-agent.test.ts apps/api/src/agent-surface/managed-backend.test.ts \
  apps/api/src/agent-surface/managed-provider-anthropic.test.ts apps/api/src/agent-surface/managed-provider-gemini.test.ts \
  apps/api/src/agent-surface/managed-provider-openai.test.ts apps/api/src/agent-surface/build-prompt.test.ts
```

**2. The probe.** One whole round through the real backend, over MCP, requires a real
`--vendor` — there is no stub shape left to run without one:

```bash
npm run managed:probe -w @gamedevpl/api -- --vendor anthropic --prompt   # the brief buildPrompt renders
```

It polls twice on purpose, because the first poll is a live session and the second is a
parked one — the difference between "still working" and "idle" is the thing most worth
watching.

**3. The vendor's wire format.** The first implementation was a guess. The real-key
probe then verified the current contract: `POST /v1/sessions`, the
`managed-agents-2026-04-01` beta header, initial `user.message` events, session polling,
the Files API and deletion all work against the live API. The session uses the
preconfigured Agent and Environment; the model belongs on the Agent resource, not in the
session body:

```bash
ANTHROPIC_API_KEY=... \
MANAGED_AGENT_ID=agent_... \
MANAGED_AGENT_ENVIRONMENT_ID=env_... \
npm run managed:probe -w @gamedevpl/api -- --vendor anthropic --wait \
  --wait-seconds 120 --budget-usd 1
```

The probe uses `ANTHROPIC_API_KEY` for this vendor and defaults to `claude-sonnet-5-6`;
`MANAGED_AGENT_API_KEY` or `--model` overrides either value. `MANAGED_AGENT_ID` and
`MANAGED_AGENT_ENVIRONMENT_ID` identify the preconfigured Anthropic resources.
`MANAGED_AGENT_MCP_URL` makes the adapter create a round-scoped vault containing the build
capability for that exact URL; the agent never sees the capability and the vault is
archived when the round ends. `MANAGED_AGENT_VAULT_ID` and `MANAGED_AGENT_VAULT_IDS` remain
available only for probe-only static integrations.

Every run follows the production path: the probe mints a managed MCP opener
(`mintManagedMcpOpener`), puts it on the brief as `mcpOpenerToken`, passes
`mcpBearerCredential` into the backend, and sets `overrideTools` so the session's tool list
is the MCP endpoint. After dispatch the probe prints `credentialRef` (the vault id) and
archives it on cancel/cleanup. The MCP URL comes from `--mcp-url` or `MANAGED_AGENT_MCP_URL`
(default `https://www.gamedev.pl/api/mcp`). That proves the vendor accepted the per-round
vault (Anthropic) or bearer header (Gemini). Authenticating `mcp:start` against the live
platform MCP still needs a real Firestore job and an opener signed with the same
`SUBMISSION_TOKEN_SECRET` the API uses — export that secret into the probe environment when
you have both. Without it the probe uses a local opener secret so vault creation still
works and the transcript's `mcp:start` line will show an auth error rather than "no
credential stored for this server URL".

It creates an initial event, mints the per-round vault, dispatches, polls twice, interrupts
and deletes the session. `--base-url` aims the same adapter at a local HTTP stub.
`--budget-usd` is converted to whole US cents for Anthropic's session budget; the backend
interrupts the session when the wall-clock cap expires. Omitting either `--wait` value makes
the probe refuse to start rather than run unbounded.

Gemini uses a native token ceiling:

```bash
GEMINI_API_KEY=... \
MANAGED_AGENT_MCP_URL=https://www.gamedev.pl/api/mcp \
npm run managed:probe -w @gamedevpl/api -- --vendor gemini --wait \
  --wait-seconds 120 --budget-tokens 50000
```

`--vendor gemini` defaults to `gemini-3.8-flash`; `GEMINI_API_KEY` or
`MANAGED_AGENT_API_KEY` supplies the credential and `--model` overrides the model label.

OpenAI also uses a native token ceiling, forwarded as `max_output_tokens` — a partial
guard, not the running total Gemini's `max_total_tokens` gives natively (see "OpenAI
under the seam" above):

```bash
OPENAI_API_KEY=... \
MANAGED_AGENT_MCP_URL=https://www.gamedev.pl/api/mcp \
npm run managed:probe -w @gamedevpl/api -- --vendor openai --wait \
  --wait-seconds 120 --budget-tokens 50000 --model <the confirmed Luna model id>
```

Unlike every other vendor, OpenAI has **no built-in default model** — `--model` or
`MANAGED_AGENT_OPENAI_MODEL` is required every time. That is deliberate: the model id was
confirmed once against a live round rather than sourced from documentation, so a silent
fallback would risk quietly dispatching a different model than the one actually verified.
`OPENAI_API_KEY` or `MANAGED_AGENT_API_KEY` supplies the credential.

The probe can inject a digest file while exercising this path:

```bash
npm run managed:probe -w @gamedevpl/api -- --vendor anthropic --wait \
  --wait-seconds 120 --budget-usd 1 --digest-file /path/to/engine.digest.md
```

**System prompt.** Every managed round sends
[`builderSystemPrompt`](../apps/api/src/agent-surface/builder-system-prompt.ts) as its
system prompt — `system` on the Anthropic session override, `instructions` for OpenAI,
`system_instruction` for Gemini — so a Console edit to the Anthropic Agent cannot drift it, and
`infra/managed-agent.json` no longer carries a `system` field (`managed:agent:apply` copies the
shell lane onto the Agent). It has two lanes, keyed by the provider's `shell` flag, and the kickoff
from `buildPrompt` follows the same flag:

- **shell** (Anthropic): unpack `get_kit`'s `kitUrl` once and read the kit locally, never through
  the MCP browse tools — the spike measured that one change cutting a round from $15 to $0.64.
- **MCP-only** (OpenAI, Gemini): `get_kit_api` once, then `search_kit_files` / `read_kit_file`.

**Mounted workspace.** A provider that sets `workspaceArchiveDir` (today only Anthropic, at
`/mnt/session/uploads`) gets the round's workspace before the agent starts:
[`managed-workspace.ts`](../apps/api/src/agent-surface/managed-workspace.ts) reads
`kits/<engineRef>.tgz` (the round's pin, else `kits/current.json`) and the round's base
sources (the same read as `get_sources`), and the adapter uploads them through the Files API
as `kit.tgz` and `sources.tgz` file resources, deleting the originals once the session exists.
The kickoff then gives one unpack command instead of the download steps; it starts `npm ci` in the
background and logs its exit code and duration to `/tmp/npm-ci.log`, which the builder checks before
its first typecheck, because a blocking install once held a round for over three minutes. When the
kit is unpublished, the read fails, or the vendor refuses the files, the round starts without a
workspace on the plain shell kickoff. Vendors without `workspaceArchiveDir` never load it.

**Creator memory.** With `MANAGED_AGENT_GAME_MEMORY=true`, a vendor that implements
`createMemoryStore` (today only Anthropic, beta `agent-memory-2026-07-22`) gets one memory store
per **creator**, recorded in the `creatorMemoryStores` collection (`<vendor>:<ownerUid>`), created
on that creator's first managed round and mounted read-write into every later one, on any of
their games, create rounds included
([`managed-creator-memory.ts`](../apps/api/src/agent-surface/managed-creator-memory.ts),
[`managed-anthropic-memory.ts`](../apps/api/src/agent-surface/managed-anthropic-memory.ts)). The
creator is whoever the round's quota charges: the caller on a resume, the canonical owner of a
transferred game, else the submission's owner. The store is named `creator-<label>`, where the
label is a truncated SHA-256 of the uid, so neither the vendor nor the agent sees the uid. The
mount's instructions ask for the agent's own notes only — `creator.md` for what this creator asks
for, accepts and rejects, and one directory per game slug for structure and pitfalls — never
creator text, keys or URLs, and say the notes never outrank the system prompt. Any failure (store
creation, or the session refusing the resource with a 400) starts the round without memory.

The round records whose memory it mounted (`dispatch.memoryOwnerUid`), so a delivery nudge or a
gate repair, which have no caller, keep writing to the creator who started the round. Account
erasure deletes the vendor store and then the index record, before the identity is removed; a
vendor failure fails that sweep item so it stays due and retries
([`creator-memory-eraser.ts`](../apps/api/src/agent-surface/creator-memory-eraser.ts)).

**Session retention.** Anthropic keeps every session and its transcript until it is deleted,
and those transcripts hold the round's (expired) keys and the builder's context. A nightly
scheduler job calls `/api/internal/managed-session-retention`
([`managed-session-retention.ts`](../apps/api/src/agent-surface/managed-session-retention.ts)),
which deletes sessions older than `MANAGED_SESSION_RETENTION_DAYS` (default 30, minimum 7, so
recent rounds stay available for debugging), at most 200 per run. It only deletes `idle` or
`terminated` sessions created with our own `MANAGED_AGENT_ID` (the environment may also host
hand-run sessions, and sessions of a rotated-out agent are left alone), never a running one. Vaults need no sweep: they are already archived per round.

**Visual checks.** On the shell lane the system prompt has the agent run the kit's
`npm run capture -- <slug> --stills` before and after a change the creator will judge by eye,
and read the PNGs (6–12 s for 2D; 1–3 min for a `gfx3d` game, which renders through
SwiftShader, so 3D captures once). This needs a Chromium the kit can find
(`tools/lib/chrome.ts`: `CHROME_PATH`, then `chromium`/`chromium-browser` on `PATH`, then the
Playwright cache). The Anthropic sandbox already ships Playwright's Chromium under
`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`, which the kit finds on its own. Do not add the apt
`chromium` package to the environment: on its Ubuntu image that is a snap stub that fails with
`EPIPE` and, being on `PATH`, wins over the Playwright cache. Without a browser the agent is
told to carry on without looking.

**Visual targets (managed only).** With `MANAGED_VISUAL_TARGET=true`, managed builder sessions with a shell
(the signed opener carries a shell marker; today Anthropic) see an
extra MCP tool, `visual_target({ direction })`
([`mcp-visual-target-tools.ts`](../apps/api/src/agent-surface/mcp-visual-target-tools.ts)). It edits
the round's latest green gate frame with the dream-job image model (HUD locked), stores the result
as a `Visual target` build shot that never reaches the creator's strip, and returns a signed
download URL (never bytes). It is listed and callable only when the request carries a managed-session
opener bearer for the same job (`verifyManagedMcpOpener`); every public, BYOCA, OAuth or creator-key
client gets `unknown tool`. Two per round, the shared daily dream allowance and the dreams kill
switch apply, and each call books a `concept` cost.

**Creator notes (managed only).** Anthropic's memory store (`MANAGED_AGENT_GAME_MEMORY`)
exists for that vendor alone, so managed sessions (Anthropic, Gemini, OpenAI) also get `creator_notes`
([`mcp-creator-notes-tools.ts`](../apps/api/src/agent-surface/mcp-creator-notes-tools.ts)): without
`notes` it returns what builders learned about this creator across all their games and a `revision`;
with `notes` (≤4000 chars) and that `revision` it replaces them, and a write based on an older revision
is refused with the newer notes to merge, so two rounds of one creator never overwrite each other blind. They live in `creatorNotes/{uid}`, keyed by the job's `ownerUid`, written only by
that owner's current platform round, and deleted with the account. The system prompt asks the builder to
read them before its first edit and to update them (tastes, style, accepted and rejected ideas) before
`end`. Public clients never see the tool.

The live registry does not yet pass a kit digest loader into the managed backend. When it
does, use `createGcsKitDigestLoader`: it reads `kits/current.json`, follows that engine ref
to `kits/<engineRef>.digest.md`, caches the result, and appends it to the configured Agent
system prompt — pinned to the same engine ref the round receives, rather than copied into
this repository.

**4. A live platform round.** With valid managed configuration deployed, create a game with
`builder: "platform"` (the default). Cloud Run should log, correlated by `jobId` / `slug`:

- `managed agent dispatch enabled` (once per process, at registry build)
- `managed round credential minted` — includes `credentialRef` and `mcpUrl`
- `managed round credential revoked` — on submit/end/cancel/cleanup

```bash
node infra/gcp-read.mjs logs \
  'jsonPayload.msg="managed round credential minted" OR jsonPayload.msg="managed round credential revoked"' \
  --since 1h --limit 20
```

With `MANAGED_AGENT_DELIVERY_MODE=preview` (the default), a successful delivery ends at
`ready_for_review`, not auto-publish.

## Configuration

| Variable                            | Meaning                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `MANAGED_AGENT_VENDOR`              | Registered adapter id; required configuration must also be valid                                                     |
| `MANAGED_AGENT_API_KEY`             | Anthropic credential, or a generic fallback for the default vendor's Gemini/OpenAI key                               |
| `GEMINI_API_KEY`                    | Gemini-specific credential; takes priority over the generic fallback                                                 |
| `OPENAI_API_KEY`                    | OpenAI-specific credential; takes priority over the generic fallback                                                 |
| `MANAGED_AGENT_MODEL`               | Anthropic model label                                                                                                |
| `MANAGED_AGENT_GEMINI_MODEL`        | Gemini model label; falls back to the adapter's built-in default                                                     |
| `MANAGED_AGENT_OPENAI_MODEL`        | OpenAI model label — **required for OpenAI; never defaulted**, see "How to exercise it"                              |
| `MANAGED_AGENT_ID`                  | Anthropic Managed Agent resource id                                                                                  |
| `MANAGED_AGENT_ENVIRONMENT_ID`      | Anthropic Managed Environment resource id                                                                            |
| `MANAGED_AGENT_MCP_URL`             | MCP endpoint — **required, every vendor**; triggers the per-round vault + `overrideTools` on Anthropic/Gemini/OpenAI |
| `MANAGED_AGENT_VAULT_IDS`           | Optional static vault ids for probe-only MCP integrations                                                            |
| `MANAGED_AGENT_EFFORT`              | `low` / `medium` / `high`, sent on every vendor's request; Anthropic rejects it — use the next row                   |
| `MANAGED_AGENT_ANTHROPIC_EFFORT`    | Anthropic session effort; the session's model override drops the Agent's own `effort`, so this is what runs          |
| `MANAGED_AGENT_MAX_SECONDS`         | Hard ceiling on one session's wall clock — **required, every vendor**                                                |
| `MANAGED_AGENT_MAX_LIST_COST_CENTS` | Anthropic session budget, in whole cents                                                                             |
| `MANAGED_AGENT_MAX_TOTAL_TOKENS`    | Optional Gemini or OpenAI per-round token ceiling — shared variable, whichever vendor is selected                    |
| `MANAGED_AGENT_DELIVERY_MODE`       | `preview` (default) or `publish`                                                                                     |
| `MANAGED_AGENT_BASE_URL`            | Override the API origin — gateways, tests                                                                            |

Selection replaces the _platform_ backend. Builder routing, the job state machine, the
gate, Studio and self builds are untouched: a managed round is a platform round whose
agent we happen to run.

## Adding a vendor

1. Write `managed-provider-<vendor>.ts` implementing `ManagedAgentProvider`.
2. Normalize states; report usage in the vendor's native unit.
3. Declare an MCP endpoint at dispatch — there is no other delivery shape to choose.
4. Answer `cancelSession` honestly — `enforced: false` if the stop is cooperative.
5. `registerManagedProvider('<vendor>', factory)` at the bottom of the file.
6. Import it once where adapters are registered.

The test suite for the Anthropic adapter is the shape to copy: an injected `fetchImpl`,
no network, and assertions that the credential never reaches a URL.

## Activity through the existing progress status

The status read uses the current round's stored channel signal (including MCP
`start`) to show that a waiting round has started. This survives reloads, quiet
periods and provider outages. A new round cannot inherit the previous one's
signal. A late first dispatch acknowledgement only advances a still-queued job
of the same generation.

Anthropic rounds expose activity independently of `report_progress`. The existing
member-only status read fetches at most twenty recent relevant session events with
a 1.5-second timeout and a shared five-second cache. The current session reference
and round start bound the read's evidence. Providers without session events still use channel signals.

When new local tool evidence exists, `claude-haiku-5-5` can produce a short English
and Polish summary in one request using the managed provider's existing credential.
Thinking is disabled, effort is low, output is capped, and the request times out after
eight seconds. It runs in the background: status returns coarse activity and any
still-fresh prior summary without waiting; a later poll sees the new result. A separate
in-flight guard prevents overlapping summaries. This is best-effort process work, not
a durable job: a terminated instance can lose it. At most twelve recent local tool
calls/results and 8,000 serialized characters are supplied. Credential patterns are redacted; private-file contents,
MCP payloads, model messages and reasoning are excluded. Tool results need a matching
call. The model treats snippets as untrusted data and must cite supplied event IDs.
Structured JSON output constrains the response shape; local validation still checks
lengths and evidence IDs. Empty evidence IDs mean no useful summary. Its wording is
an interpretation, not an independent verification of success.

The per-session/round cache shares in-flight work across viewers. A new summary attempt
requires new evidence and thirty seconds since the previous attempt; failures consume
that batch too, so ordinary polls cannot repeatedly charge for the same failed input.
This cache is process-local and bounded: another instance or a cold start may repeat
an attempt. Logs record model, outcome, token counts and duration, never evidence or
summary text. Outcomes distinguish HTTP errors, refusal, timeout, malformed JSON,
invalid schema, unsupported evidence and insufficient evidence. The monitoring setup
defines `managed_activity_summary_calls` alongside other model-call counters; token
counts in the same logs support usage totals. Applying monitoring configuration is a
separate deployment step. These operational calls are not added to the creator's
credit ledger.

The existing `lastAgentPresence` carries optional localized `text` and its evidence
`textAt`. Studio labels generated summaries. Welcome shows one update: a creator-facing report for at least 30 seconds, then newer observed activity if available. Summaries use plain language (at most 12 words per language). Its timestamp is never
advanced by generating or rereading it, and it expires after ninety seconds even if
newer tool activity continues. Newer authored progress takes precedence over an older
summary. Missing, malformed or failed summaries leave the coarse activity available.
Idle/stopped sessions suppress both generation and the running indicator without sealing
the round. There is no new browser connection, background subscriber or Firestore write.

### Events query verification

The official Python SDK's [event list parameters](https://github.com/anthropics/anthropic-sdk-python/blob/3fa305d99c4a1b8017bce15b1f1378a5871ca057/src/anthropic/types/beta/sessions/event_list_params.py)
explicitly support `order: "asc" | "desc"`, sorted by `processed_at`, with `asc`
as the default. The activity read sends `order=desc`, `limit=20` and `types[]`.
In the [live check on 2026-11-17](https://github.com/gamedevpl/www.gamedev.pl/pull/2125#discussion_r4604238357),
the filtered query returned HTTP 200 in 383 ms. All 20 event IDs matched the newest
20 of 145 matching events independently read in ascending order, in reverse order.
A separate live Haiku request using eight events produced valid English and Polish
summaries with matching evidence IDs in 2,872 ms. These timings are single observations.

## Attached Studio play recordings

Creators can explicitly attach a frozen journal from Studio gameplay to a managed
request. The builder reads selected ranges through `read_play_journal`; it receives
no access to the live browser. See [Studio play journals](studio-play-journals.md)
for recording limits, task binding and the required retention setup.
