import { z } from 'zod';

/**
 * What one deployment of CCFacts says about itself. The project ships without
 * any deployment of its own: the data origin, the repository that holds the
 * data, the path the editor is served under and the dashboard allowed to drive
 * it all come from an instance's `ccfacts.config.json`, validated against the
 * schema below. The contract is defined here once; an instance never copies it.
 *
 * This module must stay free of Node.js APIs: the editor imports it in the
 * browser. Reading the file is `src/instance-config.ts`.
 */

const RepositorySchema = z
  .string()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/, 'an "owner/name" repository slug');

/** An origin and nothing else: no path, query or fragment. */
const OriginSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
  } catch {
    return false;
  }
}, 'an http(s) origin without a path, query or fragment');

/** A URL path that starts and ends with a slash, such as `/editor/`. */
const BasePathSchema = z.string().regex(/^\/[^?#]*\/$/, 'a path that starts and ends with a slash');

/** Strict on purpose: a misspelt key is reported, never silently ignored. */
export const InstanceConfigSchema = z.strictObject({
  /** Name of the deployment. The editor shows it; the API is named after it unless `api.name` says otherwise. */
  name: z.string().trim().min(1),
  /** GitHub repository holding this instance's data, as `owner/name`. */
  repository: RepositorySchema,
  /** Where the static API and the editor are served from. */
  dataOrigin: OriginSchema,
  /** Path the editor is published under. Defaults to `/editor/`. */
  editorBasePath: BasePathSchema.default('/editor/'),
  /** The only origin allowed to drive the editor through `postMessage`. */
  dashboardOrigin: OriginSchema.optional(),
  /** How the API names and describes itself in the manifest and in OpenAPI. */
  api: z
    .object({
      name: z.string().trim().min(1),
      description: z.string().trim().min(1),
    })
    .optional(),
});

export type InstanceConfig = z.output<typeof InstanceConfigSchema>;
export type InstanceConfigInput = z.input<typeof InstanceConfigSchema>;

/** The GitHub repository of an instance. */
export function repositoryUrl(instance: InstanceConfig): string {
  return `https://github.com/${instance.repository}`;
}

/** Where an instance serves its Infobox editor. */
export function editorUrl(instance: InstanceConfig): string {
  return `${instance.dataOrigin}${instance.editorBasePath}`;
}

/**
 * The editor's directory inside the build output: its base path without the
 * surrounding slashes (`/editor/` → `editor`). The API build keeps it when it
 * empties the output directory, and `ccfacts build editor` writes it there.
 */
export function editorOutputDir(instance: InstanceConfig): string {
  return instance.editorBasePath.replace(/^\/+|\/+$/g, '');
}

/**
 * Replaced at build time by `editor/vite.config.ts` with the instance's
 * configuration, so the bundle carries it as a literal.
 */
declare const __CCFACTS_INSTANCE__: InstanceConfig | undefined;

/**
 * The instance this build of the editor was made for. The editor is built per
 * instance; a build without one has nothing to serve the data from.
 */
export function getInstance(): InstanceConfig {
  const injected: unknown = typeof __CCFACTS_INSTANCE__ === 'undefined' ? undefined : __CCFACTS_INSTANCE__;
  if (!injected) {
    throw new Error(
      'No CCFacts instance is configured. Build the editor with CCFACTS_INSTANCE pointing at a ccfacts.config.json.',
    );
  }
  return InstanceConfigSchema.parse(injected);
}
