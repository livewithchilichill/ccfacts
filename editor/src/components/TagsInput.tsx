import { useId, useState } from 'react';

interface TagsInputProps {
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Optional completion list (rendered as a native datalist). */
  suggestions?: readonly string[];
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
}

/**
 * Free-text list editor: chips plus a text entry. Enter or "," adds the typed
 * text, Backspace on an empty entry removes the last chip.
 */
export function TagsInput({ values, onChange, suggestions, placeholder = '输入后按回车添加', autoFocus, id }: TagsInputProps) {
  const [pending, setPending] = useState('');
  const listId = useId();

  const commitPending = () => {
    const text = pending.trim();
    if (!text) return;
    setPending('');
    if (!values.includes(text)) onChange([...values, text]);
  };

  return (
    <span className="tags-input" id={id}>
      {values.map((value, index) => (
        <span className="chip" key={`${value}-${index}`}>
          {value}
          <button
            type="button"
            className="chip-remove"
            aria-label={`移除 ${value}`}
            onClick={() => onChange(values.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        className="tag-entry"
        list={suggestions && suggestions.length > 0 ? listId : undefined}
        value={pending}
        placeholder={values.length === 0 ? placeholder : ''}
        autoFocus={autoFocus}
        onChange={(event) => setPending(event.target.value)}
        onBlur={commitPending}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            // Enter adds a chip here; it must not also commit the surrounding row
            event.preventDefault();
            event.stopPropagation();
            commitPending();
          } else if (event.key === 'Backspace' && pending === '' && values.length > 0) {
            onChange(values.slice(0, -1));
          }
        }}
      />
      {suggestions && suggestions.length > 0 ? (
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
    </span>
  );
}
