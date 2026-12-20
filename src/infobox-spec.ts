import { z } from 'zod';
import { FACT_SCHEMAS_BY_KIND, type FactKind } from './schema.js';

/**
 * Declarative Infobox layout spec.
 *
 * The single description of how each fact kind is presented: which field is
 * the Infobox title, how fields are grouped and ordered, which widget edits
 * them, and whether they may be projected into a wiki page. The browser editor
 * (`editor/`) renders straight from this file and any future Infobox/Wikitext
 * projection must do the same, so layout decisions live here and nowhere else.
 *
 * Enumerated options and required flags are derived from `src/schema.ts` so the
 * spec cannot drift away from the content schema.
 */

export const INFOBOX_WIDGETS = [
  'text',
  'select',
  'fuzzy-date',
  'slug',
  'textarea',
  'tags',
  'region-city',
  'coordinates',
  'credits-table',
  'platforms-table',
  'setlist-table',
  'sources-table',
  'traits-map',
  'revisions-table',
  'entity-ref',
] as const;

export type InfoboxWidget = (typeof INFOBOX_WIDGETS)[number];

/** Widgets that edit a single value and may therefore be reused inside table cells. */
export const CELL_WIDGETS = [
  'text',
  'select',
  'fuzzy-date',
  'slug',
  'textarea',
  'tags',
  'entity-ref',
] as const;

export type CellWidget = (typeof CELL_WIDGETS)[number];

/**
 * What an `entity-ref` (or `traits-map` value) points at: another fact kind,
 * any event or concert (glossary `related_events` accepts both), or a
 * `sources[].id` declared on the same fact.
 */
export type EntityRefKind = FactKind | 'event-or-concert' | 'source';

export interface SelectOption {
  value: string;
  label: string;
}

export interface InfoboxFieldSpec {
  /** Dotted property path inside the fact, e.g. `location.city_name`. */
  key: string;
  /** Chinese label shown in the Infobox label column. */
  label: string;
  widget: InfoboxWidget;
  /** Backed by a required Zod property (derived from `src/schema.ts` unless stated). */
  required?: boolean;
  /** Enumerated choices for `select` widgets (derived from `src/schema.ts` unless stated). */
  options?: readonly SelectOption[];
  /** Target kind for `entity-ref` widgets, or `source` for field-level citations. */
  refKind?: EntityRefKind;
  /** `entity-ref` holding a list of ids instead of a single id. */
  multiple?: boolean;
  /** Numeric input; the editor coerces text to a number before validation. */
  valueType?: 'number';
  /** How a `traits-map` stores each value. */
  valueShape?: 'scalar-or-list' | 'list';
  /** Short helper text shown with the input. */
  help?: string;
  /** Sub-fields of a row, for `*-table` and `coordinates` widgets. */
  columns?: readonly InfoboxFieldSpec[];
  /** Edited by the named composite field's widget instead of its own row. */
  ownedBy?: string;
  /**
   * `true` when the field carries an objective fact of the entry and can be
   * projected into a wiki page (Infobox cell, lead paragraph or category).
   * `false` for process, governance or sealed data that must never be projected.
   */
  infoboxProjectable: boolean;
}

export interface InfoboxSectionSpec {
  id: string;
  title: string;
  fields: readonly InfoboxFieldSpec[];
  /** `true` only when every field in the section is projectable. */
  infoboxProjectable: boolean;
}

export interface InfoboxKindSpec {
  kind: FactKind;
  /** Chinese name of the kind. */
  label: string;
  /** Field rendered as the Infobox caption title. */
  titleField: string;
  /** Field rendered as the subtitle / type badge under the title. */
  badgeField: string;
  /** Field rendered as a status chip in the header, when the kind has one. */
  statusField?: string;
  /** Which `path_hint` the repository path needs beyond the fact itself. */
  pathHint: 'region-city' | 'group';
  /** Human-readable repository path convention. */
  pathConvention: string;
  sections: readonly InfoboxSectionSpec[];
}

