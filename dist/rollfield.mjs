// src/cli.ts
import { readFileSync, statSync } from "node:fs";

// src/engine.ts
var fields = ["id", "version", "platform", "segment"];
function object(raw, keys) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== keys.length || !keys.every((k) => Object.hasOwn(raw, k)))
    throw Error("需要且只接受字段 " + keys.join(", "));
  return raw;
}
function text(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 80 || /[\x00-\x1f]/.test(value))
    throw Error("文本须为 1 至 80 个字符，不能含控制字符");
  return value.trim();
}
function version(value) {
  const v = text(value);
  if (!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v))
    throw Error("版本需为三段数字，每段最多六位，无前导零，例如 2.10.0");
  return v;
}
function atLeast(current, min) {
  const a2 = version(current).split(".").map(Number), b2 = version(min).split(".").map(Number);
  return (a2[0] - b2[0] || a2[1] - b2[1] || a2[2] - b2[2]) >= 0;
}
function list(raw) {
  if (!Array.isArray(raw) || raw.length > 100)
    throw Error("条件需为最多 100 项的字符串数组，空数组代表不限");
  return [...new Set(raw.map(text))];
}
function integer(x, max = Number.MAX_SAFE_INTEGER) {
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < 0 || x > max)
    throw Error("比例需为 0 至 100 的整数，预算需为非负安全整数");
  return x;
}
function policy(raw) {
  const p = object(raw, ["seed", "minVersion", "percent", "segments", "platforms"]);
  return {
    seed: text(p.seed),
    minVersion: version(p.minVersion),
    percent: integer(p.percent, 100),
    segments: list(p.segments),
    platforms: list(p.platforms)
  };
}
function users(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 1e4)
    throw Error("请提供 1 至 10,000 个匿名用户");
  const seen = /* @__PURE__ */ new Set();
  return raw.map((item, i) => {
    try {
      const u = object(item, fields);
      const id = text(u.id);
      if (seen.has(id)) throw Error("用户 ID 重复");
      seen.add(id);
      return { id, version: version(u.version), platform: text(u.platform), segment: text(u.segment) };
    } catch (e) {
      throw Error("第 " + (i + 1) + " 条用户记录 · " + e.message);
    }
  });
}
function csvLine(line) {
  const cells = [];
  let field = "", quoted = false, closed = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (line[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === ",") {
      cells.push(field);
      field = "";
      closed = false;
    } else if (closed) throw Error("CSV 引号之后必须是分隔符或行尾");
    else if (char === '"') {
      if (field) throw Error("CSV 引号位置无效");
      quoted = true;
    } else field += char;
  }
  if (quoted) throw Error("CSV 引号未闭合或含跨行字段");
  cells.push(field);
  return cells;
}
function parseUsers(source) {
  const value = source.replace(/^\uFEFF/, "").trim();
  if (value.startsWith("[") || value.startsWith("{")) return users(JSON.parse(value));
  const lines = value.split(/\r\n?|\n/).filter((l) => l.trim());
  if (!lines.length || lines.length > 10001) throw Error("请提供 CSV 标题与最多 10,000 条用户记录");
  const header = csvLine(lines[0]).map((k) => k.trim());
  if (header.length !== fields.length || !fields.every((f) => header.includes(f)))
    throw Error("CSV 标题需包含 id,version,platform,segment");
  return users(
    lines.slice(1).map((line) => {
      const row = csvLine(line);
      if (row.length !== header.length) throw Error("CSV 列数不一致");
      return Object.fromEntries(header.map((key, i) => [key, row[i]]));
    })
  );
}
var encoder = new TextEncoder();
function bucket(seed, id) {
  let h = 2166136261;
  for (const b2 of encoder.encode(JSON.stringify([seed, id]))) h = Math.imul(h ^ b2, 16777619);
  return (h >>> 0) % 1e4;
}
var includes = (set, v) => !set.length || set.includes(v);
function decide(u, p) {
  const slot = bucket(p.seed, u.id);
  const tests = [
    atLeast(u.version, p.minVersion),
    includes(p.platforms, u.platform),
    includes(p.segments, u.segment),
    slot < p.percent * 100
  ];
  const stop = tests.indexOf(false);
  return { slot, stop, enabled: stop === -1, eligible: stop === -1 || stop === 3 };
}
function compare(raw, left, right, limits = {}) {
  const population = users(raw), a2 = policy(left), b2 = policy(right);
  const counts = {
    total: population.length,
    entered: 0,
    exited: 0,
    kept: 0,
    held: 0,
    before: 0,
    after: 0,
    changed: 0,
    eligibleA: 0,
    eligibleB: 0,
    net: 0,
    moved: 0
  };
  const rows = population.map((user) => {
    const before = decide(user, a2), after = decide(user, b2);
    const state = before.enabled ? after.enabled ? "kept" : "exited" : after.enabled ? "entered" : "held";
    counts[state]++;
    if (before.eligible) counts.eligibleA++;
    if (after.eligible) counts.eligibleB++;
    if (before.slot !== after.slot) counts.moved++;
    return { user, before, after, state };
  });
  counts.before = counts.kept + counts.exited;
  counts.after = counts.kept + counts.entered;
  counts.changed = counts.entered + counts.exited;
  counts.net = counts.entered - counts.exited;
  const checks = ["changed", "exited"].flatMap((key) => {
    if (limits[key] === void 0) return [];
    const max = integer(limits[key]);
    return [{ key, max, value: counts[key], pass: counts[key] <= max }];
  });
  return { a: a2, b: b2, counts, checks, passed: checks.every((c) => c.pass), rows };
}

// src/cli.ts
var usage = "node dist/rollfield.mjs USERS.csv BEFORE.json AFTER.json [--max-changed N] [--max-exits N]";
function read(path) {
  if (statSync(path).size > 5e6) throw Error("单文件不超过 5 MB");
  return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
}
var [file, a, b, ...args] = process.argv.slice(2);
if (file === "--help") console.log(usage);
else
  try {
    if (!file || !a || !b) throw Error(usage);
    const limits = {};
    while (args.length) {
      const key = args.shift(), val = args.shift();
      if (!val || !/^\d+$/.test(val)) throw Error(usage);
      if (key === "--max-changed" && limits.changed === void 0) limits.changed = Number(val);
      else if (key === "--max-exits" && limits.exited === void 0) limits.exited = Number(val);
      else throw Error(usage);
    }
    const result = compare(parseUsers(read(file)), JSON.parse(read(a)), JSON.parse(read(b)), limits);
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
