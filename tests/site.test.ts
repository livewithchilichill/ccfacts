import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildStaticApi } from '../src/build-api.js';
import {
  ATTRIBUTION_ZH,
  BRAND_RIGHTS_ZH,
  COPYRIGHT_LINES,
  GOVERNANCE_URL,
  NON_AFFILIATION_ZH,
  OFFICIAL_INSTANCES,
  PROJECT_HOMEPAGE_BASE_PATH,
  PROJECT_HOMEPAGE_ORIGIN,
  PROJECT_HOMEPAGE_URL,
  PROJECT_PORTAL_URL,
  REPO_URL,
  factDisputeUrl,
  issueTemplateUrl,
  officialEditorUrl,
  officialRepositoryUrl,
  projectHomepageUrl,
} from '../src/constants.js';
import { contrast } from './contrast.js';
import { DEFAULT_SITE_OUT_DIR, buildSite } from '../site/build.js';
import { renderProjectHomepageHtml } from '../site/page.js';
import { HOMEPAGE_BRANCH, publishSite } from '../site/publish.js';

const tempDirs: string[] = [];

/** The official instance the homepage names: the first one of the registry. */
const [OFFICIAL] = OFFICIAL_INSTANCES;

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-site-test-'));
  tempDirs.push(dir);
  return dir;
}

function hrefs(html: string): string[] {
  return [...html.matchAll(/\bhref="([^"]*)"/g)].map((match) => match[1]);
}

/** The text a reader sees: entities decoded, source line breaks collapsed into spaces. */
function visibleText(html: string): string {
  return html
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');
}

/** What a reader can read in a fragment, tags and their attributes removed. */
function readableText(html: string): string {
  return visibleText(html.replace(/<[^>]+>/g, ' ')).trim();
}

afterEach(async () => {
  // Git checkouts contain read-only files, so removal may need a few attempts on Windows
  await Promise.all(
    tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })),
  );
});

