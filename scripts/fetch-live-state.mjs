import fs from "node:fs";
import path from "node:path";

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

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

const BATCHES = [
  ["aldanore-t1", "aldanore-t2", "aldanore-t3", "aldanore-t4", "anarnore-t1", "anarnore-t2"],
  ["narondo-t1", "narondo-t2", "narondo-t3", "narondo-t4", "helkanore-t1", "helkanore-t2", "helkanore-t3", "helkanore-t4"]
];

const COVERED_TUNNELS = BATCHES.flat();
const FORBIDDEN_TOKENS = ["PB3_SESSION", "cf_clearance", "A2O", "A2="];

async function fetchBatch(tunnelList) {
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

function stableOreFingerprint(obj) {
  const ore = obj?.ore || {};
  const keys = Object.keys(ore).sort();
  return JSON.stringify({
    ore: keys.map((k) => [k, ore[k]?.respawnAt ?? ore[k]?.depletedAt ?? ore[k]]),
    gold: obj?.gold || {}
  });
}

async function main() {
  const allOre = {};
  const allGold = {};
  let serverNow = null;

  for (let i = 0; i < BATCHES.length; i++) {
    const data = await fetchBatch(BATCHES[i]);
    const ore = data?.ore && typeof data.ore === "object" ? data.ore : {};
    const gold = data?.gold && typeof data.gold === "object" ? data.gold : {};
    Object.assign(allOre, ore);
    Object.assign(allGold, gold);
    if (typeof data?.now === "number" && Number.isFinite(data.now)) {
      serverNow = data.now;
    }
    console.log(`Batch ${i + 1} (${BATCHES[i].length} tunnels): cooling=${Object.keys(ore).length}`);
  }

  const nowSec = serverNow ?? Date.now() / 1000;
  // Strict allowlist: NEVER persist personal fields or cookies
  const sanitized = {
    syncedAt: Math.round(nowSec * 1000),
    serverNow: nowSec,
    coveredTunnels: COVERED_TUNNELS,
    ore: allOre,
    gold: allGold
  };

  const serialized = JSON.stringify(sanitized, null, 2) + "\n";
  for (const token of FORBIDDEN_TOKENS) {
    if (serialized.includes(token)) {
      throw new Error(`安全校验失败：输出中包含敏感字段 ${token}，已中止写入。`);
    }
  }

  let dataChanged = true;
  if (fs.existsSync(outPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(outPath, "utf-8"));
      dataChanged = stableOreFingerprint(prev) !== stableOreFingerprint(sanitized);
    } catch {
      dataChanged = true;
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf-8");
  fs.renameSync(tmpPath, outPath);

  const coolingCount = Object.keys(allOre).length;
  console.log(
    `Updated ${outPath}: cooling=${coolingCount}, serverNow=${nowSec}, dataChanged=${dataChanged}`
  );
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `data_changed=${dataChanged}\ncooling=${coolingCount}\n`);
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
