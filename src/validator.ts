import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { inspectDataRelativePath, ParsedFactPath } from './paths.js';
import {
  AnyFact,
  AnyFactSchema,
  FactKind,
  findBrokenSourceRefs,
  UNIFIED_CHINA_REGION_CODES,
} from './schema.js';

/**
 * Plaintext private data must never reach the public git history, so this is
 * checked on the raw YAML before Zod's strict-object check can obscure it
 * behind a generic "unrecognized key" message.
 */
function hasPlaintextPrivate(parsedYaml: unknown): boolean {
  return (
    typeof parsedYaml === 'object' &&
    parsedYaml !== null &&
    !Array.isArray(parsedYaml) &&
    Object.hasOwn(parsedYaml, '_private')
  );
}

export interface LoadedFactRecord {
  fact: AnyFact;
  relativePath: string;
  parsedPath: ParsedFactPath;
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  code: string;
  file: string;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  records: LoadedFactRecord[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface ValidateOptions {
  /**
   * When true (default for main builds and PR merge gating), entries with
   * `_governance.readiness` set to `draft` or `needs_review` fail validation
   * so unverified/incomplete facts cannot be merged into `main`.
   */
  requireMergeReady?: boolean;
}

async function walkYamlFiles(dir: string, rootDir: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const results: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await walkYamlFiles(fullPath, rootDir);
      results.push(...nested);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml')) {
        results.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
      }
    }
  }
  return results.sort();
}

