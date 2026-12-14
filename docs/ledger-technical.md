# 项目账本 · 技术方案

2026-12-14　｜　面向 Windows 开发、iPhone 自用　｜　[产品与界面设计](./ledger-design.md)

## 技术决策

沿用 Expo SDK 58、React Native 0.88、TypeScript 严格模式和 `@expo/ui` 58。用系统 `TabView` 组织总览、项目和流水，使用设备本地 SQLite 保存一个人民币账本。首版离线可用，无需自建服务器、登录业务账号或接入银行。Expo 账号仅用于当前开发预览流程。

**核心约束**　同一笔购买只入账一次。资金余额和项目成本从同一组流水计算。项目预算是一项计划数字，不生成扣款流水。项目归档、预算调整和界面筛选均不改变历史资金。

本文件是实施提案。当前项目仍是壁纸与玻璃工坊示例，尚未接入账本数据库。以下表结构可用于原型验证。

## 如何从现有项目迁移

| 当前文件 | 处理方式 |
| --- | --- |
| [index.ts](../index.ts)、[App.tsx](../App.tsx) | 保留 Expo 入口。在根部初始化存储、处理启动异常，再显示首次设置或账本。移除记账页面对时钟定时器和呼吸模式的依赖。 |
| [Wallpapers.tsx](../Wallpapers.tsx) | 参考已有 `Host → TabView → TabView.Tab` 的系统切换方式。三个新标签内各自使用 `NavigationStack`。取消对深色的强制指定。 |
| [StudioSheet.tsx](../StudioSheet.tsx) | 参考现有 SwiftUI `BottomSheet`、`Form`、`Toolbar` 和取消操作的组合，用于新建项目、记账和编辑。 |
| [Glass.tsx](../Glass.tsx)、[StudioConfig.ts](../StudioConfig.ts)、[assets/](../assets/) | 先保存完整示例快照，包含未被 Git 跟踪的源码、配置和图片。主界面切换后不挂载玻璃球、传感器或演示计时器。确认新流程可用后再决定是否清理旧示例。 |
| [AGENTS.md](../AGENTS.md)、[README.md](../README.md) | 实际切换时同步更新项目说明、启动预期和真机检查清单。继续遵循全 App 原生手感的要求。 |

**建议新增模块**　下列路径为目标结构。按场景组织，避免一个文件同时管理表单、SQL 和统计。

```text
src/
  ledger/       money.ts · rules.ts · types.ts          金额解析、记账规则、实体
  db/           migrate.ts · ledger-store.ts · queries.ts
  features/     overview/ · projects/ · entries/ · settings/
  ui/           ledger-tabs.ios.tsx · entry-sheet.ios.tsx
  backup/       backup.ts · validate.ts
tests/          money · ledger · migration · restore
```

页面只持有草稿、筛选和加载状态。所有修改通过同一个 `ledger-store` 写入。事务提交后更新共享的账本修订号，由受影响的页面刷新查询，避免多处手工增减余额。异步搜索丢弃过时响应。首版无需增加全局状态库或路由框架。

## 原生界面与依赖

- 已核对本项目 `@expo/ui` 58.1.2 的导出。用 [TabView](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/tabview/) 管理标签选择，用 [NavigationStack](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/navigationstack/) 与 `NavigationLink` 管理详情和返回。避免覆盖原生拖动、返回与取消手势。
- 记账采用 [BottomSheet](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/bottomsheet/) 内的 `Form`、`Section`、[TextField](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/textfield/)、`DatePicker`、`Picker` 和 `Toolbar`。金额保留输入字符串，使用系统小数键盘，工具栏提供完成与保存。先校验再提交，禁止重复点击保存。
- 近期记录、详情和设置用分组列表。长流水按日期与 ID 游标分页，每批 50 条。优先验证系统列表实机表现。若大量数据导致持续卡顿，用 `RNHostView` 嵌入虚拟化 `SectionList`，保留原生滚动、返回和搜索。避免外层再套滚动容器。
- 当前项目未安装账本依赖。进入实施阶段后，按下列顺序用 Expo CLI 选取 SDK 兼容版本。第二组用于本地文件导入与导出。保持 `package-lock.json` 同步。

```powershell
npx.cmd expo install expo-sqlite expo-crypto
npx.cmd expo install expo-file-system expo-sharing expo-document-picker
```

## 数据模型

建议初版只建三张业务表。金额按人民币**分**存整数。期初允许为零，项目预算和单笔金额必须大于零。交易方向由类型确定。日期采用用户选中的本地公历日 `YYYY-MM-DD`，创建和修改时间存 UTC 毫秒，跨时区时不改写账务日。

