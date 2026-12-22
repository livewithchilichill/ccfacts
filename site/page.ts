import {
  AGENTS_URL,
  ATTRIBUTION_ZH,
  BRAND_RIGHTS_ZH,
  CONTRIBUTING_URL,
  COPYRIGHT_LINES,
  GOVERNANCE_URL,
  NON_AFFILIATION_ZH,
  OFFICIAL_INSTANCES,
  REPO_URL,
  factDisputeUrl,
  issueTemplateUrl,
  officialEditorUrl,
  officialRepositoryUrl,
  projectHomepageUrl,
} from '../src/constants.js';

/**
 * The CCFacts project homepage on the PNIC portal, as one self-contained HTML
 * document. It is about the project itself: its principles, its architecture
 * and its approval mechanism. The fandom an official instance serves is named
 * once per instance, in the note `#official-instance`; everywhere else the
 * page speaks about the project, and its entry points carry plain names. The
 * project holds no deployment of its own: every address of an instance comes
 * from `OFFICIAL_INSTANCES` in `src/constants.ts`, and everything that names
 * the project, or states who maintains it, comes from the same module — the
 * page can never link anywhere the registry does not list, nor word the
 * attribution differently from the sibling repositories. No scripts, no
 * external assets, no timestamps: the output is byte-for-byte reproducible.
 */

const SITE_NAME = 'CCFacts';
const TITLE = 'CCFacts · 开放事实仓库';
const DESCRIPTION =
  'CCFacts 是一套面向粉丝社区与下游项目的开放事实仓库工具：结构化 YAML 事实、单一内容 Schema、静态只读 JSON API 与可视化 Infobox 编辑器，Merge 即确定事实。';

interface Principle {
  title: string;
  body: string;
}

const PRINCIPLES: readonly Principle[] = [
  {
    title: '把麻烦留给系统，把简单留给维护者和用户',
    body: '路径校验、格式转换、门禁卡控、Token 换取、PR 流程与静态部署都由系统在内部完成；贡献者只需要说明"事实是什么"。',
  },
  {
    title: 'Merge 即确定事实',
    body: '只有合入 main 的条目才会发布。公开 API 只输出事实本身，不输出置信度或审校状态。',
  },
  {
    title: '结构化、可投影',
    body: '事实只以结构化 YAML 维护，不存 Wikitext；每个字段能否进入 Infobox，由声明式的 infobox-spec 决定。',
  },
  {
    title: 'Schema 单一真相源',
    body: '内容契约只定义在 src/schema.ts 一处；仓库校验、可视化编辑器与对外发布的 JSON Schema 都从它派生。',
  },
  {
    title: '上下游解耦',
    body: '只记录客观事实。地图锚点、来源黑名单等下游业务规则由各消费端自行投影，不回写进事实数据。',
  },
  {
    title: '系统兜底的目录与地理规则',
    body: '一条事实一个文件，目录与文件名即条目 ID；演出按"地区 / 城市 / 演出"三级归档，两岸四地统一归入 china/。',
  },
  {
    title: '非公开信息不出仓',
    body: '内部审校状态与密封私有块在构建时剥离；明文私有数据会被校验直接拒绝，无法合入。',
  },
  {
    title: '可复现构建',
    body: '同一个 commit 的构建输出逐字节一致，任何人都能从仓库重建出完全相同的 API。',
  },
];

interface Component {
  name: string;
  form: string;
  duty: string;
}

/** The parts of the project, in the order data flows through them. Where an official instance runs them is the note in the hero. */
const COMPONENTS: readonly Component[] = [
  {
    name: 'CCFacts 项目',
    form: '源码仓库 + 可安装的依赖',
    duty: '唯一内容 Schema、校验器、静态 API 构建、Infobox 编辑器与命令行；不持有任何实例的数据，也不规定实例发布到哪里。',
  },
  {
    name: '数据实例',
    form: '独立仓库 + 静态托管',
    duty: '实例配置、YAML 事实数据源与自己的发布；用 ccfacts 命令行校验数据、构建 API 与编辑器，PR 校验与变更落地在实例仓库完成。',
  },
  {
    name: '维护桥接 Worker',
    form: '独立仓库 + Cloudflare Worker（可选）',
    duty: '仅代表已接入的 Dashboard 及其嵌入的编辑器鉴权，并向数据实例派发变更；不持有内容 Schema，不服务公开只读流量。',
  },
];

interface FlowStep {
  title: string;
  body: string;
}

