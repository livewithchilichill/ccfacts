import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PORTAL_BRANCH, PORTAL_REPO, PROJECT_HOMEPAGE_DIR, REPO_SLUG } from '../src/constants.js';
import { isScriptEntryPoint } from './entry.js';
import {
  DEFAULT_AUTHOR,
  HOMEPAGE_BRANCH,
  countFiles,
  exists,
  githubUrl,
  pushUrl,
  redact,
  runGit,
} from './gh-pages.js';

/**
 * The publisher: syncs the homepage from this repository's orphan `gh-pages`
 * branch into the PNIC portal repository (`livewithchilichill/nic`), under the
 * `ccfacts/` directory — the base path the portal serves it at.
 *
 * The content is read from the `gh-pages` branch of the source repository
 * (this repository by default), never from a working tree: what gets published
 * is exactly the branch that `site/gh-pages.ts` keeps apart from `main`. Only
 * `ccfacts/` of the portal repository is replaced; nothing else in the portal
 * repository is touched, and nothing is committed when the directory already
 * matches. The portal's own workflow builds and deploys its Pages site, so the
 * page lands at https://nic.livewith.cc/ccfacts/ (served as that directory's
 * `index.html`, so the URL never shows the file name).
 *
 * The portal push needs a token that can write the portal repository:
 * `homepage-deploy.yml` mints a short-lived GitHub App installation token and
 * hands it over as `PORTAL_TOKEN`. The workflow's own `GITHUB_TOKEN` cannot
 * write another repository.
 */

export interface PublishSiteOptions {
  /** Repository whose branch holds the built homepage. Defaults to this repository. */
  sourceRepo?: string;
  /** Branch holding the built homepage. Defaults to `gh-pages`. */
  sourceBranch?: string;
  /** Token to read the source repository; not needed for a public repository or a local path. */
  sourceToken?: string;
  /** `owner/name` of the portal repository, or a git URL / local path. Defaults to `PORTAL_REPO`. */
  repo?: string;
  /** Branch of the portal repository the homepage is published to. Defaults to `PORTAL_BRANCH`. */
  branch?: string;
  /** Token with Contents: read and write on `repo`. Not needed for a git URL or local path. */
  token?: string;
  /** Directory inside the portal repository to replace. Defaults to `ccfacts`. */
  dir?: string;
  /** Short or full SHA of the source commit, recorded in the publish commit. */
  sourceSha?: string;
  /** Commit author for the publish commit. Defaults to the GitHub Actions bot. */
  author?: { name: string; email: string };
}

export interface PublishSiteResult {
  /** False when the destination directory already matched and nothing was pushed. */
  published: boolean;
  /** Commit created in the portal repository. */
  commit?: string;
  /** Files written into the destination directory. */
  files: number;
}

function gitOrThrow(cwd: string | undefined, args: string[], secret?: string): string {
  const result = runGit(args, cwd);
  if (result.status !== 0) {
    throw new Error(`git ${args[0]} failed: ${redact(result.stderr.trim() || result.stdout.trim(), secret)}`);
  }
  return result.stdout;
}

/**
 * Replaces `dir` in the portal repository's `branch` with the content of the
 * source repository's homepage branch and pushes the result. Nothing is
 * committed when the directory already matches.
 */
