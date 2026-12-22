import type { Page, Route } from 'playwright-core';

export const FIXTURE_TOKEN = 'e2e-studio-shell-token';
export const FIXTURE_SLUG = 'e2e-studio-shell';
const FOCUS_SHELF_SIZE = 51;

export async function fulfillJson(route: Route, body: unknown) {
  await route.fulfill({ json: body });
}

export function fixtureGames() {
  return Array.from({ length: FOCUS_SHELF_SIZE }, (_, i) => ({
    token: i === 0 ? FIXTURE_TOKEN : `${FIXTURE_TOKEN}-${i}`,
    title: i === 0 ? 'E2E Studio Shell Fixture' : `E2E Studio Shell Fixture ${i + 1}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastKnownStatus: 'published' as const,
    slug: i === 0 ? FIXTURE_SLUG : `${FIXTURE_SLUG}-${i}`,
    publishedAt: '2026-01-02T00:00:00.000Z',
    editable: i === 0,
    codeSurface: i === 0,
  }));
}

export async function stubEditorData(page: Page) {
  await page.route(`**/api/me/games/${FIXTURE_SLUG}/editor**`, async (route) => {
    if (route.request().method() === 'GET') {
      await fulfillJson(route, {
        version: '1',
        definition: {
          version: 1,
          params: {
            speed: { type: 'int', min: 1, max: 20, default: 8, label: { en: 'Speed', pl: 'Prędkość' } },
            gravity: { type: 'int', min: 1, max: 10, default: 5, label: { en: 'Gravity', pl: 'Grawitacja' } },
          },
          content: {},
        },
        content: { params: { speed: 8, gravity: 5 } },
        draft: null,
      });
      return;
    }
    await fulfillJson(route, { revision: 2, updatedAt: '2026-01-02T00:01:00.000Z' });
  });
}

// Code surface sources route, stubbed read-only (#862).
export async function stubCodeSurfaceData(page: Page) {
  await page.route(`**/api/me/studio/games/${FIXTURE_SLUG}/sources**`, async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"method not allowed"}' });
      return;
    }
    const path = new URL(request.url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/sources/kit-declaration')) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
      return;
    }
    if (path.endsWith('/sources')) {
      await fulfillJson(route, {
        slug: FIXTURE_SLUG,
        version: '1',
        files: [{ path: 'game.ts', content: "import { startGame } from './game/runtime.ts';\n\nstartGame();\n" }],
        deleted: [],
        readOnly: true,
        reason: 'agent_round',
        staged: { totalBytes: 0, maxBytes: 200_000, maxFiles: 50, updatedAt: null },
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
  });
}

export async function stubStudioThreadData(page: Page) {
  await page.route('**/api/me/studio**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/api/me/studio/health')) {
      await fulfillJson(route, { days: [], truncated: false, games: [] });
      return;
    }
    if (path.endsWith('/api/me/studio/scorecards')) {
      await fulfillJson(route, { scorecards: [] });
      return;
    }
    if (path.endsWith('/api/me/studio')) {
      await fulfillJson(route, { games: fixtureGames(), totalGames: 60, truncated: true });
      return;
    }
    await route.continue();
  });

  await page.route(`**/api/submissions/${FIXTURE_TOKEN}**`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"method not allowed"}' });
      return;
    }
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith(`/api/submissions/${FIXTURE_TOKEN}`)) {
      await fulfillJson(route, { status: 'needs_changes', slug: FIXTURE_SLUG });
      return;
    }
    const suffix = path.match(new RegExp(`/api/submissions/${FIXTURE_TOKEN}-(\\d+)$`))?.[1];
    if (suffix) {
      await fulfillJson(route, { status: 'published', slug: `${FIXTURE_SLUG}-${suffix}` });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
  });

  await page.route(`**/api/games/${FIXTURE_SLUG}**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    const slug = path.split('/').pop() ?? FIXTURE_SLUG;
    await fulfillJson(route, { slug, title: 'E2E Studio Shell Fixture', html: '<p>fixture</p>' });
  });

  await page.route('**/sw.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
}
