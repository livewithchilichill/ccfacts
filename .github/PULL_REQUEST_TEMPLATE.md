## 变更说明

请简要描述这次改动的是哪一部分（内容契约、校验器、静态 API 构建、编辑器、命令行、项目主页或文档）以及为什么：

- 相关 Issue / 提案：

## 契约与实例边界

- [ ] 未向项目仓库加入任何实例取值（数据域名、数据仓库、Dashboard 来源、实例品牌）；编辑器侧只经 `getInstance()` 读取构建时注入的实例配置
- [ ] 未在任何仓库复制内容 Schema：`src/schema.ts` 仍是唯一内容级契约
- [ ] 若修改了 `src/schema.ts`：已执行 `pnpm build:schemas` 并提交 `schemas/` 的同步结果，同时更新了 `src/infobox-spec.ts`、`templates/` 与受影响的测试（契约变更须先有被接受的「属性 / Schema 提案」Issue）
- [ ] 若修改了 `package.json` 的 `files` / `exports` / `bin` / `dependencies`：已更新锁文件，并已验证 `pnpm pack` 后的包能安装到临时实例并跑通 `ccfacts validate`、`ccfacts build api`、`ccfacts build editor`
- [ ] 未提交明文私有数据；`_governance` 与 `_private_sealed` 仍会在构建时被剥离
- [ ] 项目主页 `site/` 仍以项目为主语，实例取值只来自 `src/constants.ts` 的 `OFFICIAL_INSTANCES`，产物逐字节可复现

## 本地校验

- [ ] `pnpm build:schemas`
- [ ] `pnpm typecheck` 与 `pnpm typecheck:editor`
- [ ] `pnpm test`
- [ ] `pnpm build:editor` 与 `pnpm build:site`
