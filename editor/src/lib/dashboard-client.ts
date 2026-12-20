import type { TargetPathOptions } from '../../../src/paths.js';
import { buildResultMessage, type DashboardConnection, type EditorResultMessage } from './handshake.js';

/** Body of `POST /v1/facts/upsert` as the maintainer Worker expects it. */
export interface UpsertPayload {
  fact: unknown;
  path_hint?: TargetPathOptions;
  reason?: string;
  mode: 'pr' | 'direct';
}

export interface SubmitInput {
  connection: DashboardConnection;
  fact: unknown;
  pathHint: TargetPathOptions;
  reason?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Accepts a Worker URL with or without a path/trailing slash and validates the scheme. */
export function normalizeWorkerUrl(workerUrl: string): string {
  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('Worker URL 格式不正确');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Worker URL 必须以 https:// 或 http:// 开头');
  }
  return trimmed;
}

function describeStatus(status: number, error: string): string {
  switch (status) {
    case 400:
      return `请求未通过校验：${error}`;
    case 401:
      return 'JWT 无效或已过期，请回到 Dashboard 重新打开编辑器（401）';
    case 403:
      return `没有权限：${error}（403）`;
    case 404:
      return `Worker 地址不正确，未找到 /v1/facts/upsert（404）`;
    case 502:
    case 503:
      return '鉴权或 GitHub 上游服务暂不可用，请稍后重试';
    default:
      return `提交失败：${error}（HTTP ${status}）`;
  }
}

/**
 * Submits a fact through the maintainer Worker. Never throws: every outcome —
 * network/CORS failure, validation error, success — comes back as a result
 * message that is also safe to forward to the dashboard over postMessage.
 */
export async function submitUpsert(input: SubmitInput): Promise<EditorResultMessage> {
  let endpoint: string;
  try {
    endpoint = normalizeWorkerUrl(input.connection.workerUrl);
  } catch (err) {
    return buildResultMessage({ type: 'ccfacts:editor:result', protocol: 1, ok: false, error: (err as Error).message });
  }

  const payload: UpsertPayload = {
    fact: input.fact,
    path_hint: input.pathHint,
    reason: input.reason?.trim() || undefined,
    mode: input.connection.mode,
  };

  let response: Response;
  try {
    response = await fetch(`${endpoint}/v1/facts/upsert`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.connection.token.trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return buildResultMessage({
      type: 'ccfacts:editor:result',
      protocol: 1,
      ok: false,
      status: 0,
      error: `无法连接 Worker（请检查 Worker URL、网络，以及 Worker 的 CORS 白名单是否包含本编辑器的域名）：${(err as Error).message}`,
    });
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON error body: fall through to the status-based message
  }

  if (response.status === 202 && isRecord(body) && typeof body.request_id === 'string') {
    return buildResultMessage({
      type: 'ccfacts:editor:result',
      protocol: 1,
      ok: true,
      request_id: body.request_id,
      delivery_mode: body.delivery_mode === 'direct' ? 'direct' : 'pr',
    });
  }

  const error = isRecord(body) && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`;
  return buildResultMessage({
    type: 'ccfacts:editor:result',
    protocol: 1,
    ok: false,
    status: response.status,
    error: describeStatus(response.status, error),
    issues: isRecord(body) && Array.isArray(body.issues) ? body.issues : undefined,
  });
}

/** Renders a Worker validation issue (`path` + `message`) as one readable line. */
export function describeIssue(issue: unknown): string {
  if (!isRecord(issue)) return String(issue);
  const path = Array.isArray(issue.path) ? issue.path.map(String).join('.') : typeof issue.path === 'string' ? issue.path : '';
  const message = typeof issue.message === 'string' ? issue.message : JSON.stringify(issue);
  return path ? `${path}: ${message}` : message;
}
