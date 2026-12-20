import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPO_SLUG } from '../src/constants.js';
import { DEFAULT_SITE_OUT_DIR } from './build.js';
import { isScriptEntryPoint } from './entry.js';

/**
 * Publishes the built project homepage as the whole content of an orphan
 * branch of this repository: `gh-pages` by default.
 *
 * The homepage is build output, not source, so it never lives on `main`. Each
 * publish replaces the branch with one root commit that holds nothing but the
 * files of `dist-site/` — no history of its own, no other branch's files. The
 * branch is therefore completely isolated from `main` in both directions, and
 * it is the source `site/publish.ts` later syncs into the PNIC portal.
 *
 * The push uses the token GitHub Actions already provides for this repository
 * (`GITHUB_TOKEN`, with `permissions: contents: write`); there is no GitHub
 * App to install and no secret to configure.
 */

export interface PublishGhPagesOptions {
  /** Directory holding the built homepage. Defaults to `dist-site/`. */
  distDir?: string;
  /** Branch that receives the homepage. Defaults to `gh-pages`. Never `main`. */
  branch?: string;
  /** Remote to push to: `owner/name` on GitHub (needs `token`), or a git URL / local path. Defaults to this repository. */
  repo?: string;
  /** Token with Contents: read and write on `repo`. Not needed for a git URL or local path. */
  token?: string;
  /** Short or full SHA of the source commit, recorded in the publish commit. */
  sourceSha?: string;
  /** Commit author for the publish commit. Defaults to the GitHub Actions bot. */
  author?: { name: string; email: string };
}

export interface PublishGhPagesResult {
  /** False when the branch already held exactly these files and nothing was pushed. */
  published: boolean;
  /** Root commit of the branch, when it was pushed. */
  commit?: string;
  /** Files in the published branch. */
  files: number;
}

/** Branch of this repository that holds the built homepage, isolated from `main`. */
export const HOMEPAGE_BRANCH = 'gh-pages';

/** The commit identity GitHub attributes to workflow runs. */
export const DEFAULT_AUTHOR = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

/** `owner/name` of a GitHub repository. */
export const GITHUB_REPO_SLUG = /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)$/;

export interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs git without any interactive prompt, so a missing credential fails instead of hanging. */
export function runGit(args: string[], cwd?: string): GitResult {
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
export function redact(text: string, secret?: string): string {
  return secret ? text.split(secret).join('***') : text;
}

export function git(cwd: string, args: string[], secret?: string): string {
  const result = runGit(args, cwd);
  if (result.status !== 0) {
    throw new Error(`git ${args[0]} failed: ${redact(result.stderr.trim() || result.stdout.trim(), secret)}`);
  }
  return result.stdout;
}

/** Anonymous git URL of `owner/name`, carrying `token` when one is given. */
export function githubUrl(repo: string, token: string | undefined): string {
  const slug = GITHUB_REPO_SLUG.exec(repo);
  if (!slug) return repo;
  if (!token) return `https://github.com/${slug[1]}/${slug[2]}.git`;
  return `https://x-access-token:${token}@github.com/${slug[1]}/${slug[2]}.git`;
}

/** Git URL of `owner/name`, which cannot be pushed to without a token. */
export function pushUrl(repo: string, token: string | undefined): string {
  const slug = GITHUB_REPO_SLUG.exec(repo);
  if (!slug) return repo;
  if (!token) {
    throw new Error(`Publishing to ${repo} needs a token with Contents: read and write access`);
  }
  return `https://x-access-token:${token}@github.com/${slug[1]}/${slug[2]}.git`;
}

export async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function countFiles(dir: string, skip: readonly string[] = []): Promise<number> {
  let count = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (skip.includes(entry.name)) continue;
    count += entry.isDirectory() ? await countFiles(path.join(dir, entry.name), skip) : 1;
  }
  return count;
}

/**
 * Replaces `branch` with one root commit holding the built homepage and pushes
 * it. Nothing is pushed when the branch already holds exactly these files.
 */
export async function publishGhPages(options: PublishGhPagesOptions = {}): Promise<PublishGhPagesResult> {
  const branch = options.branch?.trim() || HOMEPAGE_BRANCH;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) || branch.includes('..') || branch === 'main' || branch === 'master') {
    throw new Error(`Refusing to publish the homepage to "${branch}": the homepage needs a branch of its own, never main`);
  }

  const repo = options.repo?.trim() || REPO_SLUG;
  const secret = options.token;
  const distDir = path.resolve(options.distDir ?? DEFAULT_SITE_OUT_DIR);
  if (!(await exists(path.join(distDir, 'index.html')))) {
    throw new Error(`${path.relative(process.cwd(), distDir).split(path.sep).join('/')}/index.html not found: run pnpm build:site first`);
  }

  const url = pushUrl(repo, secret);
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-homepage-'));
  try {
    // A fresh repository: the branch starts as an orphan, its root commit has no parent
    git(work, ['init', '--quiet', '-b', branch], secret);
    await fs.cp(distDir, work, { recursive: true });
    const files = await countFiles(work, ['.git']);
    git(work, ['add', '-A', '--', '.'], secret);

    const author = options.author ?? DEFAULT_AUTHOR;
    const source = options.sourceSha ? `Source: ${REPO_SLUG}@${options.sourceSha}` : '';
    const message = ['chore(homepage): publish CCFacts project homepage', source].filter((line) => line !== '').join('\n\n');
    git(
      work,
      ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '--quiet', '-m', message],
      secret,
    );
    const commit = git(work, ['rev-parse', 'HEAD'], secret).trim();

    // Identical tree on the branch: nothing to push
    const remoteHeads = git(work, ['ls-remote', '--heads', url, `refs/heads/${branch}`], secret);
    if (remoteHeads.trim() !== '') {
      git(work, ['fetch', '--quiet', '--depth', '1', url, `refs/heads/${branch}`], secret);
      const remoteTree = git(work, ['rev-parse', 'FETCH_HEAD^{tree}'], secret).trim();
      const localTree = git(work, ['rev-parse', 'HEAD^{tree}'], secret).trim();
      if (remoteTree === localTree) return { published: false, files };
    }

    git(work, ['push', '--quiet', '--force', url, `HEAD:refs/heads/${branch}`], secret);
    return { published: true, commit, files };
  } finally {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
  }
}

if (isScriptEntryPoint(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY || REPO_SLUG;
  const token = process.env.GITHUB_TOKEN;
  const branch = process.env.HOMEPAGE_BRANCH || HOMEPAGE_BRANCH;
  if (GITHUB_REPO_SLUG.test(repo) && !token) {
    console.error(
      [
        '::error::Project homepage was not published to the gh-pages branch: this run has no GITHUB_TOKEN with Contents: read and write access.',
        'homepage-deploy.yml passes the workflow\'s own token; make sure the workflow grants `permissions: contents: write`.',
      ].join('\n'),
    );
    process.exitCode = 1;
  } else {
    publishGhPages({ repo, token, branch, sourceSha: process.env.GITHUB_SHA })
      .then((result) => {
        console.log(
          result.published
            ? `Published ${result.files} file(s) to the ${branch} branch of ${repo} (${result.commit}).`
            : `The ${branch} branch of ${repo} already holds this homepage; nothing to push.`,
        );
      })
      .catch((err: unknown) => {
        console.error(`::error::${(err as Error).message}`);
        process.exitCode = 1;
      });
  }
}
