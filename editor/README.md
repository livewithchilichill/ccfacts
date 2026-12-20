# CCFacts Infobox 编辑器（`editor/`）

> 线上地址：各实例的 `<dataOrigin><editorBasePath>`（默认 `/editor/`）。例如官方实例 Lw/CC OpenData 的编辑器在 <https://data.livewith.cc/editor/>，随静态 API 一起发布。

可视化编辑器把结构化 YAML 事实渲染成 MediaWiki 风格的 Infobox：点任意一行即可编辑，右侧实时显示仓库路径与 YAML，校验规则与仓库门禁完全一致。它面向两类人：

- **社区贡献者**——不用手写 YAML，填完表单一键向实例仓库发起 Pull Request；
- **维护者与授权志愿者**——由实例配置里登记的 Dashboard 嵌入打开，直接经维护桥接 Worker 提交。

## 单一真相源

编辑器不复制任何契约，而是直接 import 包内 `src/` 的源码（依赖里的 `ccfacts/src/`，即项目仓库的 `src/`）：

| 来源 | 编辑器用它做什么 |
| --- | --- |
| `src/schema.ts` | 实时 Zod 校验（`AnyFactSchema`）、字段级引用完整性（`findBrokenSourceRefs`） |
| `src/paths.ts` | 仓库路径推导（`resolveTargetRelativePath`），与 `ccfacts validate` 同一套规则 |
| `src/infobox-spec.ts` | 五类条目的 Infobox 布局：标题、分区、字段顺序、控件类型、中文标签 |
| `src/instance.ts` | 实例配置契约（`InstanceConfigSchema`）与构建时注入的实例取值（`getInstance()`） |

因此 `src/schema.ts` 变更后，编辑器**不需要**同步修改校验代码；新增字段只需补上 `src/infobox-spec.ts` 的声明（见下文）。

## 按实例构建：配置在构建时注入

编辑器是同一个 Vite 应用，**按实例构建**。`editor/vite.config.ts` 从环境变量 `CCFACTS_INSTANCE` 读取实例配置——值是 `ccfacts.config.json` 的路径，或配置本身的 JSON——校验后用 Vite 的 `define` 把配置写成常量 `__CCFACTS_INSTANCE__`；浏览器里的 `getInstance()` 读回它。没有注入就抛错，不设任何缺省实例。

实例配置决定的四处：

| 配置 | 编辑器里的用处 |
| --- | --- |
| `editorBasePath`（默认 `/editor/`） | Vite 的 `base`，即资源前缀与发布路径 |
| `dataOrigin` | 开发 / 预览服务器的 `/v1` 代理目标（编辑器据此读取该实例已发布的数据集） |
| `repository` | 社区 PR 模式的 GitHub 链接（新建文件页、上传页、编辑页）所指的仓库 |
| `dashboardOrigin` | postMessage 握手唯一信任的 Dashboard 来源；未配置则不信任任何 Dashboard |
| `name` | 顶栏显示的名称 |

`ccfacts build editor` 与 `ccfacts dev editor` 负责把实例配置交给 Vite，实例仓库只需调用命令行。

## 本地开发

在**实例目录**里（`ccfacts` 已作为依赖安装，当前目录有 `ccfacts.config.json`）：

```bash
pnpm exec ccfacts dev editor         # Vite 开发服务器（/v1 代理到实例的 dataOrigin）
pnpm exec ccfacts build editor       # 产物写入 dist/<editorBasePath>（默认 dist/editor/）
pnpm exec ccfacts validate           # 校验实例的 data/
```

在**项目仓库**里（本项目没有实例，用测试夹具 `tests/fixtures/instance.config.json` 演示编辑器可构建）：

```bash
pnpm install
pnpm dev:editor        # tsx src/cli.ts dev editor --config tests/fixtures/instance.config.json
pnpm typecheck:editor  # tsc --noEmit -p editor/tsconfig.json
pnpm test              # tests/editor.test.ts 覆盖纯逻辑模块与服务端渲染冒烟
pnpm build:editor      # 产物写入 dist/editor/
```

