/** Same-origin static API endpoints, served at the root of the instance's data origin next to the editor. */
export const SEARCH_ENDPOINT = '/v1/search.json';

const FETCH_TIMEOUT_MS = 10_000;

/** `fetch` + JSON with a hard timeout, so an unreachable dataset degrades to "offline" quickly. */
export async function fetchJson<T>(url: string, timeoutMs: number = FETCH_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Public API item as returned by `/v1/<collection>/<id>.json`: the fact plus a `_meta` block. */
export interface PublicFactResponse {
  _meta?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Splits a public API item into the fact (for the editor) and its repository path (without the `data/` prefix). */
export function unpackPublicFact(response: PublicFactResponse): { fact: Record<string, unknown>; repoPath?: string } {
  const { _meta, ...fact } = response;
  const sourcePath = _meta?.source_path;
  return {
    fact,
    repoPath: typeof sourcePath === 'string' ? sourcePath.replace(/^data\/+/, '') : undefined,
  };
}
