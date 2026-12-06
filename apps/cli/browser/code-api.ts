import type { CodeAsset } from '@gamedevpl/contract';
export class CodeRequestError extends Error {
  constructor(
    readonly status: number,
    readonly data: { error?: string; status?: string; file?: CodeFile },
  ) {
    super(data.error ?? `Code request failed (${status})`);
  }
}
export type CodeFile = { path: string; content: string; version: string; revision: string; readOnly: boolean };
export type CompletionStatus = { providers: { id: string; available: boolean }[]; selected: string | null };
export type CodeProject = { projectId: string; files: CodeFile[]; assets: CodeAsset[]; completion: CompletionStatus };
export type CodeIndex = Omit<CodeProject, 'files'> & { files: Pick<CodeFile, 'path' | 'revision' | 'readOnly'>[] };
async function request(path: string, data?: unknown, signal?: AbortSignal): Promise<Response> {
  const token = sessionStorage.getItem('session-token') ?? '';
  const response = await fetch(path, {
    method: data === undefined ? 'GET' : 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    signal: signal ?? AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new CodeRequestError(response.status, await response.json());
  return response;
}
export async function codeApi<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  return (await request(path, data, signal)).json() as Promise<T>;
}
export async function fetchCodeAsset(projectId: string, path: string, revision: string, signal: AbortSignal) {
  return (await request('/code/asset', { projectId, path, revision }, signal)).blob();
}
