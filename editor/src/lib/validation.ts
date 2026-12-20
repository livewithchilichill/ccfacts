import { z } from 'zod';
import { findInfoboxFieldForPath, getInfoboxSpec, isCellWidget } from '../../../src/infobox-spec.js';
import { resolveTargetRelativePath, type TargetPathOptions } from '../../../src/paths.js';
import {
  AnyFactSchema,
  findBrokenSourceRefs,
  type AnyFact,
  type FactKind,
} from '../../../src/schema.js';
import { isForbiddenRegionCode } from './concert-location.js';
import { pruneUndefined, type Draft } from './draft.js';

export interface DraftIssue {
  /** Zod issue code, or `BROKEN_SOURCE_REF` / `PATH_ERROR`. */
  code: string;
  /** Infobox row the issue belongs to (dotted key), or '' when unassignable. */
  key: string;
  /** Dotted issue path, e.g. `sources.2.url`. */
  path: string;
  message: string;
}

export interface DraftAnalysis {
  /** True once the draft is a valid fact and its repository path resolves. */
  valid: boolean;
  issues: DraftIssue[];
  /** Zod-normalized fact (defaults applied); present once the draft parses. */
  fact?: AnyFact;
  /** The draft with blank fields removed; the preview source while the fact is still invalid. */
  normalizedInput: Draft;
  /** Repository path relative to `data/`, e.g. `works/2024/<id>.yaml`. */
  repoPath?: string;
  pathError?: string;
  missingSources: boolean;
}

export interface AnalyzeOptions {
  /** Infobox row that owns the repository path, so a path error is highlighted there. */
  pathErrorKey?: string;
}

/** Turns Zod's English messages into short Chinese guidance for the row they belong to. */
function describeIssue(issue: z.ZodIssue): string {
  const detail = issue.code === 'invalid_string' ? (issue.validation as string) : '';
  switch (issue.code) {
    case 'invalid_type':
      return issue.received === 'undefined' ? '必填项，尚未填写' : `类型不正确（收到 ${issue.received}）`;
    case 'too_small':
      if (issue.type === 'array') return `至少填写 ${issue.minimum} 项`;
      if (typeof issue.minimum === 'number' && issue.type === 'string') return `至少 ${issue.minimum} 个字符`;
      // `.positive()` is an exclusive bound (must be > 0), `.min(n)` an inclusive one
      return issue.inclusive === false ? `数值必须大于 ${issue.minimum}` : `数值不能小于 ${issue.minimum}`;
    case 'too_big':
      if (issue.type === 'array') return `最多 ${issue.maximum} 项`;
      if (typeof issue.maximum === 'number' && issue.type === 'string') return `最多 ${issue.maximum} 个字符`;
      return issue.inclusive === false ? `数值必须小于 ${issue.maximum}` : `数值不能大于 ${issue.maximum}`;
    case 'invalid_enum_value':
      return '请选择列表中的有效选项';
    case 'unrecognized_keys':
      return `包含 Schema 未定义的字段：${(issue.keys as string[]).join('、')}`;
    case 'invalid_string':
      if (detail === 'url') return '必须是完整的 URL（以 http:// 或 https:// 开头）';
      if (detail === 'regex') return '格式不正确：须为小写 kebab-case（a-z、0-9、连字符）';
      return issue.message;
    case 'invalid_date':
    case 'custom':
      if (/YYYY/.test(issue.message)) return '日期须为 YYYY、YYYY-MM 或 YYYY-MM-DD';
      if (/calendar/i.test(issue.message)) return '不是有效的日历日期';
      return issue.message;
    default:
      return issue.message;
  }
}

/**
 * Blank text means "not filled" and is dropped before validation, so a required
 * field reports a single clear "missing" issue instead of several about its format.
 */
function normalizeDraft(draft: Draft, kind: FactKind): Draft {
  const scalarKeys = new Set<string>();
  for (const section of getInfoboxSpec(kind).sections) {
    for (const field of section.fields) {
      if (!field.columns && !field.key.includes('.') && isCellWidget(field.widget)) {
        scalarKeys.add(field.key);
      }
    }
  }
  const normalized: Draft = { ...draft };
  for (const key of scalarKeys) {
    if (normalized[key] === '') delete normalized[key];
  }
  return normalized;
}

/**
 * Client-side mirror of the repository gate: the content schema
 * (`AnyFactSchema`), field-level citation integrity, and the repository path
 * (`resolveTargetRelativePath`), with every issue routed back to its Infobox row.
 */
export function analyzeDraft(
  draft: Draft,
  pathHint: TargetPathOptions = {},
  options: AnalyzeOptions = {},
): DraftAnalysis {
  const kind = draft.kind as FactKind;
  const normalizedInput = pruneUndefined(normalizeDraft(draft, kind));
  const parsed = AnyFactSchema.safeParse(normalizedInput);
  const issues: DraftIssue[] = [];

  // An issue on a field edited by a composite widget (e.g. `city_id`, owned by
  // the region/city row) is reported on that widget's row
  const rowKeyFor = (issuePath: readonly (string | number)[]): string => {
    const field = findInfoboxFieldForPath(kind, issuePath);
    return field?.ownedBy ?? field?.key ?? '';
  };

  if (!parsed.success) {
    // One message per location: several checks fail on the same bad value, the first guidance is enough
    const reported = new Set<string>();
    for (const issue of parsed.error.issues) {
      const issuePath = issue.path.map(String).join('.');
      if (reported.has(issuePath)) continue;
      reported.add(issuePath);
      issues.push({
        code: issue.code,
        key: rowKeyFor(issue.path),
        path: issuePath,
        message: describeIssue(issue),
      });
    }
    return { valid: false, issues, normalizedInput, missingSources: false };
  }

  // Repository policy: mainland China, Hong Kong, Macau and Taiwan are one region.
  // `china/` is the only directory for them, so their codes are never valid as `region_code`.
  if (parsed.data.kind === 'concert' && isForbiddenRegionCode(parsed.data.location.region_code)) {
    issues.push({
      code: 'REGION_NOT_UNIFIED',
      key: 'location',
      path: 'location.region_code',
      message: `两岸四地统一归入 china/：location.region_code 须为 CN，并把 香港 / 澳门 / 台北 等填为城市 (REGION_NOT_UNIFIED)`,
    });
  }

  for (const broken of findBrokenSourceRefs(parsed.data)) {
    issues.push({
      code: 'BROKEN_SOURCE_REF',
      key: 'field_sources',
      path: `field_sources.${broken.field}`,
      message: `引用的来源 id "${broken.sourceId}" 未在 sources[].id 中声明 (BROKEN_SOURCE_REF)`,
    });
  }

  let repoPath: string | undefined;
  let pathError: string | undefined;
  try {
    repoPath = resolveTargetRelativePath(parsed.data, pathHint);
  } catch (err) {
    pathError = (err as Error).message;
    issues.push({
      code: 'PATH_ERROR',
      key: options.pathErrorKey ?? '',
      path: options.pathErrorKey ?? '',
      message: pathError,
    });
  }

  return {
    valid: issues.length === 0,
    issues,
    fact: parsed.data,
    normalizedInput,
    repoPath,
    pathError,
    missingSources: !parsed.data.sources?.length,
  };
}

/** Whether an issue should be rendered on the row itself (rather than inside a table cell). */
export function isRowLevelIssue(issue: DraftIssue, fieldKey: string): boolean {
  if (issue.key !== fieldKey) return false;
  const rest = issue.path.slice(issue.key.length);
  return rest === '' || !/\.\d+(?:\.|$)/.test(rest);
}
