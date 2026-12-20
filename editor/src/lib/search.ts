import { z } from 'zod';
import type { EntityRefKind } from '../../../src/infobox-spec.js';
import type { FactKind } from '../../../src/schema.js';

/** Shape of one `/v1/search.json` item; parsed defensively because the dataset may be empty, stale or offline. */
const SearchItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['work', 'concert', 'event', 'character', 'glossary']),
  title: z.string(),
  aliases: z.array(z.string()).default([]),
  date: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  summary: z.string().default(''),
  endpoint: z.string().min(1),
});

const SearchEnvelopeSchema = z.object({
  items: z.array(SearchItemSchema),
  count: z.number().int().nonnegative().optional(),
});

export type SearchItem = z.infer<typeof SearchItemSchema>;

/** Returns the search index, an empty list for an empty dataset, or null when the payload is unusable. */
export function parseSearchItems(raw: unknown): SearchItem[] | null {
  const parsed = SearchEnvelopeSchema.safeParse(raw);
  return parsed.success ? parsed.data.items : null;
}

/** Which fact kinds an entity reference may point at; `null` means every kind. */
export function kindsForRef(refKind: EntityRefKind): readonly FactKind[] | null {
  switch (refKind) {
    case 'event-or-concert':
      return ['event', 'concert'];
    case 'source':
      return null;
    default:
      return [refKind];
  }
}

function score(item: SearchItem, query: string): number {
  if (query === '') return 1;
  if (item.id === query) return 0;
  if (item.id.startsWith(query)) return 1;
  if (item.id.includes(query)) return 2;
  if (item.title.toLowerCase().includes(query)) return 3;
  if (item.aliases.some((alias) => alias.toLowerCase().includes(query))) return 4;
  if (item.tags.some((tag) => tag.includes(query))) return 5;
  return Number.POSITIVE_INFINITY;
}

/** Filters and ranks the search index by id, title, alias and tag; best matches first, ties broken by id. */
export function filterSearchItems(
  items: readonly SearchItem[],
  query: string,
  options: { kinds?: readonly FactKind[] | null; limit?: number } = {},
): SearchItem[] {
  const normalized = query.trim().toLowerCase();
  const kinds = options.kinds ?? null;
  const limit = options.limit ?? 12;
  return items
    .map((item) => ({ item, rank: score(item, normalized) }))
    .filter(({ item, rank }) => rank !== Number.POSITIVE_INFINITY && (!kinds || kinds.includes(item.kind)))
    .sort((a, b) => a.rank - b.rank || a.item.id.localeCompare(b.item.id))
    .slice(0, limit)
    .map(({ item }) => item);
}

/** Human-readable title for a referenced id, when the search index knows it. */
export function entityTitle(items: readonly SearchItem[], id: string): string | undefined {
  return items.find((item) => item.id === id)?.title;
}

/** Known ids for an entity reference kind, used to tell "not published yet" apart from typos. */
export function knownIdsForRef(items: readonly SearchItem[], refKind: EntityRefKind): ReadonlySet<string> {
  const kinds = kindsForRef(refKind);
  return new Set(items.filter((item) => !kinds || kinds.includes(item.kind)).map((item) => item.id));
}
