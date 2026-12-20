import fs from 'node:fs/promises';
import path from 'node:path';
import { applyMutation } from './apply-mutation.js';
import { buildStaticApi } from './build-api.js';
import { buildEditor, serveEditor } from './editor-build.js';
import type { InstanceConfig } from './instance.js';
import { editorOutputDir } from './instance.js';
import { DEFAULT_INSTANCE_CONFIG_PATH, loadInstanceConfig } from './instance-config.js';
import { writeJsonSchemas } from './schemas-export.js';
import { validateDataDirectory } from './validator.js';

/**
 * `ccfacts`, the command line of an instance's repository. Every path is
 * relative to the current directory, and the instance configuration is read
 * from `--config`, then `CCFACTS_INSTANCE`, then `ccfacts.config.json`.
 */

const USAGE = `ccfacts — validate structured facts and build them into a static API and an editor

Usage:
  ccfacts validate        [--data-dir <dir>] [--allow-draft] [--json]
  ccfacts build api       [--config <path|json>] [--data-dir <dir>] [--out-dir <dir>]
  ccfacts build editor    [--config <path|json>] [--out-dir <dir>]
  ccfacts build schemas   [--schemas-dir <dir>]
  ccfacts apply-mutation  [--data-dir <dir>] (--file <path> | $MUTATION_PAYLOAD)
  ccfacts dev editor      [--config <path|json>] [--port <number>] [--host <host>]

Defaults, relative to the current directory: data for --data-dir, dist for --out-dir,
ccfacts.config.json for --config (unless $CCFACTS_INSTANCE names a file or holds the JSON itself).
build editor writes to <out-dir>/ under the instance's editor path (dist/editor by default).`;

/** The options each command accepts besides `--help`. */
const OPTIONS: Readonly<Record<string, readonly string[]>> = {
  validate: ['--data-dir', '--allow-draft', '--json'],
  'build api': ['--config', '--data-dir', '--out-dir'],
  'build editor': ['--config', '--out-dir'],
  'build schemas': ['--schemas-dir'],
  'apply-mutation': ['--data-dir', '--file'],
  'dev editor': ['--config', '--port', '--host'],
};

interface Arguments {
  /** The command, as the positional words joined by a space. */
  command: string;
  flags: Map<string, string | true>;
}

/** Splits command-line words into the command and its `--flag [value]` pairs. */
function parseArguments(words: readonly string[]): Arguments {
  const flags = new Map<string, string | true>();
  const positional: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (!word.startsWith('--')) {
      positional.push(word);
      continue;
    }
    const next = words[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(word, next);
      index += 1;
    } else {
      flags.set(word, true);
    }
  }
  return { command: positional.join(' '), flags };
}

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

/** The command's single value of a flag, if given. */
function value(args: Arguments, flag: string): string | undefined {
  const found = args.flags.get(flag);
  if (found === undefined || found === true) return undefined;
  return found;
}

/** The command's directory-valued flag, resolved against the current directory. */
function directory(args: Arguments, flag: string, fallback: string): string {
  return path.resolve(value(args, flag) ?? fallback);
}

function assertKnownOptions(args: Arguments): void {
  const allowed = OPTIONS[args.command];
  if (!allowed) fail(`Unknown command "${args.command || '(none)'}".`);
  for (const flag of args.flags.keys()) {
    if (!allowed.includes(flag)) fail(`Unknown option ${flag} for "${args.command}".`);
  }
}

/**
 * The instance to build for. `ccfacts build editor` and `ccfacts dev editor`
 * hand it to the editor's Vite configuration through `CCFACTS_INSTANCE`.
 */
function instance(args: Arguments): InstanceConfig {
  const instance = loadInstanceConfig(value(args, '--config') ?? process.env.CCFACTS_INSTANCE ?? DEFAULT_INSTANCE_CONFIG_PATH);
  process.env.CCFACTS_INSTANCE = JSON.stringify(instance);
  return instance;
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  if (args.command === 'help' || args.flags.has('--help') || args.flags.has('-h')) {
    console.log(USAGE);
    return;
  }
  assertKnownOptions(args);

  switch (args.command) {
    case 'validate': {
      const report = await validateDataDirectory(directory(args, '--data-dir', 'data'), {
        requireMergeReady: !args.flags.has('--allow-draft'),
      });

      if (args.flags.has('--json')) {
        console.log(
          JSON.stringify(
            {
              valid: report.valid,
              count: report.records.length,
              errors: report.errors,
              warnings: report.warnings,
            },
            null,
            2,
          ),
        );
      } else {
        console.log(`Validated ${report.records.length} fact file(s).`);
        for (const warning of report.warnings) {
          console.warn(`[WARN] ${warning.file} (${warning.code}): ${warning.message}`);
        }
        for (const error of report.errors) {
          console.error(`[ERROR] ${error.file} (${error.code}): ${error.message}`);
        }
      }

      if (!report.valid) process.exit(1);
      return;
    }

    case 'build api': {
      const summary = await buildStaticApi({
        instance: instance(args),
        dataDir: directory(args, '--data-dir', 'data'),
        outDir: directory(args, '--out-dir', 'dist'),
      });
      console.log(
        `Built static API to ${directory(args, '--out-dir', 'dist')}: ${summary.total} facts (${JSON.stringify(summary.counts)}), ${summary.warningsCount} warning(s).`,
      );
      return;
    }

    case 'build editor': {
      const outDir = path.join(directory(args, '--out-dir', 'dist'), editorOutputDir(instance(args)));
      await buildEditor(outDir);
      console.log(`Built Infobox editor to ${outDir}`);
      return;
    }

    case 'build schemas': {
      const outDir = directory(args, '--schemas-dir', 'schemas');
      await writeJsonSchemas(outDir);
      console.log(`Wrote JSON Schemas to ${outDir}`);
      return;
    }

    case 'apply-mutation': {
      const file = value(args, '--file');
      let rawText: string;
      if (file !== undefined) {
        rawText = await fs.readFile(path.resolve(file), 'utf8');
      } else if (process.env.MUTATION_PAYLOAD) {
        rawText = process.env.MUTATION_PAYLOAD;
      } else {
        fail('apply-mutation needs --file <path> or the MUTATION_PAYLOAD environment variable.');
      }

      const result = await applyMutation(directory(args, '--data-dir', 'data'), JSON.parse(rawText));
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    case 'dev editor': {
      instance(args);
      const port = value(args, '--port');
      await serveEditor({ port: port === undefined ? undefined : Number(port), host: value(args, '--host') });
      return;
    }

    default:
      fail(`Unknown command "${args.command || '(none)'}".`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