/** Chinese labels for enumerated values, keyed by property name. */
export const ENUM_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  kind: {
    work: '音乐作品',
    concert: '演出',
    event: '活动',
    character: '角色',
    glossary: '术语',
  },
  work_type: {
    single: '单曲',
    album: '专辑',
    ep: 'EP',
    ost: 'OST',
    cover: '翻唱 / 改编',
    collaboration: '合作曲',
    demo: '小样',
    other: '其他',
  },
  concert_type: {
    solo_live: '专场演出',
    tour_stop: '巡演站点',
    festival: '音乐节',
    fan_meeting: '粉丝见面会',
    online_live: '线上演出',
    guest_appearance: '嘉宾登台',
    other: '其他',
  },
  status: {
    completed: '已完成',
    announced: '已官宣',
    cancelled: '已取消',
  },
  event_type: {
    collaboration: '联动合作',
    activity: '活动',
    announcement: '公告',
    milestone: '里程碑',
    livestream: '直播',
    merchandise: '周边',
    award: '奖项',
    other: '其他',
  },
  category: {
    lore: '设定',
    terminology: '术语',
    motif: '母题 / 意象',
    project: '项目',
    clarification: '辟谣 / 澄清',
    other: '其他',
  },
  readiness: {
    ready: '就绪',
    needs_review: '待复核',
    draft: '草稿',
  },
  format: {
    jwe: 'JWE',
    age: 'age',
  },
};

export const INFOBOX_KINDS: readonly FactKind[] = ['work', 'concert', 'event', 'character', 'glossary'];

/**
 * Zod type backing a (possibly dotted) spec key. Unwraps optional/default
 * wrappers, array elements and refined objects along the way, so
 * `credits.role` resolves through `z.array(CreditSchema)`.
 * Returns undefined when the key is not part of the content schema.
 */
export function resolveFieldSchema(kind: FactKind, key: string): z.ZodTypeAny | undefined {
  let node: z.ZodTypeAny | undefined = FACT_SCHEMAS_BY_KIND[kind];
  for (const segment of key.split('.')) {
    node = unwrapObject(node)?.shape[segment];
    if (!node) return undefined;
  }
  return node;
}

function unwrapObject(node: z.ZodTypeAny | undefined): z.ZodObject<any> | undefined {
  let current = node;
  for (let guard = 0; guard < 8 && current; guard++) {
    if (current instanceof z.ZodObject) return current;
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap();
    } else if (current instanceof z.ZodDefault) {
      current = current.removeDefault();
    } else if (current instanceof z.ZodArray) {
      current = current.element;
    } else if (current instanceof z.ZodEffects) {
      current = current._def.schema;
    } else {
      return undefined;
    }
  }
  return undefined;
}

/** Strips optional/default wrappers, e.g. the `z.enum([...]).default('ready')` behind `_governance.readiness`. */
function unwrapScalar(node: z.ZodTypeAny | undefined): z.ZodTypeAny | undefined {
  let current = node;
  for (let guard = 0; guard < 4 && current; guard++) {
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap();
    } else if (current instanceof z.ZodDefault) {
      current = current.removeDefault();
    } else {
      break;
    }
  }
  return current;
}

function selectOptions(where: string, node: z.ZodTypeAny | undefined, labelKey: string): readonly SelectOption[] {
  const enumNode = unwrapScalar(node);
  if (!(enumNode instanceof z.ZodEnum)) {
    throw new Error(`infobox-spec: ${where} must be backed by a ZodEnum to use the select widget`);
  }
  const labels = ENUM_LABELS[labelKey];
  return enumNode.options.map((value: string) => ({ value, label: labels?.[value] ?? value }));
}

function kindOptions(): readonly SelectOption[] {
  return INFOBOX_KINDS.map((value) => ({ value, label: ENUM_LABELS.kind[value] ?? value }));
}

/** Label for an enumerated value, falling back to the raw value. */
export function optionLabel(field: InfoboxFieldSpec, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  return field.options?.find((option) => option.value === value)?.label ?? String(value);
}

type FieldExtras = Partial<Omit<InfoboxFieldSpec, 'key' | 'label' | 'widget'>>;

type FieldFactory = (
  key: string,
  label: string,
  widget: InfoboxWidget,
  extras?: FieldExtras,
) => InfoboxFieldSpec;

function fieldFactory(kind: FactKind): FieldFactory {
  return (key, label, widget, extras = {}) => {
    const node = resolveFieldSchema(kind, key);
    return {
      key,
      label,
      widget,
      infoboxProjectable: true,
      ...extras,
      required: extras.required ?? node?.isOptional() === false,
      options:
        extras.options ??
        (widget === 'select' ? selectOptions(`${kind}.${key}`, node, key.split('.').pop() ?? key) : undefined),
    };
  };
}

