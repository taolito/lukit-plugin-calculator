#!/usr/bin/env node
/**
 * 将 node_modules/@taolito/lukit-plugin-sdk/lukit-sdk.js 同步至项目根目录
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const src = path.join(rootDir, "node_modules", "@taolito", "lukit-plugin-sdk", "lukit-sdk.js");
const dst = path.join(rootDir, "lukit-sdk.js");

if (!fs.existsSync(src)) {
  console.error("未找到 node_modules/@taolito/lukit-plugin-sdk/lukit-sdk.js，请先运行 npm install。");
  process.exit(1);
}

fs.copyFileSync(src, dst);
const pkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, "node_modules", "@taolito", "lukit-plugin-sdk", "package.json"), "utf8")
);
console.log(`✅ 已同步 @taolito/lukit-plugin-sdk v${pkg.version} -> lukit-sdk.js`);
