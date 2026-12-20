import { useId, useState, type ReactNode } from 'react';
import type { CellWidget, InfoboxFieldSpec } from '../../../src/infobox-spec.js';
import { isCellWidget } from '../../../src/infobox-spec.js';
import type { FactKind } from '../../../src/schema.js';
import { getPath, type Draft } from '../lib/draft.js';
import { formatValue, recordAt } from '../lib/format.js';
import type { SearchItem } from '../lib/search.js';
import { isRowLevelIssue, type DraftIssue } from '../lib/validation.js';
import { MapEditor } from './MapEditor.js';
import { RegionCityEditor } from './RegionCityEditor.js';
import { ScalarWidget } from './ScalarWidget.js';
import { TableEditor } from './TableEditor.js';

export interface FieldRowProps {
  field: InfoboxFieldSpec;
  draft: Draft;
  issues: readonly DraftIssue[];
  searchItems: readonly SearchItem[];
  /** Field names of this kind, offered as keys of `field_sources`. */
  fieldKeys: readonly string[];
  /** `sources[].id` declared so far, offered as values of `field_sources`. */
  sourceIds: readonly string[];
  /** Directory name of a concert region that is not in the built-in list. */
  customRegion: string;
  onChange: (key: string, value: unknown) => void;
  onCustomRegion: (region: string) => void;
  onKindChange: (kind: FactKind) => void;
}

const TABLE_WIDGETS: ReadonlySet<string> = new Set([
  'credits-table',
  'platforms-table',
  'setlist-table',
  'sources-table',
  'revisions-table',
  'coordinates',
]);

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * One Infobox row. Scalar fields edit in place; structured fields expand into
 * their repeatable editor underneath the row.
 */
export function FieldRow(props: FieldRowProps) {
  const { field, draft, issues } = props;
  const value = getPath(draft, field.key);
  const rowIssues = issues.filter((issue) => isRowLevelIssue(issue, field.key));
  const labelId = useId();
  const row = { ...props, value, rowIssues, labelId };

  // `kind` is owned by the kind switch: changing it starts a different layout
  if (field.key === 'kind' && isCellWidget(field.widget)) {
    return (
      <RowShell labelId={labelId} field={field} invalid={rowIssues.length > 0}>
        <ScalarWidget
          widget={field.widget}
          field={field}
          value={value}
          searchItems={[]}
          onChange={(next) => props.onKindChange(next as FactKind)}
        />
      </RowShell>
    );
  }
  if (isCellWidget(field.widget)) return <ScalarRow {...row} />;
  return <StructuredRow {...row} />;
}

type RowProps = FieldRowProps & { value: unknown; rowIssues: readonly DraftIssue[]; labelId: string };

function RowShell({
  labelId,
  field,
  invalid,
  children,
}: {
  labelId: string;
  field: InfoboxFieldSpec;
  invalid: boolean;
  children: ReactNode;
}) {
  return (
    <tr className={invalid ? 'row invalid' : 'row'}>
      <th className="lbl" scope="row" id={labelId}>
        {field.label}
        {field.required ? <span className="req" aria-hidden="true">*</span> : null}
      </th>
      <td className="val">{children}</td>
    </tr>
  );
}

function RowMessages({ issues, help }: { issues: readonly DraftIssue[]; help?: string }) {
  if (issues.length > 0) {
    return (
      <>
        {issues.map((issue, index) => (
          <div className="row-error" key={index}>
            {issue.message}
          </div>
        ))}
      </>
    );
  }
  return help ? <div className="row-help">{help}</div> : null;
}

function placeholder(field: InfoboxFieldSpec): string {
  return field.required ? '未填写（必填）' : '未填写';
}

function ValueTrigger({ labelId, text, field, onClick, expanded }: { labelId: string; text: string; field: InfoboxFieldSpec; onClick: () => void; expanded?: boolean }) {
  return (
    <button
      type="button"
      className={`value-trigger${expanded === undefined ? '' : ' expandable'}`}
      onClick={onClick}
      aria-labelledby={labelId}
      aria-expanded={expanded}
      title={expanded === undefined ? '点击编辑' : expanded ? '收起' : '点击展开编辑'}
    >
      {text !== '' ? <span className="value">{text}</span> : <span className="placeholder">{placeholder(field)}</span>}
      {expanded === undefined ? null : (
        <span className="chevron" aria-hidden="true">
          {expanded ? '▾' : '▸'}
        </span>
      )}
    </button>
  );
}

