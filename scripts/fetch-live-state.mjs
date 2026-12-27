import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

export const BATCHES = [
  ["aldanore-t1", "aldanore-t2", "aldanore-t3", "aldanore-t4", "anarnore-t1", "anarnore-t2"],
  ["narondo-t1", "narondo-t2", "narondo-t3", "narondo-t4", "helkanore-t1", "helkanore-t2", "helkanore-t3", "helkanore-t4"]
];

export const COVERED_TUNNELS = BATCHES.flat();
const FORBIDDEN_TOKENS = ["PB3_SESSION", "cf_clearance", "A2O", "A2="];

// Exact 7-island bounds from worldSnapshot.json with a 600m coastal buffer for anchored boats
export const ISLAND_BOUNDS = [
  { slug: "aldanore", bounds: [-1780, -1409, 1764, 1392] },
  { slug: "laiquahresta", bounds: [-3641, 1425, -2799, 2131] },
  { slug: "anarnore", bounds: [2244, 1696, 4888, 3512] },
  { slug: "ehtele", bounds: [4893, -826, 5490, -300] },
  { slug: "narondo", bounds: [-2648, -5252, 170, -2960] },
  { slug: "helkanore", bounds: [-5396, -2788, -3840, -1321] },
  { slug: "tol-lome", bounds: [2202, -3171, 2578, -2829] }
];
const COAST_BUFFER = 600;
const MAX_HEAT_SAMPLES = 16;
const MAX_GOLD_HISTORY = 30;

const SENSITIVE_KEY_RE = /(cookie|token|session|email|user|member|owner|name|title|password|secret|balance|coin|auth|jwt|id_token)/i;

const PROBE_ENDPOINTS = [
  "/world/ferry.json",
  "/world/airship.json",
  "/world/ferry?island=1",
  "/world/airship?island=1",
  "/world/shop"
];

export function classifyBoatIsland(x, z) {
  if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) {
    return "open-sea";
  }
  for (const isl of ISLAND_BOUNDS) {
    const [minX, minZ, maxX, maxZ] = isl.bounds;
    if (
      x >= minX - COAST_BUFFER &&
      x <= maxX + COAST_BUFFER &&
      z >= minZ - COAST_BUFFER &&
      z <= maxZ + COAST_BUFFER
    ) {
      return isl.slug;
    }
  }
  return "open-sea";
}

/**
 * Strictly anonymized island-level boat density summary.
 * NEVER outputs owner IDs, usernames, boat titles, or exact player coordinates.
 */
export function summarizeBoats(boats) {
  const dedup = new Map();
  if (Array.isArray(boats)) {
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      if (!b || typeof b !== "object") continue;
      const key =
        b.owner !== undefined && b.owner !== null
          ? `o:${String(b.owner)}`
          : `idx:${Math.round(Number(b.x) || 0)}:${Math.round(Number(b.z) || 0)}:${String(b.type || "")}`;
      if (!dedup.has(key)) {
        dedup.set(key, b);
      }
    }
  }

  let total = 0;
  let anchored = 0;
  let sailing = 0;
  const byIsland = {};

  for (const b of dedup.values()) {
    total++;
    const isSailing = b.at === "sail";
    if (isSailing) sailing++;
    else anchored++;

    const slug = classifyBoatIsland(Number(b.x), Number(b.z));
    if (!byIsland[slug]) {
      byIsland[slug] = { total: 0, anchored: 0, sailing: 0, byType: {} };
    }
    const bucket = byIsland[slug];
    bucket.total++;
    if (isSailing) bucket.sailing++;
    else bucket.anchored++;
    const bType = typeof b.type === "string" && b.type.trim() ? b.type.trim().toLowerCase() : "unknown";
    bucket.byType[bType] = (bucket.byType[bType] || 0) + 1;
  }

  return { total, anchored, sailing, byIsland };
}

/**
 * Update per-tunnel mining lag samples (`new.depletedAt - old.respawnAt`).
 */
