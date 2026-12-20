import { useEffect, useState } from 'react';
import type { InfoboxFieldSpec } from '../../../src/infobox-spec.js';
import type { DraftIssue } from '../lib/validation.js';
import { TagsInput } from './TagsInput.js';

interface MapEditorProps {
  field: InfoboxFieldSpec;
  record: Record<string, unknown>;
  issues: readonly DraftIssue[];
  /** Keys offered as one-click suggestions (field names for `field_sources`). */
  keySuggestions: readonly string[];
  /** Completion list for values (declared `sources[].id` for `field_sources`). */
  valueSuggestions: readonly string[];
  onChange: (record: Record<string, unknown>) => void;
}

function toValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return value === undefined || value === null || value === '' ? [] : [String(value)];
}

/** Stores a value list the way the schema expects: always a list, or a scalar when there is exactly one. */
function shapeValues(values: readonly string[], field: InfoboxFieldSpec): unknown {
  if (field.valueShape === 'list' || values.length !== 1) return [...values];
  return values[0];
}

function omit(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([entryKey]) => entryKey !== key));
}

/**
 * Key → value-list editor for `traits-map` widgets (`traits`, `field_sources`).
 * Entries are rewritten one key at a time, so untouched entries keep their
 * exact representation (a scalar stays a scalar). Nothing is ever deleted as a
 * side effect of editing values: removing an entry takes its explicit ×.
 */
export function MapEditor({ field, record, issues, keySuggestions, valueSuggestions, onChange }: MapEditorProps) {
  const [newKey, setNewKey] = useState('');
  const [addError, setAddError] = useState<string | undefined>();
  const suggestions = keySuggestions.filter((key) => !Object.hasOwn(record, key));

  const rename = (previousKey: string, nextKey: string): boolean => {
    const target = nextKey.trim();
    if (target === '' || (target !== previousKey && Object.hasOwn(record, target))) return false;
    if (target === previousKey) return true;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) next[key === previousKey ? target : key] = value;
    onChange(next);
    return true;
  };

  const add = (key = newKey): boolean => {
    const target = key.trim();
    if (target === '') {
      setAddError('请先填写名称');
      return false;
    }
    if (Object.hasOwn(record, target)) {
      setAddError('该名称已存在');
      return false;
    }
    onChange({ ...record, [target]: [] });
    setNewKey('');
    setAddError(undefined);
    return true;
  };

  return (
    <div className="map-editor">
      {Object.keys(record).length === 0 ? <p className="empty-note">暂无条目，在下方输入名称后按回车添加。</p> : null}
      {Object.entries(record).map(([key, value]) => {
        const prefix = `${field.key}.${key}`;
        return (
          <MapEntry
            key={key}
            field={field}
            entryKey={key}
            values={toValues(value)}
            issues={issues.filter((issue) => issue.path === prefix || issue.path.startsWith(`${prefix}.`))}
            valueSuggestions={valueSuggestions}
            onRename={(nextKey) => rename(key, nextKey)}
            onRemove={() => onChange(omit(record, key))}
            // Removing the last value leaves an (invalid, flagged) entry rather than
            // discarding the key the author just chose; deletion is the explicit × above
            onValues={(values) => onChange({ ...record, [key]: shapeValues(values, field) })}
          />
        );
      })}
      <div className="map-add">
        <input
          className="mono"
          aria-label={field.refKind === 'source' ? '字段名' : '标签名'}
          placeholder={field.refKind === 'source' ? '字段名，如 release_date' : '标签名'}
          value={newKey}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setNewKey(event.target.value);
            setAddError(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              add();
            }
          }}
        />
        <button type="button" className="add-row" onClick={() => add()} disabled={newKey.trim() === ''}>
          ＋ 添加
        </button>
        {addError ? <span className="cell-error">{addError}</span> : null}
      </div>
      {suggestions.length > 0 ? (
        <div className="map-suggestions">
          <span className="field-help">可引用的字段：</span>
          {suggestions.map((key) => (
            <button type="button" className="chip chip-button" key={key} onClick={() => add(key)} disabled={false}>
              {key}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface MapEntryProps {
  field: InfoboxFieldSpec;
  entryKey: string;
  values: readonly string[];
  issues: readonly DraftIssue[];
  valueSuggestions: readonly string[];
  onRename: (nextKey: string) => boolean;
  onRemove: () => void;
  onValues: (values: string[]) => void;
}

function MapEntry({ field, entryKey, values, issues, valueSuggestions, onRename, onRemove, onValues }: MapEntryProps) {
  const [keyText, setKeyText] = useState(entryKey);
  const [renameError, setRenameError] = useState<string | undefined>();

  // Follow renames and removals from elsewhere (e.g. a suggestion click on the same key)
  useEffect(() => {
    setKeyText(entryKey);
  }, [entryKey]);

  const commitKey = () => {
    if (keyText.trim() === entryKey) return;
    if (onRename(keyText)) setRenameError(undefined);
    else setRenameError(keyText.trim() === '' ? '名称不能为空；如需删除请点右侧 ×' : '该名称已存在，请换一个');
  };

  return (
    <div className={issues.length > 0 || renameError ? 'map-row invalid' : 'map-row'}>
      <input
        className="map-key mono"
        aria-label="名称"
        title="名称（回车或失焦确认）"
        value={keyText}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setKeyText(event.target.value);
          setRenameError(undefined);
        }}
        onBlur={commitKey}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            commitKey();
          }
        }}
      />
      <span className="map-arrow" aria-hidden="true">
        →
      </span>
      <TagsInput
        values={[...values]}
        onChange={onValues}
        suggestions={valueSuggestions}
        placeholder={field.refKind === 'source' ? '来源 ID' : '取值'}
      />
      <button type="button" className="remove" onClick={onRemove} aria-label={`删除 ${entryKey}`} title="删除此条">
        ×
      </button>
      {renameError ? <span className="cell-error">{renameError}</span> : null}
      {issues.map((issue, index) => (
        <span className="cell-error" key={index}>
          {issue.message}
        </span>
      ))}
    </div>
  );
}