/** Scalar field: click the value to edit it in place. ✓ or Enter saves, ✕ or Escape cancels. */
function ScalarRow({ field, value, rowIssues, labelId, searchItems, onChange }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(value);
  const inputId = useId();

  const commit = () => {
    setEditing(false);
    if (!sameValue(editValue, value)) onChange(field.key, editValue);
  };

  return (
    <RowShell labelId={labelId} field={field} invalid={rowIssues.length > 0}>
      {editing ? (
        <span
          className="inline-editor"
          onKeyDown={(event) => {
            const isTextArea = event.target instanceof HTMLTextAreaElement;
            if (event.key === 'Escape') {
              event.stopPropagation();
              setEditing(false);
            } else if (event.key === 'Enter' && (!isTextArea || event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              commit();
            }
          }}
        >
          <ScalarWidget
            id={inputId}
            widget={field.widget as CellWidget}
            field={field}
            value={editValue}
            onChange={setEditValue}
            searchItems={searchItems}
            invalid={rowIssues.length > 0}
            autoFocus
          />
          <span className="inline-actions">
            <button type="button" className="ok" onClick={commit} aria-label="保存" title="保存（Enter）">
              ✓
            </button>
            <button type="button" className="cancel" onClick={() => setEditing(false)} aria-label="取消" title="取消（Esc）">
              ✕
            </button>
          </span>
        </span>
      ) : (
        <ValueTrigger
          labelId={labelId}
          text={formatValue(field, value)}
          field={field}
          onClick={() => {
            setEditValue(value);
            setEditing(true);
          }}
        />
      )}
      <RowMessages issues={rowIssues} help={field.help} />
    </RowShell>
  );
}

/** Structured field: click the summary to expand its repeatable editor below the row. */
function StructuredRow({ field, value, rowIssues, labelId, draft, issues, searchItems, fieldKeys, sourceIds, customRegion, onChange, onCustomRegion }: RowProps) {
  const [expanded, setExpanded] = useState(false);

  const renderEditor = (): ReactNode => {
    if (TABLE_WIDGETS.has(field.widget)) {
      const single = field.widget === 'coordinates';
      return (
        <TableEditor
          field={field}
          rows={single ? [value ?? {}] : Array.isArray(value) ? value : []}
          single={single}
          issues={issues}
          searchItems={searchItems}
          onChange={(rows) => onChange(field.key, single ? rows[0] : rows)}
        />
      );
    }
    if (field.widget === 'traits-map') {
      return (
        <MapEditor
          field={field}
          record={recordAt(draft, field.key)}
          issues={issues}
          keySuggestions={field.refKind === 'source' ? fieldKeys : []}
          valueSuggestions={sourceIds}
          onChange={(next) => onChange(field.key, Object.keys(next).length === 0 ? undefined : next)}
        />
      );
    }
    return (
      <RegionCityEditor
        location={recordAt(draft, 'location')}
        cityId={typeof getPath(draft, 'city_id') === 'string' ? (getPath(draft, 'city_id') as string) : ''}
        customRegion={customRegion}
        issues={issues}
        onLocation={(patch) => onChange('location', { ...recordAt(draft, 'location'), ...patch })}
        onCity={(slug) => onChange('city_id', slug === '' ? undefined : slug)}
        onCustomRegion={onCustomRegion}
      />
    );
  };

  return (
    <>
      <RowShell labelId={labelId} field={field} invalid={rowIssues.length > 0}>
        <ValueTrigger
          labelId={labelId}
          text={formatValue(field, value)}
          field={field}
          expanded={expanded}
          onClick={() => setExpanded((previous) => !previous)}
        />
        <RowMessages issues={rowIssues} help={field.help} />
      </RowShell>
      {expanded ? (
        <tr className="row-expanded">
          <td colSpan={2}>
            <div className="row-editor">{renderEditor()}</div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
