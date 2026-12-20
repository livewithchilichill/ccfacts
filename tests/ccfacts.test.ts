import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import { applyMutation } from '../src/apply-mutation.js';
import { buildStaticApi } from '../src/build-api.js';
import { INSTANCE_FIXTURE as instanceFixture } from './fixtures/instance.js';
import {
  CELL_WIDGETS,
  flattenInfoboxFields,
  findInfoboxFieldForPath,
  getInfoboxSpec,
  INFOBOX_KINDS,
  INFOBOX_SPECS,
  INFOBOX_WIDGETS,
  resolveFieldSchema,
  type InfoboxFieldSpec,
} from '../src/infobox-spec.js';
import { InstanceConfigSchema, editorOutputDir } from '../src/instance.js';
import { inspectDataRelativePath } from '../src/paths.js';
import {
  AnyFactSchema,
  FACT_SCHEMAS_BY_KIND,
  SLUG_REGEX,
  type FactKind,
} from '../src/schema.js';
import { validateDataDirectory } from '../src/validator.js';

const tempDirs: string[] = [];

/** The example deployment every build of these tests is made for. */
const INSTANCE = InstanceConfigSchema.parse(instanceFixture);

const SEALED_JWE = {
  format: 'jwe',
  kid: 'maintainer-2026',
  ciphertext:
    'eyJhbGciOiJBMjU2S1ciLCJlbmMiOiJBMjU2R0NNIn0.5W9wWLwAStJMFzpC5PQ9Tw.u3b3GRNlGx9U.vcYYFnn0JGpEEY0G.4jDVoGZqN9_h-51bCw',
} as const;

const SEALED_AGE = {
  format: 'age',
  kid: 'age1maintainers',
  ciphertext:
    'AGE-SECRET-BOX-1.CkXNtMzp3Wdh6E1TTGJCq-N6PHqUQSNBT7Cj3JBvVVoBzwyE3GXXEb-6J2Gx00.X5WqMWu3a8h3F5bDHw1Dwg',
} as const;

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-test-'));
  tempDirs.push(dir);
  return dir;
}

async function writeYaml(root: string, rel: string, obj: unknown) {
  const full = path.join(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, stringifyYaml(obj), 'utf8');
}

async function listJsonFiles(dir: string, skipSegments: string[] = []): Promise<string[]> {
  const results: string[] = [];
  async function walk(current: string) {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (skipSegments.includes(entry.name)) continue;
        await walk(full);
      } else if (entry.name.endsWith('.json')) {
        results.push(full);
      }
    }
  }
  await walk(dir);
  return results.sort();
}

async function readJson(filePath: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })),
  );
});

describe('inspectDataRelativePath', () => {
  it('accepts valid 3-tier concert path under china/', () => {
    const res = inspectDataRelativePath('events/concerts/china/taipei/2025-live.yaml');
    expect(res.ok).toBe(true);
    expect(res.parsed?.kind).toBe('concert');
    expect(res.parsed?.regionSlug).toBe('china');
    expect(res.parsed?.citySlug).toBe('taipei');
  });

  it('rejects non-unified China top-level regions for concerts', () => {
    for (const bad of ['taiwan', 'hong-kong', 'macau', 'tw', 'hk', 'mo']) {
      const res = inspectDataRelativePath(`events/concerts/${bad}/city/2025-live.yaml`);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.includes('china/'))).toBe(true);
    }
  });

  it('rejects shallow concert paths missing region/city tiers', () => {
    const res = inspectDataRelativePath('events/concerts/china/2025-live.yaml');
    expect(res.ok).toBe(false);
  });
});

