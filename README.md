# 项目账本（ios-app）

继续开发前，请先读 [AGENTS.md](./AGENTS.md)、[产品与界面设计](./docs/ledger-design.md) 和 [技术方案](./docs/ledger-technical.md)，了解全 App 苹果原生手感要求、双余额记账模型、暗黑模式适配和验证步骤。

供个人 iPhone 使用的本地人民币项目账本，基于 Expo SDK 58、React Native 0.88、TypeScript 严格模式、`@expo/ui` 58 SwiftUI 原生组件与 `expo-sqlite` 本地数据库。离线可用，无需后端或业务账号，深浅色自动跟随系统设置。

## 核心功能

- **资金余额与项目预算分离**：总览首屏展示跨项目共享资金余额、累计收入、净支出，点开“查看资金构成”可核对逐项计算；每个项目独立计算预算、净成本与预算剩余。
- **苹果原生组件与暗黑模式**：使用 SwiftUI `TabView`、`NavigationStack`、`List`（分组样式）、`Form`、`BottomSheet`、`DatePicker`、`Picker`、`ProgressView`、`DisclosureGroup`、`SwipeActions`、`ContextMenu`、`searchable`、`Alert` 与 `ConfirmationDialog`，全面采用系统语义颜色与动态字体。
- **完整记账与改错**：支持期初设置、新建/调预算/归档项目、支出与收入录入、关联原支出的部分/全额退款、改归属时自动同步关联退款、超预算或负余额合并确认、防重复提交与删除前影响预览。
- **本地备份与恢复**：支持导出版本化 JSON 备份到系统分享面板，以及从文件选择器校验并预览后恢复整本账目（替换前自动保存旧账本地快照，失败自动回滚）。

## 项目结构

- [index.ts](./index.ts) / [App.tsx](./App.tsx)：应用注册入口与系统浅深色根容器。
- [src/ledger/](./src/ledger/)：字符串精确分位解析、格式化、公历日期与账务规则。
- [src/db/](./src/db/)：SQLite 严格表迁移、`entry_effects` 视图、参数化查询、游标分页与事务仓库 `LedgerStore`。
- [src/backup/](./src/backup/)：JSON 备份校验、分享导出与快照恢复。
- [src/features/](./src/features/)：首次设置引导、总览、项目列表与详情、流水搜索筛选与详情、设置页面。
- [src/ui/](./src/ui/)：SwiftUI 标签容器、记账表单与各类原生底部面板。
- [tests/](./tests/)：自动化单元测试与内存 SQLite 集成测试。

## 在 iPhone 上预览

1. 在 iPhone 上安装 [Expo Go](https://apps.apple.com/app/expo-go/id982107779)，登录 Expo 账号。
2. 让 iPhone 和电脑连接同一局域网。
3. 在 Windows 文件资源管理器中双击 `预览.cmd`（或在 PowerShell 运行 `npm.cmd start`）。
4. 用 iPhone 系统相机扫描终端二维码，在 Expo Go 中打开。

## 开发与验证命令

```powershell
Set-Location D:\ios-app
npm.cmd run typecheck
npm.cmd test
npx.cmd expo install --check
npx.cmd expo export --platform ios --output-dir .expo/ledger-check
```
