# CCFacts

`ccfacts` 是一套面向粉丝社区与下游项目的开放事实仓库工具，提供**结构化 YAML 事实规范、单一内容 Schema（Zod）、校验器、静态只读 JSON API 与可视化 Infobox 编辑器**，通过命令行 `ccfacts` 交付给各数据实例。项目本身不持有任何数据，也不规定数据发布到哪里；数据属于各个**实例**仓库，由 `ccfacts.config.json` 说明实例名称、仓库、发布源与维护入口。

- **源码仓库**：[`livewithchilichill/ccfacts`](https://github.com/livewithchilichill/ccfacts)
- **项目主页**（PNIC 门户）：<https://nic.livewith.cc/ccfacts/>
- **官方实例**：**Lw/CC OpenData**（[`livewithchilichill/opendata`](https://github.com/livewithchilichill/opendata)，<https://data.livewith.cc>），服务于 ChiliChill（CC）粉丝社区。

治理规则（Schema 提案、事实争议、修订留痕、非公开密封块）见 [GOVERNANCE.md](./GOVERNANCE.md)。

---

## 三个部分

| 部分 | 所在 | 职责 |
| --- | --- | --- |
| **CCFacts 项目**（本仓库，依赖名 `ccfacts`） | 一个可安装的包 | 内容契约（`src/schema.ts`）、校验器、静态 API 构建、Infobox 编辑器与命令行 `ccfacts`。不含任何实例的数据、地址与品牌。 |
| **数据实例** | 独立仓库 + 静态托管 | 实例配置、`data/` 下的 YAML 事实、自己的发布。用 `ccfacts` 命令行校验数据、构建 API 与编辑器。 |
| **维护桥接 Worker**（可选） | 独立仓库 + Cloudflare Worker | 仅代表已接入的 Dashboard 及其嵌入的编辑器鉴权，并向实例仓库派发变更。不持有内容 Schema，不服务公开只读流量。 |

数据这样流动：

1. **写入**：社区成员经 Infobox 编辑器或 Pull Request 提交结构化 YAML；维护者与授权志愿者可在已接入的 Dashboard 发起意图，由维护桥接 Worker 代为提交。
2. **门禁**：CI 按唯一 Schema 校验结构、目录路径与交叉引用；未就绪的条目不能合入 `main`。
3. **发布**：合入 `main` 后自动构建静态 API，剥离 `_governance` 与 `_private_sealed`，发布到实例的数据域名。
4. **消费**：任何项目通过只读 JSON 拉取事实；下游的业务规则由各下游在拉取后自行投影。

---

## 建立一个实例

一个实例仓库最少需要四样东西：`package.json`、`ccfacts.config.json`、`data/` 目录与 `pnpm-workspace.yaml`。官方实例 [`livewithchilichill/opendata`](https://github.com/livewithchilichill/opendata) 是一份完整的参照。

```json
// package.json
{
  "name": "my-facts",
  "private": true,
  "type": "module",
  "scripts": {
    "validate": "ccfacts validate",
    "build": "ccfacts build api && ccfacts build editor"
  },
  "dependencies": {
    "ccfacts": "github:livewithchilichill/ccfacts#v3.0.0"
  }
}
```

```yaml
# pnpm-workspace.yaml —— esbuild 带构建脚本，放行后 pnpm install 才能非交互完成
allowBuilds:
  esbuild: true
```

### 实例配置 `ccfacts.config.json`

契约只定义在 [`src/instance.ts`](./src/instance.ts) 一处，未知的键会被拒绝（拼写错误不会被悄悄忽略）。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | 是 | 实例名称。编辑器标题栏显示它；未填写 `api.name` 时 API 以它命名。 |
| `repository` | 是 | 承载本实例数据的 GitHub 仓库，`owner/name`。编辑器的社区 PR 链接指向它。 |
| `dataOrigin` | 是 | 静态 API 与编辑器的发布源（协议 + 域名，不带路径）。它决定 `base_url` 与产物里的 `CNAME`。 |
| `editorBasePath` | 否 | 编辑器发布路径，默认 `/editor/`。 |
| `dashboardOrigin` | 否 | 唯一允许通过 `postMessage` 驱动编辑器的 Dashboard 来源。不填则不信任任何 Dashboard。 |
| `api.name` / `api.description` | 否 | API 清单与 OpenAPI 里的名称与描述；缺省时名称取 `name`，描述为一段中性说明。 |

### 命令行 `ccfacts`

所有路径都相对当前目录；实例配置依次取 `--config`、环境变量 `CCFACTS_INSTANCE`、当前目录的 `ccfacts.config.json`。

```bash
ccfacts validate        [--data-dir <dir>] [--allow-draft] [--json]
ccfacts build api       [--config <path|json>] [--data-dir <dir>] [--out-dir <dir>]
ccfacts build editor    [--config <path|json>] [--out-dir <dir>]
ccfacts build schemas   [--schemas-dir <dir>]
ccfacts apply-mutation  [--data-dir <dir>] (--file <path> | $MUTATION_PAYLOAD)
ccfacts dev editor      [--config <path|json>] [--port <number>] [--host <host>]
```

**构建顺序是硬性的**：`ccfacts build api` 会先清空输出目录（只保留 `editor/` 子目录），因此实例自己的页面与 `ccfacts build editor` 必须在它之后执行；完整构建固定为「API → 实例页面 → 编辑器」。编辑器按实例构建：实例配置在构建时作为常量注入，同一个依赖可以为不同实例产出不同的编辑器。

作为库使用时，`ccfacts` 导出内容契约、校验与构建函数；`ccfacts/instance` 与 `ccfacts/constants` 是不依赖 Node.js 的子路径。

---

## 收录范围与目录规范

所有事实数据源以 YAML 存放在实例的 `data/` 下，采用 **按实体拆分单文件 + 分级目录**，目录与文件名统一使用**小写 ASCII kebab-case**，中文显示名放在 YAML 字段中：

| 类别 (`kind`) | 目录规范 | 说明 |
| --- | --- | --- |
| `work` | `data/works/<group>/<id>.yaml` | 音乐作品、专辑、单曲、OST 与演职员信息 |
| `concert` | `data/events/concerts/<region>/<city>/<id>.yaml` | **严格三级架构**：国家/地区（两岸四地统一归入 `china/`，`region_code: CN`）- 城市 - 具体演出 |
| `event` | `data/events/timeline/<group>/<id>.yaml` | 活动、联动、公告、直播与大事记时间线 |
| `character` | `data/characters/<group>/<id>.yaml` | 角色、设定与初次登场关联 |
| `glossary` | `data/glossary/<group>/<id>.yaml` | 术语表、常见设定与辟谣/澄清词条 |

> 各类型完整字段模板见 `templates/`，JSON Schema 见 `schemas/`（由 `src/schema.ts` 生成，命令 `pnpm build:schemas`）。

---

## 静态 API 端点

`ccfacts build api` 为实例产出下列只读端点，发布在实例的 `dataOrigin`：

- `GET /v1/index.json` — API 清单、统计信息与全量端点索引（含 `base_url`、`project_homepage`、`editor_url`、`repository`）
- `GET /v1/works.json` / `GET /v1/works/{id}.json` — 音乐作品列表与详情
- `GET /v1/concerts/tree.json` — 演出三级地理索引树（`region` → `city` → `concert`）
- `GET /v1/concerts/regions/{region}/index.json` / `GET /v1/concerts/regions/{region}/{city}.json`
- `GET /v1/concerts.json` / `GET /v1/concerts/{id}.json` — 演出列表与详情
- `GET /v1/events.json` / `GET /v1/events/{id}.json` — 活动与大事记
- `GET /v1/timeline.json` — 跨作品、演出、活动、角色的统一时间线
- `GET /v1/characters.json` / `GET /v1/characters/{id}.json` — 角色与设定
- `GET /v1/glossary.json` / `GET /v1/glossary/{id}.json` — 术语表
- `GET /v1/search.json` — 轻量全局搜索索引
- `GET /v1/schemas/{kind}.schema.json` & `GET /openapi.json` — Schema 与 OpenAPI 3.1 规范

`/v1/**` 只输出已合入 `main` 的事实。内部治理字段 `_governance` 与非公开密封块 `_private_sealed` 在构建时剥离，公开 API 不含置信度或审校状态。

---

## 可视化 Infobox 编辑器

不想手写 YAML 的贡献者，打开实例的 Infobox 编辑器：按 MediaWiki 风格的 Infobox 填写，实时校验（与仓库门禁同一套规则），右侧同步显示仓库路径与 YAML。

- **社区 PR 模式**：一键打开实例仓库的 GitHub「新建文件」页并发起 Pull Request，或下载 YAML 后自行提交。
- **Dashboard 模式**：由实例配置里登记的 Dashboard 嵌入打开，维护者与授权志愿者直接提交（志愿者一律走 PR）。

编辑器直接引用 `src/schema.ts`、`src/paths.ts` 与 `src/infobox-spec.ts`，不复制任何契约；实例取值（数据源、仓库、Dashboard 来源）全部在构建时注入。开发说明与嵌入协议见 [editor/README.md](./editor/README.md)。

---

## 维护与审批机制

1. **Merge 即确定事实（公开 API 不暴露置信度）**
   - 凡合入实例 `main` 并发布的条目，对下游项目而言即代表已核实成立的事实。
   - YAML 中的内部治理字段 `_governance`（`readiness`: `ready` | `needs_review` | `draft`）仅用于 PR 阶段项目管理与门禁（非 `ready` 禁止合入 `main`），**构建静态 API 时会自动剥离**，不会出现在 `/v1/*.json` 中。
2. **来源与留痕**
   - 强烈鼓励补充 `sources`，并可为每条来源填写 `id`；用 `field_sources` 把具体字段绑定到具体来源（"哪句话依据哪条来源"），引用未声明的 id 会被校验拒绝。
   - 对已合入的事实做更正时，在 `revisions` 中记录改了什么、为什么改；`discussion_url` 指向对应的讨论。两者都保留在公开 API 中，透明的是过程，确定的是结论。
3. **社区 Pull Request**：任何人均可按 [CONTRIBUTING.md](./CONTRIBUTING.md) 向实例仓库提交 PR；CI 会校验 YAML 结构、路径规范、ID 唯一性与交叉引用。缺失 `sources` 会触发显著提醒，由维护者核查依据后决定是否合入 `main`。
4. **Dashboard 维护传导**（可选）：实例接入 Dashboard 与维护桥接 Worker 后，`volunteer`（授权志愿者）的数据变更一律经 Actions 自动创建分支并开 PR，可对社区 PR 发表审核建议；`maintainer`（维护者）可直接提交 `main` 或开 PR，并可在 checks 通过后合并或关闭社区 PR。

---

## 本地开发与校验

本仓库是项目本身，没有 `data/`，也不属于任何实例；改动后按固定顺序跑完下面全部命令再汇报：

```bash
pnpm install
pnpm build:schemas   # 重新生成 schemas/*.schema.json（修改 src/schema.ts 后必跑）
pnpm typecheck       # 源码与测试的类型检查
pnpm typecheck:editor
pnpm test            # 单元测试（含打包清单检查）
pnpm build:editor    # 以 tests/fixtures/instance.config.json 为例构建编辑器到 dist/editor/
pnpm build:site      # 生成项目主页到 dist-site/
pnpm dev:editor      # 本地开发编辑器
```

发布新版本：合并后打标签 `vX.Y.Z`。实例通过 `github:livewithchilichill/ccfacts#vX.Y.Z` 固定版本，实例消费到的任何改动都对应一个新标签。

---

## 项目主页

`site/` 生成 CCFacts 自己的主页：`pnpm build:site` 输出一个自包含的 `dist-site/index.html`（无脚本、无外部资源，逐字节可复现）。主页的构建产物是**纯构建输出**，不进 `main`；整条发布链路分两段：

1. **`main` → 本仓 `gh-pages` 分支**：`homepage-deploy.yml` 的 `gh-pages` 作业在影响主页的改动合入 `main` 后构建，用工作流自带的 `GITHUB_TOKEN`（`permissions: contents: write`）把 `dist-site/` 推到本仓库的 orphan `gh-pages` 分支。该分支每次只有一个根提交、内容就是构建产物，与 `main`（源码）及任何其他分支都没有共同历史。
2. **`gh-pages` 分支 → PNIC 门户仓库**：`portal` 作业用 `site/publish.ts` 读取本仓 `gh-pages` 分支（不是 `main`，也不是工作区），把内容同步到 `livewithchilichill/nic` 的 `ccfacts/` 目录；门户仓库自己的工作流随后构建并部署，页面出现在 <https://nic.livewith.cc/ccfacts/>——目录 URL，`index.html` 是该目录的索引文件，不会出现在地址里。写另一个仓库需要一个安装在 `livewithchilichill/nic` 的 GitHub App 安装令牌：

   - 在本仓库 Settings → Secrets and variables → Actions 配置密钥 `HOMEPAGE_APP_ID` 与 `HOMEPAGE_APP_PRIVATE_KEY`（App 权限只需 Contents: read and write，只安装到 `nic`）。
   - 未配置时 `gh-pages` 作业照常成功，`portal` 作业失败并打印配置说明——这是有意的，避免主页悄悄不发布。
   - 门户仓库的 `tools/stage.mjs` 把 `ccfacts/` 作为可选目录复制进部署产物（已随 `nic` 仓库提供）。

数据发布、Dashboard 派发所需的 Pages、自定义域名与 App 密钥都属于实例仓库，不在本仓库配置。

---

## 许可证

本仓库的代码、模板与文档以 [MIT + NO CLAUDE 许可证（MITNC-1.0）](./LICENSE) 发布：对除 Anthropic, PBC 及其关联方（含代表其行事的抓取、训练与评测系统）之外的任何人，授予与 MIT 相同的使用、修改与再分发权利，并保留对 Anthropic 的全部权利——详见 `LICENSE` 第 2 节（NO CLAUDE EXCLUSION）。第三方依赖遵循各自的许可证；「ChiliChill」等名称、标识与社区概念不在本许可证的授权范围内，见下节声明。第三方组件与品牌声明另见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

---

## 归属与声明

Copyright © 2026 zukunftsholz<br>
Copyright © 2026 Contributors to PNIC / Live with ChiliChill Network

- 本项目由 zukunftsholz 代表厚嘴唇星网络信息中心（PNIC）与 Live with ChiliChill 网群维护，简称 PNIC & Lw/CC，门户 [https://nic.livewith.cc](https://nic.livewith.cc)。
- 这是一个独立的非商业乐迷社区项目，与独立双人音乐组合 ChiliChill（YuH 与 CuSummer，官网 [https://www.chilichill-music.com](https://www.chilichill-music.com)）及其合作方没有隶属、赞助或官方背书关系。
- “ChiliChill”名称、音乐作品、视觉标识、巡演与演出记录以及“厚嘴唇星人”等社区概念的相关权利归 ChiliChill 与原权利人所有。本仓对这些内容的引用仅限于非商业前提下的合理使用（指示性提及与乐迷资料整理）；任何商业复用或无关部署均须移除相关名称、标识与引用。

以上与 [`livewithchilichill/project-60`](https://github.com/livewithchilichill/project-60)、[`livewithchilichill/hengshan-park`](https://github.com/livewithchilichill/hengshan-park) 的 README 及其 `THIRD_PARTY_NOTICES.md` 使用同一口径；原文以 `src/constants.ts` 为准，测试保证本文件、`AGENTS.md` 与项目主页不偏离。
