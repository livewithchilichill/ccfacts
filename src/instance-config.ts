import fs from 'node:fs';
import path from 'node:path';
import { InstanceConfig, InstanceConfigSchema } from './instance.js';

/**
 * Reads an instance's `ccfacts.config.json` for the Node.js side of the tools
 * (the command line, the static API build, the editor's Vite configuration).
 */

/** Where an instance keeps its configuration, relative to its repository root. */
export const DEFAULT_INSTANCE_CONFIG_PATH = 'ccfacts.config.json';

/**
 * Loads and validates an instance configuration. `source` is either a path to
 * the configuration file (relative to `cwd`) or the configuration's own JSON.
 */
export function loadInstanceConfig(
  source: string = DEFAULT_INSTANCE_CONFIG_PATH,
  cwd: string = process.cwd(),
): InstanceConfig {
  const inline = source.trimStart().startsWith('{');
  const location = inline ? 'the inline configuration' : path.resolve(cwd, source);

  let raw: string;
  try {
    raw = inline ? source : fs.readFileSync(location, 'utf8');
  } catch (error) {
    throw new Error(
      `Cannot read the CCFacts instance configuration at ${location}: ${(error as NodeJS.ErrnoException).message}\n` +
        'Pass the file with --config (or its JSON), or point CCFACTS_INSTANCE at it.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${location} is not valid JSON: ${(error as Error).message}`);
  }

  const result = InstanceConfigSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid CCFacts instance configuration at ${location}:\n${issues}`);
  }
  return result.data;
}
