import { isCellWidget, type InfoboxFieldSpec } from '../../../src/infobox-spec.js';
import { setPath, type Draft } from '../lib/draft.js';
import type { SearchItem } from '../lib/search.js';
import type { DraftIssue } from '../lib/validation.js';
import { ScalarWidget } from './ScalarWidget.js';

interface TableEditorProps {
  /** Table field; its `columns` describe each row. */
  field: InfoboxFieldSpec;
  rows: readonly unknown[];
  /** One object instead of a repeatable list (used for `coordinates`). */
  single?: boolean;
  issues: readonly DraftIssue[];
  searchItems: readonly SearchItem[];
  onChange: (rows: readonly unknown[]) => void;
}

function columnName(field: InfoboxFieldSpec, columnKey: string): string {
  return columnKey.slice(field.key.length + 1);
}

function emptyRow(field: InfoboxFieldSpec, position: number): Draft {
  const row: Draft = {};
  for (const column of field.columns ?? []) {
    const name = columnName(field, column.key);
    if (column.widget === 'tags' || column.multiple) row[name] = [];
    // `order` is 1-based and continues from the end of the list
    if (name === 'order') row[name] = position + 1;
  }
  return row;
}

/**
 * Generic repeatable-row editor for every `*-table` widget (and the single-row
 * `coordinates` object). Each cell is a scalar widget from the spec, so the
 * layout of a row is never hard-coded here.
 */
export function TableEditor({ field, rows, single = false, issues, searchItems, onChange }: TableEditorProps) {
  const list = rows.map((row) => (row !== null && typeof row === 'object' && !Array.isArray(row) ? (row as Draft) : {}));

  const update = (index: number, column: InfoboxFieldSpec, value: unknown) => {
    onChange(list.map((row, i) => (i === index ? setPath(row, columnName(field, column.key), value) : row)));
  };
  const remove = (index: number) => onChange(list.filter((_, i) => i !== index));
  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const cellIssues = (index: number, column: InfoboxFieldSpec): DraftIssue[] => {
    const prefix = `${field.key}.${index}.${columnName(field, column.key)}`;
    return issues.filter((issue) => issue.path === prefix || issue.path.startsWith(`${prefix}.`));
  };
  const rowIssues = (index: number): DraftIssue[] =>
    issues.filter((issue) => issue.path === `${field.key}.${index}`);

  return (
    <div className="table-editor">
      {list.length === 0 ? <p className="empty-note">暂无记录，点击下方「添加」开始。</p> : null}
      {list.map((row, index) => (
        <div className={rowIssues(index).length > 0 ? 'table-row invalid' : 'table-row'} key={index}>
          {!single ? (
            <div className="row-tools" role="group" aria-label={`第 ${index + 1} 行操作`}>
              <span className="row-number">{index + 1}</span>
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="上移" title="上移">
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === list.length - 1}
                aria-label="下移"
                title="下移"
              >
                ↓
              </button>
              <button type="button" className="remove" onClick={() => remove(index)} aria-label="删除此行" title="删除此行">
                ×
              </button>
            </div>
          ) : null}
          <div className="row-cells">
            {(field.columns ?? []).map((column) => {
              if (!isCellWidget(column.widget)) return null;
              const cellKey = columnName(field, column.key);
              const problems = cellIssues(index, column);
              return (
                <label className={problems.length > 0 ? 'cell invalid' : 'cell'} key={column.key} htmlFor={`${field.key}-${index}-${cellKey}`}>
                  <span className="cell-label">
                    {column.label}
                    {column.required ? <span className="req">*</span> : null}
                  </span>
                  <ScalarWidget
                    id={`${field.key}-${index}-${cellKey}`}
                    widget={column.widget}
                    field={column}
                    value={row[cellKey]}
                    onChange={(value) => update(index, column, value)}
                    searchItems={searchItems}
                    invalid={problems.length > 0}
                  />
                  {problems.map((issue, issueIndex) => (
                    <span className="cell-error" key={issueIndex}>
                      {issue.message}
                    </span>
                  ))}
                </label>
              );
            })}
          </div>
          {rowIssues(index).map((issue, issueIndex) => (
            <div className="row-error" key={issueIndex}>
              {issue.message}
            </div>
          ))}
        </div>
      ))}
      {!single ? (
        <button type="button" className="add-row" onClick={() => onChange([...list, emptyRow(field, list.length)])}>
          ＋ 添加一行
        </button>
      ) : null}
    </div>
  );
}
