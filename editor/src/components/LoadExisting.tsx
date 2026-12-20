import { useId, useState } from 'react';
import { ENUM_LABELS } from '../../../src/infobox-spec.js';
import { filterSearchItems, type SearchItem } from '../lib/search.js';
import type { IndexState } from './OutputPanel.js';

interface LoadExistingProps {
  items: readonly SearchItem[];
  state: IndexState;
  /** `kind/id` of the fact currently open in the editor. */
  currentKey?: string;
  onLoad: (item: SearchItem) => void;
}

const PLACEHOLDERS: Record<IndexState, string> = {
  loading: '正在加载已发布条目…',
  ready: '搜索并载入已发布条目（ID / 名称 / 别名）',
  empty: '数据集为空，可直接新建条目',
  offline: '数据集离线：无法载入已有条目',
  unusable: '搜索索引不可用：无法载入已有条目',
};

/** Search box over the published dataset; picking a result loads that fact into the editor. */
export function LoadExisting({ items, state, currentKey, onLoad }: LoadExistingProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const ready = state === 'ready';

  const matches = open && ready ? filterSearchItems(items, query, { limit: 10 }) : [];

  const choose = (item: SearchItem) => {
    setOpen(false);
    setQuery('');
    onLoad(item);
  };

  return (
    <div className="load-existing">
      <input
        type="search"
        role="combobox"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="搜索并载入已发布条目"
        placeholder={PLACEHOLDERS[state]}
        disabled={!ready}
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((index) => Math.min(index + 1, matches.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === 'Enter' && matches[active]) {
            event.preventDefault();
            choose(matches[active]);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
      />
      {currentKey ? <span className="current-fact">{currentKey}</span> : null}
      {matches.length > 0 ? (
        <ul className="eref-menu load-menu" id={listId} role="listbox">
          {matches.map((item, index) => (
            <li
              key={`${item.kind}/${item.id}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(item)}
            >
              <span className="eref-kind">{ENUM_LABELS.kind[item.kind] ?? item.kind}</span>
              <span className="eref-id">{item.id}</span>
              <span className="eref-title">{item.title}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