export function updateHeatHistory(prevOre, nextOre, prevHeatHistory = {}) {
  const out = {};
  if (prevHeatHistory && typeof prevHeatHistory === "object") {
    for (const [tid, list] of Object.entries(prevHeatHistory)) {
      if (Array.isArray(list)) {
        out[tid] = list.filter((n) => typeof n === "number" && Number.isFinite(n)).slice(-MAX_HEAT_SAMPLES);
      }
    }
  }
  if (!prevOre || typeof prevOre !== "object" || !nextOre || typeof nextOre !== "object") {
    return out;
  }
  for (const [vid, nextEntry] of Object.entries(nextOre)) {
    const prevEntry = prevOre[vid];
    if (!prevEntry || typeof prevEntry !== "object" || !nextEntry || typeof nextEntry !== "object") continue;
    const oldRespawn = Number(prevEntry.respawnAt);
    const oldDepleted = Number(prevEntry.depletedAt);
    const newDepleted = Number(nextEntry.depletedAt);
    if (!Number.isFinite(oldRespawn) || !Number.isFinite(newDepleted)) continue;
    if (newDepleted === oldDepleted) continue;
    const lag = Math.round(newDepleted - oldRespawn);
    if (lag >= 0 && lag <= 3600) {
      const tid = vid.includes("-v") ? vid.slice(0, vid.lastIndexOf("-v")) : vid.split("-").slice(0, 2).join("-");
      if (!out[tid]) out[tid] = [];
      out[tid].push(lag);
      if (out[tid].length > MAX_HEAT_SAMPLES) {
        out[tid] = out[tid].slice(-MAX_HEAT_SAMPLES);
      }
    }
  }
  return out;
}

export function buildTunnelHeat(heatHistory = {}) {
  const stats = {};
  for (const [tid, raw] of Object.entries(heatHistory || {})) {
    if (!Array.isArray(raw) || raw.length === 0) continue;
    const sorted = raw.filter((n) => typeof n === "number" && Number.isFinite(n)).sort((a, b) => a - b);
    if (sorted.length === 0) continue;
    const samples = sorted.length;
    const minLagSec = sorted[0];
    const mid = Math.floor(samples / 2);
    const medianLagSec = samples % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
    const fastCount = sorted.filter((n) => n <= 5).length;
    const fastRatio = Number((fastCount / samples).toFixed(2));
    let level = "calm";
    if (samples >= 2 && (medianLagSec <= 5 || fastRatio >= 0.5)) {
      level = "bot";
    } else if (medianLagSec <= 20) {
      level = "hot";
    } else if (medianLagSec <= 45) {
      level = "warm";
    }
    stats[tid] = { samples, minLagSec, medianLagSec, fastRatio, level };
  }
  return stats;
}

function normalizeGoldRecord(id, raw) {
  const item = { id: String(id) };
  if (raw && typeof raw === "object") {
    const tid = raw.tunnel || raw.tunnelId || raw.tunnel_id;
    if (typeof tid === "string" && tid.trim()) {
      item.tunnelId = tid.trim();
    } else if (typeof id === "string" && /^[a-z-]+-t\d+/i.test(id)) {
      const m = id.match(/^([a-z-]+-t\d+)/i);
      if (m) item.tunnelId = m[1];
    }
    if (typeof raw.x === "number" && Number.isFinite(raw.x)) item.x = Number(raw.x.toFixed(1));
    if (typeof raw.z === "number" && Number.isFinite(raw.z)) item.z = Number(raw.z.toFixed(1));
  } else if (typeof id === "string" && /^[a-z-]+-t\d+/i.test(id)) {
    const m = id.match(/^([a-z-]+-t\d+)/i);
    if (m) item.tunnelId = m[1];
  }
  return item;
}

export function updateGoldHistory(prevHistory = [], allGold = {}, nowMs = Date.now()) {
  const list = Array.isArray(prevHistory) ? prevHistory.map((it) => ({ ...it })) : [];
  const activeIds = new Set(Object.keys(allGold || {}));

  // Mark disappeared active entries with clearedAt
  for (const entry of list) {
    if (entry.clearedAt === null && !activeIds.has(entry.id)) {
      entry.clearedAt = nowMs;
    }
  }

  // Append newly sighted active gold entries
  for (const id of activeIds) {
    const existingActive = list.find((e) => e.id === id && e.clearedAt === null);
    if (existingActive) continue;
    const norm = normalizeGoldRecord(id, allGold[id]);
    list.push({
      ...norm,
      seenAt: nowMs,
      clearedAt: null
    });
  }

  if (list.length > MAX_GOLD_HISTORY) {
    return list.slice(-MAX_GOLD_HISTORY);
  }
  return list;
}

/**
 * Recursively produce a safe, anonymized schema description for probing endpoints.
 * NEVER prints sensitive values or long strings.
 */
