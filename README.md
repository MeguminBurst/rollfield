# Rollfield

[下载 v0.1.0](https://github.com/MeguminBurst/rollfield/releases/tag/v0.1.0)　·　下载单个 HTML 后可在本地浏览器离线打开。源码与预构建版本包含在 ZIP 文件中。

Simulate a staged feature rollout offline. Compare two JSON policies on the same anonymous population, inspect each user's decision path and gate changes in CI. The standalone HTML and Node CLI share a TypeScript engine and require no runtime packages.

![Rollfield showing 480 synthetic users and one decision path](docs/preview.jpg)

## 为什么扩大灰度会有人退出？

双击 [dist/Rollfield.html](dist/Rollfield.html)。内置的笔记时间线功能准备发布新版。两份规则共用分桶种子，开启比例从 30% 调到 65%，新增 studio 人群，同时最低版本从 1.7.0 提高到 2.0.0。

1. 看预选的 `user-0012`。两次分桶都是 1144。这个用户的 1.10.3 在旧规则下通过，在新规则第一步就被排除。
2. 点击「退出」高亮 27 人。点另一颗圆点，或用方向键选择用户。可通过完整 ID 定位，查看两条路径在哪一步分开。
3. 切换「只扩比例」。沿用原策略的种子和条件，只增加 35 个百分点，最多 100%。已经开启的用户全部保留。
4. 切换「更换种子」。保留原策略的比例和条件，换一套分桶。净变化只有 −9 人，实际变动却有 117 人。

| 480 条合成记录 | 开启人数 A → B | 新增开启 | 退出 | 持续开启 | 持续关闭 | 变动 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 组合调整 | 87 → 198 | 138 | 27 | 60 | 255 | 165 |
| 只扩比例 | 87 → 180 | 93 | 0 | 87 | 300 | 93 |
| 更换种子 | 87 → 78 | 54 | 63 | 24 | 339 | 117 |

组合调整的净增是 138 − 27 = 111 人，变动人数是 138 + 27 = 165 人。将变动上限从 150 改为 165 即可通过示例预算。统计始终覆盖完整样本，图例与分页只影响展示。

## 导入数据

点击「导入与编辑」。可选 CSV 或 JSON 用户数组，粘贴或导入两份策略 JSON，确认后应用。新用户文件会清空预算。保留原样本时可只修改策略。导出报告包含全部记录、规则和逐人决策，请仅使用匿名合成数据。

```csv
id,version,platform,segment
user-0012,1.10.3,android,reader
user-0013,2.3.0,ios,studio
```

- [CSV](examples/users.csv) 标题包含这四列，列序可换。每条记录占一行，支持引号内逗号、双引号转义、空行和 UTF-8 BOM。跨行字段不支持。[JSON](examples/users.json) 为相同四个字符串字段组成的对象数组。
- 每个用户文件含 1 至 10,000 条记录，单文件上限 5,000,000 字节。ID 必须唯一。文本长度最多 80 个 UTF-16 代码单元，去掉两端空白后非空，区分大小写。控制字符无效。
- 浏览器每页最多展示 480 人，保持输入次序。页面只在内存中处理数据，刷新后恢复示例。

### 策略示例

```json
{
  "seed": "notebook-preview",
  "minVersion": "2.0.0",
  "platforms": [],
  "segments": ["reader", "writer"],
  "percent": 65
}
```

依次检查版本、平台、人群、分桶，遇到第一处不通过就关闭。平台和人群采用精确匹配，空数组代表不限，每个数组最多 100 项。同一数组内任一值匹配即可，各检查之间必须同时成立。

版本仅接受三段非负整数，按数字逐段比较，每段最多六位，不能有前导零。不支持预发布标签、构建后缀或版本范围。`percent` 只能为 0 至 100 的整数。

### 稳定分桶

1. 取 `JSON.stringify([seed, id])` 的 UTF-8 字节序列，使用普通 FNV-1a 32 位哈希。初值为 2166136261，每个字节先异或再乘以 16777619，保留低 32 位。
2. 无符号结果对 10,000 取余得到桶号。桶号严格小于 `percent × 100` 且其他条件通过时，功能开启。
3. 相同的种子与 ID 保持相同桶号。输入顺序不影响结果。用户可能落在相同的桶中，样本的实际开启比例也可能偏离配置值。桶号变化与开关变化分别统计。

此哈希仅用于模拟稳定分组，**不可用于权限控制**。工具不会连接运行中的应用，也不会下发或执行真实发布。

## CLI 与预算

在解压目录使用 Node.js 24.14+ 运行预构建 CLI。

```sh
node dist/rollfield.mjs examples/users.csv examples/before.json examples/after.json --max-changed 165 --max-exits 27
node dist/rollfield.mjs examples/users.json examples/before.json examples/after.json --max-exits 26
```

第一条命令通过，第二条因 27 人退出超出上限而返回 2。两项预算均可省略，值为非负整数，等于上限时通过。退出码 0 代表通过或未设置预算，1 代表参数或输入错误，2 代表超出预算。超预算时依旧向标准输出写出完整 JSON，可用 `> report.json` 保存。

报告的 `counts` 提供四类迁移人数、净变化、实际变动、符合条件人数和桶号变化人数。`rows` 保留每个用户在两版规则下的桶号 `slot`、是否满足非比例条件 `eligible`、是否开启 `enabled` 以及首次失败的步骤 `stop`。步骤 0 至 3 依次表示版本、平台、人群和桶号，−1 表示全部通过。为便于诊断，提前结束也会报告预计算桶号。

## 开发与验证

```sh
npm ci
npm run verify
npm run format:check
```

- [生成器](scripts/fixtures.mjs) 用固定初始值生成示例。`npm run fixtures:check` 核对现有输入，`npm run fixtures` 重新生成。
- [TypeScript 核心](src/engine.ts) 和 [自动化测试](test/suite.ts) 可独立阅读。测试含 180 组随机策略对照，使用 BigInt 独立计算桶号，再用集合差核对迁移人数。
- [离线浏览器测试](test/browser.mjs) 检查八种屏幕宽度、预设、键盘选择、预算边界、导入恢复、分页和导出。需本机安装 Chromium 系浏览器，自动发现失败可设置 `CHROME_PATH` 为其可执行文件路径。
- [CI](.github/workflows/check.yml) 在 push 与 pull request 时运行验证。

## License

[MIT](LICENSE)