开发与预览服务器把 `/v1` 代理到 `dataOrigin`，所以"载入已有条目"与交叉引用自动补全用的是该实例线上已发布的数据集；数据集不可达时这两项功能自动停用，其余编辑与下载照常可用。

## 构建与部署顺序

`ccfacts build api` 会先清空输出目录（仅保留实例 `editorBasePath` 对应的那一个子目录，默认 `editor/`），因此实例的完整构建固定为「API → 实例自己的页面 → 编辑器」，例如：

```json
"build": "ccfacts build api && <实例主页构建> && ccfacts build editor"
```

编辑器资源前缀是实例的 `editorBasePath`（默认 `/editor/`）；`build-api.ts` 保留同一路径下的编辑器产物，两处取同一个 `editorOutputDir(instance)`。

## 目录结构

```
editor/
  vite.config.ts          根目录、按实例的 base、/v1 代理、配置注入、输出到 <实例目录>/dist/<editorBasePath>
  tsconfig.json           NodeNext 解析：沿用仓库的 .js 后缀 import 约定
  index.html
  src/
    App.tsx               状态与装配：草稿、校验结果、输出模式、Dashboard 握手
    main.tsx
    lib/
      draft.ts            草稿的读改写（按路径取值/赋值/删除）与字段排序
      validation.ts       校验链路，把每个问题定位回 Infobox 的某一行
      concert-location.ts 演出的地区 / 城市 / 场馆三级选择与目录名推导
      community-pr.ts     社区模式链接：预填新建文件页、上传页、编辑已有文件（仓库地址由调用方传入）
      handshake.ts        Dashboard 的 postMessage 握手协议（信任的 Dashboard 来源由调用方传入）
      dashboard-client.ts 调用维护桥接 Worker 的 POST /v1/facts/upsert
      search.ts           /v1/search.json 的解析、筛选与排序
      api.ts              带超时的 fetch 与公开 API 条目解包
      format.ts           值的展示格式
    components/
      Infobox.tsx         表格骨架：标题、徽章、分区、行
      FieldRow.tsx        单行：标量行内编辑；结构化行展开为下方编辑面板
      ScalarWidget.tsx    单值控件分发
      FuzzyDateInput.tsx  日期：YYYY / YYYY-MM / YYYY-MM-DD 三种精度
      EntityRefInput.tsx  条目引用自动补全
      TagsInput.tsx       标签列表
      TableEditor.tsx     通用可重复行表格（演职员、平台、歌单、来源、修订、坐标）
      MapEditor.tsx       键值表（标签、字段级引用）
      RegionCityEditor.tsx 地区 / 城市选择器
      OutputPanel.tsx     仓库路径、YAML 预览、两种输出模式
      LoadExisting.tsx    载入已发布条目
      ConfigDrawer.tsx    Worker 地址与 JWT 配置
    styles.css
```

## 校验链路

编辑器在每次修改后重跑与仓库相同的门禁，顺序也相同：

1. **内容 Schema**：`AnyFactSchema.safeParse`，空白字段先按"未填写"处理，避免一个必填项报出多条格式错误；
2. **引用完整性**：`field_sources` 引用的来源 id 必须在 `sources[].id` 中声明（`BROKEN_SOURCE_REF`）；
3. **目录规则**：两岸四地统一归入 `china/`——选择器会把 `HK` / `MO` / `TW` 折叠为 `CN` 并把港澳台填为城市，已写入的此类代码会报 `REGION_NOT_UNIFIED`；
4. **仓库路径**：`resolveTargetRelativePath`，演出按地区 / 城市归档，其余按分组目录（对应提交时的 `path_hint`）。

缺少 `sources` 不阻断提交，只显示一条提醒，与仓库 `MISSING_SOURCES` 警告一致。

## 输出模式

### 社区 PR 模式

YAML 通过校验且路径可确定后，提供三种入口（仓库来自实例配置的 `repository`，默认分支 `main`）：