describe('validateDataDirectory & buildStaticApi', () => {
  it('strips internal fields from public API, auto-fills city_id, and builds deterministically', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir1 = path.join(tmp, 'dist1');
    const outDir2 = path.join(tmp, 'dist2');

    await writeYaml(dataDir, 'works/2023/sample-song.yaml', {
      id: 'sample-song',
      kind: 'work',
      work_type: 'single',
      title: '示例单曲',
      release_date: '2023-05-01',
      credits: [{ role: '作曲', names: ['ChiliChill'] }],
      sources: [
        { id: 'official-release', label: '官方发布页', url: 'https://example.com/song' },
        { id: 'mv', label: 'MV', url: 'https://example.com/mv' },
      ],
      field_sources: { release_date: ['official-release'], title: ['official-release', 'mv'] },
      discussion_url: 'https://github.com/livewithchilichill/ccfacts/issues/7',
      revisions: [
        {
          date: '2023-06-01',
          field: 'release_date',
          previous_value: '2023-04-30',
          reason: '官方页面更正发行日期',
          discussion_url: 'https://github.com/livewithchilichill/ccfacts/issues/7',
        },
      ],
      _governance: {
        readiness: 'ready',
        notes: '内部审核通过备注（不应出现在公开 API 中）',
      },
      _private_sealed: SEALED_AGE,
    });

    await writeYaml(dataDir, 'events/concerts/china/shanghai/2025-tour-sh.yaml', {
      id: '2025-tour-sh',
      kind: 'concert',
      concert_type: 'tour_stop',
      status: 'completed',
      series: 'human-2',
      title: '2025 上海站',
      date: '2025-08-15',
      event_day: 1,
      stage: '主舞台',
      location: {
        region_code: 'CN',
        region_name: '中国',
        city_name: '上海',
        venue: '示例场地',
      },
      setlist: [{ order: 1, title: '示例单曲', work_id: 'sample-song' }],
      _private_sealed: SEALED_JWE,
    });

    await writeYaml(dataDir, 'characters/main/hero.yaml', {
      id: 'hero',
      kind: 'character',
      name: '示例角色',
      first_appearance_date: '2023-05-01',
      first_appearance_work_id: 'sample-song',
      sources: [{ label: 'MV', url: 'https://example.com/mv' }],
    });

    const report = await validateDataDirectory(dataDir);
    expect(report.valid).toBe(true);
    expect(report.records).toHaveLength(3);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0].code).toBe('MISSING_SOURCES');

    const summary = await buildStaticApi({ instance: INSTANCE,
      dataDir,
      outDir: outDir1,
      commitSha: 'abc1234',
      generatedAt: '2026-12-07T00:00:00Z',
    });
    await buildStaticApi({ instance: INSTANCE,
      dataDir,
      outDir: outDir2,
      commitSha: 'abc1234',
      generatedAt: '2026-12-07T00:00:00Z',
    });

    expect(summary.total).toBe(3);

    // Deterministic output check: identical inputs produce identical JSON bytes
    const works1 = await fs.readFile(path.join(outDir1, 'v1/works.json'), 'utf8');
    const works2 = await fs.readFile(path.join(outDir2, 'v1/works.json'), 'utf8');
    expect(works1).toBe(works2);

    // Internal _governance metadata and sealed blocks must NOT leak into public API
    const workDetail = JSON.parse(
      await fs.readFile(path.join(outDir1, 'v1/works/sample-song.json'), 'utf8'),
    );
    expect(workDetail._governance).toBeUndefined();
    expect(workDetail._private_sealed).toBeUndefined();
    expect(workDetail.verification).toBeUndefined();

    // Wikidata-style statement fields are validated and preserved publicly
    expect(workDetail.sources.map((s: { id?: string }) => s.id)).toEqual(['official-release', 'mv']);
    expect(workDetail.field_sources).toEqual({
      release_date: ['official-release'],
      title: ['official-release', 'mv'],
    });
    expect(workDetail.discussion_url).toBe('https://github.com/livewithchilichill/ccfacts/issues/7');
    expect(workDetail.revisions).toEqual([
      {
        date: '2023-06-01',
        field: 'release_date',
        previous_value: '2023-04-30',
        reason: '官方页面更正发行日期',
        discussion_url: 'https://github.com/livewithchilichill/ccfacts/issues/7',
      },
    ]);

    // Concert city_id defaults to city directory slug
    const concertDetail = JSON.parse(
      await fs.readFile(path.join(outDir1, 'v1/concerts/2025-tour-sh.json'), 'utf8'),
    );
    expect(concertDetail.city_id).toBe('shanghai');
    expect(concertDetail.series).toBe('human-2');
    expect(concertDetail.status).toBe('completed');
    expect(concertDetail.event_day).toBe(1);
    expect(concertDetail.stage).toBe('主舞台');
  });

  it('emits the CNAME, the manifest and the OpenAPI document from the instance configuration', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');
    await fs.mkdir(dataDir, { recursive: true });

    const summary = await buildStaticApi({ instance: INSTANCE, dataDir, outDir, commitSha: 'abc1234', generatedAt: '2026-12-07T00:00:00Z' });

    expect(await fs.readFile(path.join(outDir, 'CNAME'), 'utf8')).toBe('facts.example.org\n');

    const manifest = JSON.parse(await fs.readFile(path.join(outDir, 'v1/index.json'), 'utf8'));
    expect(manifest.name).toBe('Example Facts Static API');
    expect(manifest.description).toBe('A demonstration deployment of CCFacts, used by the tests of the project.');
    expect(manifest.base_url).toBe('https://facts.example.org');
    expect(manifest.editor_url).toBe('https://facts.example.org/editor/');
    expect(manifest.repository).toBe('https://github.com/example/facts');
    // Where the project is explained is the project's own address, not the instance's
    expect(manifest.project_homepage).toBe('https://nic.livewith.cc/ccfacts');
    expect(manifest.endpoints).toEqual(summary.endpoints);

    const openapi = JSON.parse(await fs.readFile(path.join(outDir, 'openapi.json'), 'utf8'));
    expect(openapi.info.title).toBe('Example Facts Static API');
    expect(openapi.info.description).toBe(manifest.description);
    expect(openapi.servers[0].url).toBe('https://facts.example.org');
    expect(openapi.externalDocs.url).toBe('https://nic.livewith.cc/ccfacts');

    // The API build publishes data and nothing else: no homepage, no editor
    expect((await fs.readdir(outDir)).sort()).toEqual(['.nojekyll', 'CNAME', 'openapi.json', 'v1']);
  });

  it('names the API after the instance, with a neutral description, when the instance does not describe it', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');
    await fs.mkdir(dataDir, { recursive: true });

    await buildStaticApi({
      instance: { name: 'Plain', repository: 'someone/plain', dataOrigin: 'https://plain.example.net', editorBasePath: '/editor/' },
      dataDir,
      outDir,
      commitSha: 'abc1234',
      generatedAt: '2026-12-07T00:00:00Z',
    });

    const manifest = JSON.parse(await fs.readFile(path.join(outDir, 'v1/index.json'), 'utf8'));
    expect(manifest.name).toBe('Plain');
    expect(manifest.description).not.toContain('ChiliChill');
    expect(manifest.editor_url).toBe('https://plain.example.net/editor/');
    expect(await fs.readFile(path.join(outDir, 'CNAME'), 'utf8')).toBe('plain.example.net\n');
  });

  it('keeps dist/editor/ across API rebuilds while removing stale API output', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');
    await fs.mkdir(dataDir, { recursive: true });
    await fs.mkdir(path.join(outDir, 'v1', 'works'), { recursive: true });
    await fs.mkdir(path.join(outDir, 'editor', 'assets'), { recursive: true });
    await fs.writeFile(path.join(outDir, 'editor', 'index.html'), '<html>editor</html>', 'utf8');
    await fs.writeFile(path.join(outDir, 'v1', 'works', 'stale.json'), '{}', 'utf8');

    await buildStaticApi({ instance: INSTANCE, dataDir, outDir, commitSha: 'abc1234', generatedAt: '2026-12-07T00:00:00Z' });

    expect(await fs.readFile(path.join(outDir, 'editor', 'index.html'), 'utf8')).toBe('<html>editor</html>');
    await expect(fs.access(path.join(outDir, 'v1', 'works', 'stale.json'))).rejects.toThrow();
    expect(JSON.parse(await fs.readFile(path.join(outDir, 'v1/index.json'), 'utf8')).base_url).toBe(
      'https://facts.example.org',
    );
  });

  it('keeps an editor published under another path, and only that, across API rebuilds', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');
    await fs.mkdir(dataDir, { recursive: true });
    await fs.mkdir(path.join(outDir, 'tools', 'editor'), { recursive: true });
    await fs.mkdir(path.join(outDir, 'editor'), { recursive: true });
    await fs.writeFile(path.join(outDir, 'tools', 'editor', 'index.html'), '<html>editor</html>', 'utf8');
    await fs.writeFile(path.join(outDir, 'tools', 'stale.txt'), 'stale', 'utf8');
    await fs.writeFile(path.join(outDir, 'editor', 'index.html'), '<html>stale</html>', 'utf8');

    await buildStaticApi({
      instance: { ...INSTANCE, editorBasePath: '/tools/editor/' },
      dataDir,
      outDir,
      commitSha: 'abc1234',
      generatedAt: '2026-12-07T00:00:00Z',
    });

    expect(await fs.readFile(path.join(outDir, 'tools', 'editor', 'index.html'), 'utf8')).toBe('<html>editor</html>');
    await expect(fs.access(path.join(outDir, 'tools', 'stale.txt'))).rejects.toThrow();
    // The default path is no longer the editor's: what sits there is stale output
    await expect(fs.access(path.join(outDir, 'editor'))).rejects.toThrow();
    expect(editorOutputDir({ ...INSTANCE, editorBasePath: '/tools/editor/' })).toBe('tools/editor');
  });

  it('accepts sealed JWE/age blocks in YAML and strips them from every public output', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');

    await writeYaml(dataDir, 'works/2023/sealed-song.yaml', {
      id: 'sealed-song',
      kind: 'work',
      work_type: 'single',
      title: '密封作品',
      release_date: '2023',
      sources: [{ label: '官方', url: 'https://example.com/song' }],
      _private_sealed: SEALED_AGE,
    });
    await writeYaml(dataDir, 'events/concerts/china/hong-kong/2026-hk-live.yaml', {
      id: '2026-hk-live',
      kind: 'concert',
      concert_type: 'solo_live',
      title: '2026 香港专场',
      date: '2026',
      location: { region_code: 'CN', region_name: '中国', city_name: '香港' },
      sources: [{ label: '官宣', url: 'https://example.com/live' }],
      _private_sealed: SEALED_JWE,
    });
    await writeYaml(dataDir, 'events/timeline/2024/sealed-event.yaml', {
      id: 'sealed-event',
      kind: 'event',
      event_type: 'milestone',
      title: '里程碑',
      date: '2024-05',
      sources: [{ label: '公告', url: 'https://example.com/event' }],
      _private_sealed: SEALED_JWE,
    });
    await writeYaml(dataDir, 'characters/main/sealed-character.yaml', {
      id: 'sealed-character',
      kind: 'character',
      name: '密封角色',
      sources: [{ label: '设定', url: 'https://example.com/character' }],
      _private_sealed: SEALED_JWE,
    });
    await writeYaml(dataDir, 'glossary/lore/sealed-term.yaml', {
      id: 'sealed-term',
      kind: 'glossary',
      term: '密封术语',
      category: 'lore',
      definition: '仅用于验证密文剥离。',
      sources: [{ label: '考据', url: 'https://example.com/term' }],
      _private_sealed: SEALED_AGE,
    });

    const report = await validateDataDirectory(dataDir);
    expect(report.valid).toBe(true);
    expect(report.records).toHaveLength(5);

    const summary = await buildStaticApi({ instance: INSTANCE, dataDir, outDir, commitSha: 'abc1234', generatedAt: '2026-12-07T00:00:00Z' });
    expect(summary.total).toBe(5);

    // Every public JSON file (item, collection, tree, timeline, search) must be free of
    // both internal keys and the ciphertext itself. Published JSON Schemas are excluded:
    // they document the authoring format, which legitimately declares these optional keys.
    const publicFiles = await listJsonFiles(path.join(outDir, 'v1'), ['schemas']);
    expect(publicFiles.length).toBeGreaterThan(10);
    for (const file of publicFiles) {
      const text = await fs.readFile(file, 'utf8');
      expect(text, path.relative(outDir, file)).not.toContain('_governance');
      expect(text, path.relative(outDir, file)).not.toContain('_private_sealed');
      expect(text, path.relative(outDir, file)).not.toContain(SEALED_JWE.ciphertext);
      expect(text, path.relative(outDir, file)).not.toContain(SEALED_AGE.ciphertext);
    }
    const openapiText = await fs.readFile(path.join(outDir, 'openapi.json'), 'utf8');
    expect(openapiText).not.toContain('ciphertext');
  });

  it('rejects plaintext _private with PLAINTEXT_PRIVATE_FORBIDDEN and malformed sealed blocks', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');

    await writeYaml(dataDir, 'works/2023/leaky-song.yaml', {
      id: 'leaky-song',
      kind: 'work',
      work_type: 'single',
      title: '夹带明文私有数据',
      release_date: '2023-01-01',
      _private: { note: '不应入库的明文' },
    });
    await writeYaml(dataDir, 'works/2023/bad-seal.yaml', {
      id: 'bad-seal',
      kind: 'work',
      work_type: 'single',
      title: '非法密文',
      release_date: '2023-01-01',
      _private_sealed: { format: 'age', kid: 'k1', ciphertext: 'this is plaintext with spaces' },
    });
    await writeYaml(dataDir, 'works/2023/extra-seal.yaml', {
      id: 'extra-seal',
      kind: 'work',
      work_type: 'single',
      title: '密封块多余字段',
      release_date: '2023-01-01',
      _private_sealed: { ...SEALED_JWE, plaintext: 'x'.repeat(20) },
    });

    const report = await validateDataDirectory(dataDir, { requireMergeReady: false });
    expect(report.valid).toBe(false);

    const leak = report.errors.filter((e) => e.code === 'PLAINTEXT_PRIVATE_FORBIDDEN');
    expect(leak).toHaveLength(1);
    expect(leak[0].file).toBe('works/2023/leaky-song.yaml');
    expect(leak[0].message).toContain('_private_sealed');
    expect(report.errors.filter((e) => e.file === 'works/2023/leaky-song.yaml')).toHaveLength(1);

    const schemaErrors = report.errors.filter((e) => e.code === 'SCHEMA_ERROR');
    expect(schemaErrors.map((e) => e.file).sort()).toEqual([
      'works/2023/bad-seal.yaml',
      'works/2023/extra-seal.yaml',
    ]);
    expect(schemaErrors.some((e) => e.message.includes('_private_sealed.ciphertext'))).toBe(true);
  });

  it('rejects HK/TW/MO region codes wherever the file sits (REGION_NOT_UNIFIED), while CN under china/ passes', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const concert = (id: string, region_code: string) => ({
      id,
      kind: 'concert',
      concert_type: 'solo_live',
      title: '统一归入测试演出',
      status: 'completed',
      date: '2025-08-15',
      location: { region_code, region_name: '测试地区', city_name: '测试城市' },
      sources: [{ id: 'official', label: '官方公告', url: 'https://example.com/live' }],
    });
    await writeYaml(dataDir, 'events/concerts/asia/hong-kong/2025-probe-hk.yaml', concert('2025-probe-hk', 'HK'));
    await writeYaml(dataDir, 'events/concerts/japan/taipei/2025-probe-tw.yaml', concert('2025-probe-tw', 'TW'));
    await writeYaml(dataDir, 'events/concerts/other/macau/2025-probe-mo.yaml', concert('2025-probe-mo', 'MO'));
    await writeYaml(dataDir, 'events/concerts/china/hong-kong/2025-probe-cn.yaml', concert('2025-probe-cn', 'CN'));

    const report = await validateDataDirectory(dataDir, { requireMergeReady: true });

    // The directory rule alone only forbids the well-known top-level names; the
    // code must be rejected no matter which directory the file was placed in
    expect(report.valid).toBe(false);
    expect(report.errors.map((e) => [e.file, e.code])).toEqual([
      ['events/concerts/asia/hong-kong/2025-probe-hk.yaml', 'REGION_NOT_UNIFIED'],
      ['events/concerts/japan/taipei/2025-probe-tw.yaml', 'REGION_NOT_UNIFIED'],
      ['events/concerts/other/macau/2025-probe-mo.yaml', 'REGION_NOT_UNIFIED'],
    ]);
    expect(report.records.map((r) => r.fact.id)).toEqual(['2025-probe-cn']);
  });

  it('field_sources: valid references pass, broken ones fail with BROKEN_SOURCE_REF', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');

    await writeYaml(dataDir, 'glossary/terminology/cited.yaml', {
      id: 'cited',
      kind: 'glossary',
      term: '有引用的术语',
      category: 'terminology',
      definition: '字段级引用均指向已声明的 sources[].id。',
      sources: [{ id: 'official-doc', label: '官方说明', url: 'https://example.com/doc' }],
      field_sources: { definition: ['official-doc'], term: ['official-doc'] },
    });
    await writeYaml(dataDir, 'glossary/terminology/broken.yaml', {
      id: 'broken',
      kind: 'glossary',
      term: '引用断裂的术语',
      category: 'terminology',
      definition: '引用了未声明 id 的来源。',
      sources: [{ label: '没有 id 的来源', url: 'https://example.com/doc' }],
      field_sources: { definition: ['missing-source'], term: ['also-missing'] },
    });

    const report = await validateDataDirectory(dataDir, { requireMergeReady: false });
    expect(report.valid).toBe(false);

    const brokenRefs = report.errors.filter((e) => e.code === 'BROKEN_SOURCE_REF');
    expect(brokenRefs).toHaveLength(2);
    expect(brokenRefs.every((e) => e.file === 'glossary/terminology/broken.yaml')).toBe(true);
    expect(brokenRefs.map((e) => e.message).join('\n')).toContain('"missing-source"');
    expect(brokenRefs.map((e) => e.message).join('\n')).toContain('"also-missing"');
    // No secondary errors: the cited entry is clean and the broken one only fails on its references
    expect(report.errors.filter((e) => e.file === 'glossary/terminology/cited.yaml')).toHaveLength(0);
    expect(report.errors).toHaveLength(2);
  });

  it('validates revisions and discussion_url shapes', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');

    await writeYaml(dataDir, 'glossary/terminology/bad-revision.yaml', {
      id: 'bad-revision',
      kind: 'glossary',
      term: '修订记录非法',
      category: 'terminology',
      definition: '修订日期不是日历日期。',
      revisions: [{ date: '2024-02-30', reason: '修正' }],
    });
    await writeYaml(dataDir, 'glossary/terminology/bad-discussion.yaml', {
      id: 'bad-discussion',
      kind: 'glossary',
      term: '讨论链接非法',
      category: 'terminology',
      definition: 'discussion_url 不是 URL。',
      discussion_url: 'not-a-url',
    });

    const report = await validateDataDirectory(dataDir, { requireMergeReady: false });
    expect(report.valid).toBe(false);
    expect(report.errors).toHaveLength(2);
    expect(report.errors.some((e) => e.message.includes('revisions.0.date'))).toBe(true);
    expect(report.errors.some((e) => e.message.includes('discussion_url'))).toBe(true);
  });

  it('blocks non-ready internal _governance entries from merging/building', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');

    await writeYaml(dataDir, 'works/2024/draft-song.yaml', {
      id: 'draft-song',
      kind: 'work',
      work_type: 'single',
      title: '待核实曲目',
      release_date: '2024-01-01',
      _governance: {
        readiness: 'needs_review',
        notes: '等待补充官方出处',
      },
    });

    const strictReport = await validateDataDirectory(dataDir, {
      requireMergeReady: true,
    });
    expect(strictReport.valid).toBe(false);
    expect(strictReport.errors.some((e) => e.code === 'NOT_MERGE_READY')).toBe(true);

    const draftReport = await validateDataDirectory(dataDir, {
      requireMergeReady: false,
    });
    expect(draftReport.valid).toBe(true);
    expect(draftReport.warnings.some((w) => w.code === 'NOT_MERGE_READY')).toBe(true);
  });

  it('rejects impossible calendar dates and broken cross-references', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');

    await writeYaml(dataDir, 'events/timeline/2023/bad-date.yaml', {
      id: 'bad-date',
      kind: 'event',
      event_type: 'activity',
      title: '非法日期',
      date: '2023-02-30',
    });

    await writeYaml(dataDir, 'events/timeline/2024/collab.yaml', {
      id: 'collab',
      kind: 'event',
      event_type: 'collaboration',
      title: '联动',
      date: '2024-01-01',
      related_works: ['missing-work'],
    });

    const report = await validateDataDirectory(dataDir);
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === 'SCHEMA_ERROR')).toBe(true);
    expect(report.errors.some((e) => e.code === 'BROKEN_REFERENCE')).toBe(true);
  });
});

