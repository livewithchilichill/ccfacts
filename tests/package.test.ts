import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { COPYRIGHT_LINES, REPO_URL } from '../src/constants.js';

/**
 * What an instance receives when it installs `ccfacts`. The manifest decides
 * it: the tarball is read back to make sure the command line, its TypeScript
 * sources, the editor and the templates travel with it — and nothing else does.
 */

const ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const manifest = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8')) as Record<string, any>;
const tempDirs: string[] = [];

const PACK_TIMEOUT_MS = 120_000;

/**
 * `pr-check.yml` sets `CCFACTS_TEST_INSTALL_SMOKE`: the tarball is then
 * installed into a scratch instance and run there, which needs the registry.
 * A plain `pnpm test` stays offline and checks the tarball's contents instead.
 */
const INSTALL_SMOKE = process.env.CCFACTS_TEST_INSTALL_SMOKE !== undefined;

afterAll(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 })));
});

/** pnpm as it ran this test file, so the pack runs with the same package manager and settings. */
function pnpm(args: string[], cwd: string): ReturnType<typeof spawnSync> {
  const executable = process.env.npm_execpath;
  if (executable) return spawnSync(process.execPath, [executable, ...args], { cwd, encoding: 'utf8', timeout: PACK_TIMEOUT_MS });
  return spawnSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', timeout: PACK_TIMEOUT_MS });
}

async function pack(): Promise<{ tarball: string; files: string[] }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-pack-test-'));
  tempDirs.push(dir);
  const result = pnpm(['pack', '--pack-destination', dir], ROOT);
  if (result.status !== 0) throw new Error(`pnpm pack failed:\n${result.stdout}\n${result.stderr}`);

  const tarball = path.join(dir, `ccfacts-${manifest.version}.tgz`);
  // A bare file name in its own directory: GNU tar would read a drive letter as a remote host
  const listing = spawnSync('tar', ['-tzf', path.basename(tarball)], { cwd: dir, encoding: 'utf8' });
  if (listing.status !== 0) throw new Error(`tar failed:\n${listing.stderr}`);
  const files = listing.stdout.split(/\r?\n/).filter(Boolean).map((entry) => entry.replace(/^package\//, ''));
  return { tarball, files };
}

describe('package manifest', () => {
  it('is an installable package named after the project, pointing at its repository', () => {
    expect(manifest.name).toBe('ccfacts');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    // Installing is the point: `private` would keep the instance from depending on it
    expect(manifest).not.toHaveProperty('private');
    expect(manifest.repository.url).toBe(REPO_URL.replace('https://', 'git+https://') + '.git');
    expect(manifest.type).toBe('module');
  });

  it('exposes one command and the library entry points as TypeScript sources', () => {
    expect(manifest.bin).toEqual({ ccfacts: './bin/ccfacts.mjs' });
    expect(manifest.exports['.']).toBe('./src/index.ts');
    // Browser-safe parts, for consumers that keep Node.js modules out of a module graph
    expect(manifest.exports['./instance']).toBe('./src/instance.ts');
    expect(manifest.exports['./constants']).toBe('./src/constants.ts');
    expect(manifest.exports['./package.json']).toBe('./package.json');
  });

  it('ships what an instance runs and leaves the project itself at home', () => {
    expect([...manifest.files].sort()).toEqual(['bin', 'editor', 'src', 'templates']);
  });

  it('is released under the MITNC-1.0 licence: package.json, LICENSE file and copyright holders agree', async () => {
    // npm validates SPDX expressions, so the custom licence is named via SEE LICENSE IN
    expect(manifest.license).toBe('SEE LICENSE IN LICENSE');
    const licence = await fs.readFile(path.join(ROOT, 'LICENSE'), 'utf8');
    expect(licence.startsWith('MIT + NO CLAUDE License (MITNC-1.0)\n')).toBe(true);
    expect(licence).toContain('SPDX-License-Identifier: LicenseRef-MITNC-1.0');
    expect(licence).toContain('Permission is hereby granted, free of charge');
    // The exclusion is what makes it MITNC-1.0 rather than plain MIT
    expect(licence).toContain('NO CLAUDE EXCLUSION AND RESERVATION OF RIGHTS.');
    expect(licence).toContain('Anthropic, PBC');
    for (const line of COPYRIGHT_LINES) {
      expect(licence).toContain(line.replace('©', '(c)'));
    }
    // The README points at the licence file and the third-party notices
    const readme = await fs.readFile(path.join(ROOT, 'README.md'), 'utf8');
    expect(readme).toContain('[MIT + NO CLAUDE 许可证（MITNC-1.0）](./LICENSE)');
    expect(readme).toContain('[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)');
  });

  it('declares everything the command line and the editor need at run time as dependencies', async () => {
    const runtime = new Set<string>();
    const sources = path.join(ROOT, 'src');
    const editor = path.join(ROOT, 'editor');
    for (const file of ['vite.config.ts', 'src/main.tsx', 'src/App.tsx']) {
      const text = await fs.readFile(path.join(editor, file), 'utf8');
      for (const match of text.matchAll(/from '([^']+)'/g)) {
        if (!match[1].startsWith('.')) runtime.add(match[1]);
      }
    }
    for (const file of ['cli.ts', 'editor-build.ts', 'index.ts']) {
      const text = await fs.readFile(path.join(sources, file), 'utf8');
      for (const match of text.matchAll(/from '([^']+)'/g)) {
        if (!match[1].startsWith('.')) runtime.add(match[1]);
      }
    }
    for (const match of (await fs.readFile(path.join(ROOT, 'bin', 'ccfacts.mjs'), 'utf8')).matchAll(/import '([^']+)'/g)) {
      runtime.add(match[1]);
    }
    // Reached from modules the three files above do not name directly
    for (const name of ['zod', 'yaml', 'react', 'react-dom']) runtime.add(name);

    for (const specifier of runtime) {
      if (specifier.startsWith('node:')) continue;
      const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
      expect(manifest.dependencies, name).toHaveProperty(name);
    }
  });
});

