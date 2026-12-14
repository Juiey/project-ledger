# ios-app · AI 开发交接

**整个 App 都要保持苹果原生手感。** 这条偏好适用于每个页面、控件和交互。用户已经在 iPhone 上对比过手写底栏与 SwiftUI `TabView`，明确选择系统版本。以后新增功能也遵循这个标准。

用户在 Windows 上开发，使用自己的 iPhone 和 Expo Go 预览，没有本地 Mac。目标是个人使用，后续希望能安装独立的 IPA，暂时没有上架需求。优先考虑低成本方案。请用中文沟通。

## 做界面时如何取舍

| 场景 | 实现原则 |
| --- | --- |
| 导航、标签栏、返回、转场 | 优先采用 iOS 原生容器，让系统处理选中、滑动返回、手势取消、动画和安全区。保留系统对交互时机的决定权。 |
| 按钮、菜单、开关、选择器、弹窗、底部面板 | 先找 SwiftUI 或 UIKit 的标准控件。通过 Expo UI 调用真实控件，保留按下、长按、焦点、禁用和关闭行为。 |
| 列表、滚动、输入 | 保留系统滚动惯性、回弹、键盘避让、文本选择与编辑菜单。自定义手势只覆盖需要响应的区域，避免抢占系统手势。 |
| 视觉、动效和反馈 | 优先使用系统字体、语义颜色、SF Symbols 和系统材质。遵循动态字体、旁白、减少动态效果和降低透明度等设置。已有系统反馈时，避免再叠一层动画或震动。 |

**原生材质和原生控件要分开判断。** 把 `GlassView` 放在自绘滑块上，只能说明它使用了系统玻璃材质。之前的底栏还手写了高光、放大、拉伸和拖动，用户试过后选择移除。不要为了实现壁纸跟手渐变而重新覆盖 `TabView` 的手势。

接到新功能时，先查当前 SDK 能直接使用的原生控件。Expo Go 暂时无法提供所需能力时，说明限制、可用的原生实现和构建成本。确需自定义的交互，沿用最接近的 iOS 行为，说明哪些部分由应用控制，并在真机上验证。

## 当前项目

当前已按照 [项目账本 · 产品与界面设计](./docs/ledger-design.md) 与 [技术方案](./docs/ledger-technical.md) 切换为“项目账本” iPhone 自用 App。项目使用 Expo SDK 58、React Native 0.88、TypeScript 严格模式、`@expo/ui` 58 与 `expo-sqlite` 本地数据库。整套界面直接采用 SwiftUI 原生容器与控件，并自动跟随 iOS 浅色与深色模式（不强制深色、不设应用内主题开关）。具体版本以 [package.json](./package.json) 和 [package-lock.json](./package-lock.json) 为准。

| 文件 | 接手时需要知道的内容 |
| --- | --- |
| [index.ts](./index.ts) / [App.tsx](./App.tsx) | Expo 注册入口、手势根视图、安全区、自动适配浅深色的 `StatusBar` 与系统分组背景，渲染 `LedgerApp`。 |
| [src/ledger/](./src/ledger/) | 金额字符串解析与格式化（按人民币分整数存储）、公历日期校验、实体类型、预算排序和收支影响规则。 |
| [src/db/](./src/db/) | 单连接 SQLite 适配层、严格表结构与 `entry_effects` 视图迁移、参数化查询、游标分页和串行事务 `LedgerStore`。 |
| [src/backup/](./src/backup/) | 版本化 JSON 备份校验、通过系统分享面板导出、文件选择器导入和替换前本地快照保护。 |
| [src/features/](./src/features/) | 首次开户引导、总览、项目列表、项目详情（购买与费用 / 全部流水）、流水搜索筛选、流水详情与设置页面。 |
| [src/ui/](./src/ui/) | `Host`（跟随系统深浅色）→ `TabView`（总览 / 项目 / 流水）→ 独立 `NavigationStack`，以及统一的 `BottomSheet` 记账、项目、期初与恢复预览面板。 |
| [tests/](./tests/) | 基于 Node 22 内置 `node:sqlite` 的自动化测试（金额、迁移、记账规则、退款改归属与备份恢复）。 |
| 旧示例快照 | [StudioApp.legacy.tsx](./StudioApp.legacy.tsx)、[Wallpapers.tsx](./Wallpapers.tsx)、[Glass.tsx](./Glass.tsx)、[StudioConfig.ts](./StudioConfig.ts)、[StudioSheet.tsx](./StudioSheet.tsx) 暂保留在工作区，主入口不再挂载玻璃球、传感器或时钟定时器。 |

