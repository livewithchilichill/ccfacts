# CCFacts 治理规范（GOVERNANCE）

> CCFacts 借鉴 Wikidata 的三段式机制管理一套"任何人可读、社区可改、结论确定"的事实库：
> **属性提案**（改 Schema）→ **条目讨论**（改事实）→ **修订留痕**（记录为什么改）。
> 贯穿全程的两条不变量：**Merge 即确定事实**，**公开 API 对外零置信度**。
> 协作规范见 [AGENTS.md](./AGENTS.md)，提交方式见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
>
> CCFacts 项目本身没有数据；事实存在于各个**实例仓库**（例如官方实例 [`livewithchilichill/opendata`](https://github.com/livewithchilichill/opendata)）。下文中：改动 Schema 的提案在本仓库提出；针对具体事实的讨论与争议在**持有该事实的实例仓库**进行。

---

## 0. 共同前提

| 不变量 | 含义 |
| --- | --- |
| Merge = 已确定事实 | 合入实例仓库 `main` 并发布到其数据域名的条目，对所有下游即代表成立的事实。 |
| 对外零置信度 | `/v1/**` 永不输出置信度或审校状态：`_governance`、`_private_sealed` 在构建时剥离，构建脚本对任何残留直接报错。 |
| 结构化、可投影 | 事实只以结构化 YAML 维护，**不存 Wikitext**；每个字段能否进入 Infobox 由 [`src/infobox-spec.ts`](./src/infobox-spec.ts) 的 `infoboxProjectable` 声明。 |
| 系统兜底 | 路径、格式、引用完整性、门禁由校验器与 CI 裁决；讨论只针对"事实是什么"，不针对"格式对不对"。 |

---

## 1. 属性 / Schema 提案（Property Proposal）

对 [`src/schema.ts`](./src/schema.ts) 的任何变更——新增字段、增删枚举值、收紧校验、废弃字段——都是**破坏面很大的契约变更**，统一走提案流程，不直接提 PR。

### 1.1 流程

1. **发起**：在本仓库使用「属性 / Schema 提案」Issue 模板（[`.github/ISSUE_TEMPLATE/property-proposal.yml`](./.github/ISSUE_TEMPLATE/property-proposal.yml)）。
2. **讨论**：任何人可参与。讨论聚焦三点——动机是否成立、示例是否来自真实数据、对现有下游是否兼容。
3. **裁定**：满足下列任一条件即视为**接受**，由维护者在 Issue 中标记并落实：
   - 至少 1 名维护者明确支持，且 7 日内无维护者反对；
   - 或争议较大时，由维护者团队给出书面结论（说明取舍），不以点赞数或投票数为准。
   长期无共识的提案标记为 `stale`，30 日无新论据则关闭；可随时带新材料重开。
4. **实施**：提案被接受后才提 PR。实施 PR **必须同时**：
   - 修改 `src/schema.ts` 后执行 `pnpm build:schemas`，同步 `schemas/*.schema.json`；
   - 更新 `src/infobox-spec.ts`（新字段必须有中文标签、widget 与 `infoboxProjectable` 标记）；
   - 更新 `templates/*.template.yaml` 与受影响的测试；
   - 在 Issue 中回链 PR 编号。
5. **版本**：项目以标签发布版本（`vX.Y.Z`）；实例通过 `github:livewithchilichill/ccfacts#vX.Y.Z` 固定自己消费的版本。破坏性变更对应主版本号。

### 1.2 兼容性规则

| 变更 | 性质 | 要求 |
| --- | --- | --- |
| 新增**可选**字段、新增枚举值 | 向后兼容 | 走标准流程即可合入 |
| 新增**必填**字段、收紧校验 | 破坏性 | 必须附存量数据的迁移方案（脚本或人工清单），迁移完成前不得合入 |
| 重命名、删除字段、删除枚举值 | 破坏性 | 必须有**废弃期**：先标记 deprecated 并在 Issue 公告 ≥ 30 日，确认无下游依赖后再删除 |

### 1.3 不可提案的内容

- 任何形式的公开置信度 / 审校状态字段（违反"对外零置信度"）。
- 下游项目的业务耦合：地图专用的城市锚点、来源黑名单、`series` 限制等由消费端在拉取后自行投影，不进入本仓 Schema。
- 明文私有数据的存放字段（见第 4 节）。

---

## 2. 条目讨论与争议解决（Item Talk & Dispute Resolution）

### 2.1 载体

- **讨论发生在持有该事实的实例仓库的 GitHub**：使用该实例仓库的「事实争议」Issue 模板（`.github/ISSUE_TEMPLATE/fact-dispute.yml`，随实例仓库一同维护），或在 PR / Discussions 中进行。
- **结论写回数据**：条目的 `discussion_url` 指向对应的 Issue / Discussion（"Item Talk"）；每次由讨论促成的修正写入 `revisions`（见第 3 节）。

### 2.2 争议期间的规则

1. **`main` 保持"最后一个被接受的版本"**。有争议的修改停留在 PR 中，不因争论而先行合入或先行回滚。
2. 争议中的草稿在 PR 里可标注 `_governance.readiness: needs_review`；该状态会阻止合入 `main`，且永远不会出现在公开 API 中。
3. **以可查证来源为准，不以立场或人数为准**。`sources` 优先级：官方一手来源 > 可靠二手来源 > 社区原创考据（须写明考据方法）。字段级分歧用 `field_sources` 把具体字段绑定到具体来源，让"哪句话依据哪条来源"可逐条核对。
4. **维护者是裁决人（steward），不是当事人**：维护者负责判定"证据是否充分"，不负责判定"哪个说法更好听"。裁决须写明依据并回链讨论。
5. **僵局**：双方都拿不出更强证据时，维持现状（不改），并在条目 `summary` 或 Issue 中中立记录两种说法及其来源；能以"澄清词条"形式表达的，收录为 `glossary`（`category: clarification`）。

### 2.3 Merge 之后

合入即视为结论确定：公开 API 只输出事实本身，不输出"曾经有争议"的标记。争议的历史通过 `revisions` 与 `discussion_url` 保持透明——**透明的是过程，确定的是结论**。

---

## 3. 修正与废弃记录（Correction & Deprecation）

### 3.1 `revisions`：什么时候必须写

对**已合入 `main` 的事实**做出下列变更时，在条目中追加一条修订记录：

| 变更 | 是否记 `revisions` |
| --- | --- |
| 改动既有字段的值（如更正发行日期） | 必须 |
| 删除既有字段或值 | 必须 |
| `status` 变化（如演出由 `announced` 变为 `cancelled`） | 必须 |
| 修正错别字、调整排版、补充 `sources` | 不需要（git 历史已足够） |

```yaml
revisions:
  - date: "2024-06-01"            # 修订发生日期
    field: release_date           # 被修正的字段；整条目级修订可省略
    previous_value: "2024-04-30"  # 原值
    reason: "官方页面更正发行日期"   # 必填，写清依据
    discussion_url: "https://github.com/<owner>/<instance>/issues/12"  # 承载该条目的实例仓库
```

`revisions` 会**保留在公开 API 中**，让下游与读者看到事实的演变；但 `infoboxProjectable: false`，不会被投影成 Infobox 行。

### 3.2 废弃与撤回

- **演出 / 活动取消**：把 `status` 改为 `cancelled`，并填写 `withdrawn_reason`（演出）；条目保留，不删除。
- **条目整体废弃**：优先改为澄清词条或在 `summary` 中说明，而不是直接删除——删除会让下游的既有引用变成断链。确需删除时，走 PR 并在描述中写明原因与讨论链接。
- **Schema 层废弃**：见 1.2 的废弃期规则。

---

## 4. 非公开密封块（`_private_sealed`）

### 4.1 红线

**公开仓库中禁止出现明文私有数据。** 顶级 `_private` 键会被校验器直接拒绝（`PLAINTEXT_PRIVATE_FORBIDDEN`），CI 失败，无法合入。

```yaml
# ❌ 禁止：明文私有数据
_private:
  contact: "……"

# ✅ 允许：只保存密文
_private_sealed:
  format: age          # jwe | age
  kid: "age1maintainers"   # 密钥标识，便于轮换
  ciphertext: "AGE-SECRET-BOX-1.…"
```

### 4.2 规则

1. **只存密文**：`ciphertext` 必须是单行，且仅含 `[A-Za-z0-9+/=._-]`。加密工具若输出多行，须先规整为单行再入库。
2. **构建时整块剥离**：`_private_sealed` 不会出现在任何 `dist/v1/**` 输出中；但**密文本身留在公开 git 历史里**，因此加密强度是唯一防线。
3. **密钥永不入库**：私钥 / 口令不得出现在仓库文件、PR、Issue、评论、CI 日志或任何对话中。`kid` 只是标识，不承载密钥信息。
4. **解密能力仅限维护者的受信环境**。维护桥接 Worker（`ccfacts-maintainer-worker`）仅为未来的"打开密封备注"流程预留了 `PrivateSealedDecryptor` 接口，**尚未实现，也不持有任何密钥**。
5. **轮换**：`kid` 用于支持多代密钥并存。密钥泄露或到期时，用新 `kid` 重新加密条目并退役旧密钥。
6. **明文一旦误提交即视为泄露**：git 历史不可变。处置方式为——立刻轮换相关密钥与受影响凭据、重写历史、通知所有下游重新克隆，并在事后复盘加固门禁。**不要**试图用一次删除提交来掩盖。
7. **能公开就公开**：`_private_sealed` 只用于确有必要的非公开备注（例如不应公开的个人信息）。可公开的审校说明请写进 `_governance.notes` 或直接写进 PR；社区不鼓励使用密封块。

---

## 5. 快速索引

| 我想… | 去哪里 |
| --- | --- |
| 提议新增 / 修改字段 | 本仓库的「属性 / Schema 提案」Issue 模板 |
| 对某个事实值有异议 | 持有该事实的实例仓库：用「事实争议」Issue 模板，并把链接填入条目的 `discussion_url` |
| 修正已合入的事实 | 向实例仓库提 PR，并追加 `revisions` |
| 不手写 YAML 直接编辑 | 打开该实例的 Infobox 编辑器（地址见实例仓库的 README；官方实例：<https://data.livewith.cc/editor/>） |
| 了解系统架构与协作边界 | [AGENTS.md](./AGENTS.md) |
| 起一个新实例 | [README.md](./README.md) 的「建立一个实例」 |