export async function publishSite(options: PublishSiteOptions = {}): Promise<PublishSiteResult> {
  const repo = options.repo?.trim() || PORTAL_REPO;
  const branch = options.branch?.trim() || PORTAL_BRANCH;
  const dir = (options.dir ?? PROJECT_HOMEPAGE_DIR).replace(/^\/+|\/+$/g, '');
  const secret = options.token;
  if (dir === '' || dir.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Refusing to publish into "${dir}": the destination must be one directory inside the portal repository`);
  }

  const sourceRepo = options.sourceRepo?.trim() || REPO_SLUG;
  const sourceBranch = options.sourceBranch?.trim() || HOMEPAGE_BRANCH;
  const sourceSecret = options.sourceToken;

  // Resolve both remotes before touching the network: a missing token is a configuration error
  const url = pushUrl(repo, secret);
  const sourceUrl = githubUrl(sourceRepo, sourceSecret);

  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ccfacts-portal-'));
  try {
    // What is published is the branch itself, not a build directory
    const sourceDir = path.join(work, 'homepage');
    gitOrThrow(undefined, ['clone', '--quiet', '--depth', '1', '--single-branch', '--branch', sourceBranch, sourceUrl, sourceDir], sourceSecret);
    if (!(await exists(path.join(sourceDir, 'index.html')))) {
      throw new Error(`The ${sourceBranch} branch of ${sourceRepo} has no index.html to publish`);
    }

    const checkout = path.join(work, 'portal');
    gitOrThrow(undefined, ['clone', '--quiet', '--depth', '1', '--single-branch', '--branch', branch, url, checkout], secret);

    const destination = path.join(checkout, dir);
    await fs.rm(destination, { recursive: true, force: true });
    await fs.mkdir(destination, { recursive: true });
    for (const entry of await fs.readdir(sourceDir)) {
      if (entry === '.git') continue;
      await fs.cp(path.join(sourceDir, entry), path.join(destination, entry), { recursive: true });
    }
    const files = await countFiles(destination);

    gitOrThrow(checkout, ['add', '-A', '--', dir], secret);
    const diff = runGit(['diff', '--cached', '--quiet'], checkout);
    if (diff.status === 0) return { published: false, files };
    if (diff.status !== 1) throw new Error(`git diff failed: ${redact(diff.stderr.trim(), secret)}`);

    const author = options.author ?? DEFAULT_AUTHOR;
    const source = options.sourceSha ? `Source: ${REPO_SLUG}@${options.sourceSha}` : '';
    const message = ['chore(homepage): publish CCFacts project homepage', source].filter((line) => line !== '').join('\n\n');
    gitOrThrow(
      checkout,
      ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '--quiet', '-m', message],
      secret,
    );
    const commit = gitOrThrow(checkout, ['rev-parse', 'HEAD'], secret).trim();
    gitOrThrow(checkout, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], secret);
    return { published: true, commit, files };
  } finally {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
  }
}

/** Printed when the workflow hands over no token: what to create and where to put it. */
export const MISSING_CONFIGURATION = [
  `::error::Project homepage was not published: this repository has no token for the PNIC portal repository (${PORTAL_REPO}).`,
  'Create a GitHub App with the Contents: read and write permission, installed on that repository only,',
  'then go to Settings → Secrets and variables → Actions and set:',
  '  Secret  HOMEPAGE_APP_ID           the App ID of that GitHub App',
  '  Secret  HOMEPAGE_APP_PRIVATE_KEY  the private key downloaded with the App (.pem)',
  'homepage-deploy.yml mints a short-lived token from the two for every run.',
].join('\n');

if (isScriptEntryPoint(import.meta.url)) {
  const token = process.env.PORTAL_TOKEN;
  if (!token) {
    console.error(MISSING_CONFIGURATION);
    process.exitCode = 1;
  } else {
    publishSite({
      sourceRepo: process.env.SOURCE_REPO || REPO_SLUG,
      sourceBranch: process.env.SOURCE_BRANCH || HOMEPAGE_BRANCH,
      sourceToken: process.env.SOURCE_TOKEN,
      repo: process.env.PORTAL_REPO || PORTAL_REPO,
      branch: process.env.PORTAL_BRANCH,
      token,
      dir: process.env.PORTAL_DIR,
      sourceSha: process.env.PORTAL_SOURCE_SHA,
    })
      .then((result) => {
        console.log(
          result.published
            ? `Published ${result.files} file(s) from the ${process.env.SOURCE_BRANCH || HOMEPAGE_BRANCH} branch to ${process.env.PORTAL_REPO || PORTAL_REPO} (${result.commit}).`
            : `Homepage in ${process.env.PORTAL_REPO || PORTAL_REPO} is already up to date; nothing to push.`,
        );
      })
      .catch((err: unknown) => {
        console.error(`::error::${(err as Error).message}`);
        process.exitCode = 1;
      });
  }
}