const FLOW: readonly FlowStep[] = [
  {
    title: '写入',
    body: '社区成员经 Infobox 编辑器或 Pull Request 提交结构化 YAML；维护者与授权志愿者在已接入的 Dashboard 发起意图，由维护桥接 Worker 代为提交。',
  },
  {
    title: '门禁',
    body: 'CI 按唯一 Schema 校验结构、目录路径与交叉引用；未就绪的条目不能合入 main。',
  },
  {
    title: '发布',
    body: '合入 main 后自动构建静态 API，剥离 _governance 与 _private_sealed，发布到数据域名。',
  },
  {
    title: '消费',
    body: '任何项目通过只读 JSON 拉取事实；下游的业务规则由各下游在拉取后自行投影。',
  },
];

interface FactKind {
  id: string;
  title: string;
  body: string;
}

const FACT_KINDS: readonly FactKind[] = [
  { id: 'work', title: '音乐作品', body: '专辑、单曲、OST，以及演职员与发布平台信息。' },
  { id: 'concert', title: '演出', body: '按地区、城市归档的演出场次，含日期、场馆与歌单。' },
  { id: 'event', title: '活动', body: '活动、联动、公告、直播与大事记时间线。' },
  { id: 'character', title: '角色', body: '角色、设定与初次登场关联。' },
  { id: 'glossary', title: '术语', body: '术语表、常见设定与辟谣 / 澄清词条。' },
];

interface Link {
  label: string;
  note: string;
  href: string;
}

/** Entry points of the project itself, under plain names. */
const PROJECT_LINKS: readonly Link[] = [
  { label: '源码仓库', note: 'Schema、工具与编辑器', href: REPO_URL },
  { label: '治理规范', note: '提案、争议解决、修订留痕', href: GOVERNANCE_URL },
  { label: '贡献指南', note: '如何参与项目', href: CONTRIBUTING_URL },
  { label: '协作规范', note: '仓库与智能体的协作边界', href: AGENTS_URL },
];

/**
 * Entry points of each official instance, in the order of the registry. An
 * instance is named once on this page — in the note `#official-instance` — so
 * a list is labelled with its instance's name only when there is more than one
 * to tell apart.
 */
const INSTANCE_LINKS: readonly (readonly Link[])[] = OFFICIAL_INSTANCES.map((instance) => [
  { label: '数据主页', note: '端点总览、读数与页内预览', href: `${instance.dataOrigin}/` },
  { label: 'API 清单', note: 'base_url、版本与全部端点', href: `${instance.dataOrigin}/v1/index.json` },
  { label: '全局搜索索引', note: '跨全部条目的轻量索引', href: `${instance.dataOrigin}/v1/search.json` },
  { label: 'OpenAPI 3.1', note: '接口描述', href: `${instance.dataOrigin}/openapi.json` },
  { label: 'JSON Schema', note: '事实契约', href: `${instance.dataOrigin}/v1/schemas/fact.schema.json` },
  { label: 'Infobox 编辑器', note: '可视化编辑、实时校验、一键 PR', href: officialEditorUrl(instance) },
  { label: 'GitHub 仓库', note: '数据、实例配置与部署', href: officialRepositoryUrl(instance) },
]);

/** In-page navigation; fragment links do not depend on the base path. */
const SECTIONS: readonly { id: string; title: string }[] = [
  { id: 'principles', title: '原则' },
  { id: 'architecture', title: '架构' },
  { id: 'kinds', title: '收录内容' },
  { id: 'contribute', title: '参与' },
  { id: 'links', title: '入口与规范' },
];

/** The official instance the participation cards point at, when there is one. */
const EXAMPLE_INSTANCE = OFFICIAL_INSTANCES[0];

/** Ways to take part. The bodies are HTML: they carry the links of the cards. */
const PARTICIPATION: readonly { title: string; body: string }[] = [
  {
    title: '补充或修正一条事实',
    body:
      `事实属于各个实例，提交流程处处相同。${
        EXAMPLE_INSTANCE
          ? `以官方实例为例：用 <a href="${escapeHtml(officialEditorUrl(EXAMPLE_INSTANCE))}">Infobox 编辑器</a> 填写并一键发起 Pull Request，`
          : '用 Infobox 编辑器填写并一键发起 Pull Request，'
      }或按<a href="${escapeHtml(CONTRIBUTING_URL)}">贡献指南</a>直接提交 YAML；改动已合入的事实时，在条目中追加一条 <code>revisions</code> 记录原因。`,
  },
  {
    title: '对某个事实值有异议',
    body: `向持有该事实的实例${
      EXAMPLE_INSTANCE ? `用<a href="${escapeHtml(factDisputeUrl(EXAMPLE_INSTANCE))}">「事实争议」Issue 模板</a>` : '用「事实争议」Issue 模板'
    }发起讨论，并把链接填入条目的 <code>discussion_url</code>。争议以可查证来源为准，不以立场或人数为准；结论未定前 <code>main</code> 保持最后一个被接受的版本。`,
  },
  {
    title: '提议新增或修改字段',
    body: `Schema 是所有下游共用的事实契约，变更走<a href="${escapeHtml(issueTemplateUrl('property-proposal'))}">「属性 / Schema 提案」</a>，被接受后再提 PR。公开置信度字段与下游业务规则不在可提案范围内。`,
  },
];

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] as string);
}