下方 SQL 展示首版基线。实际迁移在连接开启外键后执行，并用 `PRAGMA user_version` 记录版本。只有首次设置成功才插入 `ledger` 行。缺少该行代表尚未开户，不能渲染为零余额。

```sql
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  opening_cents INTEGER NOT NULL CHECK (opening_cents BETWEEN 0 AND 99999999999),
  opened_on TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (currency = 'CNY')
) STRICT;

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  budget_cents INTEGER NOT NULL CHECK (budget_cents BETWEEN 1 AND 99999999999),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('expense','income','refund')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 1 AND 99999999999),
  project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
  refund_of TEXT REFERENCES entries(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  merchant TEXT,
  note TEXT,
  occurred_on TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (kind = 'expense' OR (project_id IS NULL AND quantity = 1)),
  CHECK ((kind = 'refund') = (refund_of IS NOT NULL)),
  CHECK (refund_of IS NULL OR refund_of <> id)
) STRICT;

CREATE INDEX entries_timeline ON entries(occurred_on DESC, created_at DESC, id DESC);
CREATE INDEX entries_by_project ON entries(project_id, occurred_on DESC);
CREATE INDEX entries_by_origin ON entries(refund_of);

CREATE VIEW entry_effects AS
SELECT e.id, e.kind, e.occurred_on,
       CASE WHEN e.kind = 'refund' THEN original.project_id
            ELSE e.project_id END AS effective_project_id,
       CASE WHEN e.kind = 'expense' THEN -e.amount_cents
            ELSE e.amount_cents END AS cash_delta,
       CASE e.kind WHEN 'expense' THEN e.amount_cents
                   WHEN 'refund' THEN -e.amount_cents
                   ELSE 0 END AS cost_delta
FROM entries AS e
LEFT JOIN entries AS original ON original.id = e.refund_of;
```

**查询原则**　退款只保存原单 ID，自动继承原单的项目。原单移到另一项目后，关联退款自动跟随。收入归全局。非项目支出计入总账，不进入任何项目。物品清单从支出和其关联退款聚合得到，无需额外库存表。

```sql
SELECT opening_cents + COALESCE((SELECT SUM(cash_delta) FROM entry_effects), 0)
       AS balance_cents
FROM ledger WHERE id = 1;

SELECT p.id, p.name, p.budget_cents,
       COALESCE(SUM(e.cost_delta), 0) AS cost_cents,
       p.budget_cents - COALESCE(SUM(e.cost_delta), 0) AS remaining_cents
FROM projects AS p
LEFT JOIN entry_effects AS e ON e.effective_project_id = p.id
GROUP BY p.id, p.name, p.budget_cents;
```

两条查询的范围独立。先算余额，再查项目，避免把原单与多张退款单直接连接后重复累加实付。项目集合可按归档状态过滤，余额查询不加这个过滤条件。校验恒等式为 `资金余额 = 期初 + 收入 − 所有项目净成本 − 非项目净支出`，这里包含已归档项目。

## 写入规则与一致性

