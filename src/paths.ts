import {
  AnyFact,
  FactKind,
  SLUG_REGEX,
  UNIFIED_CHINA_DISALLOWED_TOP_REGIONS,
} from './schema.js';

/**
 * Native path separator, used to normalise caller-supplied paths. This module
 * is shared with the browser editor (no Node `path` module available), hence
 * the probe instead of `node:path`.
 */
const NATIVE_PATH_SEP: string =
  (globalThis as { process?: { platform?: string } }).process?.platform ===
  'win32'
    ? '\\'
    : '/';

export interface ParsedFactPath {
  kind: FactKind;
  segments: string[];
  filename: string;
  stem: string;
  regionSlug?: string;
  citySlug?: string;
  groupPath?: string;
}

export interface PathCheckResult {
  ok: boolean;
  parsed?: ParsedFactPath;
  errors: string[];
}

function isSlug(segment: string): boolean {
  return SLUG_REGEX.test(segment);
}

/**
 * Validates that a file path relative to the `data/` root matches CCFacts
 * hierarchical conventions:
 * - works/<group...>/<id>.yaml
 * - events/concerts/<region>/<city>/<id>.yaml  (strictly 3-tier under concerts)
 * - events/timeline/<group...>/<id>.yaml
 * - characters/<group...>/<id>.yaml
 * - glossary/<group...>/<id>.yaml
 */
export function inspectDataRelativePath(relFromData: string): PathCheckResult {
  const normalized = relFromData.split(NATIVE_PATH_SEP).join('/');
  const parts = normalized.split('/').filter(Boolean);
  const errors: string[] = [];

  if (parts.length < 3) {
    return {
      ok: false,
      errors: [
        `Path "${normalized}" is too shallow; facts must live inside category/group subdirectories`,
      ],
    };
  }

  const filename = parts[parts.length - 1];
  if (!filename.endsWith('.yaml') && !filename.endsWith('.yml')) {
    return {
      ok: false,
      errors: [`File "${normalized}" must have a .yaml or .yml extension`],
    };
  }

  const stem = filename.replace(/\.(yaml|yml)$/, '');
  if (!isSlug(stem)) {
    errors.push(
      `Filename stem "${stem}" in "${normalized}" must be lowercase ASCII kebab-case`,
    );
  }

  const top = parts[0];

  if (top === 'works') {
    const groupSegments = parts.slice(1, -1);
    for (const seg of groupSegments) {
      if (!isSlug(seg)) {
        errors.push(`Directory segment "${seg}" in "${normalized}" must be ASCII kebab-case`);
      }
    }
    return {
      ok: errors.length === 0,
      parsed: {
        kind: 'work',
        segments: parts,
        filename,
        stem,
        groupPath: groupSegments.join('/'),
      },
      errors,
    };
  }

  if (top === 'events') {
    if (parts[1] === 'concerts') {
      // Must be strictly: events/concerts/<region>/<city>/<id>.yaml (5 segments)
      if (parts.length !== 5) {
        errors.push(
          `Concert path "${normalized}" must follow the 3-tier structure events/concerts/<region>/<city>/<id>.yaml`,
        );
        return { ok: false, errors };
      }
      const regionSlug = parts[2];
      const citySlug = parts[3];
      if (!isSlug(regionSlug)) {
        errors.push(`Region directory "${regionSlug}" must be ASCII kebab-case`);
      }
      if (UNIFIED_CHINA_DISALLOWED_TOP_REGIONS.has(regionSlug)) {
        errors.push(
          `Region "${regionSlug}" must be grouped under "china/" (两岸四地统一计为中国: events/concerts/china/<city>/<id>.yaml)`,
        );
      }
      if (!isSlug(citySlug)) {
        errors.push(`City directory "${citySlug}" must be ASCII kebab-case`);
      }
      return {
        ok: errors.length === 0,
        parsed: {
          kind: 'concert',
          segments: parts,
          filename,
          stem,
          regionSlug,
          citySlug,
          groupPath: `${regionSlug}/${citySlug}`,
        },
        errors,
      };
    }

    if (parts[1] === 'timeline') {
      if (parts.length < 4) {
        errors.push(
          `Timeline event path "${normalized}" must be at least events/timeline/<group>/<id>.yaml`,
        );
        return { ok: false, errors };
      }
      const groupSegments = parts.slice(2, -1);
      for (const seg of groupSegments) {
        if (!isSlug(seg)) {
          errors.push(`Directory segment "${seg}" in "${normalized}" must be ASCII kebab-case`);
        }
      }
      return {
        ok: errors.length === 0,
        parsed: {
          kind: 'event',
          segments: parts,
          filename,
          stem,
          groupPath: groupSegments.join('/'),
        },
        errors,
      };
    }

    return {
      ok: false,
      errors: [
        `Unknown events subdirectory "${parts[1]}" in "${normalized}"; expected "concerts" or "timeline"`,
      ],
    };
  }

  if (top === 'characters' || top === 'glossary') {
    const kind: FactKind = top === 'characters' ? 'character' : 'glossary';
    const groupSegments = parts.slice(1, -1);
    for (const seg of groupSegments) {
      if (!isSlug(seg)) {
        errors.push(`Directory segment "${seg}" in "${normalized}" must be ASCII kebab-case`);
      }
    }
    return {
      ok: errors.length === 0,
      parsed: {
        kind,
        segments: parts,
        filename,
        stem,
        groupPath: groupSegments.join('/'),
      },
      errors,
    };
  }

  return {
    ok: false,
    errors: [
      `Unknown top-level data directory "${top}" in "${normalized}"; expected works, events, characters, or glossary`,
    ],
  };
}