describe('project homepage (site/)', () => {
  it('builds one self-contained index.html and removes stale output', async () => {
    const outDir = path.join(await makeTempDir(), 'site');
    await fs.mkdir(path.join(outDir, 'stale'), { recursive: true });
    await fs.writeFile(path.join(outDir, 'stale', 'old.html'), 'stale', 'utf8');

    const { htmlPath } = await buildSite({ outDir });

    expect(htmlPath).toBe(path.join(outDir, 'index.html'));
    const html = await fs.readFile(htmlPath, 'utf8');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    // No scripts and nothing to fetch: the page renders identically under any base path
    expect(html).not.toMatch(/<script\b/i);
    expect((html.match(/<link\b/g) ?? []).length).toBe(1);
    expect(await fs.readdir(outDir)).toEqual(['index.html']);
  });

  it('is byte-for-byte reproducible', () => {
    expect(renderProjectHomepageHtml()).toBe(renderProjectHomepageHtml());
  });

  it('links the project and the official instance from the shared constants', () => {
    const links = new Set(hrefs(renderProjectHomepageHtml()));

    expect(links.has(`${OFFICIAL.dataOrigin}/`)).toBe(true);
    expect(links.has(`${OFFICIAL.dataOrigin}/v1/index.json`)).toBe(true);
    expect(links.has(officialEditorUrl(OFFICIAL))).toBe(true);
    expect(links.has(officialRepositoryUrl(OFFICIAL))).toBe(true);
    expect(links.has(factDisputeUrl(OFFICIAL))).toBe(true);
    expect(links.has(REPO_URL)).toBe(true);
    expect(links.has(GOVERNANCE_URL)).toBe(true);
    expect(links.has(issueTemplateUrl('property-proposal'))).toBe(true);
  });

  it('uses the attribution and non-affiliation wording of the sibling repositories verbatim', () => {
    const text = visibleText(renderProjectHomepageHtml());

    // The same sentences `livewithchilichill/project-60` and `livewithchilichill/hengshan-park` publish
    expect(text).toContain(ATTRIBUTION_ZH);
    expect(text).toContain(NON_AFFILIATION_ZH);
    expect(text).toContain(BRAND_RIGHTS_ZH);
    for (const line of COPYRIGHT_LINES) {
      expect(text).toContain(line);
    }
    for (const heading of ['原则', '架构', '收录内容', '参与', '入口与规范']) {
      expect(text).toContain(`>${heading}</h2>`);
    }
    // Wording of our own invention must not creep back in
    for (const phrase of ['运营方的代称', '同属一个运营方', '母平台', 'LwCC', '地图端']) {
      expect(text).not.toContain(phrase);
    }
  });

  it('is about the project: the fandom is named once, in the note on the official instance', () => {
    const html = renderProjectHomepageHtml();
    expect(html).toContain('<title>CCFacts · 开放事实仓库</title>');

    const note = html.match(/<p class="identity" id="official-instance">([\s\S]*?)<\/p>/);
    expect(note, 'the note on the official instance').not.toBeNull();
    const noteText = readableText(note![1]);
    expect(noteText).toContain(`官方实例 ${OFFICIAL.name} 服务于 ${OFFICIAL.audience}`);
    expect(noteText).toContain(OFFICIAL.access);
    // The note leads to the instance itself, by the addresses the registry lists
    expect(note![1]).toContain(`href="${officialRepositoryUrl(OFFICIAL)}"`);
    expect(note![1]).toContain(`href="${OFFICIAL.dataOrigin}/"`);

    // Everything a reader can read outside that note: the shared statements, and no
    // mention of the instance, the fandom or the network beyond them
    const body = html.slice(html.indexOf('<body>')).replace(note![0], '');
    let remaining = readableText(body);
    for (const statement of [ATTRIBUTION_ZH, NON_AFFILIATION_ZH, BRAND_RIGHTS_ZH, ...COPYRIGHT_LINES]) {
      expect(remaining).toContain(statement);
      remaining = remaining.split(statement).join('');
    }
    for (const token of [OFFICIAL.name, ...OFFICIAL.name.split(/\s+/), /chilichill/i, /live with/i, '网群', 'Lw/CC', 'PNIC', '厚嘴唇', '第一站', '乐迷', 'OpenData']) {
      expect(remaining, String(token)).not.toMatch(token);
    }
  });

  it('gives the main content its own vertical padding', () => {
    const style = renderProjectHomepageHtml().match(/<style>([\s\S]*?)<\/style>/)![1];

    // `.wrap` is a class and `<main>` a type: a `padding` shorthand on `.wrap` used to
    // cancel the top padding of `main`, leaving every section heading stuck to the hero
    expect(style).toMatch(/\.wrap \{ max-width: 60rem; margin: 0 auto; padding-inline: 1\.25rem; \}/);
    expect(style).toMatch(/main \{ padding-block: 2\.5rem 1rem; \}/);
    expect(style).not.toMatch(/\.wrap \{[^}]*[;{]\s*padding(-top|-bottom)?\s*:/);
  });

  it('lays out on a narrow screen: grid minima are capped and the component table stacks', () => {
    const html = renderProjectHomepageHtml();
    const style = html.match(/<style>([\s\S]*?)<\/style>/)![1];

    // A fixed minimum wider than the content box pushed the page sideways on a 320px screen
    // (the minimum may hold one parenthesised `min(…)` of its own)
    const minima = [...style.matchAll(/repeat\(auto-fit, minmax\(((?:[^(),]|\([^()]*\))+), 1fr\)\)/g)].map((match) => match[1]);
    expect(minima.length).toBeGreaterThanOrEqual(3);
    for (const minimum of minima) {
      expect(minimum).toMatch(/^min\([\d.]+rem, 100%\)$/);
    }
    // Under 40rem the table becomes one block per component, every cell named
    expect(style).toMatch(/@media \(max-width: 40rem\) \{\s*\.table-scroll \{ overflow: visible; \}/);
    expect(style).toMatch(/td::before \{ content: attr\(data-label\) "："; color: var\(--ink-3\); \}/);
    for (const label of ['形态', '职责']) {
      expect(html).toContain(`<td data-label="${label}">`);
    }
  });

  it('keeps every text of both colour schemes at 4.5:1 or better', () => {
    const style = renderProjectHomepageHtml().match(/<style>([\s\S]*?)<\/style>/)![1];
    const colours = (block: string): Record<string, string> =>
      Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));
    const light = colours(style.slice(0, style.indexOf('@media (prefers-color-scheme: dark)')));
    const dark = {
      ...light,
      ...colours(style.slice(style.indexOf('@media (prefers-color-scheme: dark)'))),
    };

    // [foreground, background]: the three text colours on the three surfaces, links and
    // labels on every surface they are set on, and the label of the primary button
    const pairs: readonly (readonly [string, string])[] = [
      ['ink', 'bg'],
      ['ink', 'card'],
      ['ink', 'label-bg'],
      ['ink-2', 'bg'],
      ['ink-2', 'card'],
      ['ink-3', 'bg'],
      ['ink-3', 'card'],
      ['accent', 'bg'],
      ['accent', 'card'],
      ['accent', 'label-bg'],
      ['accent', 'accent-soft'],
      ['on-accent', 'accent'],
    ];
    for (const [scheme, palette] of [['light', light], ['dark', dark]] as const) {
      expect(Object.keys(palette).sort()).toContain('on-accent');
      for (const [foreground, background] of pairs) {
        const ratio = contrast(palette[foreground], palette[background]);
        expect(ratio, `${scheme}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // A code token sits on its own chip, a shade darker than the page: inside the
    // footer it takes the second text colour, the third does not clear 4.5:1 there
    expect(style).toMatch(/footer code \{ color: var\(--ink-2\); \}/);
  });

  it('keeps README.md and AGENTS.md on the same attribution wording', async () => {
    const repositoryRoot = path.dirname(DEFAULT_SITE_OUT_DIR);

    for (const file of ['README.md', 'AGENTS.md']) {
      const markdown = await fs.readFile(path.join(repositoryRoot, file), 'utf8');
      expect(markdown, file).toContain(ATTRIBUTION_ZH);
      expect(markdown, file).toContain(NON_AFFILIATION_ZH);
    }

    const readme = await fs.readFile(path.join(repositoryRoot, 'README.md'), 'utf8');
    expect(readme).toContain(BRAND_RIGHTS_ZH);
    for (const line of COPYRIGHT_LINES) {
      expect(readme).toContain(line);
    }
    for (const phrase of ['运营方的代称', '同属一个运营方', '母平台', 'LwCC', '地图端']) {
      expect(readme).not.toContain(phrase);
    }
  });

  it('keeps every internal address under the /ccfacts/ base path', () => {
    const html = renderProjectHomepageHtml();
    // The portal's own front page is a sibling page of this homepage, not part of it
    const internal = [projectHomepageUrl(), ...hrefs(html)].filter(
      (url) =>
        url !== PROJECT_PORTAL_URL &&
        (url.startsWith('/') || url.startsWith(PROJECT_HOMEPAGE_ORIGIN)),
    );

    expect(internal.length).toBeGreaterThan(1);
    for (const url of internal) {
      expect(
        url.startsWith(`${PROJECT_HOMEPAGE_ORIGIN}${PROJECT_HOMEPAGE_BASE_PATH}`) ||
          url.startsWith(PROJECT_HOMEPAGE_BASE_PATH),
      ).toBe(true);
    }
    expect(html).toContain(`<link rel="canonical" href="${projectHomepageUrl()}">`);
    expect(projectHomepageUrl()).toBe('https://nic.livewith.cc/ccfacts/');
  });

  it('only uses fragment links whose targets exist', () => {
    const html = renderProjectHomepageHtml();
    const fragments = hrefs(html).filter((url) => url.startsWith('#'));

    expect(fragments.length).toBeGreaterThan(0);
    for (const fragment of fragments) {
      expect(html).toContain(`id="${fragment.slice(1)}"`);
    }
  });

  it('agrees with the API manifest of the official instance on every shared address', async () => {
    const tmp = await makeTempDir();
    const dataDir = path.join(tmp, 'data');
    const outDir = path.join(tmp, 'dist');
    await fs.mkdir(dataDir, { recursive: true });
    await buildStaticApi({ instance: OFFICIAL, dataDir, outDir, commitSha: 'abc1234', generatedAt: '2026-12-07T00:00:00Z' });

    const manifest = JSON.parse(await fs.readFile(path.join(outDir, 'v1/index.json'), 'utf8'));
    const links = new Set(hrefs(renderProjectHomepageHtml()));

    // What the instance's own build advertises is exactly what the homepage links to
    expect(links.has(manifest.editor_url)).toBe(true);
    expect(links.has(`${manifest.base_url}/`)).toBe(true);
    expect(links.has(manifest.repository)).toBe(true);
    expect(projectHomepageUrl().startsWith(manifest.project_homepage)).toBe(true);
    expect(manifest.editor_url).toBe(officialEditorUrl(OFFICIAL));
    expect(manifest.repository).toBe(officialRepositoryUrl(OFFICIAL));
    expect(manifest.project_homepage).toBe(PROJECT_HOMEPAGE_URL);
  });

  it('refuses to empty the repository root or a directory that looks like a project root', async () => {
    await expect(buildSite({ outDir: path.dirname(DEFAULT_SITE_OUT_DIR) })).rejects.toThrow(/contains the repository/);

    const project = path.join(await makeTempDir(), 'project');
    await fs.mkdir(path.join(project, 'src'), { recursive: true });
    await fs.writeFile(path.join(project, 'package.json'), '{}', 'utf8');
    await expect(buildSite({ outDir: project })).rejects.toThrow(/project root/);

    expect((await fs.readdir(project)).sort()).toEqual(['package.json', 'src']);
  });
});

describe('homepage publishing (site/publish.ts)', () => {
  const hasGit = spawnSync('git', ['--version']).status === 0;

  /** Runs git against a bare remote repository. */
  function inBare(bare: string, args: string[]): { status: number; stdout: string; stderr: string } {
    const result = spawnSync('git', ['-C', bare, ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  }

  function gitIn(cwd: string | undefined, args: string[]): void {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }

  /** A stand-in for this repository's remote: a `main` branch the homepage branch must stay apart from. */
  async function makeRemote(): Promise<string> {
    const root = await makeTempDir();
    const bare = path.join(root, 'ccfacts.git');
    const seed = path.join(root, 'seed');
    gitIn(undefined, ['init', '--quiet', '--bare', bare]);
    gitIn(bare, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
    gitIn(root, ['clone', '--quiet', bare, seed]);
    await fs.writeFile(path.join(seed, 'README.md'), '# source\n', 'utf8');
    gitIn(seed, ['add', '-A']);
    gitIn(seed, ['-c', 'user.name=Seed', '-c', 'user.email=seed@example.com', 'commit', '--quiet', '-m', 'seed']);
    gitIn(seed, ['push', '--quiet', 'origin', 'main']);
    return bare;
  }

  /** What a branch of the remote holds: its files, its own history and its last commit. */
  function readBranch(bare: string, branch: string): {
    exists: boolean;
    files: string[];
    commits: number;
    lastMessage: string;
    lastAuthor: string;
    sha: string;
  } {
    const ref = inBare(bare, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
    if (ref.status !== 0) return { exists: false, files: [], commits: 0, lastMessage: '', lastAuthor: '', sha: '' };
    const list = inBare(bare, ['ls-tree', '-r', '--name-only', `refs/heads/${branch}`]).stdout;
    return {
      exists: true,
      files: list.split(/\r?\n/).filter(Boolean).sort(),
      commits: Number(inBare(bare, ['rev-list', '--count', `refs/heads/${branch}`]).stdout.trim()),
      lastMessage: inBare(bare, ['log', '-1', '--format=%B', `refs/heads/${branch}`]).stdout.trim(),
      lastAuthor: inBare(bare, ['log', '-1', '--format=%an <%ae>', `refs/heads/${branch}`]).stdout.trim(),
      sha: ref.stdout.trim(),
    };
  }

  /** The committed bytes of a file, untouched by any local line-ending setting. */
  function committedBytes(bare: string, ref: string, relativePath: string): Buffer {
    const result = spawnSync('git', ['-C', bare, 'show', `${ref}:${relativePath}`]);
    if (result.status !== 0) throw new Error(`git show ${relativePath} failed: ${result.stderr.toString()}`);
    return result.stdout;
  }

  async function buildToTempDir(): Promise<string> {
    const distDir = path.join(await makeTempDir(), 'dist-site');
    await buildSite({ outDir: distDir });
    return distDir;
  }

  it('names the homepage branch gh-pages, apart from the default branch', () => {
    expect(HOMEPAGE_BRANCH).toBe('gh-pages');
    expect(HOMEPAGE_BRANCH).not.toBe('main');
  });

  describe.skipIf(!hasGit)('with git available', () => {
    it('publishes the homepage as an orphan branch, isolated from main and recording the source commit', async () => {
      const bare = await makeRemote();
      const distDir = await buildToTempDir();

      const result = await publishSite({ repo: bare, distDir, sourceSha: 'abc1234' });

      expect(result.published).toBe(true);
      expect(result.files).toBe(1);

      const branch = readBranch(bare, HOMEPAGE_BRANCH);
      expect(branch.exists).toBe(true);
      // Nothing but the built page: no source files, no leftovers
      expect(branch.files).toEqual(['index.html']);
      // What Pages would serve is the committed blob: identical to the build, byte for byte
      expect(committedBytes(bare, `refs/heads/${HOMEPAGE_BRANCH}`, 'index.html').equals(await fs.readFile(path.join(distDir, 'index.html')))).toBe(true);
      // A single root commit of its own: no shared history with main, in either direction
      expect(branch.commits).toBe(1);
      expect(inBare(bare, ['merge-base', 'refs/heads/main', `refs/heads/${HOMEPAGE_BRANCH}`]).status).not.toBe(0);
      expect(branch.lastMessage).toContain('chore(homepage): publish CCFacts project homepage');
      expect(branch.lastMessage).toContain('Source: livewithchilichill/ccfacts@abc1234');
      expect(branch.lastAuthor).toBe('github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>');

      // main is exactly as it was
      const main = readBranch(bare, 'main');
      expect(main.files).toEqual(['README.md']);
      expect(main.commits).toBe(1);
      expect(committedBytes(bare, 'refs/heads/main', 'README.md').toString('utf8')).toContain('# source');
    });

    it('pushes nothing when the branch already holds the same homepage', async () => {
      const bare = await makeRemote();
      const distDir = await buildToTempDir();
      await publishSite({ repo: bare, distDir });
      const before = readBranch(bare, HOMEPAGE_BRANCH);

      const again = await publishSite({ repo: bare, distDir, sourceSha: 'abc1234' });

      expect(again.published).toBe(false);
      const after = readBranch(bare, HOMEPAGE_BRANCH);
      expect(after.commits).toBe(1);
      expect(after.sha).toBe(before.sha);
    });

    it('replaces the branch with one fresh root commit when the homepage changes', async () => {
      const bare = await makeRemote();
      const distDir = await buildToTempDir();
      await publishSite({ repo: bare, distDir });
      const before = readBranch(bare, HOMEPAGE_BRANCH);

      await fs.appendFile(path.join(distDir, 'index.html'), '\n<!-- changed -->\n', 'utf8');
      const result = await publishSite({ repo: bare, distDir });

      expect(result.published).toBe(true);
      const after = readBranch(bare, HOMEPAGE_BRANCH);
      expect(after.files).toEqual(['index.html']);
      expect(committedBytes(bare, `refs/heads/${HOMEPAGE_BRANCH}`, 'index.html').toString('utf8')).toContain('<!-- changed -->');
      // Still one commit: the branch is replaced, not accumulated
      expect(after.commits).toBe(1);
      expect(after.sha).not.toBe(before.sha);
      expect(readBranch(bare, 'main').files).toEqual(['README.md']);
    });

    it('refuses to publish the homepage to main or to an invalid branch name', async () => {
      const bare = await makeRemote();
      const distDir = await buildToTempDir();

      await expect(publishSite({ repo: bare, distDir, branch: 'main' })).rejects.toThrow(/never main/);
      await expect(publishSite({ repo: bare, distDir, branch: 'bad branch' })).rejects.toThrow(/Refusing to publish/);

      const main = readBranch(bare, 'main');
      expect(main.files).toEqual(['README.md']);
      expect(main.commits).toBe(1);
      expect(readBranch(bare, HOMEPAGE_BRANCH).exists).toBe(false);
    });

    it('stops before touching the remote when the homepage was not built', async () => {
      const bare = await makeRemote();
      const empty = await makeTempDir();

      await expect(publishSite({ repo: bare, distDir: empty })).rejects.toThrow(/run pnpm build:site first/);

      expect(readBranch(bare, 'main').commits).toBe(1);
      expect(readBranch(bare, HOMEPAGE_BRANCH).exists).toBe(false);
    });
  });

  it('requires a token for the GitHub destination', async () => {
    const distDir = await buildToTempDir();

    await expect(publishSite({ distDir })).rejects.toThrow(/GITHUB_TOKEN/);
  });

  it('fails with instructions when the workflow hands over no token', async () => {
    const repositoryRoot = path.dirname(DEFAULT_SITE_OUT_DIR);
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'site/publish.ts'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_TOKEN: '', GITHUB_REPOSITORY: 'livewithchilichill/ccfacts' },
    });

    // No token means failed, never silently skipped
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('::error::Project homepage was not published');
    expect(result.stderr).toContain('GITHUB_TOKEN');
    expect(result.stderr).toContain('permissions: contents: write');
    expect(result.stdout).toBe('');
  });
});