describe('applyMutation', () => {
  it('forces volunteers to PR mode (allowing needs_review) and rejects non-ready direct commits', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    await fs.mkdir(dataDir, { recursive: true });

    const volRes = await applyMutation(dataDir, {
      action: 'upsert',
      mode: 'direct',
      actor: { sub: 'u1', name: 'volunteer-a', role: 'volunteer' },
      fact: {
        id: 'term-a',
        kind: 'glossary',
        term: '术语 A',
        category: 'terminology',
        definition: '定义文本',
        _governance: { readiness: 'needs_review', notes: '志愿者草稿' },
      },
    });
    expect(volRes.deliveryMode).toBe('pr');
    expect(volRes.targetRelativePath).toBe('data/glossary/terminology/term-a.yaml');

    // Clean out volunteer PR item from working tree before testing maintainer direct commit
    await fs.rm(path.join(dataDir, 'glossary/terminology/term-a.yaml'));

    await expect(
      applyMutation(dataDir, {
        action: 'upsert',
        mode: 'direct',
        actor: { sub: 'u2', name: 'maintainer-b', role: 'maintainer' },
        fact: {
          id: 'term-draft',
          kind: 'glossary',
          term: '草稿',
          category: 'terminology',
          definition: '未就绪不应直接推 main',
          _governance: { readiness: 'draft' },
        },
      }),
    ).rejects.toThrow(/NOT_MERGE_READY|Validation failed/);

    const mntRes = await applyMutation(dataDir, {
      action: 'upsert',
      mode: 'direct',
      actor: { sub: 'u2', name: 'maintainer-b', role: 'maintainer' },
      path_hint: { region: 'china', city: 'hong-kong' },
      fact: {
        id: '2026-hk-live',
        kind: 'concert',
        concert_type: 'solo_live',
        status: 'announced',
        title: '2026 香港专场',
        date: '2026-06-01',
        location: {
          region_code: 'CN',
          region_name: '中国',
          city_name: '香港',
        },
        _private_sealed: SEALED_JWE,
      },
    });
    expect(mntRes.deliveryMode).toBe('direct');
    expect(mntRes.targetRelativePath).toBe(
      'data/events/concerts/china/hong-kong/2026-hk-live.yaml',
    );
    // Sealed blocks are persisted verbatim in the repository YAML...
    const written = await fs.readFile(
      path.join(dataDir, 'events/concerts/china/hong-kong/2026-hk-live.yaml'),
      'utf8',
    );
    expect(written).toContain('_private_sealed');

    // ...while plaintext `_private` never passes the mutation envelope
    await expect(
      applyMutation(dataDir, {
        action: 'upsert',
        mode: 'direct',
        actor: { sub: 'u2', name: 'maintainer-b', role: 'maintainer' },
        fact: {
          id: 'leaky-term',
          kind: 'glossary',
          term: '明文',
          category: 'terminology',
          definition: '不应通过',
          _private: { note: 'plaintext' },
        },
      }),
    ).rejects.toThrow();
  });
});

