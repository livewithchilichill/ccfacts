/**
 * `window.postMessage` handshake between the dashboard host and the embedded
 * editor. The editor never trusts an inbound message unless its origin is the
 * dashboard the instance names in its configuration (or a local dev server),
 * and replies only to the exact origin it heard from — never with `'*'`.
 */

export const EDITOR_PROTOCOL_VERSION = 1 as const;

export const EDITOR_READY_MESSAGE_TYPE = 'ccfacts:editor:ready';
export const EDITOR_INIT_MESSAGE_TYPE = 'ccfacts:editor:init';
export const EDITOR_RESULT_MESSAGE_TYPE = 'ccfacts:editor:result';

export type DeliveryMode = 'pr' | 'direct';

/** Connection details the dashboard hands to the editor. The token lives in memory only. */
export interface DashboardConnection {
  workerUrl: string;
  token: string;
  mode: DeliveryMode;
  reason?: string;
}

export interface EditorInitMessage extends DashboardConnection {
  type: typeof EDITOR_INIT_MESSAGE_TYPE;
  protocol: typeof EDITOR_PROTOCOL_VERSION;
  /** Optional fact to open in the editor. */
  fact?: unknown;
  /** Optional `path_hint` for that fact (group / region / city). */
  path_hint?: unknown;
}

export type EditorResultMessage =
  | {
      type: typeof EDITOR_RESULT_MESSAGE_TYPE;
      protocol: typeof EDITOR_PROTOCOL_VERSION;
      ok: true;
      request_id: string;
      delivery_mode: DeliveryMode;
    }
  | {
      type: typeof EDITOR_RESULT_MESSAGE_TYPE;
      protocol: typeof EDITOR_PROTOCOL_VERSION;
      ok: false;
      status?: number;
      error: string;
      issues?: unknown[];
    };

export interface EditorReadyMessage {
  type: typeof EDITOR_READY_MESSAGE_TYPE;
  protocol: typeof EDITOR_PROTOCOL_VERSION;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** A local development server, for developing against a dashboard before it is deployed. */
const LOCAL_DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Whether an origin may drive the editor through postMessage: the dashboard of
 * the instance this editor was built for, or a local development server. An
 * instance without a `dashboardOrigin` trusts no dashboard at all.
 */
export function isTrustedHandshakeOrigin(origin: string, dashboardOrigin: string | undefined): boolean {
  return (dashboardOrigin !== undefined && origin === dashboardOrigin) || LOCAL_DEV_ORIGIN.test(origin);
}

/** Validates an inbound `ccfacts:editor:init`; returns null for anything malformed. */
export function parseEditorInitMessage(data: unknown): EditorInitMessage | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;
  if (message.type !== EDITOR_INIT_MESSAGE_TYPE) return null;
  if (message.protocol !== EDITOR_PROTOCOL_VERSION) return null;
  if (typeof message.workerUrl !== 'string' || !isHttpUrl(message.workerUrl)) return null;
  if (typeof message.token !== 'string' || message.token.trim() === '') return null;
  if (message.mode !== 'pr' && message.mode !== 'direct') return null;
  if (message.reason !== undefined && typeof message.reason !== 'string') return null;
  return {
    type: EDITOR_INIT_MESSAGE_TYPE,
    protocol: EDITOR_PROTOCOL_VERSION,
    workerUrl: message.workerUrl,
    token: message.token,
    mode: message.mode,
    reason: message.reason,
    fact: message.fact,
    path_hint: message.path_hint,
  };
}

/** Validates an outbound `ccfacts:editor:result`; for the dashboard side of the handshake. */
export function parseEditorResultMessage(data: unknown): EditorResultMessage | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;
  if (message.type !== EDITOR_RESULT_MESSAGE_TYPE) return null;
  if (message.protocol !== EDITOR_PROTOCOL_VERSION) return null;
  if (message.ok === true) {
    if (typeof message.request_id !== 'string' || message.request_id === '') return null;
    if (message.delivery_mode !== 'pr' && message.delivery_mode !== 'direct') return null;
    return {
      type: EDITOR_RESULT_MESSAGE_TYPE,
      protocol: EDITOR_PROTOCOL_VERSION,
      ok: true,
      request_id: message.request_id,
      delivery_mode: message.delivery_mode,
    };
  }
  if (message.ok === false) {
    if (typeof message.error !== 'string') return null;
    return {
      type: EDITOR_RESULT_MESSAGE_TYPE,
      protocol: EDITOR_PROTOCOL_VERSION,
      ok: false,
      status: typeof message.status === 'number' ? message.status : undefined,
      error: message.error,
      issues: Array.isArray(message.issues) ? message.issues : undefined,
    };
  }
  return null;
}

export function buildReadyMessage(): EditorReadyMessage {
  return { type: EDITOR_READY_MESSAGE_TYPE, protocol: EDITOR_PROTOCOL_VERSION };
}

export function buildResultMessage(result: EditorResultMessage): EditorResultMessage {
  return { ...result, type: EDITOR_RESULT_MESSAGE_TYPE, protocol: EDITOR_PROTOCOL_VERSION };
}

/** Reply channel to the dashboard window that completed the handshake. */
export interface DashboardPeer {
  source: Window;
  origin: string;
}
