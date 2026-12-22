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
  PORTAL_BRANCH,
  PORTAL_REPO,
  PROJECT_HOMEPAGE_BASE_PATH,
  PROJECT_HOMEPAGE_DIR,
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
import { HOMEPAGE_BRANCH, publishGhPages } from '../site/gh-pages.js';
import { publishSite } from '../site/publish.js';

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

  it('emits project-centric SEO and sharing metadata without external assets or instance details', () => {
    const html = renderProjectHomepageHtml();
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
    const metaContent = (attr: 'name' | 'property', key: string): string | undefined =>
      head.match(new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]*)"`))?.[1];

    const description = metaContent('name', 'description');
    expect(description).toBeTruthy();
    expect(metaContent('name', 'robots')).toBe('index, follow');
    expect(metaContent('property', 'og:type')).toBe('website');
    expect(metaContent('property', 'og:site_name')).toBe('CCFacts');
    expect(metaContent('property', 'og:title')).toBe('CCFacts · 开放事实仓库');
    expect(metaContent('property', 'og:description')).toBe(description);
    expect(metaContent('property', 'og:url')).toBe(projectHomepageUrl());
    expect(metaContent('property', 'og:locale')).toBe('zh_CN');
    expect(metaContent('name', 'twitter:card')).toBe('summary');
    expect(metaContent('name', 'twitter:title')).toBe('CCFacts · 开放事实仓库');
    expect(metaContent('name', 'twitter:description')).toBe(description);
    expect(head).not.toMatch(/(?:og|twitter):image\b/i);
    expect(head).not.toMatch(/index\.html/i);

    const allMetaContents = [...head.matchAll(/<meta\b[^>]*\bcontent="([^"]*)"/g)].map((match) => visibleText(match[1])).join(' ');
    for (const token of [OFFICIAL.name, ...OFFICIAL.name.split(/\s+/), /chilichill/i, /live with/i, '网群', 'Lw/CC', 'PNIC', '厚嘴唇', '第一站', '乐迷', 'OpenData']) {
      expect(allMetaContents, String(token)).not.toMatch(token);
    }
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
    // A bare URL followed by full-width punctuation gets the punctuation glued into its
    // href on GitHub, so the statements link the URLs explicitly: [url](url). Visible text
    // is the constants' wording, character for character.
    const wording = (markdown: string): string => markdown.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1');

    for (const file of ['README.md', 'AGENTS.md']) {
      const markdown = await fs.readFile(path.join(repositoryRoot, file), 'utf8');
      expect(wording(markdown), file).toContain(ATTRIBUTION_ZH);
      expect(wording(markdown), file).toContain(NON_AFFILIATION_ZH);
      // Explicit links keep the hrefs ending at the URL, with the punctuation outside
      for (const [url, trailing] of [['https://nic.livewith.cc', '。'], ['https://www.chilichill-music.com', '）']] as const) {
        expect(markdown, `${file}: ${url}`).toContain(`[${url}](${url})${trailing}`);
      }
      // No bare URL may sit against full-width punctuation anywhere in the document
      // (URLs inside inline code or markdown links are not auto-linked, so they are fine)
      expect(markdown, file).not.toMatch(/https?:\/\/[^\s<>)"'\]`]*[\u3000-\u303f\uff00-\uffef]/);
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

  it('ships its own third-party notices for dependencies and brand wording', async () => {
    const repositoryRoot = path.dirname(DEFAULT_SITE_OUT_DIR);
    const notices = await fs.readFile(path.join(repositoryRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');

    expect(notices.startsWith('# Third-Party Notices — ccfacts\n')).toBe(true);
    expect(notices).toContain('ChiliChill Brand & Intellectual Property Notice');
    // The project's licence is named, and the network's wording present (links angle-bracketed in markdown)
    expect(notices).toContain('MIT + NO CLAUDE License (MITNC-1.0)');
    expect(notices).toContain(ATTRIBUTION_ZH.replace('门户 https://nic.livewith.cc', '门户 <https://nic.livewith.cc>'));
    expect(notices).toContain(NON_AFFILIATION_ZH.replace('官网 https://www.chilichill-music.com）', '官网 <https://www.chilichill-music.com>）'));
    for (const dependency of ['react', 'vite', 'yaml', 'zod', 'typescript']) {
      expect(notices).toContain(`\`${dependency}\``);
    }
  });

  it('is served at a directory URL that never shows the index.html file name', () => {
    const html = renderProjectHomepageHtml();

    // GitHub Pages serves ccfacts/index.html at /ccfacts/; the canonical address is that directory
    expect(html).toContain(`<link rel="canonical" href="${projectHomepageUrl()}">`);
    expect(projectHomepageUrl()).toBe('https://nic.livewith.cc/ccfacts/');
    expect(projectHomepageUrl().endsWith('/')).toBe(true);
    // Nothing in the page links to the file name, explicitly or encoded
    expect(html).not.toMatch(/ccfacts\/index\.html|ccfacts%2Findex\.html/i);
    // The manifest advertises the directory without the file name either
    expect(PROJECT_HOMEPAGE_URL).toBe('https://nic.livewith.cc/ccfacts');
    expect(PROJECT_HOMEPAGE_URL).not.toContain('index.html');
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

describe('homepage publishing', () => {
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

  async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
    for (const [relative, content] of Object.entries(files)) {
      const full = path.join(root, relative);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, content, 'utf8');
    }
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

  /**
   * A stand-in for the ccfacts remote the portal publisher reads: a `main`
   * branch (source code) and a `gh-pages` branch (the built homepage).
   */
  async function makeSourceRepo(options: { ghPagesFiles?: Record<string, string> } = {}): Promise<string> {
    const root = await makeTempDir();
    const bare = path.join(root, 'ccfacts.git');
    gitIn(undefined, ['init', '--quiet', '--bare', bare]);
    gitIn(bare, ['symbolic-ref', 'HEAD', 'refs/heads/main']);

    const mainSeed = path.join(root, 'seed-main');
    gitIn(undefined, ['init', '--quiet', '-b', 'main', mainSeed]);
    await writeFiles(mainSeed, {
      'README.md': '# source main\n',
      'index.html': '<html>main branch is source code, never the published homepage</html>\n',
    });
    gitIn(mainSeed, ['add', '-A']);
    gitIn(mainSeed, ['-c', 'user.name=Seed', '-c', 'user.email=seed@example.com', 'commit', '--quiet', '-m', 'source']);
    gitIn(mainSeed, ['push', '--quiet', bare, 'main']);

    const pagesSeed = path.join(root, 'seed-pages');
    gitIn(undefined, ['init', '--quiet', '-b', HOMEPAGE_BRANCH, pagesSeed]);
    await writeFiles(pagesSeed, options.ghPagesFiles ?? { 'index.html': '<html>built homepage</html>\n' });
    gitIn(pagesSeed, ['add', '-A']);
    gitIn(pagesSeed, ['-c', 'user.name=Seed', '-c', 'user.email=seed@example.com', 'commit', '--quiet', '-m', 'homepage']);
    gitIn(pagesSeed, ['push', '--quiet', bare, HOMEPAGE_BRANCH]);
    return bare;
  }

  /** A stand-in for the PNIC portal repository: a root page, another project and a stale ccfacts/. */
  async function makePortalRepo(): Promise<string> {
    const root = await makeTempDir();
    const bare = path.join(root, 'nic.git');
    const seed = path.join(root, 'seed');
    gitIn(undefined, ['init', '--quiet', '--bare', bare]);
    gitIn(bare, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
    gitIn(root, ['clone', '--quiet', bare, seed]);
    await writeFiles(seed, {
      'index.html': '<html>NIC</html>',
      'other-project/index.html': 'other project',
      [`${PROJECT_HOMEPAGE_DIR}/index.html`]: 'stale homepage',
      [`${PROJECT_HOMEPAGE_DIR}/stale-asset.css`]: 'stale',
    });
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

  describe('the gh-pages branch (site/gh-pages.ts)', () => {
    it('names the homepage branch gh-pages, apart from the default branch', () => {
      expect(HOMEPAGE_BRANCH).toBe('gh-pages');
      expect(HOMEPAGE_BRANCH).not.toBe('main');
    });

    describe.skipIf(!hasGit)('with git available', () => {
      it('publishes the homepage as an orphan branch, isolated from main and recording the source commit', async () => {
        const bare = await makeRemote();
        const distDir = await buildToTempDir();

        const result = await publishGhPages({ repo: bare, distDir, sourceSha: 'abc1234' });

        expect(result.published).toBe(true);
        expect(result.files).toBe(1);

        const branch = readBranch(bare, HOMEPAGE_BRANCH);
        expect(branch.exists).toBe(true);
        // Nothing but the built page: no source files, no leftovers
        expect(branch.files).toEqual(['index.html']);
        // What the portal publisher reads is the committed blob: identical to the build, byte for byte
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
        await publishGhPages({ repo: bare, distDir });
        const before = readBranch(bare, HOMEPAGE_BRANCH);

        const again = await publishGhPages({ repo: bare, distDir, sourceSha: 'abc1234' });

        expect(again.published).toBe(false);
        const after = readBranch(bare, HOMEPAGE_BRANCH);
        expect(after.commits).toBe(1);
        expect(after.sha).toBe(before.sha);
      });

      it('replaces the branch with one fresh root commit when the homepage changes', async () => {
        const bare = await makeRemote();
        const distDir = await buildToTempDir();
        await publishGhPages({ repo: bare, distDir });
        const before = readBranch(bare, HOMEPAGE_BRANCH);

        await fs.appendFile(path.join(distDir, 'index.html'), '\n<!-- changed -->\n', 'utf8');
        const result = await publishGhPages({ repo: bare, distDir });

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

        await expect(publishGhPages({ repo: bare, distDir, branch: 'main' })).rejects.toThrow(/never main/);
        await expect(publishGhPages({ repo: bare, distDir, branch: 'bad branch' })).rejects.toThrow(/Refusing to publish/);

        const main = readBranch(bare, 'main');
        expect(main.files).toEqual(['README.md']);
        expect(main.commits).toBe(1);
        expect(readBranch(bare, HOMEPAGE_BRANCH).exists).toBe(false);
      });

      it('stops before touching the remote when the homepage was not built', async () => {
        const bare = await makeRemote();
        const empty = await makeTempDir();

        await expect(publishGhPages({ repo: bare, distDir: empty })).rejects.toThrow(/run pnpm build:site first/);

        expect(readBranch(bare, 'main').commits).toBe(1);
        expect(readBranch(bare, HOMEPAGE_BRANCH).exists).toBe(false);
      });
    });

    it('requires a token for the GitHub destination', async () => {
      const distDir = await buildToTempDir();

      await expect(publishGhPages({ distDir })).rejects.toThrow(/needs a token/);
    });

    it('fails with instructions when the workflow hands over no token', async () => {
      const repositoryRoot = path.dirname(DEFAULT_SITE_OUT_DIR);
      const result = spawnSync(process.execPath, ['--import', 'tsx', 'site/gh-pages.ts'], {
        cwd: repositoryRoot,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_TOKEN: '', GITHUB_REPOSITORY: 'livewithchilichill/ccfacts' },
      });

      // No token means failed, never silently skipped
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('::error::Project homepage was not published to the gh-pages branch');
      expect(result.stderr).toContain('GITHUB_TOKEN');
      expect(result.stderr).toContain('permissions: contents: write');
      expect(result.stdout).toBe('');
    });
  });

  describe('the PNIC portal publisher (site/publish.ts)', () => {
    it('names the portal repository, branch and directory in the project constants', () => {
      expect(PORTAL_REPO).toBe('livewithchilichill/nic');
      expect(PORTAL_BRANCH).toBe('main');
      expect(PROJECT_HOMEPAGE_DIR).toBe('ccfacts');
      expect(PROJECT_HOMEPAGE_BASE_PATH).toBe(`/${PROJECT_HOMEPAGE_DIR}/`);
    });

    describe.skipIf(!hasGit)('with git available', () => {
      it('publishes the gh-pages branch into ccfacts/ of the portal repository and records the source commit', async () => {
        const source = await makeSourceRepo();
        const portal = await makePortalRepo();

        const result = await publishSite({ sourceRepo: source, repo: portal, sourceSha: 'abc1234' });

        expect(result.published).toBe(true);
        const state = readBranch(portal, PORTAL_BRANCH);
        // Only ccfacts/ changed; stale homepage files are gone; every other file stays
        expect(state.files).toEqual(['ccfacts/index.html', 'index.html', 'other-project/index.html']);
        expect(committedBytes(portal, `refs/heads/${PORTAL_BRANCH}`, 'ccfacts/index.html').toString('utf8')).toBe('<html>built homepage</html>\n');
        expect(committedBytes(portal, `refs/heads/${PORTAL_BRANCH}`, 'index.html').toString('utf8')).toBe('<html>NIC</html>');
        expect(committedBytes(portal, `refs/heads/${PORTAL_BRANCH}`, 'other-project/index.html').toString('utf8')).toBe('other project');
        expect(state.commits).toBe(2);
        expect(state.lastMessage).toContain('chore(homepage): publish CCFacts project homepage');
        expect(state.lastMessage).toContain('Source: livewithchilichill/ccfacts@abc1234');
        expect(state.lastAuthor).toBe('github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>');
      });

      it('reads the gh-pages branch, never another branch of the source repository', async () => {
        const source = await makeSourceRepo();
        const portal = await makePortalRepo();

        await publishSite({ sourceRepo: source, repo: portal });

        // The source main branch also has an index.html; the portal got the one from gh-pages
        const state = readBranch(portal, PORTAL_BRANCH);
        expect(state.files.filter((file) => file.startsWith(`${PROJECT_HOMEPAGE_DIR}/`))).toEqual([`${PROJECT_HOMEPAGE_DIR}/index.html`]);
        expect(committedBytes(portal, `refs/heads/${PORTAL_BRANCH}`, `${PROJECT_HOMEPAGE_DIR}/index.html`).toString('utf8')).toBe('<html>built homepage</html>\n');
      });

      it('pushes nothing when the portal directory is already up to date', async () => {
        const source = await makeSourceRepo();
        const portal = await makePortalRepo();
        await publishSite({ sourceRepo: source, repo: portal });

        const again = await publishSite({ sourceRepo: source, repo: portal, sourceSha: 'abc1234' });

        expect(again.published).toBe(false);
        expect(readBranch(portal, PORTAL_BRANCH).commits).toBe(2);
      });

      it('refuses to replace the whole portal repository or leave its tree', async () => {
        const source = await makeSourceRepo();
        const portal = await makePortalRepo();

        await expect(publishSite({ sourceRepo: source, repo: portal, dir: '/' })).rejects.toThrow(/Refusing to publish/);
        await expect(publishSite({ sourceRepo: source, repo: portal, dir: '../outside' })).rejects.toThrow(/Refusing to publish/);

        expect(readBranch(portal, PORTAL_BRANCH).commits).toBe(1);
      });

      it('refuses to publish when the source branch has no index.html', async () => {
        const source = await makeSourceRepo({ ghPagesFiles: { 'README.md': 'no homepage here' } });
        const portal = await makePortalRepo();

        await expect(publishSite({ sourceRepo: source, repo: portal })).rejects.toThrow(/has no index\.html/);

        expect(readBranch(portal, PORTAL_BRANCH).commits).toBe(1);
      });
    });

    it('requires a token for the GitHub portal destination', async () => {
      await expect(publishSite({})).rejects.toThrow(/needs a token/);
    });

    it('fails with instructions when the workflow hands over no portal token', async () => {
      const repositoryRoot = path.dirname(DEFAULT_SITE_OUT_DIR);
      const result = spawnSync(process.execPath, ['--import', 'tsx', 'site/publish.ts'], {
        cwd: repositoryRoot,
        encoding: 'utf8',
        env: { ...process.env, PORTAL_TOKEN: '' },
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('::error::Project homepage was not published');
      expect(result.stderr).toContain(PORTAL_REPO);
      expect(result.stderr).toContain('HOMEPAGE_APP_ID');
      expect(result.stderr).toContain('HOMEPAGE_APP_PRIVATE_KEY');
      expect(result.stdout).toBe('');
    });
  });
});
