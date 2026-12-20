import { execFileSync } from 'node:child_process';
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AnyFact,
  CharacterFact,
  ConcertFact,
  EventFact,
  GlossaryFact,
  WorkFact,
} from './schema.js';
import { writeJsonSchemas } from './schemas-export.js';
import { validateDataDirectory } from './validator.js';
import { PROJECT_HOMEPAGE_URL } from './constants.js';
import { InstanceConfig, editorOutputDir, editorUrl, repositoryUrl } from './instance.js';

export interface BuildApiOptions {
  /** The deployment this build is for. Its origin becomes the data domain, its repository the manifest's. */
  instance: InstanceConfig;
  dataDir: string;
  outDir: string;
  projectHomepage?: string;
  commitSha?: string;
  generatedAt?: string;
}

/**
 * Fields that never leave the repository: internal review metadata and sealed
 * private blocks. `writeJson` refuses to emit any object still carrying them.
 */
const INTERNAL_FACT_FIELDS = ['_governance', '_private_sealed'] as const;

export interface BuildApiSummary {
  total: number;
  counts: {
    works: number;
    concerts: number;
    events: number;
    characters: number;
    glossary: number;
  };
  warningsCount: number;
  /** Every endpoint of the manifest, by name. */
  endpoints: Readonly<Record<string, string>>;
  commitSha: string;
  generatedAt: string;
}

type PublicFact<T extends AnyFact> = Omit<
  T,
  '_governance' | '_private_sealed'
> & {
  _meta: { source_path: string };
};

type PublicConcertFact = Omit<
  ConcertFact,
  '_governance' | '_private_sealed'
> & {
  city_id: string;
  _meta: {
    source_path: string;
    region_slug: string;
    city_slug: string;
  };
};