液态玻璃由 iOS 26 及以上系统自动应用于标签栏、导航工具栏、菜单和底部面板等浮层控件，不在内容卡片或列表行上叠加自定义玻璃。深浅色、增加对比度、降低透明度、减少动态效果、动态字体与旁白均交由系统语义颜色和原生控件处理。

## Windows 开发与预览

接手时先看工作目录和 `git status --short`，保留本地已有修改。当前电脑的项目路径为 `D:\ios-app`。已验证的环境为 Node.js 22.18.0 和 npm 10.9.3。

1. 双击 [预览.cmd](./预览.cmd)。脚本会在缺少本地 Expo CLI 时安装依赖，检查登录并启动局域网预览。若服务已经运行，直接复用当前窗口。
2. 电脑和 iPhone 连接同一局域网，Expo CLI 与 Expo Go 登录同一账号。用 iPhone 系统相机扫描当前窗口中的二维码。网络变化后重新启动预览，以新二维码为准。
3. 保存代码后查看手机自动刷新的结果。若还显示旧界面，在 Expo Go 中重新加载。更多步骤见 [README.md](./README.md)。

在 PowerShell 中也可以直接运行以下命令。已有可用依赖时跳过 `npm.cmd ci`。

```powershell
Set-Location D:\ios-app
npm.cmd ci
npm.cmd start
```

添加 Expo 原生依赖时先核对 Expo Go 支持情况，再用 `npx.cmd expo install 包名` 安装兼容版本，并同步锁文件。

## 修改后验证

在项目根目录运行。

```powershell
npm.cmd run typecheck
npm.cmd test
npx.cmd expo install --check
npx.cmd expo export --platform ios --output-dir .expo/ledger-check
```

这些命令检查类型、SQLite 与账务规则测试、依赖兼容性以及 iOS 代码和资源能否导出。它们无法验证真机触摸手感，也不会生成 IPA。交付时分别说明已运行的检查和实际在 iPhone 上看过的效果。

修改界面后，按影响范围在 iPhone 上回归检查。

- [ ] 首次启动出现“开始时手里有多少钱？”，保存期初后可新建第一个项目或跳过，进入“总览 / 项目 / 流水”系统标签栏。
- [ ] 在系统设置切换浅色与深色模式，确认导航栏、分组列表、底部面板、余额、收入/退款绿色、超支/缺口警示色在两种外观下均清晰可读。
- [ ] 按住系统标签栏左右滑动切换，确认系统滑块、松手选中与取消行为；在各页面测试原生左滑返回和面板下拉关闭（未保存更改时拦截并提示）。
- [ ] 复核完整记账链路：新建项目 → 记支出（确认预览记后余额与预算剩余）→ 部分与全额退款 → 改归属 → 调预算 → 归档/恢复 → 退出重开数据一致。
- [ ] 在“设置”测试导出 JSON 备份与从文件恢复预览，在大字号和旁白模式下检查长标题换行、金额可读性与点击区域。

## 跨设备交接与后续构建

交接时提供当前工作区的源码、配置、锁文件、`assets/`、`预览.cmd` 和两份项目文档。最初交接时 Git 仅有模板提交，多个功能文件尚未跟踪。只复制 Git 历史会漏掉这些文件。无需传送 `node_modules/`、`.expo/`、账号凭据或签名材料。

目前没有配置独立 IPA 构建、签名或发布流程。需要自写 Swift 模块时，评估开发构建和云端 macOS 编译。需要独立安装时，再核对应用标识、构建方式、签名与设备安装条件。

相关文档可查阅 [Expo UI 的 SwiftUI TabView](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/tabview/)、[RNHostView](https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/rnhostview/)、[GlassEffect](https://docs.expo.dev/versions/latest/sdk/glass-effect/) 和 [Expo Go 真机登录](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/)。
