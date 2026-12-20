import type { InfoboxFieldSpec } from '../../../src/infobox-spec.js';
import type { Draft } from '../lib/draft.js';

/** Display text for a value in read mode; `undefined`/'' renders as the "not filled" placeholder. */
export function formatValue(field: InfoboxFieldSpec, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  switch (field.widget) {
    case 'select':
      return field.options?.find((option) => option.value === value)?.label ?? String(value);
    case 'tags':
      return Array.isArray(value) ? value.map(String).join('、') : String(value);
    case 'entity-ref':
      return Array.isArray(value) ? value.map(String).join('、') : String(value);
    case 'textarea': {
      const text = String(value);
      const line = text.split('\n')[0];
      return line.length > 80 ? `${line.slice(0, 80)}…` : line;
    }
    case 'region-city': {
      const location = (value ?? {}) as Record<string, unknown>;
      return [location.region_name, location.city_name, location.venue]
        .filter((part) => typeof part === 'string' && part !== '')
        .map(String)
        .join(' · ');
    }
    case 'coordinates': {
      const coords = (value ?? {}) as Record<string, unknown>;
      return coords.lat !== undefined || coords.lng !== undefined ? `${coords.lat ?? '?'}, ${coords.lng ?? '?'}` : '';
    }
    case 'credits-table':
    case 'platforms-table':
    case 'setlist-table':
    case 'sources-table':
    case 'revisions-table':
      return Array.isArray(value) ? `${value.length} 条` : '';
    case 'traits-map':
      return value && typeof value === 'object' ? `${Object.keys(value).length} 项` : '';
    default:
      return String(value);
  }
}

/** The record an editor writes back to for a (possibly nested) field. */
export function recordAt(draft: Draft, key: string): Record<string, unknown> {
  let node: unknown = draft;
  for (const segment of key.split('.')) {
    if (node === null || typeof node !== 'object') return {};
    node = (node as Record<string, unknown>)[segment];
  }
  return node !== null && typeof node === 'object' && !Array.isArray(node) ? (node as Record<string, unknown>) : {};
}
