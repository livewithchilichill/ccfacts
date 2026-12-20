import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isScriptEntryPoint } from './entry.js';
import { renderProjectHomepageHtml } from './page.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SITE_OUT_DIR = path.join(ROOT_DIR, 'dist-site');

/** Directory entries that mark a folder as a project root rather than build output. */
const PROJECT_ROOT_MARKERS = ['package.json', '.git'];

export interface BuildSiteOptions {
  /** Output directory. Defaults to `dist-site/` in the repository root. */
  outDir?: string;
}

export interface BuildSiteResult {
  /** Absolute path of the written `index.html`. */
  htmlPath: string;
}

/** Whether `child` lies inside `parent` (not equal to it). */
function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Empties the output directory. The guard refuses the repository root and
 * anything that looks like a project root, so a wrong `outDir` cannot wipe
 * source files.
 */
async function resetOutputDir(outDir: string): Promise<void> {
  if (outDir === ROOT_DIR || isInside(ROOT_DIR, outDir)) {
    throw new Error(`Refusing to use ${outDir} as site output: it contains the repository.`);
  }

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

  const markers = entries.filter((entry) => PROJECT_ROOT_MARKERS.includes(entry.name)).map((entry) => entry.name);
  if (markers.length > 0) {
    throw new Error(`Refusing to empty ${outDir}: it looks like a project root (${markers.join(', ')}).`);
  }

  await Promise.all(entries.map((entry) => fs.rm(path.join(outDir, entry.name), { recursive: true, force: true })));
}

/** Builds the PNIC project homepage into `index.html` of the output directory. */
export async function buildSite(options: BuildSiteOptions = {}): Promise<BuildSiteResult> {
  const outDir = path.resolve(options.outDir ?? DEFAULT_SITE_OUT_DIR);
  await resetOutputDir(outDir);
  const htmlPath = path.join(outDir, 'index.html');
  await fs.writeFile(htmlPath, renderProjectHomepageHtml(), 'utf8');
  return { htmlPath };
}

if (isScriptEntryPoint(import.meta.url)) {
  buildSite()
    .then(({ htmlPath }) => console.log(`Built project homepage to ${path.relative(process.cwd(), htmlPath)}.`))
    .catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    });
}
