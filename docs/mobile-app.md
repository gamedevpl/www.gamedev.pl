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

## Reporting AI-made content

Both routes take a session or the app's token, share the vocabulary in
`packages/contract/src/moderation-vocab.ts` (`sexual`, `hate`, `violence`, `targets_person`,
`infringing`, `other`), allow 8 reports an hour each and land in the operators' flag queue.

- A published game: `POST /api/games/:slug/report` with `{ "reason", "note" }`; the note is
  required, up to 500 characters.
- The creator's own draft, or something the AI wrote in its chat:
  `POST /api/submissions/:token/report` with `{ "reason", "note"?, "reply"? }`. `reply` is the
  reported message's text, up to 1000 characters, because Studio messages have no id. One of
  `note` and `reply` is required. People who cannot read the game get 404.

One person has one open report per game: a second one replaces the first.

## Push notifications

The app gets iOS push straight from Apple (APNs) and Android push straight from FCM, through
the same notification fan-out as Web Push: no Expo push service in between.

- `POST /api/push/apns/register`, body `{ "token": "<hex device token>", "environment":
"sandbox" | "production" }`, and `POST /api/push/apns/unregister`, body `{ "token" }`.
  Session or app token. Register is idempotent; call it on every launch. `environment` is
  `sandbox` for development builds and `production` for TestFlight and the App Store.
- A device is stored as a push subscription with endpoint `apns:<environment>:<token>`, so
  `maybePush`, channel preferences, pruning of dead targets and account erasure cover it.
  An account keeps at most 10 devices; registering an eleventh drops the oldest.
- Sending (`apps/api/src/notifications/apns-push.ts`) is HTTP/2 to `api.push.apple.com` or
  `api.sandbox.push.apple.com` with an ES256 provider token from the `.p8` key, cached for
  40 minutes. Topic `pl.gamedev.studio`, push type `alert`, 10 s timeout. The payload is
  `aps.alert { title, body }`, `sound: default`, plus top-level `url` and `tag`; the app
  opens `url` on tap. 410, `BadDeviceToken`, `Unregistered` and `DeviceTokenNotForTopic`
  prune the device. A failed push never fails the event that caused it.
- Config: `APNS_ENABLED` (off unless `true`), `APNS_KEY_ID`, `APNS_TEAM_ID` as plain env vars
  and the `.p8` contents as `APNS_PRIVATE_KEY` from the `apns-private-key` Secret Manager
  secret, mapped by both deploy paths only when the secret exists. Missing pieces disable
  the channel with a log line; startup and deploys are unaffected.
- Android: `POST /api/push/fcm/register` and `POST /api/push/fcm/unregister`, body
  `{ "token": "<FCM registration token>" }` (the native token from
  `getDevicePushTokenAsync`). Same auth, idempotence and 10-device cap; stored as
  `fcm:<token>`.
- Sending (`apps/api/src/notifications/fcm-push.ts`) is `POST
https://fcm.googleapis.com/v1/projects/<project>/messages:send` with an access token for
  the `firebase.messaging` scope from the service's runtime identity (Application Default
  Credentials); no key file and no secret. The project is `GOOGLE_CLOUD_PROJECT` when set,
  else the one the credentials report. The message is `notification { title, body }`,
  `data { url, tag }` (the same fields as APNs), and `android { priority: HIGH,
notification { channel_id: "default", tag, sound: default } }`; the app must create the
  `default` notification channel. 404, `UNREGISTERED`, `SENDER_ID_MISMATCH` and an
  `INVALID_ARGUMENT` that names the token prune the device; rejections are logged with
  status and error code only. 10 s timeout.
- Config: `FCM_ENABLED` (off unless `true`), threaded by both deploy paths. The runtime
  identity needs permission to send Firebase Cloud Messaging messages in the project.
- `RoutingPusher` (`push-routing.ts`) picks the transport by endpoint scheme: `apns:`,
  `fcm:`, else Web Push.

### Studio events

Every event lands in the in-app bell and pushes to browser (Web Push), iOS (APNs) and Android (FCM) subscriptions; `data.url` is
`https://www.gamedev.pl/status/<token>` for all of them. Ids are deterministic, so the notify
sweep and the status poll can both see the same moment without a second push.

| Event         | Type                 | Id                                                   | Fires                                                                      |
| ------------- | -------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Draft ready   | `round.draft_ready`  | `sub-<job>-draft-<round>`                            | Preview gate green in this round, once per round                           |
| Agent asks    | `round.agent_asking` | `sub-<job>-ask-<eventId>` / `sub-<job>-ask-r<round>` | Each `asking` build event; or once per round on the `awaiting_input` stall |
| Agent replied | `round.agent_reply`  | `sub-<job>-reply-<createdAt>-<hash>`                 | A Studio message posted in the background (sketch proposal, sketch offer)  |
| Failed        | `submission.failed`  | `sub-<job>-failed-<failedAt>`                        | Round state `failed`, in place of "needs changes"                          |

`<round>` is the round start time (base 36 ms). Draft ready, agent asks and failed are
detected by the notify sweep (no open status page needed) and by the status poll; the
`asking` build event also notifies straight from the agent channel. Agent replied fires
only where the message is written in the background (`dream-job.ts` via `onStudioReply`):
a Studio chat answer written inside the creator's own request never pushes, since the
creator is looking at it. Rows with origin `agent` are the creator's own words relayed to
the builder and never push. Round events older than 2 hours are skipped, so a deploy does
not replay history. The three `round.*` events are not emailed. They belong to the
`builds` channel group (`selfBuilds` for self-built rounds), and `submission.failed` to
`results`.

## Games

Drafts and published games come from the same JSON endpoints as the web
(`/api/submissions/:token/preview`, `/api/games/:slug`) or `/embed/<slug>`. The safety
invariant holds in the app too: game HTML runs only in a sandbox without same-origin access.

## Step-up confirmation in the app

Sensitive changes answer `403 step_up_required` (see
[`security-model.md`](./security-model.md), section 6). The app can confirm in two ways:

- Natively, with its own OAuth token: `POST /api/me/step-up/challenge`, then a fresh
  Apple or Google sign-in with `providerNonce` as the nonce, or an email code
  (`POST /api/me/step-up/email-code`). Then `POST /api/me/step-up/verify`. Code fields
  should set `textContentType="oneTimeCode"` (iOS) and `autoComplete="one-time-code"`.
- In an `ASWebAuthenticationSession` opened at
  `/step-up?action=<action>&resource=<resource>&redirect=https://www.gamedev.pl/oauth/app-callback`.
  The page accepts only that redirect. It returns
  `#step_up=<grant>&action=…&resource=…` in the fragment, which keeps the grant out of
  server logs.

  Add `&account=<stepUpHint>` so the page confirms only for the app's account.
  `stepUpHint` comes from `GET /api/auth/me`: an opaque 22-character base64url tag,
  stable per account and never the email or uid. The page sends it to
  `POST /api/me/step-up/challenge` as `accountHint`. If the browser is signed in to
  another account, that answers `409 account_mismatch`, issues no challenge, and the
  page asks the person to sign out and sign in with the app's account. Without
  `account`, nothing changes.

Either way, the app repeats the original request with the grant in `X-Step-Up`.
Native passkeys come later.