function tryGitOutput(cwd: string, args: string[]): string | undefined {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

function resolveBuildMetadata(options: BuildApiOptions): {
  commitSha: string;
  generatedAt: string;
} {
  const repoRoot = path.dirname(options.dataDir);
  const isCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';

  const commitSha =
    options.commitSha ??
    process.env.GITHUB_SHA ??
    tryGitOutput(repoRoot, ['rev-parse', 'HEAD']);

  if (!commitSha) {
    if (isCi) {
      throw new Error(
        'Cannot determine commit SHA in CI environment (GITHUB_SHA and git HEAD missing)',
      );
    }
  }

  const generatedAt =
    options.generatedAt ??
    tryGitOutput(repoRoot, ['show', '-s', '--format=%cI', 'HEAD']);

  if (!generatedAt && isCi) {
    throw new Error(
      'Cannot determine deterministic commit timestamp (git show -s --format=%cI HEAD failed in CI)',
    );
  }

  return {
    commitSha: commitSha ?? 'uncommitted-local',
    // Outside git repo during local pre-init scaffolding, fall back to a deterministic fixed placeholder
    generatedAt: generatedAt ?? '1970-01-01T00:00:00Z',
  };
}

async function writeJson(filePath: string, data: unknown): Promise<void> {
  const leaked = findInternalField(data);
  if (leaked) {
    throw new Error(
      `Refusing to write ${path.basename(filePath)}: internal field "${leaked}" would leak into the public API`,
    );
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

/** Returns the first internal field name found anywhere in `value`, if any. */
function findInternalField(value: unknown, depth = 0): string | undefined {
  if (depth > 64 || value === null || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findInternalField(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const field of INTERNAL_FACT_FIELDS) {
    if (Object.hasOwn(record, field)) return field;
  }
  for (const nested of Object.values(record)) {
    const found = findInternalField(nested, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/**
 * Empties the output directory before a build, keeping the one thing in it that
 * another build step produces: the editor, at the path the instance serves it
 * from. Anything else there — stale API output — is removed.
 */
async function resetOutputDir(outDir: string, keep: string[]): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(outDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      await fs.mkdir(outDir, { recursive: true });
      return;
    }
    throw err;
  }
  for (const entry of entries) {
    if (keep.length > 0 && entry.name === keep[0]) {
      if (keep.length > 1 && entry.isDirectory()) await resetOutputDir(path.join(outDir, entry.name), keep.slice(1));
      continue;
    }
    await fs.rm(path.join(outDir, entry.name), { recursive: true, force: true });
  }
}

/**
 * Strips internal `_governance` metadata and sealed `_private_sealed` blocks so
 * the public API only emits confirmed facts and public citations.
 */
function stripInternalFields<T extends AnyFact>(
  fact: T,
  relativePath: string,
): PublicFact<T> {
  const { _governance: _governanceOmitted, _private_sealed: _sealedOmitted, ...publicFields } = fact;
  return {
    ...publicFields,
    _meta: {
      source_path: `data/${relativePath}`,
    },
  };
}

function compareDateDesc(a: string, b: string): number {
  return b.localeCompare(a);
}

function compareDateAsc(a: string, b: string): number {
  return a.localeCompare(b);
}

export async function buildStaticApi(
  options: BuildApiOptions,
): Promise<BuildApiSummary> {
  const { instance } = options;
  const baseUrl = instance.dataOrigin;
  const domain = new URL(baseUrl).hostname;
  const editor = editorUrl(instance);
  const projectHomepage = options.projectHomepage ?? PROJECT_HOMEPAGE_URL;
  const apiName = instance.api?.name ?? instance.name;
  const apiDescription =
    instance.api?.description ??
    'Open factual dataset built with CCFacts and hosted as static JSON. All entries in /v1/ represent accepted facts; internal review metadata and sealed private blocks are stripped at build time.';
  const { commitSha, generatedAt } = resolveBuildMetadata(options);

  const report = await validateDataDirectory(options.dataDir, {
    requireMergeReady: true,
  });
  if (!report.valid) {
    const formatted = report.errors
      .map((e) => `${e.file}: [${e.code}] ${e.message}`)
      .join('\n');
    throw new Error(
      `Validation failed with ${report.errors.length} error(s):\n${formatted}`,
    );
  }

  await resetOutputDir(options.outDir, editorOutputDir(instance).split('/'));

  // GitHub Pages essentials
  await fs.writeFile(path.join(options.outDir, 'CNAME'), `${domain}\n`, 'utf8');
  await fs.writeFile(path.join(options.outDir, '.nojekyll'), '', 'utf8');

  const works: Array<PublicFact<WorkFact>> = [];
  const concerts: Array<PublicConcertFact> = [];
  const events: Array<PublicFact<EventFact>> = [];
  const characters: Array<PublicFact<CharacterFact>> = [];
  const glossary: Array<PublicFact<GlossaryFact>> = [];

  for (const rec of report.records) {
    switch (rec.fact.kind) {
      case 'work':
        works.push(stripInternalFields(rec.fact, rec.relativePath));
        break;
      case 'concert': {
        const publicConcert = stripInternalFields(rec.fact, rec.relativePath);
        const regionSlug = rec.parsedPath.regionSlug ?? 'unknown';
        const citySlug = rec.parsedPath.citySlug ?? 'unknown';
        concerts.push({
          ...publicConcert,
          city_id: publicConcert.city_id ?? citySlug,
          _meta: {
            source_path: `data/${rec.relativePath}`,
            region_slug: regionSlug,
            city_slug: citySlug,
          },
        });
        break;
      }
      case 'event':
        events.push(stripInternalFields(rec.fact, rec.relativePath));
        break;
      case 'character':
        characters.push(stripInternalFields(rec.fact, rec.relativePath));
        break;
      case 'glossary':
        glossary.push(stripInternalFields(rec.fact, rec.relativePath));
        break;
    }
  }

  works.sort(
    (a, b) =>
      compareDateDesc(a.release_date, b.release_date) || a.id.localeCompare(b.id),
  );
  concerts.sort(
    (a, b) => compareDateDesc(a.date, b.date) || a.id.localeCompare(b.id),
  );
  events.sort(
    (a, b) => compareDateDesc(a.date, b.date) || a.id.localeCompare(b.id),
  );
  characters.sort((a, b) => a.id.localeCompare(b.id));
  glossary.sort((a, b) => a.id.localeCompare(b.id));

  const v1 = path.join(options.outDir, 'v1');
  const envelope = <T>(items: T[]) => ({
    api_version: 'v1',
    generated_at: generatedAt,
    commit: commitSha,
    count: items.length,
    items,
  });

  // Collection & item endpoints
  await writeJson(path.join(v1, 'works.json'), envelope(works));
  for (const item of works) {
    await writeJson(path.join(v1, 'works', `${item.id}.json`), item);
  }

  await writeJson(path.join(v1, 'events.json'), envelope(events));
  for (const item of events) {
    await writeJson(path.join(v1, 'events', `${item.id}.json`), item);
  }

  await writeJson(path.join(v1, 'characters.json'), envelope(characters));
  for (const item of characters) {
    await writeJson(path.join(v1, 'characters', `${item.id}.json`), item);
  }

  await writeJson(path.join(v1, 'glossary.json'), envelope(glossary));
  for (const item of glossary) {
    await writeJson(path.join(v1, 'glossary', `${item.id}.json`), item);
  }

  // Concerts: flat list, item endpoints, and 3-tier region -> city -> concert tree
  await writeJson(path.join(v1, 'concerts.json'), envelope(concerts));
  for (const item of concerts) {
    await writeJson(path.join(v1, 'concerts', `${item.id}.json`), item);
  }

  type CityBucket = {
    city_slug: string;
    city_name: string;
    count: number;
    concerts: typeof concerts;
  };
  type RegionBucket = {
    region_slug: string;
    region_code: string;
    region_name: string;
    count: number;
    cities: Record<string, CityBucket>;
  };

  const regionMap: Record<string, RegionBucket> = {};
  for (const c of concerts) {
    const rSlug = c._meta.region_slug;
    const cSlug = c._meta.city_slug;
    if (!regionMap[rSlug]) {
      regionMap[rSlug] = {
        region_slug: rSlug,
        region_code: c.location.region_code,
        region_name: c.location.region_name,
        count: 0,
        cities: {},
      };
    }
    regionMap[rSlug].count += 1;
    if (!regionMap[rSlug].cities[cSlug]) {
      regionMap[rSlug].cities[cSlug] = {
        city_slug: cSlug,
        city_name: c.location.city_name,
        count: 0,
        concerts: [],
      };
    }
    regionMap[rSlug].cities[cSlug].count += 1;
    regionMap[rSlug].cities[cSlug].concerts.push(c);
  }

  const concertTree = Object.values(regionMap)
    .sort((a, b) => a.region_slug.localeCompare(b.region_slug))
    .map((region) => ({
      region_slug: region.region_slug,
      region_code: region.region_code,
      region_name: region.region_name,
      count: region.count,
      endpoint: `/v1/concerts/regions/${region.region_slug}/index.json`,
      cities: Object.values(region.cities)
        .sort((a, b) => a.city_slug.localeCompare(b.city_slug))
        .map((city) => ({
          city_slug: city.city_slug,
          city_name: city.city_name,
          count: city.count,
          endpoint: `/v1/concerts/regions/${region.region_slug}/${city.city_slug}.json`,
          concert_ids: city.concerts.map((item) => item.id),
        })),
    }));

  await writeJson(path.join(v1, 'concerts', 'tree.json'), {
    api_version: 'v1',
    generated_at: generatedAt,
    commit: commitSha,
    note: '中国大陆及港澳台地区演出在地理层级中统一归入 china/ (region_code: CN)。',
    regions: concertTree,
  });

  for (const region of Object.values(regionMap)) {
    const regionItems = concerts.filter(
      (c) => c._meta.region_slug === region.region_slug,
    );
    await writeJson(
      path.join(v1, 'concerts', 'regions', region.region_slug, 'index.json'),
      {
        api_version: 'v1',
        generated_at: generatedAt,
        commit: commitSha,
        region_slug: region.region_slug,
        region_code: region.region_code,
        region_name: region.region_name,
        count: regionItems.length,
        cities: Object.values(region.cities).map((city) => ({
          city_slug: city.city_slug,
          city_name: city.city_name,
          count: city.count,
          endpoint: `/v1/concerts/regions/${region.region_slug}/${city.city_slug}.json`,
        })),
        items: regionItems,
      },
    );

    for (const city of Object.values(region.cities)) {
      await writeJson(
        path.join(
          v1,
          'concerts',
          'regions',
          region.region_slug,
          `${city.city_slug}.json`,
        ),
        {
          api_version: 'v1',
          generated_at: generatedAt,
          commit: commitSha,
          region_slug: region.region_slug,
          region_name: region.region_name,
          city_slug: city.city_slug,
          city_name: city.city_name,
          count: city.count,
          items: city.concerts,
        },
      );
    }
  }

  // Unified chronological timeline
  type TimelineEntry = {
    date: string;
    kind: 'work' | 'concert' | 'event' | 'character';
    subtype: string;
    id: string;
    title: string;
    endpoint: string;
    summary?: string;
  };

  const timeline: TimelineEntry[] = [];
  for (const w of works) {
    timeline.push({
      date: w.release_date,
      kind: 'work',
      subtype: w.work_type,
      id: w.id,
      title: w.title,
      endpoint: `/v1/works/${w.id}.json`,
      summary: w.summary,
    });
  }
  for (const c of concerts) {
    timeline.push({
      date: c.date,
      kind: 'concert',
      subtype: c.concert_type,
      id: c.id,
      title: c.title,
      endpoint: `/v1/concerts/${c.id}.json`,
      summary: c.summary,
    });
  }
  for (const e of events) {
    timeline.push({
      date: e.date,
      kind: 'event',
      subtype: e.event_type,
      id: e.id,
      title: e.title,
      endpoint: `/v1/events/${e.id}.json`,
      summary: e.summary,
    });
  }
  for (const ch of characters) {
    if (ch.first_appearance_date) {
      timeline.push({
        date: ch.first_appearance_date,
        kind: 'character',
        subtype: 'first_appearance',
        id: ch.id,
        title: ch.name,
        endpoint: `/v1/characters/${ch.id}.json`,
        summary: ch.summary,
      });
    }
  }
  timeline.sort((a, b) => compareDateAsc(a.date, b.date) || a.id.localeCompare(b.id));
  await writeJson(path.join(v1, 'timeline.json'), envelope(timeline));

  // Lightweight search index
  const searchItems = [
    ...works.map((w) => ({
      id: w.id,
      kind: 'work' as const,
      title: w.title,
      aliases: w.aliases ?? [],
      date: w.release_date,
      tags: w.tags ?? [],
      summary: w.summary ?? '',
      endpoint: `/v1/works/${w.id}.json`,
    })),
    ...concerts.map((c) => ({
      id: c.id,
      kind: 'concert' as const,
      title: c.title,
      aliases: c.aliases ?? [],
      date: c.date,
      tags: [...(c.tags ?? []), c.location.region_name, c.location.city_name],
      summary: c.summary ?? '',
      endpoint: `/v1/concerts/${c.id}.json`,
    })),
    ...events.map((e) => ({
      id: e.id,
      kind: 'event' as const,
      title: e.title,
      aliases: e.aliases ?? [],
      date: e.date,
      tags: e.tags ?? [],
      summary: e.summary ?? '',
      endpoint: `/v1/events/${e.id}.json`,
    })),
    ...characters.map((ch) => ({
      id: ch.id,
      kind: 'character' as const,
      title: ch.name,
      aliases: ch.aliases ?? [],
      date: ch.first_appearance_date ?? null,
      tags: ch.tags ?? [],
      summary: ch.summary ?? '',
      endpoint: `/v1/characters/${ch.id}.json`,
    })),
    ...glossary.map((g) => ({
      id: g.id,
      kind: 'glossary' as const,
      title: g.term,
      aliases: g.aliases ?? [],
      date: null,
      tags: g.tags ?? [],
      summary: g.definition.slice(0, 240),
      endpoint: `/v1/glossary/${g.id}.json`,
    })),
  ];
  await writeJson(path.join(v1, 'search.json'), envelope(searchItems));

  // JSON Schemas
  await writeJsonSchemas(path.join(v1, 'schemas'));

  // Endpoint index of the API manifest
  const endpoints = {
    manifest: '/v1/index.json',
    works: '/v1/works.json',
    work_detail: '/v1/works/{id}.json',
    concerts: '/v1/concerts.json',
    concerts_tree: '/v1/concerts/tree.json',
    concert_region: '/v1/concerts/regions/{region}/index.json',
    concert_city: '/v1/concerts/regions/{region}/{city}.json',
    concert_detail: '/v1/concerts/{id}.json',
    events: '/v1/events.json',
    event_detail: '/v1/events/{id}.json',
    timeline: '/v1/timeline.json',
    characters: '/v1/characters.json',
    character_detail: '/v1/characters/{id}.json',
    glossary: '/v1/glossary.json',
    glossary_detail: '/v1/glossary/{id}.json',
    search: '/v1/search.json',
    schemas: '/v1/schemas/fact.schema.json',
    openapi: '/openapi.json',
  } as const;

  // API Manifest
  const counts = {
    works: works.length,
    concerts: concerts.length,
    events: events.length,
    characters: characters.length,
    glossary: glossary.length,
  };
  const total =
    counts.works +
    counts.concerts +
    counts.events +
    counts.characters +
    counts.glossary;

  await writeJson(path.join(v1, 'index.json'), {
    name: apiName,
    description: apiDescription,
    api_version: 'v1',
    base_url: baseUrl,
    project_homepage: projectHomepage,
    editor_url: editor,
    repository: repositoryUrl(instance),
    generated_at: generatedAt,
    commit: commitSha,
    counts: {
      total,
      ...counts,
    },
    endpoints,
  });

  // OpenAPI 3.1 spec
  await writeJson(path.join(options.outDir, 'openapi.json'), {
    openapi: '3.1.0',
    info: {
      title: apiName,
      version: '1.0.0',
      description: apiDescription,
    },
    servers: [{ url: baseUrl }],
    externalDocs: {
      url: projectHomepage,
      description: 'CCFacts 项目主页（原则、治理与架构）',
    },
    paths: {
      '/v1/index.json': { get: { summary: 'API manifest and endpoint index', responses: { '200': { description: 'OK' } } } },
      '/v1/works.json': { get: { summary: 'List all music works', responses: { '200': { description: 'OK' } } } },
      '/v1/works/{id}.json': {
        get: {
          summary: 'Get a single work by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/concerts.json': { get: { summary: 'List all concerts', responses: { '200': { description: 'OK' } } } },
      '/v1/concerts/tree.json': {
        get: {
          summary: '3-tier region/city/concert index (两岸四地统一归入 china)',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/concerts/{id}.json': {
        get: {
          summary: 'Get a single concert by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/events.json': { get: { summary: 'List timeline events & collaborations', responses: { '200': { description: 'OK' } } } },
      '/v1/events/{id}.json': {
        get: {
          summary: 'Get a single event by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/timeline.json': { get: { summary: 'Unified chronological timeline', responses: { '200': { description: 'OK' } } } },
      '/v1/characters.json': { get: { summary: 'List characters', responses: { '200': { description: 'OK' } } } },
      '/v1/characters/{id}.json': {
        get: {
          summary: 'Get a single character by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/glossary.json': { get: { summary: 'List glossary & lore terms', responses: { '200': { description: 'OK' } } } },
      '/v1/glossary/{id}.json': {
        get: {
          summary: 'Get a single glossary term by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/search.json': { get: { summary: 'Lightweight search index across all facts', responses: { '200': { description: 'OK' } } } },
    },
  });

  return {
    total,
    counts,
    warningsCount: report.warnings.length,
    endpoints,
    commitSha,
    generatedAt,
  };
}
