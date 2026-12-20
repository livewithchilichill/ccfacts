import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { OFFICIAL_INSTANCES, REPO_URL } from '../src/constants.js';
import { getInstance, repositoryUrl, editorUrl, InstanceConfigSchema } from '../src/instance.js';
import { DEFAULT_INSTANCE_CONFIG_PATH, loadInstanceConfig } from '../src/instance-config.js';
import { INSTANCE_FIXTURE as fixture } from './fixtures/instance.js';

/** A registry entry is an instance configuration plus what the homepage says about whom it serves. */
const OfficialInstanceSchema = InstanceConfigSchema.extend({
  audience: z.string().trim().min(1),
  access: z.string().trim().min(1),
});

describe('instance configuration contract', () => {
  it('describes one deployment: name, repository, data origin, editor path, dashboard and API wording', () => {
    const instance = InstanceConfigSchema.parse(fixture);

    expect(instance).toEqual(fixture);
    expect(repositoryUrl(instance)).toBe('https://github.com/example/facts');
    expect(editorUrl(instance)).toBe('https://facts.example.org/editor/');
  });

  it('needs no more than a name, a repository and an origin', () => {
    const instance = InstanceConfigSchema.parse({ name: 'Plain', repository: 'a/b', dataOrigin: 'https://a.example' });

    expect(instance.editorBasePath).toBe('/editor/');
    expect(instance.dashboardOrigin).toBeUndefined();
    expect(instance.api).toBeUndefined();
    expect(editorUrl(instance)).toBe('https://a.example/editor/');
  });

  it.each([
    ['a repository that is not an owner/name slug', { repository: 'facts' }],
    ['a repository given as an address', { repository: 'https://github.com/example/facts' }],
    ['an origin with a path', { dataOrigin: 'https://facts.example.org/api' }],
    ['an origin with a trailing slash', { dataOrigin: 'https://facts.example.org/' }],
    ['an origin that is not http(s)', { dataOrigin: 'ftp://facts.example.org' }],
    ['an editor path without its surrounding slashes', { editorBasePath: 'editor' }],
    ['an editor path with a query string', { editorBasePath: '/editor/?x=1' }],
    ['a dashboard that is not a bare origin', { dashboardOrigin: 'https://dashboard.example.org/app' }],
    ['a blank name', { name: '   ' }],
    ['API wording without a name', { api: { description: 'described' } }],
    ['unknown keys are not part of the contract', { unknown: true }],
  ])('rejects %s', (_case, patch) => {
    const result = InstanceConfigSchema.safeParse({ ...fixture, ...patch });

    expect(result.success, JSON.stringify(result.error?.issues)).toBe(false);
  });

  it('registers every official instance with a valid configuration', () => {
    // The project homepage and the instance's own build must agree on what the instance is
    expect(OFFICIAL_INSTANCES.length).toBeGreaterThan(0);
    for (const instance of OFFICIAL_INSTANCES) {
      // Strict: an entry may carry exactly the configuration and the two notes of the registry
      expect(OfficialInstanceSchema.safeParse(instance).success, JSON.stringify(OfficialInstanceSchema.safeParse(instance).error?.issues)).toBe(true);
      // An instance is another repository: never this project's own
      expect(`https://github.com/${instance.repository}`).not.toBe(REPO_URL);
    }
  });
});

describe('getInstance', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the instance injected at build time', () => {
    vi.stubGlobal('__CCFACTS_INSTANCE__', fixture);

    expect(getInstance()).toEqual(fixture);
  });

  it('throws, instead of guessing, when the build was made without an instance', () => {
    vi.stubGlobal('__CCFACTS_INSTANCE__', undefined);

    expect(() => getInstance()).toThrow(/No CCFacts instance is configured/);
  });

  it('validates what was injected', () => {
    vi.stubGlobal('__CCFACTS_INSTANCE__', { name: 'Broken' });

    expect(() => getInstance()).toThrow();
  });
});

describe('loadInstanceConfig', () => {
  const tempDirs: string[] = [];
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-instance-test-'));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, DEFAULT_INSTANCE_CONFIG_PATH), JSON.stringify(fixture), 'utf8');
    await fs.mkdir(path.join(root, 'configs'));
    await fs.writeFile(path.join(root, 'configs', 'prod.json'), JSON.stringify(fixture), 'utf8');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 })));
  });

  it('reads ccfacts.config.json of the current directory unless told otherwise', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    expect(loadInstanceConfig()).toEqual(fixture);
    expect(loadInstanceConfig(undefined, root)).toEqual(fixture);
  });

  it('reads a file by a path relative to the given directory', () => {
    expect(loadInstanceConfig('configs/prod.json', root)).toEqual(fixture);
  });

  it('reads the configuration from its own JSON', () => {
    expect(loadInstanceConfig('  {"name":"Inline","repository":"a/b","dataOrigin":"https://a.example"}', root)).toEqual({
      name: 'Inline',
      repository: 'a/b',
      dataOrigin: 'https://a.example',
      editorBasePath: '/editor/',
    });
  });

  it('applies the contract to what it read', () => {
    expect(() => loadInstanceConfig('{"name":"Inline","repository":"facts"}', root)).toThrow(
      /Invalid CCFacts instance configuration[\s\S]*repository: an "owner\/name" repository slug/,
    );
  });

  it('says which file is broken and how to point at the right one', async () => {
    const broken = path.join(root, 'broken.json');
    await fs.writeFile(broken, '{ "name": ', 'utf8');

    expect(() => loadInstanceConfig('broken.json', root)).toThrow(/broken\.json is not valid JSON/);
    expect(() => loadInstanceConfig(path.join(root, 'missing.json'))).toThrow(
      /Cannot read the CCFacts instance configuration at [^\n]*missing\.json[\s\S]*--config[\s\S]*CCFACTS_INSTANCE/,
    );
  });
});

describe('modules shared with the editor', () => {
  it('stay free of Node.js APIs, however deep the editor imports go', async () => {
    const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
    const editorDir = fileURLToPath(new URL('../editor/src/', import.meta.url));

    async function sources(dir: string): Promise<string[]> {
      const files: string[] = [];
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...(await sources(full)));
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
      return files;
    }

    // Every `src/` module the editor names, then everything those import inside `src/`
    const shared = new Set<string>();
    for (const file of await sources(editorDir)) {
      for (const match of (await fs.readFile(file, 'utf8')).matchAll(/from '(?:\.\.\/)+src\/([^']+)'/g)) {
        shared.add(path.join(srcDir, match[1]).replace(/\.js$/, '.ts'));
      }
    }
    for (const file of [...shared]) {
      for (const match of (await fs.readFile(file, 'utf8')).matchAll(/from '(\.\.?\/[^']+)'/g)) {
        const target = path.join(path.dirname(file), match[1]).replace(/\.js$/, '.ts');
        if (!(await fs.access(target).then(() => true, () => false))) continue;
        if (target.startsWith(srcDir)) shared.add(target);
      }
    }

    expect(shared.size).toBeGreaterThan(3);
    for (const file of shared) {
      const text = await fs.readFile(file, 'utf8');
      expect(text, path.relative(srcDir, file)).not.toMatch(/from ['"]node:/);
      // The library entry pulls in the Node.js side; the editor names modules instead
      expect(text, path.relative(srcDir, file)).not.toMatch(/from ['"]\.\/index\.js['"]/);
    }
  });
});
