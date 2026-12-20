import type { InfoboxFieldSpec, InfoboxKindSpec } from '../../../src/infobox-spec.js';
import type { FactKind } from '../../../src/schema.js';
import { getPath, type Draft } from '../lib/draft.js';
import { formatValue } from '../lib/format.js';
import type { SearchItem } from '../lib/search.js';
import type { DraftIssue } from '../lib/validation.js';
import { FieldRow } from './FieldRow.js';

export interface InfoboxProps {
  spec: InfoboxKindSpec;
  draft: Draft;
  issues: readonly DraftIssue[];
  searchItems: readonly SearchItem[];
  /** Also show non-projectable rows (revisions, governance, sealed block). */
  showInternal: boolean;
  customRegion: string;
  /** `path_hint` for kinds grouped by a directory (works/events/characters/glossary). */
  groupOverride: string;
  onChange: (key: string, value: unknown) => void;
  onCustomRegion: (region: string) => void;
  onGroupOverride: (group: string) => void;
  onKindChange: (kind: FactKind) => void;
}

/**
 * MediaWiki-style Infobox: caption title with a type badge, grouped sections,
 * and label/value rows that open an inline editor when clicked. Rendered
 * entirely from the declarative spec.
 */
export function Infobox({ spec, draft, issues, searchItems, showInternal, customRegion, groupOverride, onChange, onCustomRegion, onGroupOverride, onKindChange }: InfoboxProps) {
  const fields = spec.sections.flatMap((section) => section.fields);
  const headerField = (key: string): InfoboxFieldSpec | undefined => fields.find((field) => field.key === key);
  const titleField = headerField(spec.titleField);
  const badgeField = headerField(spec.badgeField);
  const statusField = spec.statusField ? headerField(spec.statusField) : undefined;

  const title = titleField ? formatValue(titleField, getPath(draft, titleField.key)) : '';
  const badge = badgeField && badgeField.key !== 'kind' ? formatValue(badgeField, getPath(draft, badgeField.key)) : '';
  const status = statusField ? String(getPath(draft, statusField.key) ?? '') : '';

  const fieldKeys = spec.sections
    .flatMap((section) => section.fields)
    .filter((field) => field.infoboxProjectable && !field.key.includes('.') && !field.ownedBy)
    .map((field) => field.key);
  const sources = Array.isArray(getPath(draft, 'sources')) ? (getPath(draft, 'sources') as Array<{ id?: string }>) : [];
  const sourceIds = sources.map((source) => source.id).filter((id): id is string => Boolean(id));

  return (
    <table className="infobox">
      <caption>
        <span className="infobox-kind">{spec.label}</span>
        <strong className="infobox-title">
          {title !== '' ? title : <em className="placeholder">{`（未命名${spec.label}）`}</em>}
        </strong>
        {badge !== '' ? <span className="infobox-badge">{badge}</span> : null}
        {status !== '' ? (
          <span className={`status status-${status}`}>{statusField ? formatValue(statusField, status) : status}</span>
        ) : null}
      </caption>
      <colgroup>
        <col className="col-label" />
        <col />
      </colgroup>
      {spec.sections.map((section) => {
        const visible = section.fields.filter((field) => !field.ownedBy && (showInternal || field.infoboxProjectable));
        if (visible.length === 0) return null;
        return (
          <tbody key={section.id}>
            <tr>
              <th className="section" colSpan={2}>
                {section.title}
              </th>
            </tr>
            {visible.map((field) => (
              <FieldRow
                key={field.key}
                field={field}
                draft={draft}
                issues={issues}
                searchItems={searchItems}
                fieldKeys={fieldKeys}
                sourceIds={sourceIds}
                customRegion={customRegion}
                onChange={onChange}
                onCustomRegion={onCustomRegion}
                onKindChange={onKindChange}
              />
            ))}
          </tbody>
        );
      })}
      {spec.pathHint === 'group' ? (
        <tbody>
          <tr className={/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(groupOverride) || groupOverride === '' ? 'row' : 'row invalid'}>
            <th className="lbl" scope="row">
              分组目录
              <span className="lbl-note">可选</span>
            </th>
            <td className="val">
              <input
                className="mono"
                placeholder={`默认：${spec.pathConvention}`}
                value={groupOverride}
                spellCheck={false}
                onChange={(event) => onGroupOverride(event.target.value.replace(/\s+/g, ''))}
              />
              <div className="row-help">对应提交时的 path_hint.group，留空则按{spec.pathConvention} 自动归档。</div>
            </td>
          </tr>
        </tbody>
      ) : null}
    </table>
  );
}
