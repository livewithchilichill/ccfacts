import { createElement, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { unpackPublicFact } from '../editor/src/lib/api.js';
import {
  CITY_SUGGESTIONS,
  concertPathHint,
  isForbiddenRegionCode,
  REGION_OPTIONS,
  toSlug,
} from '../editor/src/lib/concert-location.js';
import {
  buildFileEditUrl,
  buildPrefilledCreateUrl,
  buildUploadUrl,
  PREFILLED_URL_SOFT_LIMIT,
} from '../editor/src/lib/community-pr.js';
import { describeIssue, normalizeWorkerUrl, submitUpsert } from '../editor/src/lib/dashboard-client.js';
import {
  createDefaultDraft,
  deletePath,
  getPath,
  orderLikeSpec,
  pruneUndefined,
  setPath,
  type Draft,
} from '../editor/src/lib/draft.js';
import {
  buildReadyMessage,
  isTrustedHandshakeOrigin,
  parseEditorInitMessage,
  parseEditorResultMessage,
} from '../editor/src/lib/handshake.js';
import {
  filterSearchItems,
  kindsForRef,
  parseSearchItems,
  type SearchItem,
} from '../editor/src/lib/search.js';
import { analyzeDraft, isRowLevelIssue } from '../editor/src/lib/validation.js';
import { flattenInfoboxFields, getInfoboxSpec, INFOBOX_KINDS, type InfoboxFieldSpec } from '../src/infobox-spec.js';
import { InstanceConfigSchema, repositoryUrl } from '../src/instance.js';
import { resolveTargetRelativePath } from '../src/paths.js';
import { AnyFactSchema, type FactKind } from '../src/schema.js';
import { INSTANCE_FIXTURE as instanceFixture } from './fixtures/instance.js';

/**
 * The instance this test build of the editor is made for. A real build gets it
 * injected as the constant `__CCFACTS_INSTANCE__`; here it is a global of that name.
 */
const INSTANCE = InstanceConfigSchema.parse(instanceFixture);
const REPOSITORY_URL = repositoryUrl(INSTANCE);

afterEach(() => {
  vi.unstubAllGlobals();
});

const COMPLETE: Record<FactKind, Draft> = {
  work: {
    ...createDefaultDraft('work'),
    id: 'sample-song',
    title: '示例单曲',
    release_date: '2024-05-01',
    credits: [{ role: '作曲', names: ['ChiliChill'] }],
    platforms: [{ platform: 'Bilibili', url: 'https://www.bilibili.com/video/BV1' }],
    sources: [{ id: 'official', label: '官方发布页', url: 'https://example.com/song' }],
    field_sources: { release_date: ['official'] },
    revisions: [{ date: '2024-06-01', field: 'release_date', previous_value: '2024-04-30', reason: '官方更正' }],
    discussion_url: 'https://github.com/livewithchilichill/ccfacts/issues/7',
  },
  concert: {
    ...createDefaultDraft('concert'),
    id: '2026-sh-live',
    title: '2026 上海专场',
    date: '2026-07-01',
    city_id: 'shanghai',
    location: { region_code: 'CN', region_name: '中国', city_name: '上海', venue: '示例场地' },
    setlist: [{ order: 1, title: '示例单曲', work_id: 'sample-song' }],
    sources: [{ label: '官宣', url: 'https://example.com/live' }],
  },
  event: {
    ...createDefaultDraft('event'),
    id: '2024-collab',
    title: '联动',
    date: '2024-10',
    sources: [{ label: '官方公告', url: 'https://example.com/announcement' }],
  },
  character: {
    ...createDefaultDraft('character'),
    id: 'hero',
    name: '示例角色',
    first_appearance_date: '2023',
    traits: { 设定来源: 'MV' },
    sources: [{ label: '官方设定', url: 'https://example.com/lore' }],
  },
  glossary: {
    ...createDefaultDraft('glossary'),
    id: 'term-a',
    term: '术语',
    category: 'terminology',
    definition: '定义',
    sources: [{ label: '考据', url: 'https://example.com/research' }],
  },
};

function sampleIndex(): SearchItem[] {
  const item = (id: string, kind: SearchItem['kind'], title: string, aliases: string[] = []): SearchItem => ({
    id,
    kind,
    title,
    aliases,
    date: '2024',
    tags: [],
    summary: '',
    endpoint: `/v1/${kind === 'work' ? 'works' : `${kind}s`}/${id}.json`,
  });
  return [
    item('sample-song', 'work', '示例单曲', ['Sample Song']),
    item('sample-album', 'work', '示例专辑'),
    item('hero', 'character', '示例角色', ['小雄']),
    item('2024-collab', 'event', '联动活动'),
  ];
}

const fieldOf = (kind: FactKind, key: string): InfoboxFieldSpec => {
  const field = getInfoboxSpec(kind).sections.flatMap((section) => section.fields).find((f) => f.key === key);
  if (!field) throw new Error(`infobox-spec has no ${kind}.${key}`);
  return field;
};

describe('editor draft helpers', () => {
  it('starts every kind with a valid enumeration choice', () => {
    for (const kind of INFOBOX_KINDS) {
      const draft = createDefaultDraft(kind);
      expect(draft.kind, kind).toBe(kind);
      for (const field of flattenInfoboxFields(getInfoboxSpec(kind))) {
        if (field.widget === 'select' && field.key !== 'kind' && draft[field.key] !== undefined) {
          expect(field.options?.map((option) => option.value), `${kind}.${field.key}`).toContain(draft[field.key]);
        }
      }
    }
    expect(createDefaultDraft('concert').location).toEqual({ region_code: 'CN', region_name: '中国', city_name: '' });
  });

  it('reads, writes and deletes dotted paths immutably', () => {
    const draft = createDefaultDraft('work');
    const nested = setPath(draft, '_governance.notes', '待复核');
    expect(getPath(nested, '_governance.notes')).toBe('待复核');
    expect(draft).not.toHaveProperty('_governance');

    const withNames = setPath(draft, 'credits.0.names', ['A', 'B']);
    expect(getPath(withNames, 'credits.0.names')).toEqual(['A', 'B']);
    expect(draft.credits).toEqual([]);

    // Deleting the last leaf of an object removes the empty parent
    expect(deletePath(nested, '_governance.notes')).not.toHaveProperty('_governance');
    expect(getPath(deletePath(withNames, 'credits'), 'credits')).toBeUndefined();
    expect(getPath({ a: { b: null } }, 'a.b.c')).toBeUndefined();
  });

  it('orders YAML like the Infobox and drops undefined values', () => {
    const draft = { title: 'T', kind: 'work', id: 'x', release_date: '2024', summary: undefined, extra: 1 } as Draft;
    const ordered = orderLikeSpec(pruneUndefined(draft), 'work');
    expect(Object.keys(ordered).slice(0, 3)).toEqual(['id', 'kind', 'title']);
    expect(Object.keys(ordered).at(-1)).toBe('extra');
    expect(ordered).not.toHaveProperty('summary');
  });
});

describe('analyzeDraft (client-side mirror of the repository gate)', () => {
  it('routes schema issues to their Infobox rows', () => {
    const analysis = analyzeDraft(createDefaultDraft('work'));
    expect(analysis.valid).toBe(false);
    expect(analysis.issues.map((issue) => issue.key).sort()).toEqual(['id', 'release_date', 'title']);
    // One clear message per blank required field, not one per failing check
    expect(analysis.issues.every((issue) => /必填/.test(issue.message))).toBe(true);
    expect(analysis).not.toHaveProperty('fact');
    // Blank fields are left out of the preview instead of being serialized as empty strings
    expect(analysis.normalizedInput).not.toHaveProperty('id');
    expect(analysis.normalizedInput).not.toHaveProperty('title');
    expect(analysis.normalizedInput.kind).toBe('work');
  });

  it('describes empty lists and out-of-range numbers in plain language', () => {
    const issues = analyzeDraft({ ...COMPLETE.work, credits: [{ role: '作曲', names: [] }], track_number: 0 }).issues;
    expect(issues.map((issue) => issue.message)).toEqual(['数值必须大于 0', '至少填写 1 项']);
  });

  it('translates common Zod failures into actionable Chinese guidance', () => {
    const draft: Draft = {
      ...createDefaultDraft('work'),
      id: 'Bad_ID',
      title: '标题',
      release_date: '2023-02-30',
      discussion_url: 'not-a-url',
      work_type: 'nope',
    };
    const issues = analyzeDraft(draft).issues;
    const text = (key: string) => issues.find((issue) => issue.key === key)?.message ?? '';
    expect(text('id')).toMatch(/kebab-case/);
    expect(issues.filter((issue) => issue.key === 'id')).toHaveLength(1);
    expect(text('release_date')).toMatch(/日历日期/);
    expect(text('discussion_url')).toMatch(/URL/);
    expect(text('work_type')).toMatch(/有效选项/);
  });

  it.each(INFOBOX_KINDS)('produces YAML for a complete %s that the real schema and path rules accept', (kind) => {
    const draft = COMPLETE[kind];
    const hint = kind === 'concert' ? concertPathHint(draft, '') : {};
    const analysis = analyzeDraft(draft, hint);
    expect(analysis.issues).toEqual([]);
    expect(analysis.valid).toBe(true);
    expect(analysis.missingSources).toBe(false);

    const yaml = stringifyYaml(orderLikeSpec(pruneUndefined(analysis.fact as Draft), kind), { lineWidth: 100 });
    const reparsed = AnyFactSchema.parse(parseYaml(yaml));
    expect(reparsed).toEqual(analysis.fact);
    expect(resolveTargetRelativePath(reparsed, hint)).toBe(analysis.repoPath);
  });

  it('computes the expected repository path for each kind', () => {
    const path = (kind: FactKind, hint = {}) => analyzeDraft(COMPLETE[kind], hint).repoPath;
    expect(path('work')).toBe('works/2024/sample-song.yaml');
    expect(path('work', { group: 'albums/demo' })).toBe('works/albums/demo/sample-song.yaml');
    expect(path('concert', concertPathHint(COMPLETE.concert, ''))).toBe('events/concerts/china/shanghai/2026-sh-live.yaml');
    expect(path('event')).toBe('events/timeline/2024/2024-collab.yaml');
    expect(path('character')).toBe('characters/general/hero.yaml');
    expect(path('glossary')).toBe('glossary/terminology/term-a.yaml');
  });

  it('flags broken field-level citations on the field_sources row', () => {
    const analysis = analyzeDraft({ ...COMPLETE.work, field_sources: { release_date: ['missing-source'] } });
    expect(analysis.valid).toBe(false);
    expect(analysis.issues).toHaveLength(1);
    expect(analysis.issues[0]).toMatchObject({ code: 'BROKEN_SOURCE_REF', key: 'field_sources' });
    expect(analysis.issues[0].message).toContain('missing-source');
  });

  it('separates row-level issues from issues that belong inside a table cell', () => {
    const issues = analyzeDraft({ ...COMPLETE.work, sources: [{ label: '官方', url: 'not-a-url' }] }).issues;
    expect(issues.map((issue) => issue.path)).toEqual(['sources.0.url']);
    expect(issues.map((issue) => issue.key)).toEqual(['sources']);
    expect(issues.filter((issue) => isRowLevelIssue(issue, 'sources'))).toEqual([]);

    const nested = { code: 'custom', key: '_governance.notes', path: '_governance.notes', message: '' };
    expect(isRowLevelIssue(nested, '_governance.notes')).toBe(true);
    expect(isRowLevelIssue(nested, '_governance.readiness')).toBe(false);
  });

  it('rejects TW/HK/MO as region_code: greater China is always china/ with CN', () => {
    for (const code of ['HK', 'MO', 'TW']) {
      const analysis = analyzeDraft(
        { ...COMPLETE.concert, location: { region_code: code, region_name: '香港', city_name: '香港' } },
        {},
        { pathErrorKey: 'location' },
      );
      expect(analysis.valid, code).toBe(false);
      // The code itself is rejected, and without a valid region the path cannot resolve either
      expect(analysis.issues.map((issue) => issue.code), code).toEqual(['REGION_NOT_UNIFIED', 'PATH_ERROR']);
      expect(analysis.issues.every((issue) => issue.key === 'location'), code).toBe(true);
      expect(analysis.issues.every((issue) => isRowLevelIssue(issue, 'location')), code).toBe(true);
    }
    // Every other ISO code is unaffected
    const japan = analyzeDraft({ ...COMPLETE.concert, location: { region_code: 'JP', region_name: '日本', city_name: '东京' } }, { region: 'japan', city: 'tokyo' });
    expect(japan.valid).toBe(true);
    expect(japan.repoPath).toBe('events/concerts/japan/tokyo/2026-sh-live.yaml');
  });

  it('surfaces path errors instead of throwing when a concert has no city', () => {
    const analysis = analyzeDraft({
      ...COMPLETE.concert,
      city_id: undefined,
      location: { region_code: 'CN', region_name: '中国', city_name: '上海' },
    });
    expect(analysis.valid).toBe(false);
    expect(analysis.pathError).toMatch(/city/i);
    expect(analysis.repoPath).toBeUndefined();
  });
});

describe('concert region / city tiers', () => {
  it('always routes China to china/ and mirrors city_id as the city tier', () => {
    const draft = COMPLETE.concert;
    expect(concertPathHint(draft, 'japan')).toEqual({ region: 'china', city: 'shanghai' });

    const taipei = { ...draft, city_id: 'taipei' };
    expect(concertPathHint(taipei, 'taiwan')).toEqual({ region: 'china', city: 'taipei' });

    const japan = { ...draft, location: { region_code: 'JP', region_name: '日本' }, city_id: 'tokyo' };
    expect(concertPathHint(japan, 'japan')).toEqual({ region: 'japan', city: 'tokyo' });
    expect(concertPathHint(japan, '')).toEqual({ region: undefined, city: 'tokyo' });
  });

  it('never offers greater-China territories as regions', () => {
    expect(['TW', 'hk', 'MO'].every(isForbiddenRegionCode)).toBe(true);
    expect(['CN', 'JP', undefined].some(isForbiddenRegionCode)).toBe(false);
    expect(REGION_OPTIONS.some((option) => ['TW', 'HK', 'MO'].includes(option.code))).toBe(false);
    expect(REGION_OPTIONS.filter((option) => option.slug === 'china')).toHaveLength(1);
    expect(REGION_OPTIONS[0]).toMatchObject({ code: 'CN', slug: 'china' });

    const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    expect(REGION_OPTIONS.every((option) => slug.test(option.slug))).toBe(true);
    expect(CITY_SUGGESTIONS.every((city) => slug.test(city.slug))).toBe(true);
    expect(CITY_SUGGESTIONS.map((city) => city.slug)).toEqual(expect.arrayContaining(['hong-kong', 'macau', 'taipei']));
    expect(toSlug('  United States ')).toBe('united-states');
    expect(toSlug('日本')).toBe('');
  });
});

describe('community Pull Request links', () => {
  it('builds a prefilled create-file URL that round-trips indentation-sensitive YAML', () => {
    const yaml = 'id: sample-song\nkind: work\ncredits:\n  - role: 作曲\n    names:\n      - "A B"\ntitle: "x + y?z=1"&w\n';
    const url = buildPrefilledCreateUrl(REPOSITORY_URL, 'data/works/2024/sample-song.yaml', yaml);
    expect(url.startsWith(`${REPOSITORY_URL}/new/main?`)).toBe(true);

    const params = new URL(url).searchParams;
    expect(params.get('filename')).toBe('data/works/2024/sample-song.yaml');
    expect(params.get('value')).toBe(yaml);
    // Spaces travel as %20, never as "+", so indentation survives any decoder
    expect(url).toContain('%20');
    expect(new URL(url).searchParams.getAll('value')).toHaveLength(1);
  });

  it('links existing files to edit/upload pages', () => {
    expect(buildFileEditUrl(REPOSITORY_URL, 'data/works/2024/a b.yaml')).toBe(`${REPOSITORY_URL}/edit/main/data/works/2024/a%20b.yaml`);
    expect(buildUploadUrl(REPOSITORY_URL)).toBe(`${REPOSITORY_URL}/upload/main`);
    expect(buildPrefilledCreateUrl(REPOSITORY_URL, 'data/x.yaml', 'y'.repeat(PREFILLED_URL_SOFT_LIMIT)).length).toBeGreaterThan(
      PREFILLED_URL_SOFT_LIMIT,
    );
  });
});

describe('dashboard handshake', () => {
  const init = { type: 'ccfacts:editor:init', protocol: 1, workerUrl: 'https://worker.example/', token: 'jwt', mode: 'pr' };

  it('trusts only the dashboard of its instance and local dev servers', () => {
    const dashboard = INSTANCE.dashboardOrigin;
    if (dashboard === undefined) throw new Error('The fixture instance names a dashboard.');
    for (const trusted of [dashboard, 'http://localhost:5173', 'http://127.0.0.1:3000']) {
      expect(isTrustedHandshakeOrigin(trusted, dashboard), trusted).toBe(true);
    }
    for (const hostile of [`${dashboard}.evil.example`, 'https://evil.example', INSTANCE.dataOrigin, 'null', '']) {
      expect(isTrustedHandshakeOrigin(hostile, dashboard), hostile).toBe(false);
    }
    // Another instance's dashboard is nobody to this build
    expect(isTrustedHandshakeOrigin('https://dashboard.livewith.cc', dashboard)).toBe(false);
  });

  it('trusts no dashboard at all when the instance names none', () => {
    expect(isTrustedHandshakeOrigin('https://dashboard.example.org', undefined)).toBe(false);
    expect(isTrustedHandshakeOrigin('http://localhost:5173', undefined)).toBe(true);
  });

  it('accepts a well-formed init message and rejects everything else', () => {
    expect(parseEditorInitMessage(init)).toMatchObject({ workerUrl: 'https://worker.example/', token: 'jwt', mode: 'pr' });

    const broken = [
      null,
      'x',
      [],
      { ...init, type: 'ccfacts:editor:ready' },
      { ...init, protocol: 2 },
      { ...init, workerUrl: 'javascript:alert(1)' },
      { ...init, workerUrl: 'worker' },
      { ...init, token: '   ' },
      { ...init, mode: 'force' },
      { ...init, reason: 42 },
    ];
    for (const candidate of broken) {
      expect(parseEditorInitMessage(candidate), JSON.stringify(candidate)).toBeNull();
    }
  });

  it('round-trips result messages for the dashboard side', () => {
    expect(buildReadyMessage()).toEqual({ type: 'ccfacts:editor:ready', protocol: 1 });
    const ok = { type: 'ccfacts:editor:result', protocol: 1, ok: true, request_id: 'r1', delivery_mode: 'direct' };
    expect(parseEditorResultMessage(ok)).toMatchObject({ ok: true, request_id: 'r1', delivery_mode: 'direct' });
    expect(parseEditorResultMessage({ ...ok, request_id: '' })).toBeNull();
    expect(parseEditorResultMessage({ ...ok, delivery_mode: 'force' })).toBeNull();
    const failed = { type: 'ccfacts:editor:result', protocol: 1, ok: false, status: 403, error: 'denied', issues: [] };
    expect(parseEditorResultMessage(failed)).toMatchObject({ ok: false, status: 403, error: 'denied' });
    expect(parseEditorResultMessage({ type: 'ccfacts:editor:result', protocol: 1, ok: false })).toBeNull();
  });
});

describe('search index', () => {
  it('parses the published envelope defensively', () => {
    const raw = { api_version: 'v1', items: [{ id: 'a', kind: 'work', title: 'A', endpoint: '/v1/works/a.json' }] };
    expect(parseSearchItems(raw)).toEqual([
      { id: 'a', kind: 'work', title: 'A', aliases: [], date: null, tags: [], summary: '', endpoint: '/v1/works/a.json' },
    ]);
    expect(parseSearchItems({ items: [] })).toEqual([]);
    expect(parseSearchItems(null)).toBeNull();
    expect(parseSearchItems({ items: [{ id: 'a', kind: 'nope' }] })).toBeNull();
    expect(parseSearchItems('<html>404</html>')).toBeNull();
  });

  it('ranks matches and restricts them to the referenced kinds', () => {
    const items = sampleIndex();
    expect(filterSearchItems(items, 'sample-song').map((item) => item.id)).toEqual(['sample-song']);
    // Both start with the query; ties are broken alphabetically
    expect(filterSearchItems(items, 'sample').map((item) => item.id)).toEqual(['sample-album', 'sample-song']);
    expect(filterSearchItems(items, '小雄').map((item) => item.id)).toEqual(['hero']);
    expect(filterSearchItems(items, 'zzz')).toEqual([]);
    expect(filterSearchItems(items, 'sample', { kinds: kindsForRef('character') })).toEqual([]);
    expect(filterSearchItems(items, '', { kinds: kindsForRef('event-or-concert') }).map((item) => item.id)).toEqual(['2024-collab']);
    expect(kindsForRef('work')).toEqual(['work']);
    expect(kindsForRef('source')).toBeNull();
  });

  it('strips _meta from public API items and exposes the repository path', () => {
    expect(unpackPublicFact({ id: 'x', kind: 'work', _meta: { source_path: 'data/works/2024/x.yaml' } })).toEqual({
      fact: { id: 'x', kind: 'work' },
      repoPath: 'works/2024/x.yaml',
    });
    expect(unpackPublicFact({ id: 'y' }).repoPath).toBeUndefined();
  });
});

describe('dashboard submit', () => {
  const connection = { workerUrl: 'https://worker.example/', token: ' jwt ', mode: 'direct' as const };

  it('posts the upsert envelope with the bearer token and reports the request_id', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ dispatched: true, request_id: 'req-1', delivery_mode: 'direct' }), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitUpsert({ connection, fact: COMPLETE.work, pathHint: {}, reason: ' 依据官方公告 ' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://worker.example/v1/facts/upsert');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect(JSON.parse(init.body as string)).toEqual({ fact: COMPLETE.work, path_hint: {}, reason: '依据官方公告', mode: 'direct' });
    expect(result).toEqual({ type: 'ccfacts:editor:result', protocol: 1, ok: true, request_id: 'req-1', delivery_mode: 'direct' });
    expect(parseEditorResultMessage(result)).not.toBeNull();
  });

  it('turns Worker validation errors, permission errors and network failures into result messages', async () => {
    const stub = (body: unknown, status: number) =>
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

    stub({ error: 'Validation failed', issues: [{ path: ['fact', 'id'], message: 'Required' }] }, 400);
    const invalid = await submitUpsert({ connection, fact: {}, pathHint: {} });
    expect(invalid).toMatchObject({ ok: false, status: 400, error: expect.stringContaining('校验') });
    expect(invalid.ok === false && invalid.issues?.map(describeIssue)).toEqual(['fact.id: Required']);

    stub({ error: 'Volunteer lacks fact:propose permission' }, 403);
    expect(await submitUpsert({ connection, fact: COMPLETE.work, pathHint: {} })).toMatchObject({ ok: false, status: 403, error: expect.stringContaining('没有权限') });

    stub({ error: 'Missing Bearer JWT' }, 401);
    expect(await submitUpsert({ connection, fact: COMPLETE.work, pathHint: {} })).toMatchObject({ ok: false, status: 401, error: expect.stringContaining('JWT') });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await submitUpsert({ connection, fact: COMPLETE.work, pathHint: {} })).toMatchObject({ ok: false, status: 404, error: expect.stringContaining('/v1/facts/upsert') });

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    expect(await submitUpsert({ connection, fact: COMPLETE.work, pathHint: {} })).toMatchObject({ ok: false, status: 0, error: expect.stringContaining('CORS') });

    vi.stubGlobal('fetch', vi.fn());
    const refused = await submitUpsert({ connection: { ...connection, workerUrl: 'javascript:alert(1)' }, fact: COMPLETE.work, pathHint: {} });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('https://') });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('normalizes Worker addresses', () => {
    expect(normalizeWorkerUrl(' https://a.workers.dev/// ')).toBe('https://a.workers.dev');
    expect(() => normalizeWorkerUrl('ftp://x')).toThrow(/https/);
    expect(() => normalizeWorkerUrl('not a url')).toThrow(/格式/);
  });
});