export interface TargetPathOptions {
  group?: string;
  region?: string;
  city?: string;
}

/**
 * Computes the canonical relative path inside `data/` for a validated fact.
 */
export function resolveTargetRelativePath(
  fact: AnyFact,
  opts: TargetPathOptions = {},
): string {
  const safeSegments = (raw: string): string[] => {
    const segs = raw
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length === 0) {
      throw new Error('Group path cannot be empty');
    }
    for (const seg of segs) {
      if (!isSlug(seg)) {
        throw new Error(`Invalid path segment "${seg}": must be ASCII kebab-case`);
      }
    }
    return segs;
  };

  switch (fact.kind) {
    case 'work': {
      const year = fact.release_date.slice(0, 4);
      const groupSegs = opts.group ? safeSegments(opts.group) : [year];
      return ['works', ...groupSegs, `${fact.id}.yaml`].join('/');
    }
    case 'concert': {
      const regionRaw =
        opts.region?.trim() ||
        (fact.location.region_code === 'CN' ? 'china' : undefined);
      if (!regionRaw || !isSlug(regionRaw)) {
        throw new Error(
          'Concert upsert requires a valid ASCII kebab-case `region` slug (e.g. "china", "japan")',
        );
      }
      if (UNIFIED_CHINA_DISALLOWED_TOP_REGIONS.has(regionRaw)) {
        throw new Error(
          `Region "${regionRaw}" is not allowed at top level; use "china" for China (including mainland, HK, MO, TW)`,
        );
      }
      if (!opts.city || !isSlug(opts.city)) {
        throw new Error(
          'Concert upsert requires a valid ASCII kebab-case `city` slug (e.g. "shanghai", "taipei")',
        );
      }
      return ['events', 'concerts', regionRaw, opts.city, `${fact.id}.yaml`].join('/');
    }
    case 'event': {
      const year = fact.date.slice(0, 4);
      const groupSegs = opts.group ? safeSegments(opts.group) : [year];
      return ['events', 'timeline', ...groupSegs, `${fact.id}.yaml`].join('/');
    }
    case 'character': {
      const groupSegs = opts.group ? safeSegments(opts.group) : ['general'];
      return ['characters', ...groupSegs, `${fact.id}.yaml`].join('/');
    }
    case 'glossary': {
      const groupSegs = opts.group ? safeSegments(opts.group) : [fact.category];
      return ['glossary', ...groupSegs, `${fact.id}.yaml`].join('/');
    }
  }
}
