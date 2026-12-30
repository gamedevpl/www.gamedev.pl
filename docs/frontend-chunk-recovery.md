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
It reloads at most once per entry bundle and tab session. Offline failures,
module evaluation errors, and browsers without writable session storage retain
the manual recovery path.

Recovery probes `/` over the network, with a five-second timeout. A non-navigation
fetch to `/` bypasses the worker's shell cache; `/index.html` would be intercepted
even with `cache: 'reload'`. If the document names a different entry bundle,
it removes only `/index.html` from
the app's shell caches before reloading. Otherwise a service worker could answer
the reload with the same stale document and repeat the missing import. A transient
failure on the current build retains the cached document and retries once by
reloading. A failed document probe leaves manual recovery available.

Recovery belongs to the page that reported the failure. Navigating away cancels
the probe and frees the tab's reload attempt for the next page. If the response
has already arrived, recovery checks the page again before deleting cached HTML
and before reloading. This keeps a late response from erasing a form draft on
another page, even if the visitor returns to the original URL.

Cached assets and unrelated caches remain available. The reload retains the
route, search parameters and fragment. Clearing a stale document temporarily
requires an online navigation until the updated worker installs its fresh shell.

This affects the first-minute arrival funnel. Existing visit and play events
still measure arrivals and successful play; automatic chunk recovery has no
dedicated event, so its frequency cannot currently be queried directly.

## Slow is not broken

`index.html` reloads once when the entry script fails, or when nothing has rendered after
20 seconds, and then offers a button. It used to reload after 4 seconds, which on a slow
connection discarded the download it was waiting for. `PageLoadError` appears after 1.5
seconds, because the automatic reload above usually replaces the page before that. It has
inline English and Polish text, and a page whose locale failed shows it instead of raw keys.

## Why the cached page carries App and both locales

The service worker answers a navigation from its cached page, whatever its age. That page
once cached its entry bundle but not App or the locale, so a visitor returning after the
seven-day window asked for files the server had dropped. Builds between 2026-09-13 and
2026-10-24 then showed `app.surfaceLoadFailed` and `app.reload` until a manual refresh.

`bootChunks.ts` now adds App, its stylesheets, every locale and the game frame adapter to
the shell precache, and the build fails if one is missing. Lazy routes such as Studio stay
out and rely on the recovery above. The worker registers only once App has loaded, so the
precache does not compete with the first render. Visitors still holding a page from before
this change may see its old behaviour once; their next load is current.