/*
 * One palette for a light system and one for a dark one. Every text colour of a
 * palette clears 4.5:1 on every surface it is set on (tests/site.test.ts).
 */
const STYLE = `
  :root {
    color-scheme: light dark;
    --bg: #f4f1ea;
    --card: #ffffff;
    --label-bg: #ecebe7;
    --ink: #1d1c1a;
    --ink-2: #55524c;
    --ink-3: #6f695e;
    --line: #e4dfd5;
    --line-strong: #b3ac9e;
    --accent: #9c2b2f;
    --on-accent: #ffffff;
    --accent-soft: #f7e8e6;
    --focus: #2f6feb;
    --serif: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", SimSun, Georgia, "Times New Roman", serif;
    --mono: ui-monospace, "SF Mono", "Cascadia Code", Consolas, "Liberation Mono", monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #15140f;
      --card: #1f1d18;
      --label-bg: #2a2721;
      --ink: #ece8df;
      --ink-2: #b8b2a6;
      --ink-3: #948d80;
      --line: #34302a;
      --line-strong: #5b554a;
      --accent: #e5837f;
      --on-accent: #15140f;
      --accent-soft: #3a2320;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font: 16px/1.75 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    color: var(--ink);
    background: var(--bg);
  }
  h1, h2, h3 { font-family: var(--serif); line-height: 1.3; }
  a { color: var(--accent); }
  code { font-family: var(--mono); font-size: 0.88em; background: color-mix(in srgb, var(--ink) 8%, transparent); padding: 0.08em 0.35em; border-radius: 4px; overflow-wrap: anywhere; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  /* Horizontal padding only: the vertical rhythm belongs to the header, main and footer each */
  .wrap { max-width: 60rem; margin: 0 auto; padding-inline: 1.25rem; }
  .hero {
    padding: 3.75rem 0 3rem;
    border-bottom: 1px solid var(--line);
    background: radial-gradient(900px 420px at 15% -20%, color-mix(in srgb, var(--accent-soft) 80%, transparent), transparent 70%), var(--card);
  }
  .eyebrow { margin: 0 0 0.5rem; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.2em; color: var(--accent); }
  h1 { margin: 0 0 0.75rem; font-size: clamp(2.4rem, 6vw, 3.6rem); }
  .lead { max-width: 44rem; margin: 0 0 1rem; font-size: 1.15rem; }
  .identity { max-width: 46rem; margin: 0 0 1.75rem; color: var(--ink-2); }
  .actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  .toc { display: flex; flex-wrap: wrap; gap: 0.2rem 1.1rem; margin: 1.75rem 0 0; padding: 0; list-style: none; font-size: 0.92rem; }
  .button { display: inline-block; padding: 0.5rem 1rem; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--card); color: var(--ink); font-weight: 600; text-decoration: none; }
  .button:hover { border-color: var(--accent); color: var(--accent); }
  .button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .button.primary:hover { color: var(--on-accent); filter: brightness(1.08); }
  main { padding-block: 2.5rem 1rem; }
  section { margin-bottom: 3rem; scroll-margin-top: 1rem; }
  h2 { margin: 0 0 1rem; padding-bottom: 0.4rem; border-bottom: 1px solid var(--line); font-size: 1.6rem; }
  h3 { margin: 1.75rem 0 0.6rem; font-size: 1.1rem; }
  .principles, .cards, .flow, .links { list-style: none; margin: 0; padding: 0; }
  /* Grid minima are capped at the container width, so the narrowest screens never scroll sideways */
  .principles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr)); gap: 0.9rem; counter-reset: principle; }
  .principles li { counter-increment: principle; padding: 0.95rem 1.05rem; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
  .principles li::before { content: counter(principle, decimal-leading-zero); display: block; margin-bottom: 0.25rem; font-family: var(--mono); font-size: 0.78rem; letter-spacing: 0.12em; color: var(--accent); }
  .principles strong, .flow strong, .cards strong { display: block; }
  .principles p, .cards p, .flow p { margin: 0.25rem 0 0; color: var(--ink-2); font-size: 0.93rem; }
  .table-scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; font-size: 0.92rem; }
  th, td { padding: 0.65rem 0.8rem; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); }
  th { background: var(--label-bg); white-space: nowrap; }
  table code { white-space: nowrap; }
  tr:last-child td { border-bottom: none; }
  /* Narrow screens: one component per block, each cell named, instead of three squeezed columns */
  @media (max-width: 40rem) {
    .table-scroll { overflow: visible; }
    table, tbody, tr, th, td { display: block; }
    thead { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
    tr { padding: 0.8rem; border-bottom: 1px solid var(--line); }
    tr:last-child { border-bottom: none; }
    th, td { padding: 0; border-bottom: none; white-space: normal; }
    th { background: none; }
    td { margin-block-start: 0.3rem; }
    td::before { content: attr(data-label) "："; color: var(--ink-3); }
  }
  .flow { counter-reset: step; }
  .flow li { position: relative; padding: 0 0 1rem 2.6rem; counter-increment: step; }
  .flow li::before { content: counter(step); position: absolute; top: 0.15rem; left: 0; display: grid; place-items: center; width: 1.8rem; height: 1.8rem; border-radius: 50%; background: var(--accent-soft); color: var(--accent); font-size: 0.9rem; font-weight: 700; }
  .flow li:not(:last-child)::after { content: ""; position: absolute; top: 2.15rem; bottom: 0.1rem; left: 0.9rem; width: 2px; background: var(--line); }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr)); gap: 0.9rem; }
  .cards li { padding: 0.9rem 1.05rem; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
  .cards .tag { margin-bottom: 0.2rem; font-family: var(--mono); font-size: 0.78rem; color: var(--accent); }
  .links { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(19rem, 100%), 1fr)); gap: 0.5rem 0.9rem; }
  .links li { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.5rem 0.7rem; background: var(--card); border: 1px solid var(--line); border-radius: 8px; font-size: 0.92rem; }
  .links a { font-weight: 600; text-decoration: none; }
  .links a:hover { text-decoration: underline; }
  .links span { color: var(--ink-3); text-align: right; }
  footer { padding: 1.5rem 0 2.5rem; border-top: 1px solid var(--line); color: var(--ink-3); font-size: 0.85rem; }
  footer p { margin: 0.6rem 0 0; line-height: 1.65; }
  /* Who maintains the project, and what it does not belong to: set in the second text colour */
  footer .rights { color: var(--ink-2); max-width: 52rem; }
  /* The chip under a code token dims the page colour: the third text colour would not clear 4.5:1 on it */
  footer code { color: var(--ink-2); }
`;