describe('templates', () => {
  it('ship one schema-valid, citation-ready example per entity kind', async () => {
    const dir = fileURLToPath(new URL('../templates/', import.meta.url));
    const files = (await fs.readdir(dir)).filter((name) => name.endsWith('.template.yaml')).sort();
    expect(files).toHaveLength(INFOBOX_KINDS.length);

    const seenKinds = new Set<string>();
    for (const file of files) {
      const text = await fs.readFile(path.join(dir, file), 'utf8');
      const fact = AnyFactSchema.parse(parseYaml(text));
      seenKinds.add(fact.kind);

      // The first source carries an id so the commented field_sources example binds to it
      expect(fact.sources?.[0]?.id, file).toMatch(SLUG_REGEX);
      // Wikidata-style fields are documented as commented-out guidance, never as active keys
      for (const field of ['field_sources', 'discussion_url', '_private_sealed', 'revisions']) {
        expect(text, `${file}: ${field}`).toContain(`# ${field}`);
        expect(fact, `${file}: ${field}`).not.toHaveProperty(field);
      }
      // The project ships no instance: an example names neither a deployment nor whom it serves
      expect(text, `${file}: instance`).not.toMatch(/ChiliChill|livewith|github\.com\/(?!<owner>)[\w-]+\/[\w.-]+/);
    }
    expect([...seenKinds].sort()).toEqual([...INFOBOX_KINDS].sort());
  });
});

