# CCFacts 系统智能体协作规范（`AGENTS.md`）

> 核心设计原则：**把麻烦留给系统，把简单留给维护者和用户。**
> 本仓库是 CCFacts **项目**：内容契约、校验器、静态 API 构建、Infobox 编辑器与命令行，以依赖的形式交给各个数据实例。面向实例的贡献者与下游，合入 `main` 的数据即确定成立、开箱即用的静态事实 API；一切路径校验、格式转换、门禁卡控与构建发布都由系统在内部自动消化。

---

## 1. 仓库边界

CCFacts 由三类仓库组成，**严禁混淆各组件职责边界**：

| 组件 / 仓库 | 本地路径 | 线上目标 | 唯一职责 |
| --- | --- | --- | --- |
| **项目仓库**（本仓 `livewithchilichill/ccfacts`，依赖名 `ccfacts`） | `C:\dsh_projects\ccfacts` | GitHub 公开仓（`main` 为源码；orphan `gh-pages` 分支只存放项目主页的构建产物，页面 canonical 为 `https://nic.livewith.cc/ccfacts`） | 唯一内容级 Zod Schema（SSOT）、校验器、静态 API 构建、Infobox 编辑器、命令行 `ccfacts`、实例配置契约。**不持有任何实例的数据、地址与品牌。** |
| **实例仓库**（官方实例 `livewithchilichill/opendata`） | `C:\dsh_projects\opendata` | `https://data.livewith.cc`（API、实例主页、`/editor/`） | 实例配置 `ccfacts.config.json`、`data/` 下的 YAML 事实数据源、实例自己的页面与发布、PR 校验与 `repository_dispatch` 落地。以依赖的形式使用本项目。 |
| **维护桥接 Worker**（独立仓 `ccfacts-maintainer-worker`，可选组件） | `C:\dsh_projects\ccfacts-maintainer-worker` | Cloudflare Worker | 仅代表实例接入的 Dashboard（及其嵌入的编辑器）鉴权，并向**实例仓库**派发 `repository_dispatch` / 查询 PR；不持有内容 Schema，不解密 `_private_sealed`，不服务公开只读流量 |

- 项目仓库里**不得出现实例取值**：数据域名、数据仓库、Dashboard 来源、网群命名、设计规范都属于实例。唯一的例外是 `src/constants.ts` 的 `OFFICIAL_INSTANCES` 登记项——项目主页据此用一句话说明官方实例为谁服务。
- 实例仓库**不得复制内容契约**：Schema、路径规则、字段布局只在本仓 `src/` 定义一次，实例通过依赖引用。
- 本仓不反向依赖、不 import 任何实例仓库或下游消费端的代码。

归属与声明沿用网群既有口径，与 `livewithchilichill/project-60`、`livewithchilichill/hengshan-park` 的 README 及 `THIRD_PARTY_NOTICES.md` 逐字一致。原文以 `src/constants.ts` 的 `ATTRIBUTION_ZH`、`NON_AFFILIATION_ZH`、`BRAND_RIGHTS_ZH`、`COPYRIGHT_LINES` 为准，测试校验 `README.md`、本文件与项目主页不得偏离；要改措辞只改常量，不要只改某一处文档：

