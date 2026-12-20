import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PORTAL_BRANCH, PORTAL_REPO, PROJECT_HOMEPAGE_DIR, REPO_SLUG } from '../src/constants.js';
import { DEFAULT_SITE_OUT_DIR } from './build.js';
import { isScriptEntryPoint } from './entry.js';

/**
 * Publishes the built project homepage into the PNIC portal repository.
 *
 * The homepage is served at `https://nic.livewith.cc/ccfacts/`. That site is
 * the portal's: a GitHub Pages deployment that the portal repository's own
 * workflow builds from the files on its branch. Publishing means syncing the
 * built page into one directory of that repository — `ccfacts/`, its base
 * path — and nothing else in the repository is touched; the portal's next
 * build takes the page live.
 *
 * The token is the workflow's business: `homepage-deploy.yml` mints a
 * short-lived installation token from a GitHub App installed on the portal
 * repository and hands it over as `PORTAL_TOKEN`. The workflow's own
 * `GITHUB_TOKEN` would not do — it cannot write another repository.
 */

export interface PublishSiteOptions {
  /** Directory holding the built homepage. Defaults to `dist-site/`. */
  distDir?: string;
  /** `owner/name` of the GitHub repository serving the site, or a git URL / local path. */
  repo?: string;
  /** Branch the portal repository serves the site from. Defaults to `PORTAL_BRANCH`. */
  branch?: string;
  /** Token with Contents: read and write on `repo`. Not needed for a git URL or local path. */
  token?: string;
  /** Directory inside the portal repository to replace. Defaults to the homepage's base path. */
  dir?: string;
  /** Short or full SHA of the source commit, recorded in the publish commit. */
  sourceSha?: string;
  /** Commit author for the publish commit. Defaults to the GitHub Actions bot. */
  author?: { name: string; email: string };
}

export interface PublishSiteResult {
  /** False when the destination already matched and nothing was pushed. */
  published: boolean;
  /** Commit created in the portal repository. */
  commit?: string;
  /** Files written into the destination directory. */
  files: number;
}

/** The commit identity GitHub attributes to workflow runs. */
const DEFAULT_AUTHOR = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

const GITHUB_REPO_SLUG = /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)$/;

interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs git without any interactive prompt, so a missing credential fails instead of hanging. */
function runGit(args: string[], cwd?: string): GitResult {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  delete env.GIT_ASKPASS;
  delete env.SSH_ASKPASS;
  const result = spawnSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run git: ${result.error.message}`);
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

/** The token travels in the remote URL, so it must never reach an error message or a log. */
function redact(text: string, secret?: string): string {
  return secret ? text.split(secret).join('***') : text;
}

function git(cwd: string | undefined, args: string[], secret?: string): string {
  const result = runGit(args, cwd);
  if (result.status !== 0) {
    throw new Error(`git ${args[0]} failed: ${redact(result.stderr.trim() || result.stdout.trim(), secret)}`);
  }
  return result.stdout;
}

function remoteUrl(repo: string, token: string | undefined): string {
  const slug = GITHUB_REPO_SLUG.exec(repo);
  if (!slug) return repo;
  if (!token) {
    throw new Error(`Publishing to ${repo} needs a token with Contents: read and write access (PORTAL_TOKEN)`);
  }
  return `https://x-access-token:${token}@github.com/${slug[1]}/${slug[2]}.git`;
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function countFiles(dir: string): Promise<number> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    count += entry.isDirectory() ? await countFiles(path.join(dir, entry.name)) : 1;
  }
  return count;
}

/**
 * Replaces `dir` in the portal repository's `branch` with the built homepage and
 * pushes the result. Nothing is committed when the directory already matches.
 */
export async function publishSite(options: PublishSiteOptions = {}): Promise<PublishSiteResult> {
  const repo = options.repo?.trim();
  const branch = options.branch?.trim() || PORTAL_BRANCH;
  const dir = (options.dir ?? PROJECT_HOMEPAGE_DIR).replace(/^\/+|\/+$/g, '');
  const secret = options.token;
  if (!repo) throw new Error('No portal repository given (PORTAL_REPO)');
  if (dir === '' || dir.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Refusing to publish into "${dir}": the destination must be one directory inside the portal repository`);
  }

  const distDir = path.resolve(options.distDir ?? DEFAULT_SITE_OUT_DIR);
  if (!(await exists(path.join(distDir, 'index.html')))) {
    throw new Error(`${path.relative(process.cwd(), distDir).split(path.sep).join('/')}/index.html not found: run pnpm build:site first`);
  }

  const url = remoteUrl(repo, secret);
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-homepage-'));
  try {
    const checkout = path.join(work, 'site');
    git(undefined, ['clone', '--quiet', '--depth', '1', '--single-branch', '--branch', branch, url, checkout], secret);

    const destination = path.join(checkout, dir);
    await fs.rm(destination, { recursive: true, force: true });
    await fs.mkdir(destination, { recursive: true });
    await fs.cp(distDir, destination, { recursive: true });
    const files = await countFiles(destination);

    git(checkout, ['add', '-A', '--', dir], secret);
    const diff = runGit(['diff', '--cached', '--quiet'], checkout);
    if (diff.status === 0) return { published: false, files };
    if (diff.status !== 1) throw new Error(`git diff failed: ${redact(diff.stderr.trim(), secret)}`);

    const author = options.author ?? DEFAULT_AUTHOR;
    const source = options.sourceSha ? `Source: ${REPO_SLUG}@${options.sourceSha}` : '';
    const message = ['chore(homepage): publish CCFacts project homepage', source].filter((line) => line !== '').join('\n\n');
    git(
      checkout,
      ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '--quiet', '-m', message],
      secret,
    );
    const commit = git(checkout, ['rev-parse', 'HEAD'], secret).trim();
    git(checkout, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], secret);
    return { published: true, commit, files };
  } finally {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
  }
}

/** Printed when the workflow hands over no token: what to create and where to put it. */
const MISSING_CONFIGURATION = [
  `::error::Project homepage was not published: this repository has no token for the PNIC portal repository (${PORTAL_REPO}).`,
  'Create a GitHub App with the Contents: read and write permission, installed on that repository only,',
  'then go to Settings → Secrets and variables → Actions and set:',
  '  Secret  HOMEPAGE_APP_ID           the App ID of that GitHub App',
  '  Secret  HOMEPAGE_APP_PRIVATE_KEY  the private key downloaded with the App (.pem)',
  'homepage-deploy.yml mints a short-lived token from the two for every run.',
].join('\n');

if (isScriptEntryPoint(import.meta.url)) {
  const repo = process.env.PORTAL_REPO || PORTAL_REPO;
  const token = process.env.PORTAL_TOKEN;
  if (!token) {
    console.error(MISSING_CONFIGURATION);
    process.exitCode = 1;
  } else {
    publishSite({ repo, token, branch: process.env.PORTAL_BRANCH, sourceSha: process.env.PORTAL_SOURCE_SHA })
      .then((result) => {
        console.log(
          result.published
            ? `Published ${result.files} file(s) to ${repo} (${result.commit}).`
            : `Homepage in ${repo} is already up to date; nothing to push.`,
        );
      })
      .catch((err: unknown) => {
        console.error(`::error::${(err as Error).message}`);
        process.exitCode = 1;
      });
  }
}
