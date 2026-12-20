import { useEffect, useState } from 'react';
import type { CellWidget, InfoboxFieldSpec } from '../../../src/infobox-spec.js';
import { SlugSchema } from '../../../src/schema.js';
import type { SearchItem } from '../lib/search.js';
import { EntityRefInput } from './EntityRefInput.js';
import { FuzzyDateInput } from './FuzzyDateInput.js';
import { TagsInput } from './TagsInput.js';

export interface ScalarWidgetProps {
  widget: CellWidget;
  value: unknown;
  onChange: (value: unknown) => void;
  /** Field (or column) being edited: supplies options, reference kind and numeric hint. */
  field: InfoboxFieldSpec;
  searchItems: readonly SearchItem[];
  invalid?: boolean;
  autoFocus?: boolean;
  id?: string;
  /** Completion list for `tags` widgets. */
  suggestions?: readonly string[];
}

function asText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

/** Whether the local text already represents `value` (so typing is not clobbered by the sync effect). */
function represents(text: string, value: unknown): boolean {
  if (value === undefined || value === null) return text === '';
  if (typeof value === 'number') return text.trim() !== '' && Number(text) === value;
  return text === String(value);
}

interface TextInputProps {
  value: unknown;
  onChange: (value: unknown) => void;
  numeric?: boolean;
  slug?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  id?: string;
  placeholder?: string;
}

function TextInput({ value, onChange, numeric, slug, invalid, autoFocus, id, placeholder }: TextInputProps) {
  const [raw, setRaw] = useState(() => asText(value));

  useEffect(() => {
    setRaw((previous) => (represents(previous, value) ? previous : asText(value)));
  }, [value]);

  const handle = (text: string) => {
    const next = slug ? text.replace(/\s+/g, '') : text;
    setRaw(next);
    if (!numeric) {
      onChange(next === '' ? undefined : next);
      return;
    }
    const trimmed = next.trim();
    // Non-numeric text is passed through as a string so Zod reports it on the row
    onChange(trimmed === '' ? undefined : Number.isNaN(Number(trimmed)) ? next : Number(trimmed));
  };

  // Guidance only once something was typed: an empty field is simply "not filled"
  const slugInvalid = slug && raw !== '' && !SlugSchema.safeParse(raw).success;

  return (
    <span className="text-input">
      <input
        id={id}
        type="text"
        inputMode={numeric ? 'decimal' : undefined}
        className={`${slug ? 'mono' : ''}${invalid ? ' invalid' : ''}`}
        value={raw}
        placeholder={placeholder}
        spellCheck={slug ? false : undefined}
        autoCapitalize={slug ? 'off' : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        onChange={(event) => handle(event.target.value)}
      />
      {slugInvalid ? <span className="input-hint">须为小写 kebab-case（a-z、0-9、连字符）</span> : null}
    </span>
  );
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return value === undefined || value === null || value === '' ? [] : [String(value)];
}

/** Dispatches a cell-capable widget. Used for Infobox rows and for cells inside table editors. */
export function ScalarWidget(props: ScalarWidgetProps) {
  const { widget, value, onChange, field, searchItems, invalid, autoFocus, id, suggestions } = props;

  switch (widget) {
    case 'select': {
      const current = asText(value);
      const known = field.options?.some((option) => option.value === value) ?? false;
      return (
        <select
          id={id}
          className={invalid ? 'invalid' : ''}
          value={current}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
        >
          {!field.required ? <option value="">— 未设置 —</option> : null}
          {!known && value !== undefined && value !== null ? <option value={current}>{current}</option> : null}
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}（{option.value}）
            </option>
          ))}
        </select>
      );
    }
    case 'fuzzy-date':
      return <FuzzyDateInput id={id} value={value} onChange={onChange} invalid={invalid} autoFocus={autoFocus} />;
    case 'textarea':
      return (
        <textarea
          id={id}
          className={invalid ? 'invalid' : ''}
          rows={3}
          value={asText(value)}
          autoFocus={autoFocus}
          placeholder={field.label}
          onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
        />
      );
    case 'tags':
      return (
        <TagsInput
          id={id}
          values={asStringList(value)}
          onChange={(values) => onChange(values.length === 0 ? undefined : values)}
          suggestions={suggestions}
          autoFocus={autoFocus}
        />
      );
    case 'entity-ref':
      return (
        <EntityRefInput
          id={id}
          value={value}
          onChange={(next) => onChange(next === undefined || (Array.isArray(next) && next.length === 0) ? undefined : next)}
          refKind={field.refKind ?? 'work'}
          multiple={field.multiple}
          searchItems={searchItems}
          autoFocus={autoFocus}
        />
      );
    default:
      return (
        <TextInput
          id={id}
          value={value}
          onChange={onChange}
          numeric={field.valueType === 'number'}
          slug={widget === 'slug'}
          invalid={invalid}
          autoFocus={autoFocus}
          placeholder={widget === 'slug' ? 'lowercase-kebab-case' : undefined}
        />
      );
  }
}
