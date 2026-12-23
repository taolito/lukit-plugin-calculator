# Lukit 计算器插件（Calculator）

面向 [Lukit](https://github.com/taolito/lukit) 的 Fluent 2 风格计算器插件，基于最新 `@taolito/lukit-plugin-sdk`（`^0.1.5`）构建。

## 功能特性

- **多行算式实时计算**：支持 `+ - * / ^ % ()`、中文全角符号自动归一化以及 `sqrt / sin / cos / tan / log / log10 / ln / abs / pow / round / floor / ceil / min / max` 等数学函数与 `pi / e` 常量。
- **顶部实时预览与置顶保存**：在 Lukit 搜索框输入算式即时显示计算结果，点击结果直接复制，按 `Enter` 或点击「置顶保存」插入多行列表最上方。
- **极简多选汇总**：单击算式即刻单选，按住 `Ctrl/Cmd` 单击切换多选、`Shift` 单击范围连选，左侧以 Fluent 2 蓝色竖条标识选中态，右下角实时计算并一键复制选中项 **Sum**；点击算式区外任意空白区域立即取消选中。
- **求和与求平均值子页面**：自动匹配换行符（`\r\n` / `\n`）、制表符（`\t`）、空格、逗号、分号与顿号分隔的数字串（兼容 Excel 导出的千分位数字列），一键计算总和、平均值、最小值与最大值并支持子页面互切。
- **精细化设置与懒加载**：支持小数位数（自动 / 2位 / 4位 / 完整）、千分位显示开关、**复制时是否保留千分位**独立开关、最大历史算式数（20 / 50 / 100 / 200 条）与历史过期清理（1 / 3 / 7 / 30 天），长列表按每页 12 条静默懒加载。

## 界面预览

| 计算器主界面（深色云母 · 实时预览与多选 Sum） | 求和 / 求平均值子页面（浅色冰霜 · 分隔数字统计） | 计算器设置页 |
| :---: | :---: | :---: |
| ![计算器主界面](./assets/preview-main.png) | ![求和与求平均值](./assets/preview-batch.png) | ![计算器设置](./assets/preview-settings.png) |

## 本地开发与打包

```bash
# 安装依赖（如需更新 SDK）
npm install

# 同步最新版浏览器 SDK 到项目根目录
npm run sync:sdk

# 自动链接到本地 Lukit 并开启热重载监听
npm run dev

# 打包可安装插件压缩包（输出至 release/calculator-v0.1.0.zip）
npm run pack
```

## 自动发布与商店注册

仓库内置 `.github/workflows/release-and-register.yml`：推送 `v*` 标签（如 `git tag v0.1.0 && git push origin v0.1.0`）时，GitHub Actions 会自动打包插件 `.zip`、创建 GitHub Release，并在配置 `LUKIT_STORE_TOKEN` Secret 后幂等提交注册 PR 至 `taolito/lukit-store`。
