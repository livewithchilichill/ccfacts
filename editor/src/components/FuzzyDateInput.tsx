import { useEffect, useState } from 'react';

/** Parts of a fuzzy date as the user typed them; '' means "not given". */
export interface FuzzyDateParts {
  year: string;
  month: string;
  day: string;
}

const PARTS_REGEX = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;

export function parseFuzzyDate(value: unknown): FuzzyDateParts {
  if (typeof value !== 'string') return { year: '', month: '', day: '' };
  const match = PARTS_REGEX.exec(value.trim());
  if (!match) return { year: value.trim(), month: '', day: '' };
  return { year: match[1], month: match[2] ?? '', day: match[3] ?? '' };
}

/**
 * Rebuilds the stored string. Precision follows what is filled in:
 * year only → `YYYY`, year + month → `YYYY-MM`, all three → `YYYY-MM-DD`.
 * Returns undefined when nothing is given.
 */
export function composeFuzzyDate(parts: FuzzyDateParts): string | undefined {
  const year = parts.year.trim();
  const month = parts.month.trim();
  const day = parts.day.trim();
  if (year === '') return undefined;
  if (month === '') return year;
  const paddedMonth = month.padStart(2, '0');
  if (day === '') return `${year}-${paddedMonth}`;
  return `${year}-${paddedMonth}-${day.padStart(2, '0')}`;
}

interface FuzzyDateInputProps {
  value: unknown;
  onChange: (value: string | undefined) => void;
  invalid?: boolean;
  autoFocus?: boolean;
  /** Landmark for a wrapping `<label htmlFor>`; placed on the year field. */
  id?: string;
}

/**
 * Three-part picker for `YYYY`, `YYYY-MM` and `YYYY-MM-DD`. Leaving the month
 * or day empty selects the coarser precision.
 */
export function FuzzyDateInput({ value, onChange, invalid, autoFocus, id }: FuzzyDateInputProps) {
  const [parts, setParts] = useState<FuzzyDateParts>(() => parseFuzzyDate(value));

  // Follow external changes (e.g. loading another fact) without clobbering in-progress typing
  useEffect(() => {
    setParts((previous) => (composeFuzzyDate(previous) === (value ?? undefined) ? previous : parseFuzzyDate(value)));
  }, [value]);

  const update = (patch: Partial<FuzzyDateParts>) => {
    const next = { ...parts, ...patch };
    // A day is meaningless without a month
    if (next.month === '') next.day = '';
    setParts(next);
    onChange(composeFuzzyDate(next));
  };

  const precision = parts.day !== '' ? '日' : parts.month !== '' ? '月' : parts.year !== '' ? '年' : '';

  return (
    <span className={`fuzzy-date${invalid ? ' invalid' : ''}`} title="支持 YYYY、YYYY-MM、YYYY-MM-DD 三种精度">
      <input
        id={id}
        className="fd-year"
        inputMode="numeric"
        maxLength={4}
        placeholder="YYYY"
        aria-label="年"
        value={parts.year}
        autoFocus={autoFocus}
        onChange={(event) => update({ year: event.target.value.replace(/\D/g, '') })}
      />
      <span aria-hidden="true">-</span>
      <input
        className="fd-md"
        inputMode="numeric"
        maxLength={2}
        placeholder="MM"
        aria-label="月（留空则精确到年）"
        value={parts.month}
        onChange={(event) => update({ month: event.target.value.replace(/\D/g, '').slice(0, 2) })}
      />
      <span aria-hidden="true">-</span>
      <input
        className="fd-md"
        inputMode="numeric"
        maxLength={2}
        placeholder="DD"
        aria-label="日（留空则精确到月）"
        value={parts.day}
        onChange={(event) => update({ day: event.target.value.replace(/\D/g, '').slice(0, 2) })}
      />
      {precision && <span className="fd-precision">精确到{precision}</span>}
    </span>
  );
}
