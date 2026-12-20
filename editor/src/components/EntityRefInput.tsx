import { useId, useState } from 'react';
import type { EntityRefKind } from '../../../src/infobox-spec.js';
import { SlugSchema } from '../../../src/schema.js';
import { filterSearchItems, knownIdsForRef, kindsForRef, type SearchItem } from '../lib/search.js';

interface EntityRefInputProps {
  value: unknown;
  onChange: (value: string | string[] | undefined) => void;
  refKind: EntityRefKind;
  multiple?: boolean;
  searchItems: readonly SearchItem[];
  autoFocus?: boolean;
  /** Landmark for a wrapping `<label htmlFor>`. */
  id?: string;
}

/**
 * Cross-reference picker backed by the published `/v1/search.json` index.
 * Offers matching ids while typing (id, title, alias and tag all match) but
 * also accepts ids the index does not know yet, e.g. entries added in the same PR.
 */
export function EntityRefInput({ value, onChange, refKind, multiple = false, searchItems, autoFocus, id }: EntityRefInputProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();

  const current: readonly string[] = Array.isArray(value)
    ? value.map(String)
    : typeof value === 'string' && value !== ''
      ? [value]
      : [];

  const kinds = kindsForRef(refKind);
  const matches = filterSearchItems(searchItems, query, { kinds, limit: 8 }).filter(
    (item) => !current.includes(item.id),
  );
  const known = knownIdsForRef(searchItems, refKind);
  const indexLoaded = searchItems.length > 0;

  const add = (id: string) => {
    const trimmed = id.trim();
    if (!trimmed) return;
    if (multiple) {
      if (!current.includes(trimmed)) onChange([...current, trimmed]);
      setQuery('');
      setOpen(true);
      setActive(0);
    } else {
      onChange(trimmed);
      setOpen(false);
    }
  };

  const describe = (id: string) => {
    if (!SlugSchema.safeParse(id).success) return { tone: 'invalid', text: '须为小写 kebab-case' };
    if (indexLoaded && !known.has(id)) return { tone: 'unknown', text: '未在已发布数据中找到（可随本 PR 一同新增）' };
    return null;
  };

  return (
    <span className="entity-ref">
      {multiple &&
        current.map((id, index) => (
          <span className="chip" key={`${id}-${index}`}>
            {id}
            <button
              type="button"
              className="chip-remove"
              aria-label={`移除 ${id}`}
              onClick={() => onChange(current.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </span>
        ))}
      <span className="eref-field">
        <input
          id={id}
          className="eref-input"
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          placeholder={indexLoaded ? '输入 ID 或名称搜索…' : '输入条目 ID…'}
          value={query}
          autoFocus={autoFocus}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => {
            // Single-valued refs search from scratch; the current id stays until replaced
            if (!multiple) setQuery('');
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((index) => Math.min(index + 1, matches.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              // Enter picks a match; it must not also commit the surrounding row
              event.preventDefault();
              event.stopPropagation();
              add(matches[active]?.id ?? query);
            } else if (event.key === 'Escape') {
              event.stopPropagation();
              setOpen(false);
            }
          }}
          onBlur={() => {
            // The menu delays blur with onMouseDown so a click still registers first
            window.setTimeout(() => {
              setOpen(false);
              if (multiple && query.trim() !== '') add(query);
            }, 120);
          }}
        />
        {!multiple && current[0] !== undefined ? (
          <span className={`eref-current ${describe(current[0])?.tone ?? ''}`}>
            <span className="eref-id">{current[0]}</span>
            <span className="eref-title">{searchItems.find((item) => item.id === current[0])?.title ?? describe(current[0])?.text ?? ''}</span>
          </span>
        ) : null}
        {multiple && current.filter((id) => describe(id)).length > 0 ? (
          <span className="eref-hint">
            {current
              .map((id) => describe(id)?.text)
              .filter((text): text is string => Boolean(text))
              .map((text, index) => (
                <span key={`${text}-${index}`}>{text}</span>
              ))}
          </span>
        ) : null}
        {open && matches.length > 0 ? (
          <ul className="eref-menu" id={listId} role="listbox">
            {matches.map((item, index) => (
              <li
                key={item.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? 'active' : ''}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => add(item.id)}
              >
                <span className="eref-id">{item.id}</span>
                <span className="eref-title">{item.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </span>
    </span>
  );
}