export function renderProjectHomepageHtml(): string {
  const canonical = projectHomepageUrl();

  const tocItems = SECTIONS.map(
    (section) => `        <li><a href="#${section.id}">${escapeHtml(section.title)}</a></li>`,
  ).join('\n');

  const principleItems = PRINCIPLES.map(
    (principle) => `      <li>\n        <strong>${escapeHtml(principle.title)}</strong>\n        <p>${escapeHtml(principle.body)}</p>\n      </li>`,
  ).join('\n');

  const componentRows = COMPONENTS.map(
    (component) =>
      `        <tr>\n          <th scope="row">${escapeHtml(component.name)}</th>\n          <td data-label="形态">${escapeHtml(component.form)}</td>\n          <td data-label="职责">${escapeHtml(component.duty)}</td>\n        </tr>`,
  ).join('\n');

  const flowItems = FLOW.map(
    (step) => `      <li>\n        <strong>${escapeHtml(step.title)}</strong>\n        <p>${escapeHtml(step.body)}</p>\n      </li>`,
  ).join('\n');

  const kindItems = FACT_KINDS.map(
    (kind) =>
      `      <li>\n        <div class="tag">${escapeHtml(kind.id)}</div>\n        <strong>${escapeHtml(kind.title)}</strong>\n        <p>${escapeHtml(kind.body)}</p>\n      </li>`,
  ).join('\n');

  const participationItems = PARTICIPATION.map(
    (item) => `        <li>\n          <strong>${escapeHtml(item.title)}</strong>\n          <p>${item.body}</p>\n        </li>`,
  ).join('\n');

  const linkList = (links: readonly Link[]): string =>
    links
      .map(
        (link) =>
          `      <li>\n        <a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>\n        <span>${escapeHtml(link.note)}</span>\n      </li>`,
      )
      .join('\n');

  /** One sentence per official instance: whom it serves, where its data lives, how its maintainers authenticate. */
  const instanceNote = OFFICIAL_INSTANCES.map((instance) =>
    [
      `官方实例 <strong>${escapeHtml(instance.name)}</strong> 服务于 ${escapeHtml(instance.audience)}：`,
      `数据仓库 <a href="${escapeHtml(officialRepositoryUrl(instance))}"><code>${escapeHtml(instance.repository)}</code></a>，`,
      `发布在 <a href="${escapeHtml(`${instance.dataOrigin}/`)}"><code>${escapeHtml(new URL(instance.dataOrigin).hostname)}</code></a>；`,
      escapeHtml(instance.access),
    ].join(''),
  ).join('<br>');

  const instanceSections = INSTANCE_LINKS.map((links, index) =>
    [
      OFFICIAL_INSTANCES.length > 1 ? `      <h3>${escapeHtml(OFFICIAL_INSTANCES[index].name)}</h3>\n` : '',
      `      <ul class="links">\n${linkList(links)}\n      </ul>`,
    ].join(''),
  ).join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(TITLE)}</title>
  <meta name="description" content="${escapeHtml(DESCRIPTION)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}">
  <meta property="og:title" content="${escapeHtml(TITLE)}">
  <meta property="og:description" content="${escapeHtml(DESCRIPTION)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta property="og:locale" content="zh_CN">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(TITLE)}">
  <meta name="twitter:description" content="${escapeHtml(DESCRIPTION)}">
  <style>${STYLE}</style>
