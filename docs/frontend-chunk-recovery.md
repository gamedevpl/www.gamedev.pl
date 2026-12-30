# Recovering missing frontend chunks

An open page can outlive the deployment that supplied its hashed JavaScript URLs.
Later imports of App or the active locale then return 404. A failed locale also
leaves i18next without its resource bundle, so the boot error must have inline
English and Polish defaults.

The [Hosting publisher](../infra/firebase/README.md#keeping-old-imports-available)
retains retired assets at their original URLs for seven days after replacement.
That prevents missing imports during the supported window. Recovery remains necessary
for older tabs, transient network failures, and assets lost before retention was enabled.

`main.tsx` registers `watchChunkRecovery` before awaiting locale initialization or
rendering React. Vite dispatches `vite:preloadError` for rejected dynamic imports;
the listener recognizes browser module-fetch and stylesheet-preload failures.

A visitor should see the page load late, not an error:

- App and the first locale load retry in place (`retryImport`) before anything fails.
- If the page still has nothing to show, `recoverPage` reloads it up to three times,
  spaced 0, 1.5 and 4 seconds, and `PageLoadError` keeps the loading screen meanwhile.
  A missing locale counts: raw translation keys never render.
- A failed optional chunk, or a render error, gets one reload.
- Attempts are counted per entry bundle and tab, and expire after a minute.
- Offline, the page shows the error and reloads itself on the `online` event.
- Without writable session storage there is no automatic reload, only the button.

`index.html` guards the entry script the same way: a failed script reloads up to
three times. A slow one is left alone, because a reload would discard the download;
only 20 seconds of silence triggers one reload, then the manual button.

Recovery probes `/` over the network, with a five-second timeout. A non-navigation
fetch to `/` bypasses the worker's shell cache; `/index.html` would be intercepted
even with `cache: 'reload'`. If the document names a different entry bundle,
it removes only `/index.html` from
the app's shell caches before reloading. Otherwise a service worker could answer
the reload with the same stale document and repeat the missing import. A transient
failure on the current build retains the cached document and retries once by
reloading. A failed document probe
uses up one attempt.

Cached assets and unrelated caches remain available. The reload retains the
route, search parameters and fragment. Clearing a stale document temporarily
requires an online navigation until the updated worker installs its fresh shell.

This affects the first-minute arrival funnel. Existing visit and play events
still measure arrivals and successful play; automatic chunk recovery has no
dedicated event, so its frequency cannot currently be queried directly.

## Why the cached page carries App and both locales

The service worker answers a navigation from its cached page, whatever its age. That page
once cached its entry bundle but not App or the locale, so a visitor returning after the
seven-day window asked for files the server had dropped. Builds between 2026-09-13 and
2026-10-24 then showed `app.surfaceLoadFailed` and `app.reload` until a manual refresh.

`bootChunks.ts` now puts App and both locales in the shell precache, so a cached page always
holds what it needs to render. The build fails if one of the three is missing. Lazy routes
such as Studio stay out and rely on the recovery above. Visitors still holding a page from
before this change may see its old behaviour once; their next load is current.
