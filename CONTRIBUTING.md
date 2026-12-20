# 贡献指南 (CONTRIBUTING)

感谢你参与 **CCFacts**！先分清你要改的是哪一边：

- **改一条事实**：事实数据属于各个**实例仓库**，请到持有该数据的实例仓库提交（官方实例是 [`livewithchilichill/opendata`](https://github.com/livewithchilichill/opendata)）。每个实例仓库有自己的 README 与提交流程，下面的「事实数据的基本规则」对它们同样适用。
- **改项目本身**（Schema、校验器、静态 API 构建、Infobox 编辑器、命令行、项目主页）：就在本仓库提 PR。Schema 变更先走「属性 / Schema 提案」Issue，见下文。

## 事实数据的基本规则

1. **Merge 即确定事实**：凡合入实例 `main` 并发布到公开 API 的条目，对下游调用方而言都代表已成立的事实；公开 API **不暴露**「置信度」字段。
2. **内部审核与来源要求**：
   - 强烈鼓励填写 `sources`（官方视频、音乐平台链接、演出官宣或存档链接），并为每条来源填写一个 `id`（小写 kebab-case）。
   - 用 `field_sources` 把具体字段绑定到具体来源，例如 `release_date: [official-announcement]`，让"哪句话依据哪条来源"可以逐条核对；引用未在 `sources[].id` 中声明的 id 会被校验拒绝（`BROKEN_SOURCE_REF`）。
   - 如果内容属于社区原创考据或缺少一手公开链接，CI 会给出提醒但不阻止提交 PR，请在 PR 描述或内部 `_governance.notes` 中说明依据，由维护者核实后决定是否合入 `main`。
   - 内部字段 `_governance`（`readiness`: `ready` / `needs_review` / `draft`）仅用于 PR 阶段项目管理与门禁（非 `ready` 禁止合入 `main`），构建公开 API 时会自动剥离。
3. **文件命名与路径规范**：
   - 文件名必须等于 YAML 中的 `id` 字段，使用小写英文/拼音 kebab-case（如 `2025-shanghai-live.yaml`）。
   - 演出条目必须放在 `data/events/concerts/<region>/<city>/<id>.yaml` 三级目录中；其中**中国大陆及港澳台地区统一归入 `china/` 目录**（`location.region_code: CN`，港澳台作为城市填写）。
4. **更正已合入的事实**：改动已有字段的值、删除字段或改变演出状态时，在条目的 `revisions` 中追加一条记录（`date`、`field`、`previous_value`、必填的 `reason`），有讨论的话填 `discussion_url`。完整规则见 [GOVERNANCE.md](./GOVERNANCE.md)。
5. **不要提交明文私有数据**：顶级 `_private` 会被校验直接拒绝；确有必要的不公开备注只以密文形式放在 `_private_sealed`。

## 提交事实的两种方式

两条路都由实例仓库提供；以各实例仓库的 README 为准。

- **可视化编辑器（推荐新手）**：打开该实例的 Infobox 编辑器，按 Infobox 表单填写。编辑器实时给出与仓库完全一致的校验结果，通过后可一键打开该实例仓库的 GitHub「新建文件」页并发起 Pull Request。已发布的条目可以先在编辑器里载入再修改。
- **直接编辑 YAML**：参照 `templates/` 中对应类型的模板新建文件（模板由 `ccfacts` 依赖随包提供）。各字段的含义见 `templates/` 内的注释与 [GOVERNANCE.md](./GOVERNANCE.md)。

## 对事实有异议

请到**持有该事实的实例仓库**，使用那里的「事实争议」Issue 模板，并把链接填入条目的 `discussion_url`。争议以可查证来源为准；结论未定前 `main` 保持最后一个被接受的版本。

## 改造项目本身

- **新增 / 修改字段**属于所有下游共用的事实契约，请在本仓库使用「属性 / Schema 提案」Issue 模板发起讨论（流程见 [GOVERNANCE.md](./GOVERNANCE.md) 第 1 节），提案被接受后再提 PR。
- **修改代码、编辑器或文档**前先读 [AGENTS.md](./AGENTS.md)；编辑器结构与握手协议见 [editor/README.md](./editor/README.md)。

## 改造项目前的本地校验

```bash
pnpm install
pnpm build:schemas   # 修改 src/schema.ts 后必跑，并提交 schemas/ 的同步结果
pnpm typecheck
pnpm typecheck:editor
pnpm test
pnpm build:editor
pnpm build:site
```

一个实例仓库的本地校验则是（在实例目录里，`ccfacts` 已作为依赖安装）：

```bash
pnpm install
pnpm validate
pnpm build          # API → 实例页面 → 编辑器，顺序固定
pnpm test
```