- **一键发起 Pull Request**：打开 `https://github.com/<repository>/new/main?filename=<路径>&value=<内容>`，预填新文件页，由贡献者选择"创建新分支并发起 Pull Request"；
- 链接过长时改为建议**上传**下载到的文件（`/upload/main`）；
- 条目已存在时，GitHub 无法通过 URL 预填已有文件的编辑，改为提供该文件的编辑页链接。

### Dashboard 模式

由实例配置登记的 `dashboardOrigin` 嵌入（握手见下文），或在地址后加 `?mode=dashboard` 手动进入。提交内容为：

```
POST {workerUrl}/v1/facts/upsert
Authorization: Bearer <JWT>
Content-Type: application/json

{ "fact": { … }, "path_hint": { … }, "reason": "…", "mode": "pr" | "direct" }
```

成功响应为 HTTP `202` 与 `{ "request_id": "…", "delivery_mode": "pr" | "direct" }`；其余状态码与 `issues` 会以中文说明显示在结果区。

## Dashboard 嵌入：postMessage 握手

协议版本 `protocol: 1`。编辑器**只接受**来自实例配置 `dashboardOrigin` 的消息（本机 `localhost` / `127.0.0.1` 便于联调；未配置 `dashboardOrigin` 时只信本机来源），回复只发往收到消息的**确切来源**，从不使用 `'*'` 作为回复目标。`isTrustedHandshakeOrigin(origin, dashboardOrigin)` 显式接收来源，不读任何全局常量。

| 方向 | 消息 | 字段 |
| --- | --- | --- |
| 编辑器 → Dashboard（加载完成时） | `ccfacts:editor:ready` | `protocol` |
| Dashboard → 编辑器 | `ccfacts:editor:init` | `protocol`、`workerUrl`、`token`、`mode`（`pr` \| `direct`）、可选 `reason`、可选 `fact` 与 `path_hint`（打开已有条目） |
| 编辑器 → Dashboard（提交后） | `ccfacts:editor:result` | 成功：`ok: true`、`request_id`、`delivery_mode`；失败：`ok: false`、`error`、可选 `status` 与 `issues` |

字段不合法的 `ccfacts:editor:init` 会被整体忽略。

## 安全边界

- **JWT 只存在于内存**：不写入 `localStorage` / `sessionStorage`。只有 Worker 地址会被记住（`localStorage` 键 `ccfacts.editor.workerUrl`），下次打开免于重填。
- **跨源提交依赖 Worker 的 CORS 白名单**：编辑器运行在实例的 `dataOrigin`，该实例接入的维护桥接 Worker 的 `ALLOWED_ORIGINS` 必须包含这个来源，否则浏览器会拦截请求；编辑器会提示检查 CORS 白名单。
- **保持同步的两处**：实例 `ccfacts.config.json` 的 `dashboardOrigin`（构建时注入编辑器）与 Worker 的 `ALLOWED_ORIGINS`。

## 新增或修改字段

1. 修改 `src/schema.ts`，执行 `pnpm build:schemas`；
2. 在 `src/infobox-spec.ts` 对应条目类型的分区里声明该字段：中文标签、控件类型、是否必填、是否 `infoboxProjectable`；
3. 运行 `pnpm test`：测试会检查每类条目的 Infobox 覆盖了 Schema 的全部字段，下拉选项与必填标记也必须与 Schema 一致。

## 测试

`tests/editor.test.ts` 从仓库根目录的测试文件加载编辑器源码，无需浏览器：纯逻辑模块（草稿、校验、路径、握手、搜索、提交、社区链接）直接断言；组件用 `react-dom/server` 的 `renderToString` 做服务端渲染冒烟测试，覆盖全部五类条目与所有结构化编辑器。渲染前把夹具实例配置挂到全局 `__CCFACTS_INSTANCE__` 上，模拟真实构建注入的常量；另有断言证明没有注入时编辑器拒绝渲染，且取值为夹具实例而非任何别的实例。