export function summarizeSchema(val, depth = 0, keyName = "") {
  if (val === null || val === undefined) return val === null ? "null" : "undefined";
  if (typeof val === "number") return Number.isFinite(val) ? `num(${val})` : "num";
  if (typeof val === "boolean") return `bool(${val})`;
  if (typeof val === "string") {
    if (SENSITIVE_KEY_RE.test(keyName) || val.length > 24) return "<str>";
    return `str("${val}")`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "[]";
    if (depth >= 3) return `Array(${val.length})`;
    return {
      _type: `Array(${val.length})`,
      sample: summarizeSchema(val[0], depth + 1, keyName)
    };
  }
  if (typeof val === "object") {
    if (depth >= 3) return `{${Object.keys(val).slice(0, 8).join(",")}}`;
    const out = {};
    const keys = Object.keys(val).slice(0, 12);
    for (const k of keys) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "<redacted>";
      } else {
        out[k] = summarizeSchema(val[k], depth + 1, k);
      }
    }
    if (Object.keys(val).length > 12) {
      out._moreKeys = Object.keys(val).length - 12;
    }
    return out;
  }
  return typeof val;
}

function backfillHeatHistoryFromGit() {
  let history = {};
  try {
    const shas = execSync("git rev-list HEAD -n 15 -- state.json", {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"]
    })
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .reverse();

    let prevOre = null;
    for (const sha of shas) {
      try {
        const raw = execSync(`git show ${sha}:state.json`, {
          encoding: "utf-8",
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 4 * 1024 * 1024
        });
        const snap = JSON.parse(raw);
        if (snap && snap.ore && typeof snap.ore === "object") {
          if (prevOre) {
            history = updateHeatHistory(prevOre, snap.ore, history);
          }
          prevOre = snap.ore;
        }
      } catch {
        // Ignore single unreadable commit
      }
    }
  } catch {
    // Git history unavailable (e.g. shallow clone outside repo)
  }
  return history;
}

async function fetchBatch(tunnelList, cookie) {
  const url = `https://edge.v2ex.com/world/state?tunnels=${encodeURIComponent(tunnelList.join(","))}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      Origin: "https://edge.v2ex.com",
      Referer: "https://edge.v2ex.com/world/",
      "User-Agent": UA,
      Cookie: cookie
    }
  });

  const text = await res.text();
  if (!res.ok) {
    const trimmed = text.trim();
    if (res.status === 403 && trimmed.startsWith("{")) {
      try {
        const j = JSON.parse(trimmed);
        if (j.error === "signin" || j.error === "2fa") {
          throw new Error(
            `HTTP 403 (${j.error}): Cookie 已失效或缺少 A2O（2FA 验证），请重新抓包并更新 GitHub Secret V2EX_WORLD_COOKIE。`
          );
        }
      } catch (e) {
        if (e.message.startsWith("HTTP 403")) throw e;
      }
    }
    if (res.status === 403 && (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html") || /cloudflare|cf-challenge/i.test(trimmed))) {
      throw new Error(
        "HTTP 403 (Cloudflare 校验): 云端运行环境 IP 触发了 Cloudflare 拦截，请改用 workers/state-relay/（Cloudflare Workers 边缘节点）或本地同步。"
      );
    }
    throw new Error(`HTTP ${res.status} 请求失败: ${trimmed.slice(0, 180)}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`返回内容不是合法 JSON: ${err.message}`);
  }
  return data;
}