- 本项目由 zukunftsholz 代表厚嘴唇星网络信息中心（PNIC）与 Live with ChiliChill 网群维护，简称 PNIC & Lw/CC，门户 [https://nic.livewith.cc](https://nic.livewith.cc)。
- 这是一个独立的非商业乐迷社区项目，与独立双人音乐组合 ChiliChill（YuH 与 CuSummer，官网 [https://www.chilichill-music.com](https://www.chilichill-music.com)）及其合作方没有隶属、赞助或官方背书关系。

---

## 2. 「把麻烦留给系统」的硬性架构不变量

任何 Agent 修改代码、Schema、Workflow 或数据时，必须遵守以下铁律：

### 2.1 对外零置信度：Merge 即确定事实
- 凡进入实例 `main` 并构建到 `dist/v1/**` 的记录，对外部调用方即代表确定成立的事实。
- **严禁向公开 API 暴露置信度或内部审校状态字段**（如 `verification`、`confidence`）。
- 内部项目管理与准入门禁统一放在可选字段 `_governance`（`readiness: 'ready' | 'needs_review' | 'draft'`、`notes`、`reviewed_by`、`reviewed_at`）：
  - `src/validator.ts` 默认开启 `requireMergeReady: true`：任何 `_governance.readiness !== 'ready'` 的条目必须阻止合入 `main` 与 API 构建。
  - `src/build-api.ts` 在生成 `dist/v1/**` 时必须剥离 `_governance` 与 `_private_sealed`，发现任何残留直接报错，绝不泄露给外部调用方。
  - 缺少 `sources` 触发 `MISSING_SOURCES` 警告但不阻断 PR 提交，以便社区提交原创考据，由维护者在 PR 或 Dashboard 核实依据后再决定是否合入 `main`。
- **公开仓库中禁止明文私有数据**：顶级 `_private` 键由 `src/validator.ts` 直接拒绝（`PLAINTEXT_PRIVATE_FORBIDDEN`）。确有必要的不公开备注只以密文形式放在 `_private_sealed`（`format`、`kid`、`ciphertext`），政策见 `GOVERNANCE.md`。

### 2.2 严守地理与目录规则（系统自动兜底）
- 所有条目按实体拆分为单文件，目录与文件名使用小写 ASCII kebab-case，且必须满足 `fact.id === 文件名去扩展名`。
- 演出条目严格三层路径：`data/events/concerts/<region>/<city>/<id>.yaml`。
  - **两岸四地统一归入 `china/`**：必须使用 `china/<city>/<id>.yaml` 且 `location.region_code === "CN"`；`src/paths.ts` 与 `src/validator.ts` 禁止将 `taiwan`、`hong-kong`、`macau`、`tw`、`hk`、`mo` 等作为顶级 `<region>` 目录。
  - 这条规则两个方向都由系统兜底：`china/` 下出现非 `CN` 的代码报 `REGION_CODE_MISMATCH`；`location.region_code` 取 `HK` / `MO` / `TW`（`src/schema.ts` 的 `UNIFIED_CHINA_REGION_CODES`）时，无论文件放在哪个目录都报 `REGION_NOT_UNIFIED`。编辑器的地区选择器把这三个代码折叠为 `CN` 并提示把港澳台填为城市。
  - `concert.city_id` 若显式填写必须等于 `<city>` 目录名；未填写时由 `src/build-api.ts` 在构建期自动补齐，无需人工重复维护。

### 2.3 Schema 单一真相源（禁止跨仓、跨端复制）
- 内容级契约仅定义在 `src/schema.ts`；修改后**必须立即执行 `pnpm build:schemas`** 同步 `schemas/*.schema.json`（`pr-check.yml` 断言两者一致）。
- 禁止在实例仓库或 `ccfacts-maintainer-worker` 复制整套内容 Zod Schema（防止日历日期 `.refine()` 等校验规则漂移）。Worker 仅校验请求信封，内容合法性由本仓 `src/apply-mutation.ts` 统一裁决。
- Infobox 编辑器直接 import `src/schema.ts`、`src/paths.ts`、`src/infobox-spec.ts`、`src/constants.ts`、`src/instance.ts`，**禁止在 `editor/` 内复制 Schema、路径规则或字段布局**。被编辑器引用的这些模块必须保持浏览器可用：不得引入 `node:*` 模块，也不得 import `src/index.ts`（需要 Node API 的构建逻辑放在 `src/build-api.ts`、`src/validator.ts` 等未被编辑器引用的文件里；`tests/instance.test.ts` 逐层检查）。

### 2.4 上下游解耦：禁止污染通用事实模型
- `concert` 只记录客观事实字段（`status`: `completed | announced | cancelled`、`city_id`、`series`、`event_day`、`stage`、`venue_coordinates`、`withdrawn_reason` 等）。
- **禁止把任何下游消费端的业务耦合硬编码进本仓**：地图专属的城市中心锚点表、来源黑名单、`series` 枚举限制或 `locationPrecision` 映射，均由消费端在拉取 `/v1/concerts.json` 后自行投影。

### 2.5 构建可复现性与仓库洁净
- 本仓没有 `data/`，**任何目录下都不得放置虚构占位条目**；模板放 `templates/*.template.yaml`，测试数据仅在测试内使用临时目录生成。唯一的示例配置是 `tests/fixtures/instance.config.json`，它描述一个不存在的部署，只供测试与 `pnpm build:editor` 使用。
- `src/build-api.ts` 必须保持同一 commit 的输出字节完全确定：`commitSha` 取 `GITHUB_SHA` / `git rev-parse HEAD`，`generatedAt` 取 `git show -s --format=%cI HEAD`；在 CI 环境中缺少任一项必须直接报错失败，不得回落 `'local'` 或 `new Date().toISOString()`。
- 项目主页 `site/` 的产物不得含时间戳等非确定内容（`tests/site.test.ts` 断言逐字节可复现）。

### 2.6 实例配置契约
- 一个部署是什么，只由 `ccfacts.config.json` 说明，契约**只定义在 `src/instance.ts`**（`InstanceConfigSchema`，严格对象：未知键即报错）。字段：`name`、`repository`、`dataOrigin`、`editorBasePath`（默认 `/editor/`）、可选 `dashboardOrigin`、可选 `api.name` / `api.description`。
- 取用顺序处处相同：`--config`（文件路径或内联 JSON）→ 环境变量 `CCFACTS_INSTANCE` → 当前目录的 `ccfacts.config.json`；读取与报错只在 `src/instance-config.ts`。
- 编辑器按实例构建：`editor/vite.config.ts` 把校验后的配置以常量 `__CCFACTS_INSTANCE__` 注入，`getInstance()` 在浏览器里读回它；没有注入就抛错，**不得给编辑器写任何缺省实例**。编辑器的 `base`、`/v1` 代理目标、PR 链接的仓库、握手信任的 Dashboard 来源全部来自该配置。
- 静态 API 的 `base_url`、`CNAME`、`editor_url`、`repository` 与清单 / OpenAPI 文案同样来自该配置；`project_homepage` 是唯一来自项目常量的地址。API 构建**只产数据**，不渲染任何实例页面。
- 测试里代表实例的一律是 `tests/fixtures/instance.config.json`（经 `tests/fixtures/instance.ts` 读取），不得在测试里散落实例取值。

### 2.7 引用完整性与修订留痕
- `sources[].id` 是可选的 kebab-case 标识。填写后，`field_sources`（`<字段名>: [<sources[].id>…]`）可把具体字段绑定到具体来源；引用未在 `sources[].id` 中声明的 id 报 `BROKEN_SOURCE_REF`（`findBrokenSourceRefs`，校验器与编辑器共用）。
- `discussion_url` 指向条目的讨论（Issue / Discussion）。对**已合入 `main` 的事实**做出更正时，必须在 `revisions[]` 追加一条记录（`date`、`field?`、`previous_value?`、必填的 `reason`、`discussion_url?`）。
- `revisions` 与 `discussion_url` **保留在公开 API 中**（透明的是过程，确定的是结论），但不投影为 Infobox 行（`infoboxProjectable: false`）。
- 对 `src/schema.ts` 的任何变更都是契约变更：走 `GOVERNANCE.md` 的「属性 / Schema 提案」流程，实施 PR 必须同时更新 `schemas/`、`src/infobox-spec.ts`、`templates/` 与受影响的测试。

### 2.8 结构化、可投影：Infobox 声明与编辑器
- 事实只以结构化 YAML 维护，**不存 Wikitext，不做 Wikitext 批量转换**。每个字段能否进入 Infobox 由 `src/infobox-spec.ts` 的 `infoboxProjectable` 声明。
- `src/infobox-spec.ts` 必须覆盖每类条目 Schema 的全部字段，并由测试强制（`tests/ccfacts.test.ts`）：新增字段时必须同时补上中文标签、控件类型与 projectable 标记，下拉选项与必填标记从 Schema 派生，不得手抄。
- 编辑器只做一件事：把表单变成合规的 YAML。它的校验链路与仓库门禁同序同源（Schema → 引用完整性 → 目录规则 → 仓库路径），**规则只在 `src/` 定义一次**；不得在编辑器里放宽仓库规则。
- 编辑器的安全边界：Dashboard 下发的 JWT 只存在于页面内存，不得写入任何持久化存储；`postMessage` 只信任实例配置的 `dashboardOrigin`（本机调试来源除外），回复只发往来件的确切来源；`isTrustedHandshakeOrigin` 必须显式传入 Dashboard 来源，不得回退到任何常量。握手协议见 `editor/README.md`。

### 2.9 打包规则：依赖就是交付物
- 实例通过 `github:livewithchilichill/ccfacts#vX.Y.Z` 安装本仓，拿到的是 `pnpm pack` 的产物。`package.json` 的 `files` 只列 `bin`、`src`、`editor`、`templates`：命令行运行、编辑器构建与模板所需的一切都必须在其中，项目自己的关注点（`tests/`、`site/`、`schemas/`、工作流）都不得进入。
- 入口都指向 TypeScript 源码（`exports` → `src/*.ts`，`bin` → `bin/ccfacts.mjs`）。`bin` 先 `import 'tsx/esm'` 再加载 `src/cli.ts`，因此 `tsx`、`vite`、`@vitejs/plugin-react` 与编辑器的运行时依赖都是普通 `dependencies`——它们要从实例目录解析得到。`tests/package.test.ts` 守住这条线。
- 命令行在**实例目录**里运行：一切路径相对当前目录（`data`、`dist`、`ccfacts.config.json`），**不得**依赖「仓库根目录」这类本仓才有的概念。`ccfacts build editor` 用包内 `editor/vite.config.ts`，从依赖目录里构建 Vite 应用（`server.fs.allow` 显式放行包目录）。
- 改动 `package.json` 的依赖划分、`files`、`exports` 或 `bin` 后必须更新锁文件，并先做一次 `pnpm pack` → 装进临时实例 → 跑 `ccfacts validate / build api / build editor` 的验证再继续。
- 实例消费到的任何改动都要对应一个新标签；破坏契约的改动升主版本。发布由维护者打标签，Agent 不得自行打标签或推送，除非被明确要求。

### 2.10 构建顺序、产物与地址
- 项目级地址（仓库、项目主页、文档地址）只在 `src/constants.ts` 定义一次；`site/` 与测试一律引用它。
- `ccfacts build api` 会先清空输出目录（仅保留 `editor/`），因此实例的完整构建顺序固定为「API → 实例自己的页面 → 编辑器」；`ccfacts build editor` 写入 `<out-dir>/editor`。本仓自己的 `pnpm build:editor` 以测试夹具为实例，只用于证明编辑器可构建。
- 编辑器发布路径由实例配置的 `editorBasePath` 决定，API 构建保留的输出子目录名固定为 `editor`；实例把 `editorBasePath` 改成别的路径时须自行保证构建输出落在该路径下。

### 2.11 项目主页：`main` → `gh-pages` 分支 → PNIC 门户
- `site/` 是项目主页，讲项目本身的原则、架构与审批机制：**以项目为主语**，实例只在「官方实例」一句话（`#official-instance`）里出现，取值全部来自 `OFFICIAL_INSTANCES`，页面源码里不得出现任何实例取值（`tests/site.test.ts` 固化）。
- 主页内容与 `main` 完全隔离：构建产物 `dist-site/` 不进 `main`。`site/gh-pages.ts` 把构建输出推到本仓库的 orphan `gh-pages` 分支——每次推送替换为一个新的根提交，分支里只有 `dist-site/` 的文件，与 `main` 及任何其他分支都没有共同历史；必须拒绝推送到 `main` / `master` 或非法分支名，内容与分支现有内容相同时不推送。这一步只用工作流自带的 `GITHUB_TOKEN`（`permissions: contents: write`）。
- 门户发布器 `site/publish.ts` **只从本仓 `gh-pages` 分支取内容**（不读 `main` 或工作区），同步到门户仓库 `PORTAL_REPO`（`livewithchilichill/nic`）的 `PROJECT_HOMEPAGE_DIR`（`ccfacts/`）目录：只替换这一个目录，内容相同时不提交，源分支没有 `index.html` 时拒绝发布。门户仓库自己的工作流构建部署后，页面出现在 `PROJECT_HOMEPAGE_URL` + 斜杠的目录 URL（`https://nic.livewith.cc/ccfacts/`）——`index.html` 是该目录的索引文件，页面 canonical、清单 `project_homepage` 与链接中不得出现 `index.html`。
- `.github/workflows/homepage-deploy.yml` 分两个作业：`gh-pages` 用 `GITHUB_TOKEN`（`permissions: contents: write`）推本仓分支；`portal`（`needs: gh-pages`）用 `actions/create-github-app-token` 从 `HOMEPAGE_APP_ID`、`HOMEPAGE_APP_PRIVATE_KEY` 签发只写 `livewithchilichill/nic` 的安装令牌（`secrets` 不能写在 `if:` 里，须由步骤级 `env` 判断）。密钥缺失时 `gh-pages` 照常成功，`portal` 必须失败并由 `site/publish.ts` 打印配置说明，不得静默跳过。门户仓库的 `tools/stage.mjs` 必须把 `ccfacts/` 作为可选目录复制进部署产物。
- `.github/workflows/pr-check.yml` 必须依次执行：Schema 同步断言、`pnpm typecheck`、`pnpm typecheck:editor`、`pnpm test`、`pnpm build:editor`、`pnpm build:site`，以及带 `CCFACTS_TEST_INSTALL_SMOKE=1` 的安装冒烟（打包 → 装进临时实例 → 运行命令行）。

---

## 3. 文件与脚本索引

- 核心源码：`src/schema.ts`、`src/constants.ts`、`src/instance.ts`（实例配置契约，浏览器可用）、`src/instance-config.ts`（读取配置）、`src/paths.ts`、`src/validator.ts`、`src/schemas-export.ts`、`src/build-api.ts`、`src/infobox-spec.ts`、`src/apply-mutation.ts`、`src/editor-build.ts`（Vite JS API）、`src/cli.ts`（命令行）、`src/index.ts`（库入口，依赖 Node.js）
- 命令行入口：`bin/ccfacts.mjs`
- 可视化编辑器：`editor/`（Vite + React + TypeScript；结构、握手协议与安全边界见 `editor/README.md`）
- 项目主页：`site/page.ts`（页面内容与样式）、`site/build.ts`（输出到 `dist-site/`）、`site/gh-pages.ts`（构建产物 → 本仓 orphan `gh-pages` 分支）、`site/publish.ts`（`gh-pages` 分支 → 门户仓库 `ccfacts/`）、`site/entry.ts`（命令行入口判断）
- 治理与模板：`GOVERNANCE.md`、`THIRD_PARTY_NOTICES.md`（第三方组件与网群品牌声明）、`.github/ISSUE_TEMPLATE/property-proposal.yml`、`.github/PULL_REQUEST_TEMPLATE.md`、`templates/*.template.yaml`、`schemas/*.schema.json`
- 工作流：`.github/workflows/pr-check.yml`、`.github/workflows/homepage-deploy.yml`
- 测试：`tests/ccfacts.test.ts`（校验器、构建、Infobox 声明、模板）、`tests/instance.test.ts`（实例配置契约与编辑器共享模块的浏览器可用性）、`tests/editor.test.ts`（编辑器逻辑与渲染）、`tests/site.test.ts`（项目主页：内容边界、地址、可复现、两套配色的对比度与窄屏布局、`gh-pages` 分支发布与门户发布）、`tests/package.test.ts`（打包清单与安装冒烟）；`tests/contrast.ts` 是 WCAG 对比度计算；`tests/fixtures/` 是示例实例配置
- 必跑校验命令（顺序固定；任何改动后全部通过方可汇报完成）：
  ```bash
  pnpm build:schemas
  pnpm typecheck
  pnpm typecheck:editor
  pnpm test
  pnpm build:editor
  pnpm build:site
  ```

---

## 4. 当前落地基线与接续顺序

> 接手 Agent 须先核验各仓库的 `git status` 与线上地址，不得把本地已校验假设为已上线。

- 项目仓库 `livewithchilichill/ccfacts`：`main` 已推送，标签 `v3.0.0` 已发布（对应首个提交；其后 main 上的 workflow 修复与发布脚本改动不改变 npm 包内容）。实例仓库 `livewithchilichill/opendata` 的 `main` 已推送，依赖 `github:livewithchilichill/ccfacts#v3.0.0`。门户仓库 `livewithchilichill/nic` 的 `tools/stage.mjs` 已把 `ccfacts/` 列为可选目录。
- 项目主页：`homepage-deploy.yml` 的 `gh-pages` 作业无需任何 Secret；`portal` 作业需要本仓库密钥 `HOMEPAGE_APP_ID`、`HOMEPAGE_APP_PRIVATE_KEY`（App 只安装到 `livewithchilichill/nic`），未配置之前 `nic` 里不会有 `ccfacts/`，`https://nic.livewith.cc/ccfacts/` 也未上线。
- 实例：`livewithchilichill/opendata` 需开启 Pages（Source: `GitHub Actions`）并绑定 `data.livewith.cc`；`dashboard-dispatch.yml` 需要实例仓库的 `CCFACTS_APP_ID`、`CCFACTS_APP_PRIVATE_KEY`。
- 许可证：本仓代码、模板与文档以 MIT + NO CLAUDE 许可证（MITNC-1.0，SPDX 自定义标识 `LicenseRef-MITNC-1.0`）发布，原文为仓库根目录 `LICENSE`；`package.json` 的 `license` 按该许可证的说明写作 `SEE LICENSE IN LICENSE`。`LICENSE` 随打包产物发布，不得移除，也不得删改第 2 节（NO CLAUDE EXCLUSION）。更改或另选许可证须由维护者明确决定。`livewithchilichill/opendata` 实例仓库不设许可证。

---

## 5. 技术沟通规范（中文会话）

- 结论先行，直接说明事实、根因、实际命令输出与处理办法；代码标识符、路径与命令保留原文。
- 禁止使用过度防御、自我辩解或空洞免责套话；确实存在未验证项或证据边界时，在正文对应位置标注 `[注1]`、`[注2]` 并统一在文末列出。
- 未亲自读取的文件或未在最终修改后实测通过的命令，严禁宣称通过。