describe('packed tarball', () => {
  it(
    'carries the command line, the sources, the editor and the templates',
    { timeout: PACK_TIMEOUT_MS },
    async () => {
      const { files } = await pack();
      const present = new Set(files);

      for (const entry of [
        'package.json',
        'README.md',
        'LICENSE',
        'bin/ccfacts.mjs',
        'src/index.ts',
        'src/cli.ts',
        'src/editor-build.ts',
        'src/instance.ts',
        'src/instance-config.ts',
        'src/constants.ts',
        'src/build-api.ts',
        'src/schema.ts',
        'editor/vite.config.ts',
        'editor/index.html',
        'editor/tsconfig.json',
        'editor/src/main.tsx',
        'editor/src/components/OutputPanel.tsx',
        'editor/src/styles.css',
        'templates/work.template.yaml',
      ]) {
        expect(present.has(entry), entry).toBe(true);
      }
      // The project's own concerns stay out of the dependency
      for (const prefix of ['tests/', 'site/', '.github/', '.zcode/', 'schemas/', 'dist/', 'node_modules/']) {
        expect(files.some((file) => file.startsWith(prefix)), prefix).toBe(false);
      }
      expect(files).not.toContain('tsconfig.json');
      expect(files).not.toContain('pnpm-lock.yaml');
    },
  );

  it.runIf(INSTALL_SMOKE)(
    'installs into a scratch instance whose command line then builds an API',
    { timeout: PACK_TIMEOUT_MS * 2 },
    async () => {
      const { tarball } = await pack();
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-install-test-'));
      tempDirs.push(dir);
      await fs.writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'pack-smoke-instance', private: true, dependencies: { ccfacts: `file:${tarball.replace(/\\/g, '/')}` } }),
        'utf8',
      );
      await fs.writeFile(path.join(dir, 'pnpm-workspace.yaml'), 'allowBuilds:\n  esbuild: true\n', 'utf8');

      const install = pnpm(['install'], dir);
      if (install.status !== 0) throw new Error(`pnpm install failed:\n${install.stdout}\n${install.stderr}`);

      const bin = path.join(dir, 'node_modules', 'ccfacts', 'bin', 'ccfacts.mjs');
      const help = spawnSync(process.execPath, [bin, 'help'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(help.status, help.stderr).toBe(0);
      expect(help.stdout).toContain('ccfacts validate');
      expect(help.stdout).toContain('ccfacts build editor');

      // Installed, the package is complete enough to validate an empty dataset and build its API
      await fs.mkdir(path.join(dir, 'data'), { recursive: true });
      const build = spawnSync(process.execPath, [bin, 'build', 'api', '--config', JSON.stringify({
        name: 'Smoke', repository: 'smoke/facts', dataOrigin: 'https://smoke.example.org',
      }), '--out-dir', 'dist'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(build.status, build.stderr).toBe(0);
      expect(await fs.readFile(path.join(dir, 'dist', 'CNAME'), 'utf8')).toBe('smoke.example.org\n');
    },
  );
});
