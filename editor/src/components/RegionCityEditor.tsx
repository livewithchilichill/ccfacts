import { useId, useState } from 'react';
import {
  CHINA_REGION,
  CITY_SUGGESTIONS,
  isForbiddenRegionCode,
  REGION_OPTIONS,
  regionOptionFor,
  toSlug,
} from '../lib/concert-location.js';
import type { DraftIssue } from '../lib/validation.js';

interface RegionCityEditorProps {
  location: Record<string, unknown>;
  cityId: string;
  /** Directory name of a region that is not in the built-in list. */
  customRegion: string;
  issues: readonly DraftIssue[];
  onLocation: (patch: Record<string, unknown>) => void;
  onCity: (slug: string) => void;
  onCustomRegion: (region: string) => void;
}

const CUSTOM = '__custom__';
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Concert 3-tier selector: region → city → (venue). China is always routed to
 * the `china/` directory with `region_code: CN`, and the city directory name is
 * kept in sync with `city_id`.
 *
 * "Custom" is an explicit mode: its three inputs stay put while typing, even
 * when the code happens to match a built-in region (whose name and directory
 * name are then filled in for convenience).
 */
export function RegionCityEditor({ location, cityId, customRegion, issues, onLocation, onCity, onCustomRegion }: RegionCityEditorProps) {
  const cityListId = useId();
  const slugListId = useId();

  const code = text(location.region_code).toUpperCase();
  const regionName = text(location.region_name);
  const cityName = text(location.city_name);
  const venue = text(location.venue);
  const known = regionOptionFor(code);
  const [customMode, setCustomMode] = useState(!known);
  const [notice, setNotice] = useState<string | undefined>();
  const forbidden = isForbiddenRegionCode(code);
  const regionSlug = code === 'CN' ? 'china' : known && !customMode ? known.slug : customRegion.trim();

  const selectRegion = (next: string) => {
    if (next === CUSTOM) {
      setCustomMode(true);
      onLocation({ region_code: '', region_name: '' });
      return;
    }
    setCustomMode(false);
    const option = regionOptionFor(next);
    if (!option) return;
    onLocation({ region_code: option.code, region_name: option.name });
  };

  const typeRegionCode = (value: string) => {
    const next = value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
    if (isForbiddenRegionCode(next)) {
      // Greater China is one region: fold the code into CN and point the author at the city tier
      const place = next === 'HK' ? CITY_SUGGESTIONS.find((city) => city.slug === 'hong-kong') : next === 'MO' ? CITY_SUGGESTIONS.find((city) => city.slug === 'macau') : undefined;
      onLocation({ region_code: CHINA_REGION.code, region_name: CHINA_REGION.name, ...(place ? { city_name: place.name } : {}) });
      if (place) onCity(place.slug);
      setNotice(next === 'TW' ? '台湾地区与大陆统一归入 china/：地区已设为中国（CN），请在下方填写城市（如 台北）。' : `已按规则归入中国（CN）：${next === 'HK' ? '香港' : '澳门'} 作为城市填写。`);
      return;
    }
    setNotice(undefined);
    onLocation({ region_code: next });
    const option = regionOptionFor(next);
    if (option) {
      onLocation({ region_code: option.code, region_name: option.name });
      onCustomRegion(option.slug);
    }
  };

  const locationIssues = issues.filter((issue) => issue.key === 'location' || issue.key === 'city_id');

  return (
    <div className="region-city">
      <label className="field">
        <span className="cell-label">地区（目录第一层）</span>
        <select value={customMode ? CUSTOM : known ? known.code : CUSTOM} onChange={(event) => selectRegion(event.target.value)}>
          {REGION_OPTIONS.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}（{option.code} → {option.slug}/）
            </option>
          ))}
          <option value={CUSTOM}>其他（自定义）</option>
        </select>
      </label>
      <p className="field-help">
        中国大陆及港澳台统一归入 <code>china/</code>（<code>region_code: CN</code>）；台北、香港、澳门等作为城市填写。
      </p>

      {customMode ? (
        <div className="field-row region-custom">
          <label className="field">
            <span className="cell-label">地区代码</span>
            <input
              className="mono"
              maxLength={2}
              placeholder="JP"
              aria-label="地区代码"
              value={code}
              onChange={(event) => typeRegionCode(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="cell-label">地区名称</span>
            <input aria-label="地区名称" value={regionName} placeholder="日本" onChange={(event) => onLocation({ region_name: event.target.value })} />
          </label>
          <label className="field">
            <span className="cell-label">地区目录名</span>
            <input
              className="mono"
              aria-label="地区目录名"
              placeholder="japan"
              value={customRegion}
              onChange={(event) => onCustomRegion(event.target.value.replace(/\s+/g, ''))}
              onBlur={() => {
                // Offer a slug derived from an ASCII name; never overwrite a typed one
                if (customRegion === '') onCustomRegion(toSlug(regionName));
              }}
            />
          </label>
        </div>
      ) : null}
      {notice ? <p className="inline-notice">{notice}</p> : null}
      {forbidden ? (
        <p className="inline-error">
          两岸四地统一归入 <code>china/</code>：请选择「中国（CN）」，并把台北 / 香港 / 澳门等填在下方城市中。
        </p>
      ) : null}

      <div className="field-row">
        <label className="field">
          <span className="cell-label">城市名称</span>
          <input
            aria-label="城市名称"
            list={cityListId}
            value={cityName}
            placeholder="上海"
            onChange={(event) => {
              const name = event.target.value;
              onLocation({ city_name: name });
              const suggested = CITY_SUGGESTIONS.find((city) => city.name === name.trim());
              if (suggested) onCity(suggested.slug);
            }}
          />
        </label>
        <label className="field">
          <span className="cell-label">城市目录名（city_id）</span>
          <input
            className="mono"
            aria-label="城市目录名"
            list={slugListId}
            value={cityId}
            placeholder="shanghai"
            onChange={(event) => onCity(event.target.value.replace(/\s+/g, ''))}
          />
        </label>
      </div>
      <datalist id={cityListId}>
        {CITY_SUGGESTIONS.map((city) => (
          <option key={city.name} value={city.name} />
        ))}
      </datalist>
      <datalist id={slugListId}>
        {CITY_SUGGESTIONS.map((city) => (
          <option key={city.slug} value={city.slug} />
        ))}
      </datalist>

      <label className="field">
        <span className="cell-label">场馆（可选）</span>
        <input aria-label="场馆" value={venue} onChange={(event) => onLocation({ venue: event.target.value === '' ? undefined : event.target.value })} />
      </label>

      <p className="path-preview">
        路径：<code>events/concerts/{regionSlug || '<region>'}/{cityId || '<city>'}/&lt;id&gt;.yaml</code>
      </p>
      {locationIssues.map((issue, index) => (
        <span className="cell-error" key={index}>
          {issue.message}
        </span>
      ))}
    </div>
  );
}
