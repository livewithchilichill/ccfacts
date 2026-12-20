import type { TargetPathOptions } from '../../../src/paths.js';
import { UNIFIED_CHINA_REGION_CODES, type ConcertFact } from '../../../src/schema.js';
import type { Draft } from './draft.js';

type ConcertLocation = ConcertFact['location'];

export interface RegionOption {
  /** ISO 3166-1 alpha-2, written to `location.region_code`. */
  code: string;
  /** Directory name used as the first path tier. */
  slug: string;
  /** Written to `location.region_name`. */
  name: string;
}

/**
 * First path tier options. Mainland China, Hong Kong, Macau and Taiwan are
 * deliberately a single entry — they are cities under `china/`, never regions.
 * Anything not listed can be entered as a custom region.
 */
export const REGION_OPTIONS: readonly RegionOption[] = [
  { code: 'CN', slug: 'china', name: '中国' },
  { code: 'JP', slug: 'japan', name: '日本' },
  { code: 'KR', slug: 'korea', name: '韩国' },
  { code: 'SG', slug: 'singapore', name: '新加坡' },
  { code: 'MY', slug: 'malaysia', name: '马来西亚' },
  { code: 'TH', slug: 'thailand', name: '泰国' },
  { code: 'VN', slug: 'vietnam', name: '越南' },
  { code: 'ID', slug: 'indonesia', name: '印度尼西亚' },
  { code: 'PH', slug: 'philippines', name: '菲律宾' },
  { code: 'AU', slug: 'australia', name: '澳大利亚' },
  { code: 'NZ', slug: 'new-zealand', name: '新西兰' },
  { code: 'GB', slug: 'uk', name: '英国' },
  { code: 'DE', slug: 'germany', name: '德国' },
  { code: 'FR', slug: 'france', name: '法国' },
  { code: 'NL', slug: 'netherlands', name: '荷兰' },
  { code: 'CA', slug: 'canada', name: '加拿大' },
  { code: 'US', slug: 'us', name: '美国' },
];

/** Codes that must never become `region_code`: they are cities under `china/` (CN). */
export const CHINA_SUB_REGION_CODES: ReadonlySet<string> = UNIFIED_CHINA_REGION_CODES;

export const CHINA_REGION: RegionOption = REGION_OPTIONS[0];

/** City suggestions for `china/`: picking a name fills in the directory slug. */
export const CITY_SUGGESTIONS: readonly Readonly<{ name: string; slug: string }>[] = [
  { name: '上海', slug: 'shanghai' },
  { name: '北京', slug: 'beijing' },
  { name: '广州', slug: 'guangzhou' },
  { name: '深圳', slug: 'shenzhen' },
  { name: '成都', slug: 'chengdu' },
  { name: '杭州', slug: 'hangzhou' },
  { name: '武汉', slug: 'wuhan' },
  { name: '南京', slug: 'nanjing' },
  { name: '西安', slug: 'xian' },
  { name: '重庆', slug: 'chongqing' },
  { name: '长沙', slug: 'changsha' },
  { name: '苏州', slug: 'suzhou' },
  { name: '天津', slug: 'tianjin' },
  { name: '厦门', slug: 'xiamen' },
  { name: '青岛', slug: 'qingdao' },
  { name: '香港', slug: 'hong-kong' },
  { name: '澳门', slug: 'macau' },
  { name: '台北', slug: 'taipei' },
  { name: '新北', slug: 'new-taipei' },
  { name: '高雄', slug: 'kaohsiung' },
  { name: '台中', slug: 'taichung' },
];

export function regionOptionFor(code: unknown): RegionOption | undefined {
  return REGION_OPTIONS.find((option) => option.code === code);
}

export function isForbiddenRegionCode(code: unknown): boolean {
  return typeof code === 'string' && CHINA_SUB_REGION_CODES.has(code.toUpperCase());
}

export function citySlugFor(name: string): string | undefined {
  return CITY_SUGGESTIONS.find((city) => city.name === name.trim())?.slug;
}

/** Lowercases ASCII text into a kebab-case slug; returns '' when nothing slug-able remains (e.g. Chinese). */
export function toSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * `path_hint` for a concert draft. China is always routed to `china/`, regardless
 * of any stale custom region, so `region_code: CN` can never land outside it.
 */
export function concertPathHint(draft: Draft, customRegion: string): TargetPathOptions {
  const location = (draft.location ?? {}) as Partial<ConcertLocation>;
  const city = typeof draft.city_id === 'string' && draft.city_id.trim() ? draft.city_id.trim() : undefined;
  if (location.region_code === 'CN') return { region: CHINA_REGION.slug, city };
  return { region: customRegion.trim() || undefined, city };
}