async function runSchemaProbes(cookie) {
  for (const endpoint of PROBE_ENDPOINTS) {
    try {
      const res = await fetch(`https://edge.v2ex.com${endpoint}`, {
        headers: {
          Accept: "application/json",
          Origin: "https://edge.v2ex.com",
          Referer: "https://edge.v2ex.com/world/",
          "User-Agent": UA,
          Cookie: cookie
        }
      });
      const text = await res.text();
      if (!res.ok) {
        console.log(`[PROBE] ${endpoint} ${res.status} non-ok`);
        continue;
      }
      try {
        const json = JSON.parse(text);
        console.log(`[PROBE] ${endpoint} ${res.status} ${JSON.stringify(summarizeSchema(json))}`);
      } catch {
        console.log(`[PROBE] ${endpoint} ${res.status} non-json(len=${text.length})`);
      }
    } catch (err) {
      console.log(`[PROBE] ${endpoint} ERR ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function stableOreFingerprint(obj) {
  const ore = obj?.ore || {};
  const keys = Object.keys(ore).sort();
  return JSON.stringify({
    ore: keys.map((k) => [k, ore[k]?.respawnAt ?? ore[k]?.depletedAt ?? ore[k]]),
    gold: obj?.gold || {},
    boats: obj?.boatSummary?.total ?? 0
  });
}

async function main() {
  const args = process.argv.slice(2);
  const optional = args.includes("--optional");
  const outIdx = args.indexOf("--out");
  const outPath = path.resolve(process.cwd(), outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : "public/state.json");

  const cookie = (process.env.V2EX_WORLD_COOKIE || "").trim();
  if (!cookie) {
    const msg =
      "V2EX_WORLD_COOKIE 未设置。请在 GitHub 仓库 Settings → Secrets and variables → Actions 中添加名为 V2EX_WORLD_COOKIE 的 Secret（值为 A2=...; A2O=...; PB3_SESSION=...，无需 cf_clearance）。";
    if (optional) {
      console.log(`[SKIP] ${msg}`);
      process.exit(0);
    }
    console.error(`[ERROR] ${msg}`);
    process.exit(1);
  }

  let prevState = null;
  if (fs.existsSync(outPath)) {
    try {
      prevState = JSON.parse(fs.readFileSync(outPath, "utf-8"));
    } catch {
      prevState = null;
    }
  }

  const allOre = {};
  const allGold = {};
  const allBoats = [];
  let serverNow = null;

  for (let i = 0; i < BATCHES.length; i++) {
    const data = await fetchBatch(BATCHES[i], cookie);
    const ore = data?.ore && typeof data.ore === "object" ? data.ore : {};
    const gold = data?.gold && typeof data.gold === "object" ? data.gold : {};
    Object.assign(allOre, ore);
    Object.assign(allGold, gold);
    if (Array.isArray(data?.boats)) {
      allBoats.push(...data.boats);
    }
    if (typeof data?.now === "number" && Number.isFinite(data.now)) {
      serverNow = data.now;
    }
    console.log(`Batch ${i + 1} (${BATCHES[i].length} tunnels): cooling=${Object.keys(ore).length}, gold=${Object.keys(gold).length}`);
  }

  const nowSec = serverNow ?? Date.now() / 1000;
  const nowMs = Math.round(nowSec * 1000);

  let baseHeatHistory = prevState?.heatHistory;
  if (!baseHeatHistory || typeof baseHeatHistory !== "object" || Object.keys(baseHeatHistory).length === 0) {
    baseHeatHistory = backfillHeatHistoryFromGit();
    console.log(`Backfilled heatHistory from git: tunnels=${Object.keys(baseHeatHistory).length}`);
  }
  const heatHistory = updateHeatHistory(prevState?.ore, allOre, baseHeatHistory);
  const tunnelHeat = buildTunnelHeat(heatHistory);
  const goldHistory = updateGoldHistory(prevState?.goldHistory, allGold, nowMs);
  const boatSummary = summarizeBoats(allBoats);

  // Strict allowlist: NEVER persist personal fields, usernames, boat titles, exact player coords, or cookies
  const sanitized = {
    syncedAt: nowMs,
    serverNow: nowSec,
    coveredTunnels: COVERED_TUNNELS,
    ore: allOre,
    gold: allGold,
    goldHistory,
    heatHistory,
    tunnelHeat,
    boatSummary
  };

  const serialized = JSON.stringify(sanitized, null, 2) + "\n";
  for (const token of FORBIDDEN_TOKENS) {
    if (serialized.includes(token)) {
      throw new Error(`安全校验失败：输出中包含敏感字段 ${token}，已中止写入。`);
    }
  }

  let dataChanged = true;
  if (prevState) {
    dataChanged = stableOreFingerprint(prevState) !== stableOreFingerprint(sanitized);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf-8");
  fs.renameSync(tmpPath, outPath);

  const coolingCount = Object.keys(allOre).length;
  console.log(
    `Updated ${outPath}: cooling=${coolingCount}, gold=${Object.keys(allGold).length}, boats=${boatSummary.total}, heatTunnels=${Object.keys(tunnelHeat).length}, serverNow=${nowSec}, dataChanged=${dataChanged}`
  );
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `data_changed=${dataChanged}\ncooling=${coolingCount}\n`);
  }

  // Non-fatal schema discovery probe for Batch 2 endpoints (stdout only, NEVER saved to state.json)
  await runSchemaProbes(cookie);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  });
}
