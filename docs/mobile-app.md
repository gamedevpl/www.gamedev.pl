# Studio mobile app: server contract

The Gamedev.pl Studio app (iOS and Android, bundle and package `pl.gamedev.studio`) is a
native client of the same API the web Studio uses. This page is what the server offers it.
The app's own code lives in a separate repository.

## Sign-in: OAuth 2.1 with PKCE

- Client id `gamedev-studio-app`, a built-in public client
  (`apps/api/src/platform/oauth-first-party.ts`), so there is no dynamic registration and a
  reinstall reuses the same client.
- Redirect URI `https://www.gamedev.pl/oauth/app-callback` only (the canonical origin plus
  `/oauth/app-callback`). The app claims that path through iOS universal links and Android
  App Links, which the OS verifies against `/.well-known/apple-app-site-association` and
  `/.well-known/assetlinks.json` (`apps/web/scripts/generate-app-links.mjs`, built from the
  `IOS_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE_NAME` and
  `ANDROID_SHA256_CERT_FINGERPRINTS` repository variables). Unlike a custom URL scheme, no
  other installed app can claim it, so a malicious app cannot start its own PKCE flow as this
  client and catch the code. If the OS does not open the app, the path serves a plain page
  that leaves the code out.
- The app opens `/oauth/authorize?response_type=code&client_id=gamedev-studio-app&scope=creator&…`
  in the system browser sheet (ASWebAuthenticationSession on iOS, Custom Tabs on Android). A
  visitor without a session is sent to `/studio` to sign in with Google or Apple first; the
  closed-beta check happens there, so someone on the waitlist sees the waitlist screen in the
  sheet and never reaches consent. Consent needs an account, and accounts exist only for
  people the beta admitted.
- The code is exchanged at `/oauth/token` (`authorization_code`, then `refresh_token`
  rotation). Access tokens last 1 hour, refresh tokens 90 days.
- Scope `creator` is granted to this client whether or not `CLI_SURFACE` is on: without it
  the app could not call a single Studio route. Every other client still needs the CLI
  surface for `creator` (`creatorScopeAllowed` in `oauth-scopes.ts`).
- The grant shows as "Gamedev.pl Studio app" in the connected-clients list and can be
  revoked there like any other.

API calls send `Authorization: Bearer <access token>`; every route that takes a creator
token works the same as with a session.

## Account deletion

`DELETE /api/me/account` with `{ "confirmation": "DELETE" }` accepts the app's own token as
well as a browser session (App Store guideline 5.1.1(v): an app that creates accounts must
let people delete them in the app). PATs, the CLI and third-party OAuth clients still get 404. The 14-day grace period and the sweep are unchanged; the token stops working at once
because a user with a scheduled deletion no longer authenticates.

## Push notifications

- `POST /api/push/expo/register` and `POST /api/push/expo/unregister`, body
  `{ "token": "ExponentPushToken[…]" }`, from `expo-notifications`. Session or app token.
  Register is idempotent; call it on every launch.
- A token is stored as a push subscription with endpoint `expo:<token>`, so the existing
  fan-out (`maybePush`, share notices), pruning of dead targets and account erasure cover
  app installs too. The message carries `data: { url, tag }`; the app opens `url` on tap.
- Sending goes through the Expo Push API (`apps/api/src/notifications/expo-push.ts`). It is
  off unless `EXPO_PUSH_ENABLED=true`. `EXPO_ACCESS_TOKEN` is needed only once enhanced push
  security is turned on in the Expo project. `DeviceNotRegistered` prunes the token; push
  receipts are not polled yet, so a token that fails only at the APNs/FCM step stays until
  Expo reports it unregistered.
- Both deploy paths thread `EXPO_PUSH_ENABLED` from the repository variable of the same
  name (unset means off) and map `EXPO_ACCESS_TOKEN` from the `expo-access-token` Secret
  Manager secret when that secret exists (`infra/env-manifest.json`).

### Studio events

Every event lands in the in-app bell and pushes to web and app subscriptions; `data.url` is
`https://www.gamedev.pl/status/<token>` for all of them. Ids are deterministic, so the notify
sweep and the status poll can both see the same moment without a second push.

| Event         | Type                 | Id                                                   | Fires                                                                      |
| ------------- | -------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Draft ready   | `round.draft_ready`  | `sub-<job>-draft-<round>`                            | Preview gate green in this round, once per round                           |
| Agent asks    | `round.agent_asking` | `sub-<job>-ask-<eventId>` / `sub-<job>-ask-r<round>` | Each `asking` build event; or once per round on the `awaiting_input` stall |
| Agent replied | `round.agent_reply`  | `sub-<job>-reply-<createdAt>-<hash>`                 | First Studio chat reply of a burst                                         |
| Failed        | `submission.failed`  | `sub-<job>-failed-<round>`                           | Round state `failed`, in place of "needs changes"                          |

`<round>` is the round start time (base 36 ms). A reply burst is a run of Studio replies
with no creator message between them and gaps under 5 minutes, so a chatty exchange pushes
once. Rows with origin `agent` are the creator's own words relayed to the builder and never
push. Round events older than 2 hours are skipped, so a deploy does not replay history. The three
`round.*` events are not emailed. They belong to the `builds` channel group (`selfBuilds`
for self-built rounds), and `submission.failed` to `results`.

## Games

Drafts and published games come from the same JSON endpoints as the web
(`/api/submissions/:token/preview`, `/api/games/:slug`) or `/embed/<slug>`. The safety
invariant holds in the app too: game HTML runs only in a sandbox without same-origin access.