export async function validateDataDirectory(
  dataDir: string,
  options: ValidateOptions = {},
): Promise<ValidationReport> {
  const requireMergeReady = options.requireMergeReady ?? true;
  const files = await walkYamlFiles(dataDir, dataDir);
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const records: LoadedFactRecord[] = [];

  const seenIdsByKind: Record<FactKind, Map<string, string>> = {
    work: new Map(),
    concert: new Map(),
    event: new Map(),
    character: new Map(),
    glossary: new Map(),
  };

  for (const relPath of files) {
    const pathCheck = inspectDataRelativePath(relPath);
    if (!pathCheck.ok || !pathCheck.parsed) {
      for (const msg of pathCheck.errors) {
        errors.push({
          level: 'error',
          code: 'INVALID_PATH',
          file: relPath,
          message: msg,
        });
      }
      continue;
    }

    const fullPath = path.join(dataDir, relPath);
    let rawText: string;
    try {
      rawText = await fs.readFile(fullPath, 'utf8');
    } catch (err) {
      errors.push({
        level: 'error',
        code: 'READ_ERROR',
        file: relPath,
        message: (err as Error).message,
      });
      continue;
    }

    let parsedYaml: unknown;
    try {
      parsedYaml = parseYaml(rawText);
    } catch (err) {
      errors.push({
        level: 'error',
        code: 'YAML_PARSE_ERROR',
        file: relPath,
        message: (err as Error).message,
      });
      continue;
    }

    if (hasPlaintextPrivate(parsedYaml)) {
      errors.push({
        level: 'error',
        code: 'PLAINTEXT_PRIVATE_FORBIDDEN',
        file: relPath,
        message:
          'Top-level `_private` is forbidden: plaintext private data must never be committed to the public repository. Seal it (JWE or age ciphertext only) and store it under `_private_sealed` instead; see GOVERNANCE.md',
      });
      continue;
    }

    const schemaResult = AnyFactSchema.safeParse(parsedYaml);
    if (!schemaResult.success) {
      for (const issue of schemaResult.error.issues) {
        const loc = issue.path.length > 0 ? issue.path.join('.') : '<root>';
        errors.push({
          level: 'error',
          code: 'SCHEMA_ERROR',
          file: relPath,
          message: `[${loc}] ${issue.message}`,
        });
      }
      continue;
    }

    const fact = schemaResult.data;

    if (fact.kind !== pathCheck.parsed.kind) {
      errors.push({
        level: 'error',
        code: 'KIND_PATH_MISMATCH',
        file: relPath,
        message: `Fact kind "${fact.kind}" does not match directory category "${pathCheck.parsed.kind}"`,
      });
      continue;
    }

    if (fact.id !== pathCheck.parsed.stem) {
      errors.push({
        level: 'error',
        code: 'ID_FILENAME_MISMATCH',
        file: relPath,
        message: `Fact id "${fact.id}" must match filename stem "${pathCheck.parsed.stem}"`,
      });
      continue;
    }

    if (fact.kind === 'concert') {
      if (
        pathCheck.parsed.regionSlug === 'china' &&
        fact.location.region_code !== 'CN'
      ) {
        errors.push({
          level: 'error',
          code: 'REGION_CODE_MISMATCH',
          file: relPath,
          message: `Concerts under "china/" must have location.region_code = "CN" (got "${fact.location.region_code}")`,
        });
        continue;
      }

      // The same rule from the other side: these codes only exist to be filed
      // under china/ as CN, whatever directory the file happens to sit in
      if (UNIFIED_CHINA_REGION_CODES.has(fact.location.region_code)) {
        errors.push({
          level: 'error',
          code: 'REGION_NOT_UNIFIED',
          file: relPath,
          message: `location.region_code "${fact.location.region_code}" is not allowed: Hong Kong, Macau and Taiwan are filed under china/ as "CN" (events/concerts/china/<city>/<id>.yaml)`,
        });
        continue;
      }

      if (fact.city_id && fact.city_id !== pathCheck.parsed.citySlug) {
        errors.push({
          level: 'error',
          code: 'CITY_ID_PATH_MISMATCH',
          file: relPath,
          message: `Concert city_id "${fact.city_id}" must match directory city "${pathCheck.parsed.citySlug}"`,
        });
        continue;
      }
    }

    // Field-level citations must point at a source declared on the same fact.
    // Reported without dropping the record so other entries referencing it
    // are not flooded with secondary BROKEN_REFERENCE errors.
    for (const broken of findBrokenSourceRefs(fact)) {
      errors.push({
        level: 'error',
        code: 'BROKEN_SOURCE_REF',
        file: relPath,
        message: `Field "${broken.field}" cites source id "${broken.sourceId}" which is not declared in sources[].id`,
      });
    }

    const readiness = fact._governance?.readiness ?? 'ready';
    if (readiness !== 'ready') {
      if (requireMergeReady) {
        errors.push({
          level: 'error',
          code: 'NOT_MERGE_READY',
          file: relPath,
          message: `Internal _governance.readiness is "${readiness}"; entries must be promoted to "ready" (or _governance removed) before merging to main`,
        });
        continue;
      } else {
        warnings.push({
          level: 'warning',
          code: 'NOT_MERGE_READY',
          file: relPath,
          message: `Internal _governance.readiness is "${readiness}" (pending review).`,
        });
      }
    }

    const existing = seenIdsByKind[fact.kind].get(fact.id);
    if (existing) {
      errors.push({
        level: 'error',
        code: 'DUPLICATE_ID',
        file: relPath,
        message: `Duplicate ${fact.kind} id "${fact.id}" (already defined in "${existing}")`,
      });
      continue;
    }

    seenIdsByKind[fact.kind].set(fact.id, relPath);

    if (!fact.sources || fact.sources.length === 0) {
      warnings.push({
        level: 'warning',
        code: 'MISSING_SOURCES',
        file: relPath,
        message:
          'No `sources` provided. Adding official links or citations is strongly encouraged; maintainers must verify original research before merging.',
      });
    }

    records.push({
      fact,
      relativePath: relPath,
      parsedPath: pathCheck.parsed,
    });
  }

  // Cross-reference validation across loaded entities
  const workIds = new Set(seenIdsByKind.work.keys());
  const characterIds = new Set(seenIdsByKind.character.keys());
  const eventIds = new Set(seenIdsByKind.event.keys());
  const concertIds = new Set(seenIdsByKind.concert.keys());

  for (const record of records) {
    const { fact, relativePath } = record;
    const checkRef = (
      targetSet: Set<string>,
      refId: string,
      field: string,
      targetKind: string,
    ) => {
      if (!targetSet.has(refId)) {
        errors.push({
          level: 'error',
          code: 'BROKEN_REFERENCE',
          file: relativePath,
          message: `Field "${field}" references non-existent ${targetKind} "${refId}"`,
        });
      }
    };

    if (fact.kind === 'work') {
      if (fact.album_id) {
        if (fact.album_id === fact.id) {
          errors.push({
            level: 'error',
            code: 'SELF_REFERENCE',
            file: relativePath,
            message: 'Field "album_id" cannot reference the work itself',
          });
        } else {
          checkRef(workIds, fact.album_id, 'album_id', 'work');
        }
      }
      for (const charId of fact.related_characters ?? []) {
        checkRef(characterIds, charId, 'related_characters', 'character');
      }
    } else if (fact.kind === 'concert') {
      for (const item of fact.setlist ?? []) {
        if (item.work_id) {
          checkRef(workIds, item.work_id, 'setlist.work_id', 'work');
        }
      }
    } else if (fact.kind === 'event') {
      for (const workId of fact.related_works ?? []) {
        checkRef(workIds, workId, 'related_works', 'work');
      }
      for (const charId of fact.related_characters ?? []) {
        checkRef(characterIds, charId, 'related_characters', 'character');
      }
    } else if (fact.kind === 'character') {
      if (fact.first_appearance_work_id) {
        checkRef(
          workIds,
          fact.first_appearance_work_id,
          'first_appearance_work_id',
          'work',
        );
      }
      for (const workId of fact.related_works ?? []) {
        checkRef(workIds, workId, 'related_works', 'work');
      }
    } else if (fact.kind === 'glossary') {
      for (const workId of fact.related_works ?? []) {
        checkRef(workIds, workId, 'related_works', 'work');
      }
      for (const charId of fact.related_characters ?? []) {
        checkRef(characterIds, charId, 'related_characters', 'character');
      }
      for (const evId of fact.related_events ?? []) {
        if (!eventIds.has(evId) && !concertIds.has(evId)) {
          errors.push({
            level: 'error',
            code: 'BROKEN_REFERENCE',
            file: relativePath,
            message: `Field "related_events" references non-existent event/concert "${evId}"`,
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    records,
    errors,
    warnings,
  };
}
