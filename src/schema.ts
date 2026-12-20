import { z } from 'zod';

/** ASCII kebab-case slug used for IDs, directory segments, and filenames. */
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** ISO partial or full date: YYYY, YYYY-MM, or YYYY-MM-DD. */
export const FUZZY_DATE_REGEX =
  /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

/** Regions/territories that must be grouped under `china/` per repository policy. */
export const UNIFIED_CHINA_DISALLOWED_TOP_REGIONS = new Set([
  'tw',
  'taiwan',
  'hk',
  'hong-kong',
  'hongkong',
  'mo',
  'macau',
  'macao',
  'cn',
  'prc',
  'mainland-china',
]);

/**
 * Region codes that are never valid as `location.region_code`: Hong Kong,
 * Macau and Taiwan are filed under `china/` as `CN`. One definition for the
 * repository validator and the Infobox editor.
 */
export const UNIFIED_CHINA_REGION_CODES: ReadonlySet<string> = new Set([
  'TW',
  'HK',
  'MO',
]);

export const SlugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(SLUG_REGEX, 'Must be lowercase ASCII kebab-case (a-z, 0-9, hyphens)');

export const FuzzyDateSchema = z
  .string()
  .regex(FUZZY_DATE_REGEX, 'Date must be YYYY, YYYY-MM, or YYYY-MM-DD')
  .refine((value) => {
    if (value.length !== 10) return true;
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, 'Invalid calendar date');

/**
 * A citation for the entry. `id` is an optional stable slug that lets
 * `field_sources` bind individual statements to this exact source
 * (Wikidata-style reference). Uniqueness of ids within one fact is not enforced.
 */
export const SourceSchema = z
  .object({
    id: SlugSchema.optional(),
    label: z.string().min(1).max(200),
    url: z.string().url().optional(),
    archive_url: z.string().url().optional(),
    published_at: FuzzyDateSchema.optional(),
    note: z.string().max(1000).optional(),
  })
  .refine((s) => Boolean(s.url || s.archive_url || s.note), {
    message: 'Source must provide at least one of url, archive_url, or note',
  });

/**
 * Internal-only governance metadata for PR review and merge gating.
 * Stripped from all public static API outputs (`dist/v1/**`).
 */
export const InternalGovernanceSchema = z.object({
  readiness: z.enum(['ready', 'needs_review', 'draft']).default('ready'),
  notes: z.string().max(2000).optional(),
  reviewed_by: z.string().min(1).max(120).optional(),
  reviewed_at: FuzzyDateSchema.optional(),
});

/**
 * Wikidata-style statement log: one entry per corrected statement.
 * Audit aid only — never projected into an Infobox, but preserved in the public
 * API so the correction history of a fact stays transparent.
 */
export const RevisionEntrySchema = z.object({
  date: FuzzyDateSchema,
  field: z.string().min(1).max(120).optional(),
  previous_value: z.string().max(1000).optional(),
  reason: z.string().min(1).max(1000),
  discussion_url: z.string().url().optional(),
});

/**
 * Sealed (encrypted) non-public block. Only ciphertext may ever enter the public
 * git history; plaintext `_private` is rejected by the validator, and the whole
 * block is stripped from every `dist/v1/**` output at build time.
 */
export const SealedPrivateBlockSchema = z
  .object({
    format: z.enum(['jwe', 'age']),
    kid: z.string().min(1).max(120),
    ciphertext: z
      .string()
      .min(16)
      .max(32768)
      .regex(/^[A-Za-z0-9+/=._-]+$/),
  })
  .strict();

const BaseFactFields = {
  id: SlugSchema,
  aliases: z.array(z.string().min(1).max(200)).optional(),
  summary: z.string().max(4000).optional(),
  tags: z.array(SlugSchema).optional(),
  sources: z.array(SourceSchema).optional(),
  /**
   * Field-level citations: `{ <field>: [sources[].id, ...] }`. Referential integrity
   * is checked by the validator (`BROKEN_SOURCE_REF`), not by Zod, so the rule is
   * shared with the browser editor through `findBrokenSourceRefs`.
   */
  field_sources: z
    .record(z.string().min(1).max(120), z.array(SlugSchema).min(1))
    .optional(),
  /** Item Talk: GitHub Issue / Discussion where this entry's claims are debated. */
  discussion_url: z.string().url().optional(),
  /** Statement-level correction log (see `RevisionEntrySchema`). */
  revisions: z.array(RevisionEntrySchema).optional(),
  _governance: InternalGovernanceSchema.optional(),
  /** Sealed non-public block (see `SealedPrivateBlockSchema`). */
  _private_sealed: SealedPrivateBlockSchema.optional(),
  updated_at: z.string().min(4).max(40).optional(),
};

export const CreditSchema = z.object({
  role: z.string().min(1).max(100),
  names: z.array(z.string().min(1).max(120)).min(1),
  note: z.string().max(500).optional(),
});

export const PlatformLinkSchema = z.object({
  platform: z.string().min(1).max(80),
  url: z.string().url(),
  external_id: z.string().max(200).optional(),
});

export const WorkFactSchema = z
  .object({
    ...BaseFactFields,
    kind: z.literal('work'),
    work_type: z.enum([
      'single',
      'album',
      'ep',
      'ost',
      'cover',
      'collaboration',
      'demo',
      'other',
    ]),
    title: z.string().min(1).max(300),
    release_date: FuzzyDateSchema,
    album_id: SlugSchema.optional(),
    track_number: z.number().int().positive().optional(),
    duration_seconds: z.number().positive().optional(),
    credits: z.array(CreditSchema).default([]),
    platforms: z.array(PlatformLinkSchema).default([]),
    related_characters: z.array(SlugSchema).optional(),
  })
  .strict();

export const SetlistEntrySchema = z.object({
  order: z.number().int().positive().optional(),
  title: z.string().min(1).max(300),
  work_id: SlugSchema.optional(),
  note: z.string().max(500).optional(),
});

export const ConcertLocationSchema = z.object({
  region_code: z
    .string()
    .regex(/^[A-Z]{2}$/, 'Use ISO 3166-1 alpha-2 uppercase code (e.g. CN, JP, US)'),
  region_name: z.string().min(1).max(100),
  city_name: z.string().min(1).max(100),
  venue: z.string().min(1).max(300).optional(),
});

export const CoordinatesSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const ConcertFactSchema = z
  .object({
    ...BaseFactFields,
    kind: z.literal('concert'),
    concert_type: z.enum([
      'solo_live',
      'tour_stop',
      'festival',
      'fan_meeting',
      'online_live',
      'guest_appearance',
      'other',
    ]),
    status: z.enum(['completed', 'announced', 'cancelled']).default('completed'),
    title: z.string().min(1).max(300),
    tour_name: z.string().min(1).max(200).optional(),
    series: SlugSchema.optional(),
    date: FuzzyDateSchema,
    end_date: FuzzyDateSchema.optional(),
    event_day: z.number().int().positive().optional(),
    stage: z.string().min(1).max(200).optional(),
    city_id: SlugSchema.optional(),
    location: ConcertLocationSchema,
    venue_coordinates: CoordinatesSchema.optional(),
    lineup: z.array(z.string().min(1).max(120)).optional(),
    setlist: z.array(SetlistEntrySchema).optional(),
    withdrawn_reason: z.string().min(1).max(500).optional(),
  })
  .strict();

export const EventFactSchema = z
  .object({
    ...BaseFactFields,
    kind: z.literal('event'),
    event_type: z.enum([
      'collaboration',
      'activity',
      'announcement',
      'milestone',
      'livestream',
      'merchandise',
      'award',
      'other',
    ]),
    status: z.enum(['completed', 'announced', 'cancelled']).default('completed'),
    title: z.string().min(1).max(300),
    date: FuzzyDateSchema,
    end_date: FuzzyDateSchema.optional(),
    partners: z.array(z.string().min(1).max(200)).optional(),
    related_works: z.array(SlugSchema).optional(),
    related_characters: z.array(SlugSchema).optional(),
  })
  .strict();

export const CharacterFactSchema = z
  .object({
    ...BaseFactFields,
    kind: z.literal('character'),
    name: z.string().min(1).max(200),
    first_appearance_date: FuzzyDateSchema.optional(),
    first_appearance_work_id: SlugSchema.optional(),
    related_works: z.array(SlugSchema).optional(),
    traits: z
      .record(z.string().min(1), z.union([z.string(), z.array(z.string())]))
      .optional(),
  })
  .strict();

export const GlossaryFactSchema = z
  .object({
    ...BaseFactFields,
    kind: z.literal('glossary'),
    term: z.string().min(1).max(200),
    category: z.enum([
      'lore',
      'terminology',
      'motif',
      'project',
      'clarification',
      'other',
    ]),
    definition: z.string().min(1).max(8000),
    related_works: z.array(SlugSchema).optional(),
    related_characters: z.array(SlugSchema).optional(),
    related_events: z.array(SlugSchema).optional(),
  })
  .strict();

export const AnyFactSchema = z.discriminatedUnion('kind', [
  WorkFactSchema,
  ConcertFactSchema,
  EventFactSchema,
  CharacterFactSchema,
  GlossaryFactSchema,
]);

export type FactKind = z.infer<typeof AnyFactSchema>['kind'];
export type WorkFact = z.infer<typeof WorkFactSchema>;
export type ConcertFact = z.infer<typeof ConcertFactSchema>;
export type EventFact = z.infer<typeof EventFactSchema>;
export type CharacterFact = z.infer<typeof CharacterFactSchema>;
export type GlossaryFact = z.infer<typeof GlossaryFactSchema>;
export type AnyFact = z.infer<typeof AnyFactSchema>;
export type SourceEntry = z.infer<typeof SourceSchema>;
export type RevisionEntry = z.infer<typeof RevisionEntrySchema>;
export type SealedPrivateBlock = z.infer<typeof SealedPrivateBlockSchema>;
export type InternalGovernance = z.infer<typeof InternalGovernanceSchema>;

export const FACT_SCHEMAS_BY_KIND = {
  work: WorkFactSchema,
  concert: ConcertFactSchema,
  event: EventFactSchema,
  character: CharacterFactSchema,
  glossary: GlossaryFactSchema,
} as const;

/**
 * Field-level citations whose source id is not declared in `sources[].id`.
 * Defined once and shared by the validator (→ `BROKEN_SOURCE_REF`) and the
 * browser editor (inline row errors), so the two can never drift apart.
 */
export function findBrokenSourceRefs(
  fact: Pick<AnyFact, 'sources' | 'field_sources'>,
): Array<{ field: string; sourceId: string }> {
  const declared = new Set<string>();
  for (const source of fact.sources ?? []) {
    if (source.id) declared.add(source.id);
  }
  const broken: Array<{ field: string; sourceId: string }> = [];
  for (const [field, sourceIds] of Object.entries(fact.field_sources ?? {})) {
    for (const sourceId of sourceIds) {
      if (!declared.has(sourceId)) broken.push({ field, sourceId });
    }
  }
  return broken;
}