1. **金额**　用字符串拆分元和角分，补足两位再转成整数，禁止用浮点乘 100 后截断。支持输入 `19`、`19.9`、`19.90`，拒绝超过两位小数、负数、指数、空白值和越界值。单笔上限暂定 ¥999,999,999.99，汇总须保持 JavaScript 安全整数。展示均价才舍入，永远以实付总额入账。
2. **归属与日期**　消费必须明确选择进行中项目或“非项目”。单次支付只写一笔对应金额。校验日期有效且在开户日与今天之间。期初更正需要说明全账影响。已有流水时不得把开户日移至首笔流水之后。
3. **退款**　事务内重读原单，限定为支出。退款日期不早于原单。累计退款不得超过原实付，编辑退款时排除自身。修改原单也要反向检查累计退款和最早退款日期。归档项目允许对既有原单退款。上述跨行校验由统一写入层执行，导入也必须复用。
4. **修改与删除**　类型固定，改类型按纠错流程删除后重记。编辑先撤去旧影响再算新影响。有关联退款时禁止删除原单。项目优先归档，避免级联删除。删除收入、删除退款和改归属也要预览负余额或超支。
5. **防重复**　新草稿生成稳定 UUID，保存时沿用同一主键。冲突时核对内容，一致视为已保存，内容不同则报错。超支仅提示风险，确认后允许真实流水。确认期间数据有变化，重新校验和预览。
6. **事务**　在同一 SQLite 连接上打开外键和 WAL，所有读写经仓库排队，事务内只使用该连接。使用 `withTransactionAsync` 完成校验、写入和一致性检查，失败回滚，不在事务中等待用户确认。避免并发查询混入同一事务。Expo 的 `withExclusiveTransactionAsync` 另开连接，不会继承原连接外键设置，详见 [Expo SQLite 事务文档](https://docs.expo.dev/versions/latest/sdk/sqlite/#withexclusivetransactionasynctask)。
7. **查询与错误**　输入使用绑定参数，搜索转义通配符。保存中保留草稿，提交后才关面板。若写入成功但页面刷新失败，只重试读取，避免重复扣款。数据库打开或迁移失败保留原数据，不自动清空。

## 备份、隐私和换机

- [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/) 在应用重启后保留数据库。把 Expo Go 预览与未来独立 IPA 视作不同数据环境，提前做导出与恢复验证。卸载或清除应用数据可能丢失本地账目。
- 首版使用版本化 JSON，完整包含账本、项目、流水、稳定 ID、原单关系、币种、导出时间和格式版本。通过 [FileSystem](https://docs.expo.dev/versions/latest/sdk/filesystem/) 写临时文件并用 [Sharing](https://docs.expo.dev/versions/latest/sdk/sharing/) 交给系统分享面板。提示用户保存到自己的“文件”位置，分享面板关闭不等于已成功备份。
- 用 [DocumentPicker](https://docs.expo.dev/versions/latest/sdk/document-picker/) 读取，设置 `copyToCacheDirectory: true`。先验证格式版本、大小、日期、整数金额、重复 ID、项目归属、外键及退款上限。拒绝不兼容版本和损坏数据。暂存验证后展示笔数及余额。
- 首版恢复仅做整账替换。明确确认并留存旧账快照，再在事务内按依赖顺序恢复，先项目和原支出，后退款。执行 `foreign_key_check` 和余额核对，通过才提交。取消或失败时旧账可用。临时文件使用后清理。
- 默认不上传交易、不记录金额和备注到日志。普通 JSON 备份可直接阅读，需妥善保管。首版不承诺数据库额外加密或云端自动恢复。

## 验收与分步交付

**本次方案验证**　已从本文提取 SQL，在 Windows 的内存 SQLite 3.45.3 中核对空账、样例购买、部分与全额退款、修改预算、原单换项目、项目归档、非项目支出和删除。数据库也拒绝了零金额、未知项目和直接删除已退款原单。下表是实施后的验收要求，退款额度、重复提交、备份恢复等业务层逻辑仍需开发与测试。

| 检查场景 | 预期 |
| --- | --- |
| 空账本期初 0、项目仅设预算 | 余额 0，净成本 0，剩余为全部预算 |
| [设计样例](./ledger-design.md) 再买 ¥380 支架 | 余额 ¥16,300，工作室净成本 ¥5,100，剩余 ¥900 |
| 对支架先退 ¥80，再退 ¥300 | 余额回到 ¥16,680，原单保留且已全退。再退 ¥0.01 被拒绝 |
| 支架只退 ¥80 后改到播客项目 | 余额 ¥16,380 不变，工作室成本 ¥4,720，播客成本 ¥1,900 |
| 只更改项目预算或归档 | 余额与净成本不变，归档历史可查 |
| 重复提交、无效日期、未知项目、退款早于原单 | 无重复入账，非法数据被拒，草稿可更正 |
| 跨月购买和退款 | 两笔按实际日期出现在各月，累计净成本仅扣一次退款 |
| 恢复缺少原单的备份、导入中断 | 恢复失败，旧账内容与余额不变 |
| 关闭重开、导出再恢复 | 条数、各项目成本、关联关系及资金余额一致 |

**迭代一**　保留示例快照，完成数据库迁移、期初、项目、购买与总览。先用临时 SQLite 数据库和金额解析测试验证收支规则，再接界面。

**迭代二**　完成收入、部分退款、编辑删除、搜索、归档。验证原生系统返回、取消、键盘、深色、大字号和旁白。

**迭代三**　完成版本化备份与恢复，执行故障回滚及空设备恢复演练。通过后再录入长期真实账目。未来需要独立安装时另行处理构建、签名与数据迁移。

每次迭代核对 `npm.cmd run typecheck`、`npx.cmd expo install --check`、`npx.cmd expo export --platform ios --output-dir .expo/ledger-check`，另行运行账务测试并在真实 iPhone 验收。资源导出通过并不能证明系统手感、数据库行为或独立安装可用。