function section(id: string, title: string, fields: readonly InfoboxFieldSpec[]): InfoboxSectionSpec {
  return { id, title, fields, infoboxProjectable: fields.every((field) => field.infoboxProjectable) };
}

function citationSection(f: FieldFactory): InfoboxSectionSpec {
  return section('citations', '来源与引用', [
    f('sources', '来源', 'sources-table', {
      help: '为来源填写来源 ID 后，即可在「字段级引用」中按字段绑定。',
      columns: [
        f('sources.id', '来源 ID', 'slug', { help: 'kebab-case，供字段级引用绑定' }),
        f('sources.label', '名称', 'text'),
        f('sources.url', '链接', 'text'),
        f('sources.archive_url', '存档链接', 'text'),
        f('sources.published_at', '发布日期', 'fuzzy-date'),
        f('sources.note', '备注', 'text'),
      ],
    }),
    f('field_sources', '字段级引用', 'traits-map', {
      refKind: 'source',
      valueShape: 'list',
      help: 'key 为字段名，值为 sources[].id；引用未声明的 id 会被校验拒绝。',
    }),
  ]);
}

function contentSection(f: FieldFactory, ...leading: InfoboxFieldSpec[]): InfoboxSectionSpec {
  return section('content', '描述与分类', [
    ...leading,
    f('summary', '简介', 'textarea'),
    f('tags', '标签', 'tags'),
  ]);
}

const internal = (projectable = false): Pick<InfoboxFieldSpec, 'infoboxProjectable'> => ({
  infoboxProjectable: projectable,
});

function internalSection(f: FieldFactory): InfoboxSectionSpec {
  return section('internal', '流程与内部信息', [
    f('discussion_url', '讨论链接', 'text', {
      ...internal(),
      help: 'Item Talk：本条目的 GitHub Issue / Discussion 地址。',
    }),
    f('updated_at', '更新日期', 'text', internal()),
    f('revisions', '修订记录', 'revisions-table', {
      ...internal(),
      columns: [
        f('revisions.date', '日期', 'fuzzy-date'),
        f('revisions.field', '字段', 'text'),
        f('revisions.previous_value', '原值', 'text'),
        f('revisions.reason', '修订原因', 'textarea'),
        f('revisions.discussion_url', '讨论链接', 'text'),
      ],
    }),
    f('_governance.readiness', '就绪状态', 'select', {
      ...internal(),
      help: '非 ready 的条目禁止合入 main；构建公开 API 时剥离。',
    }),
    f('_governance.notes', '审校备注', 'textarea', internal()),
    f('_governance.reviewed_by', '审核人', 'text', internal()),
    f('_governance.reviewed_at', '审核日期', 'fuzzy-date', internal()),
    f('_private_sealed.format', '密封格式', 'select', {
      ...internal(),
      help: '非公开备注只允许以密文入库（禁止明文 _private）；构建公开 API 时整块剥离。',
    }),
    f('_private_sealed.kid', '密钥标识', 'slug', internal()),
    f('_private_sealed.ciphertext', '密文', 'textarea', internal()),
  ]);
}

interface KindDefinition {
  label: string;
  titleField: string;
  badgeField: string;
  statusField?: string;
  pathHint: 'region-city' | 'group';
  pathConvention: string;
  sections: (f: FieldFactory) => InfoboxSectionSpec[];
}

function defineKind(kind: FactKind, def: KindDefinition): InfoboxKindSpec {
  const f = fieldFactory(kind);
  const { sections, ...rest } = def;
  return { kind, ...rest, sections: sections(f) };
}