describe('infobox-spec', () => {
  const allFields = (kind: FactKind): readonly InfoboxFieldSpec[] =>
    getInfoboxSpec(kind).sections.flatMap((section) => section.fields);

  /** Property names of the object behind a Zod node, unwrapping wrappers, arrays and refinements. */
  function shapeOf(node: z.ZodTypeAny | undefined): string[] {
    let current = node;
    for (let guard = 0; guard < 8 && current; guard++) {
      if (current instanceof z.ZodObject) return Object.keys(current.shape);
      if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
        current = current.unwrap();
      } else if (current instanceof z.ZodDefault) {
        current = current.removeDefault();
      } else if (current instanceof z.ZodArray) {
        current = current.element;
      } else if (current instanceof z.ZodEffects) {
        current = current._def.schema;
      } else {
        break;
      }
    }
    return [];
  }

  /** Enumerated values behind a Zod node, unwrapping optional/default wrappers. */
  function enumValuesOf(node: z.ZodTypeAny | undefined): string[] {
    let current = node;
    for (let guard = 0; guard < 4 && current; guard++) {
      if (current instanceof z.ZodEnum) return current.options;
      if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
        current = current.unwrap();
      } else if (current instanceof z.ZodDefault) {
        current = current.removeDefault();
      } else {
        break;
      }
    }
    return [];
  }

  it('covers all 5 entity kinds with header, badge and path metadata', () => {
    expect([...INFOBOX_KINDS].sort()).toEqual(Object.keys(FACT_SCHEMAS_BY_KIND).sort());
    for (const kind of INFOBOX_KINDS) {
      const spec = getInfoboxSpec(kind);
      const keys = allFields(kind).map((field) => field.key);
      expect(spec.kind, kind).toBe(kind);
      expect(spec.label.length, kind).toBeGreaterThan(0);
      expect(keys, kind).toContain(spec.titleField);
      expect(keys, kind).toContain(spec.badgeField);
      if (spec.statusField) expect(keys, kind).toContain(spec.statusField);
      expect(spec.pathConvention, kind).toContain('<id>.yaml');
      expect(spec.sections.length, kind).toBeGreaterThanOrEqual(4);
      expect(flattenInfoboxFields(spec).length, kind).toBeGreaterThan(10);
    }
    // The three widget families the editor needs are all declared
    const widgets = new Set(INFOBOX_KINDS.flatMap((kind) => allFields(kind).map((field) => field.widget)));
    for (const widget of [
      'text',
      'select',
      'fuzzy-date',
      'slug',
      'textarea',
      'tags',
      'region-city',
      'coordinates',
      'credits-table',
      'platforms-table',
      'setlist-table',
      'sources-table',
      'traits-map',
      'revisions-table',
      'entity-ref',
    ]) {
      expect(widgets.has(widget as never), widget).toBe(true);
    }
  });

  it('describes every content-schema field (and nothing else) for each kind', () => {
    for (const kind of INFOBOX_KINDS) {
      const schemaKeys = Object.keys((FACT_SCHEMAS_BY_KIND[kind] as z.ZodObject<any>).shape);
      const fields = allFields(kind);
      const specKeys = fields.map((field) => field.key.split('.')[0]);
      expect([...new Set(specKeys)].sort(), kind).toEqual(schemaKeys.sort());

      for (const field of fields) {
        expect(INFOBOX_WIDGETS, `${kind}.${field.key}`).toContain(field.widget);
        expect(resolveFieldSchema(kind, field.key), `${kind}.${field.key}`).toBeDefined();
        expect(field.label.length, `${kind}.${field.key}`).toBeGreaterThan(0);
        for (const column of field.columns ?? []) {
          expect(CELL_WIDGETS as readonly string[], `${kind}.${column.key}`).toContain(column.widget);
          expect(resolveFieldSchema(kind, column.key), `${kind}.${column.key}`).toBeDefined();
        }
        if (field.widget.endsWith('-table') || field.widget === 'coordinates') {
          // Non-vacuous on purpose: a table declared without columns renders rows with no inputs
          expect(field.columns?.length ?? 0, `${kind}.${field.key}`).toBeGreaterThan(0);
          expect(
            field.columns!.map((column) => column.key.slice(field.key.length + 1)).sort(),
            `${kind}.${field.key}`,
          ).toEqual(shapeOf(resolveFieldSchema(kind, field.key)).sort());
        } else {
          expect(field.columns, `${kind}.${field.key}`).toBeUndefined();
        }
      }

      // Every row and every dotted sub-field is declared exactly once; dotted keys
      // only exist for objects edited property by property (`_governance`, `_private_sealed`)
      // and for table columns.
      const rowKeys = fields.filter((field) => !field.key.includes('.')).map((field) => field.key);
      expect(new Set(rowKeys).size, kind).toBe(rowKeys.length);
      const dottedKeys = fields.flatMap((field) => [field.key, ...(field.columns ?? []).map((c) => c.key)])
        .filter((key) => key.includes('.'));
      expect(new Set(dottedKeys).size, kind).toBe(dottedKeys.length);
      for (const parent of ['_governance', '_private_sealed']) {
        expect(fields.some((field) => field.key === parent), `${kind}.${parent}`).toBe(false);
        expect(shapeOf(resolveFieldSchema(kind, parent)).sort(), `${kind}.${parent}`).toEqual(
          fields.filter((field) => field.key.startsWith(`${parent}.`)).map((field) => field.key.slice(parent.length + 1)).sort(),
        );
      }
    }
  });

  it('derives select options and required flags from the content schema', () => {
    for (const kind of INFOBOX_KINDS) {
      for (const field of allFields(kind)) {
        if (field.widget === 'select') {
          const node = resolveFieldSchema(kind, field.key)!;
          // `kind` is a literal per fact schema; the editor's kind switch offers all five
          const values = field.key === 'kind' ? [...INFOBOX_KINDS] : enumValuesOf(node);
          expect(field.options?.map((option) => option.value), `${kind}.${field.key}`).toEqual(values);
          expect(field.options?.every((option) => option.label.length > 0), `${kind}.${field.key}`).toBe(true);
        }
        if (field.columns) continue;
        expect(field.required, `${kind}.${field.key}`).toBe(resolveFieldSchema(kind, field.key)?.isOptional() === false);
      }
    }
    expect(INFOBOX_SPECS.work.sections[0].fields.find((f) => f.key === 'title')?.required).toBe(true);
    expect(INFOBOX_SPECS.concert.sections[2].fields.find((f) => f.key === 'location')?.required).toBe(true);
    expect(INFOBOX_SPECS.work.sections[0].fields.find((f) => f.key === 'aliases')?.required).toBe(false);
  });

  it('keeps governance, sealed and revision data out of Infobox projection while core facts stay projectable', () => {
    for (const kind of INFOBOX_KINDS) {
      const spec = getInfoboxSpec(kind);
      const fields = allFields(kind);
      const projectable = fields.filter((field) => field.infoboxProjectable).map((field) => field.key);
      const internal = fields.filter((field) => !field.infoboxProjectable).map((field) => field.key);

      // Core facts — identity, header and citations — are projectable
      for (const core of ['id', 'kind', 'sources', 'field_sources', spec.titleField, spec.badgeField]) {
        expect(projectable, `${kind}.${core}`).toContain(core);
      }
      // Only process, governance and sealed data is held back
      expect(internal.filter((key) => key.startsWith('_private_sealed.')), kind).toHaveLength(3);
      expect(internal.filter((key) => key.startsWith('_governance.')), kind).toHaveLength(4);
      expect(internal.filter((key) => !key.startsWith('_')), kind).toEqual([
        'discussion_url',
        'updated_at',
        'revisions',
      ]);

      const internalSection = spec.sections.find((section) => section.id === 'internal');
      expect(internalSection?.infoboxProjectable, kind).toBe(false);
      expect(internalSection?.fields.every((field) => !field.infoboxProjectable), kind).toBe(true);
    }
  });

  it('maps Zod issue paths, including table row indexes, back to their Infobox field', () => {
    expect(findInfoboxFieldForPath('work', ['sources', 2, 'url'])?.key).toBe('sources');
    expect(findInfoboxFieldForPath('work', ['credits', 0, 'names', 1])?.key).toBe('credits');
    expect(findInfoboxFieldForPath('work', ['_governance', 'notes'])?.key).toBe('_governance.notes');
    expect(findInfoboxFieldForPath('concert', ['location', 'city_name'])?.key).toBe('location');
    expect(findInfoboxFieldForPath('work', ['kind'])?.key).toBe('kind');
    expect(findInfoboxFieldForPath('work', ['unknown', 'x'])).toBeUndefined();
    expect(findInfoboxFieldForPath('work', [])).toBeUndefined();
  });

  it('stays consistent with AnyFactSchema for a sample of each kind', () => {
    const samples: Record<FactKind, unknown> = {
      work: { id: 'w', kind: 'work', work_type: 'single', title: 'W', release_date: '2024' },
      concert: {
        id: 'c',
        kind: 'concert',
        concert_type: 'festival',
        title: 'C',
        date: '2024-06',
        location: { region_code: 'CN', region_name: '中国', city_name: '上海' },
      },
      event: { id: 'e', kind: 'event', event_type: 'award', title: 'E', date: '2024' },
      character: { id: 'h', kind: 'character', name: 'H' },
      glossary: { id: 'g', kind: 'glossary', term: 'G', category: 'lore', definition: 'D' },
    };
    for (const kind of INFOBOX_KINDS) {
      const parsed = AnyFactSchema.parse(samples[kind]) as Record<string, unknown>;
      const spec = getInfoboxSpec(kind);
      expect(parsed[spec.titleField], kind).toBeTruthy();
      expect(parsed[spec.badgeField], kind).toBeTruthy();
    }
  });
});
