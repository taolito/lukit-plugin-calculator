# Lukit 计算器插件（Calculator）

面向 [Lukit](https://github.com/taolito/lukit) 的 Fluent 2 风格多行计算器插件，基于 `@taolito/lukit-plugin-sdk`（`^0.2.0`）构建。

## 功能特性

- **多行算式实时计算**：支持 `+ - * / ^ % ()`、中文全角符号自动归一化以及 `sqrt / sin / cos / tan / log / log10 / ln / abs / pow / round / floor / ceil / min / max` 等数学函数与 `pi / e` 常量。
- **顶部实时预览与置顶**：在顶部输入算式即时预览结果，点击结果复制，按 `Enter` 或点击「置顶」放入下方首行继续编辑。
- **极简多选汇总**：单击选中单条算式，`Ctrl/Cmd` 单击切换多选、`Shift` 单击范围连选，左侧蓝色竖条标识选中态，右下角实时计算并一键复制选中项 **Sum**；点击算式外空白处立即取消选中。
- **求和 / 求平均值直达主界面**：粘贴换行符（`\r\n` / `\n`）、制表符（`\t`）、空格、逗号或分号分隔的数字串（兼容 Excel 千分位数字），从「求和」或「求平均值」入口进入时，自动转换为真实算式（如 `1299.5 + 2340 + 860.5` 或 `(88 + 92.5 + 76) / 3`）带入主界面运算与二次编辑。
- **格式与历史设置**：支持小数位数、千分位显示、复制时保留千分位开关、最大保留条数与自动清理周期，长列表按每页 12 条懒加载。

## 界面预览

| 计算器主界面（深色云母 · 实时预览与多选 Sum） | 求和 / 求平均值转真实算式带入主界面（浅色冰霜） | 计算器设置页 |
| :---: | :---: | :---: |
| ![计算器主界面](./assets/preview-main.png) | ![求和与均值算式](./assets/preview-sum-avg.png) | ![计算器设置](./assets/preview-settings.png) |

## 本地开发与打包

```bash
# 安装依赖
npm install

# 同步最新版浏览器 SDK 到项目根目录
npm run sync:sdk

# 链接到本地 Lukit 并开启热重载
npm run dev

# 打包可安装插件压缩包（输出至 release/calculator-v0.2.2.zip）
npm run pack
```