export const INFOBOX_SPECS: Readonly<Record<FactKind, InfoboxKindSpec>> = {
  work: defineKind('work', {
    label: '音乐作品',
    titleField: 'title',
    badgeField: 'work_type',
    pathHint: 'group',
    pathConvention: 'data/works/<year>/<id>.yaml',
    sections: (f) => [
      section('basic', '基本信息', [
        f('id', '条目 ID', 'slug', { help: '小写 kebab-case，须与文件名一致。' }),
        f('kind', '条目类型', 'select', { options: kindOptions() }),
        f('title', '标题', 'text'),
        f('work_type', '作品类型', 'select'),
        f('aliases', '别名', 'tags'),
        f('release_date', '发行日期', 'fuzzy-date', {
          help: '支持 YYYY、YYYY-MM、YYYY-MM-DD 三种精度。',
        }),
      ]),
      section('release', '发行与收录', [
        f('album_id', '所属专辑', 'entity-ref', { refKind: 'work', help: '填写专辑条目的 ID。' }),
        f('track_number', '音轨序号', 'text', { valueType: 'number' }),
        f('duration_seconds', '时长（秒）', 'text', { valueType: 'number' }),
      ]),
      section('credits', '演职员', [
        f('credits', '演职员', 'credits-table', {
          columns: [
            f('credits.role', '职能', 'text'),
            f('credits.names', '署名', 'tags'),
            f('credits.note', '备注', 'text'),
          ],
        }),
      ]),
      section('platforms', '发布平台', [
        f('platforms', '发布平台', 'platforms-table', {
          columns: [
            f('platforms.platform', '平台', 'text'),
            f('platforms.url', '链接', 'text'),
            f('platforms.external_id', '外部 ID', 'text'),
          ],
        }),
      ]),
      section('relations', '关联条目', [
        f('related_characters', '相关角色', 'entity-ref', { refKind: 'character', multiple: true }),
      ]),
      contentSection(f),
      citationSection(f),
      internalSection(f),
    ],
  }),

  concert: defineKind('concert', {
    label: '演出',
    titleField: 'title',
    badgeField: 'concert_type',
    statusField: 'status',
    pathHint: 'region-city',
    pathConvention: 'data/events/concerts/<region>/<city>/<id>.yaml',
    sections: (f) => [
      section('basic', '基本信息', [
        f('id', '条目 ID', 'slug', { help: '小写 kebab-case，须与文件名一致。' }),
        f('kind', '条目类型', 'select', { options: kindOptions() }),
        f('title', '演出名称', 'text'),
        f('concert_type', '演出类型', 'select'),
        f('status', '状态', 'select'),
        f('aliases', '别名', 'tags'),
      ]),
      section('schedule', '时间与场次', [
        f('date', '日期', 'fuzzy-date', { help: '支持 YYYY、YYYY-MM、YYYY-MM-DD 三种精度。' }),
        f('end_date', '结束日期', 'fuzzy-date'),
        f('event_day', '场次日序', 'text', { valueType: 'number' }),
        f('tour_name', '巡演名称', 'text'),
        f('series', '系列', 'slug'),
        f('stage', '舞台', 'text'),
      ]),
      section('location', '地点', [
        f('location', '地区 / 城市', 'region-city', {
          help: '中国大陆及港澳台统一归入 china/（region_code: CN）；城市目录名会同步写入 city_id。',
        }),
        f('city_id', '城市目录名', 'slug', { ownedBy: 'location' }),
        f('venue_coordinates', '场馆坐标', 'coordinates', {
          help: '仅在查实具体场馆坐标时填写。',
          columns: [
            f('venue_coordinates.lat', '纬度', 'text', { valueType: 'number' }),
            f('venue_coordinates.lng', '经度', 'text', { valueType: 'number' }),
          ],
        }),
      ]),
      section('lineup', '演出阵容', [f('lineup', '阵容', 'tags')]),
      section('setlist', '歌单', [
        f('setlist', '歌单', 'setlist-table', {
          columns: [
            f('setlist.order', '顺序', 'text', { valueType: 'number' }),
            f('setlist.title', '曲目', 'text'),
            f('setlist.work_id', '作品 ID', 'entity-ref', { refKind: 'work' }),
            f('setlist.note', '备注', 'text'),
          ],
        }),
      ]),
      contentSection(f, f('withdrawn_reason', '取消 / 撤演原因', 'textarea')),
      citationSection(f),
      internalSection(f),
    ],
  }),

  event: defineKind('event', {
    label: '活动',
    titleField: 'title',
    badgeField: 'event_type',
    statusField: 'status',
    pathHint: 'group',
    pathConvention: 'data/events/timeline/<year>/<id>.yaml',
    sections: (f) => [
      section('basic', '基本信息', [
        f('id', '条目 ID', 'slug', { help: '小写 kebab-case，须与文件名一致。' }),
        f('kind', '条目类型', 'select', { options: kindOptions() }),
        f('title', '标题', 'text'),
        f('event_type', '活动类型', 'select'),
        f('status', '状态', 'select'),
        f('aliases', '别名', 'tags'),
      ]),
      section('schedule', '时间', [
        f('date', '日期', 'fuzzy-date', { help: '支持 YYYY、YYYY-MM、YYYY-MM-DD 三种精度。' }),
        f('end_date', '结束日期', 'fuzzy-date'),
      ]),
      section('partners', '合作方', [f('partners', '合作方', 'tags')]),
      section('relations', '关联条目', [
        f('related_works', '相关作品', 'entity-ref', { refKind: 'work', multiple: true }),
        f('related_characters', '相关角色', 'entity-ref', { refKind: 'character', multiple: true }),
      ]),
      contentSection(f),
      citationSection(f),
      internalSection(f),
    ],
  }),

  character: defineKind('character', {
    label: '角色',
    titleField: 'name',
    badgeField: 'kind',
    pathHint: 'group',
    pathConvention: 'data/characters/<group>/<id>.yaml',
    sections: (f) => [
      section('basic', '基本信息', [
        f('id', '条目 ID', 'slug', { help: '小写 kebab-case，须与文件名一致。' }),
        f('kind', '条目类型', 'select', { options: kindOptions() }),
        f('name', '名称', 'text'),
        f('aliases', '别名', 'tags'),
      ]),
      section('debut', '初次登场', [
        f('first_appearance_date', '首次登场日期', 'fuzzy-date', {
          help: '支持 YYYY、YYYY-MM、YYYY-MM-DD 三种精度。',
        }),
        f('first_appearance_work_id', '首次登场作品', 'entity-ref', { refKind: 'work' }),
      ]),
      section('relations', '关联条目', [
        f('related_works', '相关作品', 'entity-ref', { refKind: 'work', multiple: true }),
      ]),
      section('traits', '设定', [
        f('traits', '设定标签', 'traits-map', { valueShape: 'scalar-or-list' }),
      ]),
      contentSection(f),
      citationSection(f),
      internalSection(f),
    ],
  }),

  glossary: defineKind('glossary', {
    label: '术语',
    titleField: 'term',
    badgeField: 'category',
    pathHint: 'group',
    pathConvention: 'data/glossary/<category>/<id>.yaml',
    sections: (f) => [
      section('basic', '基本信息', [
        f('id', '条目 ID', 'slug', { help: '小写 kebab-case，须与文件名一致。' }),
        f('kind', '条目类型', 'select', { options: kindOptions() }),
        f('term', '术语', 'text'),
        f('category', '分类', 'select'),
        f('aliases', '别名', 'tags'),
      ]),
      section('definition', '释义', [
        f('definition', '定义', 'textarea'),
      ]),
      section('relations', '关联条目', [
        f('related_works', '相关作品', 'entity-ref', { refKind: 'work', multiple: true }),
        f('related_characters', '相关角色', 'entity-ref', { refKind: 'character', multiple: true }),
        f('related_events', '相关活动 / 演出', 'entity-ref', { refKind: 'event-or-concert', multiple: true }),
      ]),
      contentSection(f),
      citationSection(f),
      internalSection(f),
    ],
  }),
};

