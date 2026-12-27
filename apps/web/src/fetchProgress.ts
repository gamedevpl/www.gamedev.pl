import { DECODED_LENGTH_HEADER } from '@gamedevpl/contract';

export type FetchProgress = { loaded: number; total: number | null };

export function responseByteTotal(headers: Headers): number | null {
  const encoding = headers.get('content-encoding');
  const compressed = Boolean(encoding) && encoding!.toLowerCase() !== 'identity';
  const raw = headers.get(DECODED_LENGTH_HEADER) ?? (compressed ? null : headers.get('content-length'));
  if (!raw) return null;
  const total = Number(raw);
  if (!Number.isFinite(total) || total <= 0) return null;
  return total;
}

export function formatLoadBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

// Calls onLine for each finished line and returns the unfinished rest.
export async function readResponseBody(
  response: Response,
  onProgress?: (progress: FetchProgress) => void,
  onLine?: (line: string, end: number) => void,
): Promise<string> {
  let total = responseByteTotal(response.headers);
  if (!response.body) {
    const text = await response.text();
    const loaded = new TextEncoder().encode(text).byteLength;
    if (onLine) text.split('\n').forEach((line) => line && onLine(line, loaded));
    onProgress?.({ loaded, total: total ?? loaded });
    return onLine ? '' : text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let chunks: string[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // A newline byte is never part of a longer UTF-8 character.
    for (let from = 0, at; onLine && (at = value.indexOf(10, from)) >= 0; from = at + 1) {
      chunks.push(decoder.decode(value.subarray(from, at), { stream: true }));
      onLine(chunks.join(''), loaded + at + 1);
      chunks = [];
    }
    const rest = onLine ? value.lastIndexOf(10) + 1 : 0;
    chunks.push(decoder.decode(value.subarray(rest), { stream: true }));
    loaded += value.byteLength;
    if (total != null && loaded > total) total = null;
    onProgress?.({ loaded, total });
  }
  chunks.push(decoder.decode());
  onProgress?.({ loaded, total });
  return chunks.join('');
}