describe('editor server-render smoke test', () => {
  type AnyComponent = (props: Record<string, unknown>) => ReactNode;

  /** Loaded through a computed specifier so the root (non-JSX) tsconfig never parses .tsx. */
  async function load(...segments: string[]): Promise<AnyComponent> {
    const module = (await import(['..', 'editor', 'src', ...segments].join('/'))) as { default?: AnyComponent } & Record<string, unknown>;
    return (module.default ?? module[segments.at(-1)!.replace(/\.tsx?$/, '')]) as AnyComponent;
  }

  /** React's server renderer separates adjacent text with comment nodes; strip them for matching. */
  const text = (html: string): string => html.replaceAll('<!-- -->', '');

  // The build-time constant of a real build, as a global for these renders
  beforeEach(() => {
    vi.stubGlobal('__CCFACTS_INSTANCE__', INSTANCE);
  });

  it('refuses to render a build made without an instance', async () => {
    vi.stubGlobal('__CCFACTS_INSTANCE__', undefined);
    const App = await load('App.tsx');
    expect(() => renderToString(createElement(App, {}))).toThrow(/No CCFacts instance is configured/);
  });

  it('names its instance in the header and opens Pull Requests against its repository', async () => {
    const [App, OutputPanel, ConfigDrawer] = await Promise.all([
      load('App.tsx'),
      load('components', 'OutputPanel.tsx'),
      load('components', 'ConfigDrawer.tsx'),
    ]);
    const noop = () => undefined;

    const header = text(renderToString(createElement(App, { initialDraft: COMPLETE.work })));
    expect(header).toContain(`<span>${INSTANCE.name} · Infobox 编辑器</span>`);
    expect(header).toContain(`<code>${INSTANCE.repository}</code>`);

    const community = renderToString(
      createElement(OutputPanel, {
        mode: 'community',
        onModeChange: noop,
        analysis: analyzeDraft(COMPLETE.work),
        yamlText: 'id: sample-song',
        spec: getInfoboxSpec('work'),
        indexState: 'ready',
        existing: { found: true, repoPath: 'works/2024/sample-song.yaml' },
        dashboard: { workerUrl: '', token: '', mode: 'pr', reason: '' },
        onDashboardChange: noop,
        onOpenConfig: noop,
        onSubmit: async () => ({ type: 'ccfacts:editor:result', protocol: 1, ok: false, error: 'x' }),
      }),
    );
    expect(community).toContain(`href="${REPOSITORY_URL}/edit/main/data/works/2024/sample-song.yaml"`);
    expect(community).toContain(`href="${REPOSITORY_URL}/upload/main"`);
    expect(community).not.toContain('livewithchilichill');

    // The drawer names the dashboard that may drive this build, and no other
    const drawer = renderToString(
      createElement(ConfigDrawer, { open: true, workerUrl: 'https://w.example', token: 't', onChange: noop, onClose: noop }),
    );
    expect(drawer).toContain(`<code>${INSTANCE.dashboardOrigin}</code>`);
  });

  it.each(INFOBOX_KINDS)('renders the %s Infobox from the spec without touching the DOM', async (kind) => {
    const App = await load('App.tsx');
    const html = renderToString(createElement(App, { initialDraft: createDefaultDraft(kind) }));
    const spec = getInfoboxSpec(kind);

    expect(html).toContain('class="infobox"');
    for (const section of spec.sections) {
      if (section.infoboxProjectable) expect(html, section.id).toContain(section.title);
    }
    for (const field of flattenInfoboxFields(spec)) {
      if (field.infoboxProjectable) expect(html, field.key).toContain(field.label);
    }
    expect(html).toContain('未填写（必填）');
    expect(html).toContain('处需要修正');
    // Internal rows (revisions, governance, sealed block) stay hidden until asked for
    expect(html).not.toContain('流程与内部信息');
    expect(html).not.toContain('审校备注');
    expect(html).not.toContain('密封格式');
    // No actionable Pull Request link until the path resolves, and no empty hrefs
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('<a class="button primary"');
    expect(html).not.toContain('href=""');
  });

  it('renders a complete fact as valid with its path, YAML and the one-click Pull Request link', async () => {
    const App = await load('App.tsx');
    const html = text(renderToString(createElement(App, { initialDraft: COMPLETE.work })));

    expect(html).toContain('✓ 通过校验');
    expect(html).toContain('data/works/2024/sample-song.yaml');
    expect(html).toContain('一键发起 Pull Request');
    // GitHub needs the full repository path, i.e. including the data/ directory
    expect(html).toContain(`${REPOSITORY_URL}/new/main?filename=data%2Fworks%2F2024%2Fsample-song.yaml&amp;value=id%3A%20sample-song`);
    expect(html).not.toContain('filename=works%2F');
    expect(html).toContain('id: sample-song');
    expect(html).toContain('field_sources:');
    expect(html).not.toContain('还没有来源');
  });

  it('highlights the location row of a concert without a city instead of failing silently', async () => {
    const App = await load('App.tsx');
    const html = text(renderToString(createElement(App, { initialDraft: { ...COMPLETE.concert, city_id: '' } })));

    // Exactly one problem, and it is visible on the row that owns the city tier
    expect(html).toContain('1 处需要修正');
    expect(html).toMatch(/<tr class="row invalid"><th class="lbl"[^>]*id="[^"]*">地区 \/ 城市/);
    expect(html).toContain('data/events/concerts/&lt;region&gt;/&lt;city&gt;/&lt;id&gt;.yaml');
    expect(html).not.toContain('data/data/');
    // A blank city_id is treated as "not filled" rather than serialized as an empty string
    expect(html).not.toContain('city_id: &quot;&quot;');
  });

  it('renders every structured editor and widget that only appears after interaction', async () => {
    const searchItems = sampleIndex();
    const [TableEditor, MapEditor, RegionCityEditor, ScalarWidget, ConfigDrawer, LoadExisting, OutputPanel] = await Promise.all([
      load('components', 'TableEditor.tsx'),
      load('components', 'MapEditor.tsx'),
      load('components', 'RegionCityEditor.tsx'),
      load('components', 'ScalarWidget.tsx'),
      load('components', 'ConfigDrawer.tsx'),
      load('components', 'LoadExisting.tsx'),
      load('components', 'OutputPanel.tsx'),
    ]);
    const noop = () => undefined;

    // Every table widget declared by the spec, with a row and a cell error
    const tables: Array<[FactKind, string, unknown[]]> = [
      ['work', 'credits', [{ role: '作曲', names: ['ChiliChill'] }]],
      ['work', 'platforms', [{ platform: 'Bilibili', url: 'not-a-url' }]],
      ['concert', 'setlist', [{ order: 1, title: '示例单曲', work_id: 'sample-song' }]],
      ['work', 'sources', [{ id: 'official', label: '官方', url: 'https://example.com' }]],
      ['work', 'revisions', [{ date: '2024-06-01', reason: '官方更正' }]],
      ['concert', 'venue_coordinates', [{ lat: 31.2, lng: 121.4 }]],
    ];
    for (const [kind, key, rows] of tables) {
      const field = fieldOf(kind, key);
      const html = renderToString(
        createElement(TableEditor, {
          field,
          rows,
          single: field.widget === 'coordinates',
          issues: [{ code: 'invalid_string', key, path: `${key}.0.url`, message: '必须是完整的 URL' }],
          searchItems,
          onChange: noop,
        }),
      );
      expect(html, key).toContain('table-editor');
      // Every table must expose an input per column: a table without columns renders rows with no fields
      expect(field.columns?.length ?? 0, key).toBeGreaterThan(0);
      for (const column of field.columns!) {
        expect(html, `${key}.${column.key}`).toContain(column.label);
        expect(html, `${key}.${column.key}`).toContain(`id="${key}-0-`);
      }
      if (key !== 'venue_coordinates') expect(html, key).toContain('添加一行');
    }

    // traits-map: both value shapes (scalar-or-list traits, list-valued field_sources)
    const traitsHtml = renderToString(
      createElement(MapEditor, {
        field: fieldOf('character', 'traits'),
        record: { 设定来源: 'MV', 登场作品: ['a', 'b'] },
        issues: [],
        keySuggestions: ['name'],
        valueSuggestions: [],
        onChange: noop,
      }),
    );
    expect(traitsHtml).toContain('设定来源');
    expect(traitsHtml).toContain('map-row');
    const citationsHtml = renderToString(
      createElement(MapEditor, {
        field: fieldOf('work', 'field_sources'),
        record: { release_date: ['missing'] },
        issues: [{ code: 'BROKEN_SOURCE_REF', key: 'field_sources', path: 'field_sources.release_date', message: '引用的来源 id "missing" 未声明' }],
        keySuggestions: ['release_date'],
        valueSuggestions: ['official'],
        onChange: noop,
      }),
    );
    expect(citationsHtml).toContain('未声明');
    expect(citationsHtml).toContain('invalid');

    // region-city: China is pinned to china/, a custom region exposes its own slug
    const regionHtml = (location: Record<string, unknown>, customRegion: string) =>
      renderToString(
        createElement(RegionCityEditor, {
          location,
          cityId: 'shanghai',
          customRegion,
          issues: [],
          onLocation: noop,
          onCity: noop,
          onCustomRegion: noop,
        }),
      );
    expect(regionHtml({ region_code: 'CN', region_name: '中国', city_name: '上海', venue: '梅赛德斯' }, '')).toContain('china/');
    expect(regionHtml({ region_code: 'HK', region_name: '香港' }, '')).toContain('两岸四地统一归入');
    // A region outside the built-in list exposes its own directory name
    expect(regionHtml({ region_code: 'BR', region_name: '巴西' }, 'brazil')).toContain('地区目录名');
    expect(regionHtml({ region_code: 'JP', region_name: '日本' }, '')).toContain('japan');

    // Every cell widget, each with a value to display
    const cells: Array<[string, unknown, Record<string, unknown>]> = [
      ['id', 'sample-song', {}],
      ['work_type', 'single', {}],
      ['release_date', '2024-05-01', {}],
      ['summary', '简介', {}],
      ['aliases', ['别名'], {}],
      ['album_id', 'sample-album', {}],
      ['track_number', 3, {}],
    ];
    for (const [key, value, extra] of cells) {
      const field = fieldOf('work', key);
      const html = renderToString(
        createElement(ScalarWidget, { widget: field.widget, field, value, searchItems, onChange: noop, ...extra }),
      );
      expect(text(html).length, key).toBeGreaterThan(20);
      if (field.widget === 'fuzzy-date') expect(text(html)).toContain('精确到日');
      if (field.widget === 'entity-ref') expect(text(html)).toContain('示例专辑');
    }
    expect(text(renderToString(createElement(ScalarWidget, { widget: 'fuzzy-date', field: fieldOf('work', 'release_date'), value: '2024', searchItems, onChange: noop })))).toContain('精确到年');
    expect(text(renderToString(createElement(ScalarWidget, { widget: 'fuzzy-date', field: fieldOf('work', 'release_date'), value: '2024-05', searchItems, onChange: noop })))).toContain('精确到月');

    // Dashboard config drawer, the load-existing box and Dashboard mode of the output panel
    expect(renderToString(createElement(ConfigDrawer, { open: true, workerUrl: 'https://w.example', token: 't', onChange: noop, onClose: noop }))).toContain('Bearer JWT');
    expect(renderToString(createElement(LoadExisting, { items: searchItems, state: 'offline', onLoad: noop }))).toContain('数据集离线');
    const panelHtml = renderToString(
      createElement(OutputPanel, {
        mode: 'dashboard',
        onModeChange: noop,
        analysis: analyzeDraft(COMPLETE.work),
        yamlText: 'id: sample-song',
        spec: getInfoboxSpec('work'),
        indexState: 'ready',
        existing: { found: true, repoPath: 'works/2024/sample-song.yaml' },
        dashboard: { workerUrl: 'https://w.example', token: 't', mode: 'direct', reason: '' },
        onDashboardChange: noop,
        onOpenConfig: noop,
        onSubmit: async () => ({ type: 'ccfacts:editor:result', protocol: 1, ok: false, error: 'x' }),
      }),
    );
    expect(panelHtml).toContain('提交到 Worker');
    expect(panelHtml).toContain('https://w.example');
  });
});