export function getInfoboxSpec(kind: FactKind): InfoboxKindSpec {
  return INFOBOX_SPECS[kind];
}

/** All fields of a kind in display order, skipping those owned by a composite widget. */
export function flattenInfoboxFields(spec: InfoboxKindSpec): readonly InfoboxFieldSpec[] {
  return spec.sections.flatMap((sec) => sec.fields.filter((field) => !field.ownedBy));
}

/**
 * Field a Zod issue path belongs to, including fields owned by a composite
 * widget (`city_id` → the field with `ownedBy: 'location'`). Row indexes (e.g.
 * `sources[2].url`) are ignored so the whole table is matched; dotted keys win
 * over shorter ones.
 */
export function findInfoboxFieldForPath(
  kind: FactKind,
  issuePath: readonly (string | number)[],
): InfoboxFieldSpec | undefined {
  const segments: string[] = [];
  for (const segment of issuePath) {
    if (typeof segment !== 'string') break;
    segments.push(segment);
  }
  let best: InfoboxFieldSpec | undefined;
  for (const field of getInfoboxSpec(kind).sections.flatMap((section) => section.fields)) {
    const keySegments = field.key.split('.');
    if (keySegments.length > segments.length) continue;
    if (!keySegments.every((segment, i) => segment === segments[i])) continue;
    if (!best || keySegments.length > best.key.split('.').length) best = field;
  }
  return best;
}

export function isCellWidget(widget: InfoboxWidget): widget is CellWidget {
  return (CELL_WIDGETS as readonly string[]).includes(widget);
}