</head>
<body>
  <header class="hero">
    <div class="wrap">
      <p class="eyebrow">开放事实仓库</p>
      <h1>CCFacts</h1>
      <p class="lead">面向粉丝社区与下游项目的开放事实仓库：结构化 YAML，一次维护，处处可用。Merge 即确定事实。</p>
${instanceNote ? `      <p class="identity" id="official-instance">${instanceNote}</p>\n` : ''}      <nav class="actions" aria-label="项目入口">
        <a class="button primary" href="${escapeHtml(REPO_URL)}">源码仓库</a>
        <a class="button" href="${escapeHtml(GOVERNANCE_URL)}">治理规范</a>
        <a class="button" href="${escapeHtml(CONTRIBUTING_URL)}">贡献指南</a>
      </nav>
      <nav aria-label="页内导航">
        <ul class="toc">
${tocItems}
        </ul>
      </nav>
    </div>
  </header>

  <main class="wrap">
    <section id="principles" aria-labelledby="principles-title">
      <h2 id="principles-title">原则</h2>
      <ol class="principles">
${principleItems}
      </ol>
    </section>

    <section id="architecture" aria-labelledby="architecture-title">
      <h2 id="architecture-title">架构</h2>
      <p>三个部分各司其职，边界由系统而非约定来维持：</p>
      <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">组件</th>
            <th scope="col">形态</th>
            <th scope="col">职责</th>
          </tr>
        </thead>
        <tbody>
${componentRows}
        </tbody>
      </table>
      </div>
      <h3>数据如何流动</h3>
      <ol class="flow">
${flowItems}
      </ol>
    </section>

    <section id="kinds" aria-labelledby="kinds-title">
      <h2 id="kinds-title">收录内容</h2>
      <p>内置五类事实，覆盖一支音乐组合或一个粉丝社区最常见的资料；每一类对应一个 Schema 与一个目录：</p>
      <ul class="cards">
${kindItems}
      </ul>
    </section>

    <section id="contribute" aria-labelledby="contribute-title">
      <h2 id="contribute-title">参与</h2>
      <ul class="cards">
${participationItems}
      </ul>
    </section>

    <section id="links" aria-labelledby="links-title">
      <h2 id="links-title">入口与规范</h2>
      <p>项目自身的入口与规范文档：</p>
      <ul class="links">
${linkList(PROJECT_LINKS)}
      </ul>
${instanceSections ? `      <h3>官方实例</h3>\n      <p>以下入口指向官方实例；实例的数据、配置与部署归各实例仓库，其服务对象见页首说明。</p>\n${instanceSections}` : ''}
    </section>
  </main>

  <footer>
    <div class="wrap">
      <p class="rights">${COPYRIGHT_LINES.map((line) => escapeHtml(line)).join('<br>')}</p>
      <p class="rights">${escapeHtml(ATTRIBUTION_ZH)}</p>
      <p class="rights">${escapeHtml(NON_AFFILIATION_ZH)}</p>
      <p class="rights">${escapeHtml(BRAND_RIGHTS_ZH)}</p>
      <p>本页由 CCFacts 仓库的 <code>site/</code> 目录生成（<code>pnpm build:site</code>），所有地址与声明来自 <code>src/constants.ts</code>。</p>
    </div>
  </footer>
</body>
</html>
`;
}
