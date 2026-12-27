import { LATE_DOCUMENT_LENGTH_HEADER, LATE_IMAGES_TYPE } from '@gamedevpl/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPublishedGame } from './fetchPublishedGame.js';

const line = (value: object) => `${JSON.stringify(value)}\n`;
const game = (artifactVersion = 'a') => line({ slug: 'hop', title: 'Skok ż', html: '<p></p>', artifactVersion });
const sky = line({ name: 'sky', src: 'data:image/png;base64,AA' });
const land = line({ name: 'land', src: 'data:image/png;base64,BB' });

// Three-byte chunks split lines and characters; `cut` drops the connection.
function answer(body: string, cut = false): Response {
  const bytes = new TextEncoder().encode(body);
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at < bytes.length) controller.enqueue(bytes.slice(at, (at += 3)));
      else if (cut) controller.error(new Error('cut'));
      else controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': LATE_IMAGES_TYPE,
      'content-length': String(bytes.length),
      [LATE_DOCUMENT_LENGTH_HEADER]: String(new TextEncoder().encode(body.split('\n')[0]).length + 1),
    },
  });
}

describe('fetching a game with late images', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function load(...responses: Response[]) {
    responses.forEach((response) => fetchMock.mockResolvedValueOnce(response));
    const onLateFailure = vi.fn();
    const totals = new Set<number | null>();
    const result = await fetchPublishedGame('hop', { onLateFailure, onProgress: ({ total }) => totals.add(total) });
    const got: string[] = [];
    let progress = { loaded: 0, total: null as number | null };
    result.late!.subscribe({ image: ({ name }) => got.push(name), progress: (next) => (progress = next) });
    await vi.advanceTimersByTimeAsync(20_000);
    return { result, got, progress, onLateFailure, totals };
  }

  it('resolves with the document, then delivers every image', async () => {
    const { result, got, progress, totals } = await load(answer(game() + sky + land));
    expect(fetchMock.mock.calls[0]![1]!.headers).toEqual({ accept: `${LATE_IMAGES_TYPE}, application/json` });
    expect(result.title).toBe('Skok ż');
    expect(got).toEqual(['sky', 'land']);
    expect(totals).toEqual(new Set([new TextEncoder().encode(game()).length]));
    expect(progress).toEqual({ loaded: (sky + land).length, total: (sky + land).length });
  });

  it('picks up after a cut connection without repeating an image', async () => {
    const { got, onLateFailure } = await load(answer(game() + sky, true), answer(game() + sky + land));
    expect(got).toEqual(['sky', 'land']);
    expect(onLateFailure).not.toHaveBeenCalled();
  });

  it('reports failure when a new version replaced the game', async () => {
    const next = () => answer(game('b') + sky + land);
    const { onLateFailure } = await load(answer(game() + sky, true), next(), next(), next());
    expect(onLateFailure).toHaveBeenCalledTimes(1);
  });

  it('still takes a plain answer from a game with none', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(game(), { headers: { 'content-type': 'application/json; charset=utf-8' } }),
    );
    expect((await fetchPublishedGame('hop', { onLateFailure: vi.fn() })).late).toBeUndefined();
  });
});
