import { flattenInfoboxFields, getInfoboxSpec } from '../../../src/infobox-spec.js';
import type { FactKind } from '../../../src/schema.js';

/**
 * A fact under construction. Structurally a fact, but individual fields may be
 * missing or invalid until `analyzeDraft` says otherwise.
 */
export type Draft = Record<string, unknown>;

export const FACT_KINDS: readonly FactKind[] = ['work', 'concert', 'event', 'character', 'glossary'];

/**
 * Starting values for a new entry: identity, a sensible first choice for each
 * enumeration, and the containers the schema defaults to.
 */
export function createDefaultDraft(kind: FactKind): Draft {
  switch (kind) {
    case 'work':
      return {
        id: '',
        kind,
        work_type: 'single',
        title: '',
        release_date: '',
        credits: [],
        platforms: [],
      };
    case 'concert':
      return {
        id: '',
        kind,
        concert_type: 'solo_live',
        status: 'completed',
        title: '',
        date: '',
        location: { region_code: 'CN', region_name: '中国', city_name: '' },
        city_id: '',
      };
    case 'event':
      return {
        id: '',
        kind,
        event_type: 'collaboration',
        status: 'completed',
        title: '',
        date: '',
      };
    case 'character':
      return { id: '', kind, name: '' };
    case 'glossary':
      return { id: '', kind, term: '', category: 'lore', definition: '' };
  }
}

/** Reads a (possibly dotted) property path; returns undefined for any missing step. */
export function getPath(source: unknown, key: string): unknown {
  let node = source;
  for (const segment of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return node;
}

/**
 * Immutably writes a (possibly dotted) property path. Setting `undefined`
 * deletes the leaf, and a parent object left empty by that is removed too.
 */
export function setPath(source: Draft, key: string, value: unknown): Draft {
  const write = (node: unknown, segments: string[]): unknown => {
    const [head, ...rest] = segments;
    const next: Record<string, unknown> =
      node !== null && typeof node === 'object' && !Array.isArray(node)
        ? { ...(node as Record<string, unknown>) }
        : {};
    if (rest.length === 0) {
      if (value === undefined) delete next[head];
      else next[head] = value;
    } else {
      const nested = write(next[head], rest);
      if (nested === undefined || Object.keys(nested as object).length === 0) delete next[head];
      else next[head] = nested;
    }
    return next;
  };
  return write(source, key.split('.')) as Draft;
}

export function deletePath(source: Draft, key: string): Draft {
  return setPath(source, key, undefined);
}

/** Deep copy without `undefined` values, so drafts serialize cleanly to YAML and JSON. */
export function pruneUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => pruneUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (entryValue === undefined) continue;
      out[entryKey] = pruneUndefined(entryValue);
    }
    return out as T;
  }
  return value;
}

/**
 * Orders a fact the way the Infobox presents it (`id` and `kind` first), so the
 * generated YAML reads like the hand-written templates regardless of edit order.
 */
export function orderLikeSpec(data: Draft, kind: FactKind): Draft {
  const order = ['id', 'kind', ...flattenInfoboxFields(getInfoboxSpec(kind)).map((field) => field.key)];
  const seen = new Set<string>();
  const out: Draft = {};
  for (const key of order) {
    const top = key.split('.')[0];
    if (seen.has(top)) continue;
    seen.add(top);
    if (Object.hasOwn(data, top)) out[top] = data[top];
  }
  for (const key of Object.keys(data)) {
    if (!seen.has(key)) out[key] = data[key];
  }
  return out;
}
