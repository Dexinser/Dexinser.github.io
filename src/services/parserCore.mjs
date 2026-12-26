const CONTAINER_KEYS = ["ore", "ores", "veins", "cooldowns", "mining", "nodes"];
const KNOWN_AUX_SECTIONS = ["tree", "trees", "drops", "patches", "mine", "fires", "campfires", "boats", "gold", "ferry", "airship", "players", "shop", "works", "notices", "weather"];

const READY_TS_KEYS = [
  "ready_at",
  "respawn_at",
  "available_at",
  "next_at",
  "cooldown_until",
  "until",
  "readyAt",
  "respawnAt",
  "availableAt",
  "nextAt",
  "cooldownUntil"
];

const REMAINING_SEC_KEYS = [
  "remaining",
  "remaining_sec",
  "remainingSec",
  "left",
  "left_sec",
  "cooldown",
  "cooldown_sec",
  "seconds",
  "sec",
  "ttl",
  "cd",
  "wait"
];

const MINED_TS_KEYS = [
  "mined_at",
  "depleted_at",
  "last_mined",
  "lastMined",
  "minedAt",
  "depletedAt",
  "harvested_at",
  "harvestedAt"
];

const READY_BOOL_KEYS = ["available", "ready", "active", "present", "spawned"];
const DEPLETED_BOOL_KEYS = ["depleted", "empty", "cooling", "mined", "harvested"];

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Convert a numeric or string timestamp / cooldown value into readyAt (Unix ms).
 * Returns { kind: "cooling", readyAt } | { kind: "ready" } | null
 */
function interpretTimeValue(raw, now, respawnMs, isMinedTimestamp = false) {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "boolean") {
    return raw ? { kind: "ready" } : { kind: "cooling", readyAt: now + respawnMs };
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return interpretTimeValue(Number(trimmed), now, respawnMs, isMinedTimestamp);
    }
    const lower = trimmed.toLowerCase();
    if (lower === "ready" || lower === "available" || lower === "spawned" || lower === "ok") {
      return { kind: "ready" };
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) {
      const target = isMinedTimestamp ? parsedMs + respawnMs : parsedMs;
      return target <= now ? { kind: "ready" } : { kind: "cooling", readyAt: target };
    }
    return null;
  }

  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw === 0) return { kind: "ready" };
    if (raw < 0) return { kind: "ready" };

    // Unix milliseconds
    if (raw >= 1e12) {
      const target = isMinedTimestamp ? raw + respawnMs : raw;
      return target <= now ? { kind: "ready" } : { kind: "cooling", readyAt: target };
    }

    // Unix seconds
    if (raw >= 1e9 && raw < 1e12) {
      const ms = raw * 1000;
      const target = isMinedTimestamp ? ms + respawnMs : ms;
      return target <= now ? { kind: "ready" } : { kind: "cooling", readyAt: target };
    }

    // Relative seconds (e.g. remaining cooldown <= 24h)
    if (raw > 0 && raw <= 86400) {
      return { kind: "cooling", readyAt: now + Math.round(raw * 1000) };
    }
  }

  return null;
}

function parseVeinValue(val, now, respawnMs) {
  if (val === null || val === undefined) return null;

  if (typeof val === "number" || typeof val === "string") {
    return interpretTimeValue(val, now, respawnMs, false);
  }

  if (typeof val === "boolean") {
    // Boolean in a map like { "aldanore-t1-v1": true } could mean ready or cooling; treat true as ready
    return val ? { kind: "ready" } : { kind: "cooling", readyAt: now + respawnMs };
  }

  if (isPlainObject(val)) {
    for (const k of READY_TS_KEYS) {
      if (k in val && val[k] != null) {
        const res = interpretTimeValue(val[k], now, respawnMs, false);
        if (res) return res;
      }
    }
    for (const k of REMAINING_SEC_KEYS) {
      if (k in val && val[k] != null) {
        const res = interpretTimeValue(val[k], now, respawnMs, false);
        if (res) return res;
      }
    }
    for (const k of MINED_TS_KEYS) {
      if (k in val && val[k] != null) {
        const res = interpretTimeValue(val[k], now, respawnMs, true);
        if (res) return res;
      }
    }
    for (const k of READY_BOOL_KEYS) {
      if (typeof val[k] === "boolean") {
        return val[k] ? { kind: "ready" } : { kind: "cooling", readyAt: now + respawnMs };
      }
    }
    for (const k of DEPLETED_BOOL_KEYS) {
      if (typeof val[k] === "boolean") {
        return val[k] ? { kind: "cooling", readyAt: now + respawnMs } : { kind: "ready" };
      }
    }
    if (typeof val.status === "string") {
      const s = val.status.toLowerCase();
      if (s === "ready" || s === "available" || s === "spawned") return { kind: "ready" };
      if (s === "cooling" || s === "depleted" || s === "respawning") {
        return { kind: "cooling", readyAt: now + respawnMs };
      }
    }
    if (typeof val.state === "string") {
      const s = val.state.toLowerCase();
      if (s === "ready" || s === "available" || s === "spawned") return { kind: "ready" };
      if (s === "cooling" || s === "depleted" || s === "respawning") {
        return { kind: "cooling", readyAt: now + respawnMs };
      }
    }
  }

  return null;
}

function collectExtraSections(root, usedContainerKey) {
  if (!isPlainObject(root)) return [];
  const extras = [];
  for (const [k, v] of Object.entries(root)) {
    if (k === usedContainerKey) continue;
    const isKnownAux = KNOWN_AUX_SECTIONS.includes(k.toLowerCase());
    if (!isKnownAux && (typeof v !== "object" || v === null)) continue;
    if (Array.isArray(v)) {
      extras.push({ key: k, type: "array", count: v.length });
    } else if (isPlainObject(v)) {
      extras.push({ key: k, type: "object", count: Object.keys(v).length });
    } else if (isKnownAux) {
      extras.push({ key: k, type: "primitive", count: v == null ? 0 : 1 });
    }
  }
  return extras;
}

function findBestContainer(root, knownSet) {
  if (Array.isArray(root)) {
    return { key: "$root[]", data: root };
  }
  if (!isPlainObject(root)) return null;

  // Check well-known wrapper keys first
  for (const k of CONTAINER_KEYS) {
    if (k in root && (isPlainObject(root[k]) || Array.isArray(root[k]))) {
      return { key: k, data: root[k] };
    }
  }

  // Check nested `data` / `state` / `result`
  for (const wrap of ["data", "state", "result", "payload"]) {
    if (isPlainObject(root[wrap])) {
      const inner = root[wrap];
      for (const k of CONTAINER_KEYS) {
        if (k in inner && (isPlainObject(inner[k]) || Array.isArray(inner[k]))) {
          return { key: `${wrap}.${k}`, data: inner[k] };
        }
      }
      const innerMatches = Object.keys(inner).filter((key) => knownSet.has(key));
      if (innerMatches.length > 0) {
        return { key: wrap, data: inner };
      }
    }
  }

  // Check if root itself is a map of vein IDs
  const rootMatches = Object.keys(root).filter((key) => knownSet.has(key));
  if (rootMatches.length > 0) {
    return { key: "$root", data: root };
  }

  // Fallback: check any object value whose keys overlap knownSet
  for (const [k, v] of Object.entries(root)) {
    if (isPlainObject(v)) {
      const overlap = Object.keys(v).filter((sub) => knownSet.has(sub));
      if (overlap.length > 0) {
        return { key: k, data: v };
      }
    }
  }

  return null;
}

function extractVeinIdFromObject(obj) {
  for (const key of ["id", "vein", "vein_id", "veinId", "key", "name"]) {
    if (typeof obj[key] === "string" && obj[key].trim()) {
      return obj[key].trim();
    }
  }
  return null;
}

/**
 * Defensive universal parser for V2EX WORLD `/world/state` payloads and custom relays.
 */
export function parseWorldStateInput(rawInput, options) {
  const {
    knownVeinIds,
    veinToTunnel = {},
    coveredTunnels = [],
    allowEmptyInference = false,
    now = Date.now(),
    respawnMinutes = 60,
    source = "state-json"
  } = options;

  const knownSet = knownVeinIds instanceof Set ? knownVeinIds : new Set(knownVeinIds);
  const respawnMs = Math.max(1, respawnMinutes) * 60 * 1000;

  let root = rawInput;
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return {
        entries: [],
        recognizedCount: 0,
        readyInferredCount: 0,
        coolingCount: 0,
        readyExplicitCount: 0,
        unknownKeys: [],
        extraSections: [],
        sampleRecognized: [],
        detectedContainer: null,
        error: "输入内容为空，请粘贴 JSON 文本。"
      };
    }
    try {
      root = JSON.parse(trimmed);
    } catch (err) {
      return {
        entries: [],
        recognizedCount: 0,
        readyInferredCount: 0,
        coolingCount: 0,
        readyExplicitCount: 0,
        unknownKeys: [],
        extraSections: [],
        sampleRecognized: [],
        detectedContainer: null,
        error: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`
      };
    }
  }

  if (!root || (typeof root !== "object" && !Array.isArray(root))) {
    return {
      entries: [],
      recognizedCount: 0,
      readyInferredCount: 0,
      coolingCount: 0,
      readyExplicitCount: 0,
      unknownKeys: [],
      extraSections: [],
      sampleRecognized: [],
      detectedContainer: null,
      error: "JSON 顶层必须是对象或数组。"
    };
  }

  // Handle official error response cleanly
  if (isPlainObject(root) && root.error === "signin") {
    return {
      entries: [],
      recognizedCount: 0,
      readyInferredCount: 0,
      coolingCount: 0,
      readyExplicitCount: 0,
      unknownKeys: [],
      extraSections: [],
      sampleRecognized: [],
      detectedContainer: null,
      error: "检测到 {\"error\":\"signin\"}。请先在登录了 V2EX 的浏览器里打开官方 /world/state 链接，再复制页面返回的 JSON。"
    };
  }

  const container = findBestContainer(root, knownSet);
  const topUsedKey = container && !container.key.startsWith("$") ? container.key.split(".")[0] : null;
  const extraSections = collectExtraSections(root, topUsedKey);

  // Align relative/status checks to server clock `root.now` when provided
  let effectiveNow = now;
  if (isPlainObject(root) && typeof root.now === "number" && Number.isFinite(root.now)) {
    effectiveNow = root.now >= 1e12 ? root.now : root.now >= 1e9 ? root.now * 1000 : now;
  }

  const entryMap = new Map();
  const unknownKeys = [];
  let readyExplicitCount = 0;
  let coolingCount = 0;

  if (container) {
    const data = container.data;
    if (Array.isArray(data)) {
      for (const item of data) {
        if (!isPlainObject(item)) continue;
        const vid = extractVeinIdFromObject(item);
        if (!vid) continue;
        if (!knownSet.has(vid)) {
          if (unknownKeys.length < 30) unknownKeys.push(vid);
          continue;
        }
        const parsed = parseVeinValue(item, effectiveNow, respawnMs);
        if (!parsed) {
          if (unknownKeys.length < 30) unknownKeys.push(`${vid} (未识别时间字段)`);
          continue;
        }
        if (parsed.kind === "ready") {
          entryMap.set(vid, { veinId: vid, status: "ready", updatedAt: now, source });
          readyExplicitCount++;
        } else {
          entryMap.set(vid, { veinId: vid, status: "cooling", readyAt: parsed.readyAt, updatedAt: now, source });
          coolingCount++;
        }
      }
    } else if (isPlainObject(data)) {
      for (const [vid, val] of Object.entries(data)) {
        if (!knownSet.has(vid)) {
          if (unknownKeys.length < 30) unknownKeys.push(vid);
          continue;
        }
        const parsed = parseVeinValue(val, effectiveNow, respawnMs);
        if (!parsed) {
          if (unknownKeys.length < 30) unknownKeys.push(`${vid} (未识别时间字段)`);
          continue;
        }
        if (parsed.kind === "ready") {
          entryMap.set(vid, { veinId: vid, status: "ready", updatedAt: now, source });
          readyExplicitCount++;
        } else {
          entryMap.set(vid, { veinId: vid, status: "cooling", readyAt: parsed.readyAt, updatedAt: now, source });
          coolingCount++;
        }
      }
    }
  }

  // Guardrail: `/world/state` called WITHOUT `?tunnels=...` returns `"ore": {}` alongside boats/drops/tree.
  // Refuse to blindly infer every covered vein as "ready" when zero vein IDs were recognized.
  const recognizedCount = readyExplicitCount + coolingCount;
  let emptyOreWarning = false;
  if (
    Array.isArray(coveredTunnels) &&
    coveredTunnels.length > 0 &&
    container &&
    recognizedCount === 0 &&
    !allowEmptyInference
  ) {
    emptyOreWarning = true;
  }

  // Optional tunnel-scoped completion: veins inside coveredTunnels absent from cooling map are marked ready
  let readyInferredCount = 0;
  if (Array.isArray(coveredTunnels) && coveredTunnels.length > 0 && container && !emptyOreWarning) {
    const coveredSet = new Set(coveredTunnels);
    for (const vid of knownSet) {
      const tid = veinToTunnel[vid];
      if (!tid || !coveredSet.has(tid)) continue;
      if (!entryMap.has(vid)) {
        entryMap.set(vid, { veinId: vid, status: "ready", updatedAt: now, source, note: "矿道补全推断" });
        readyInferredCount++;
      }
    }
  }

  const entries = Array.from(entryMap.values());
  const sampleRecognized = entries.slice(0, 6).map((e) => ({
    veinId: e.veinId,
    status: e.status,
    ...(e.readyAt ? { readyAt: e.readyAt } : {})
  }));

  const report = {
    entries,
    recognizedCount,
    readyInferredCount,
    coolingCount,
    readyExplicitCount,
    unknownKeys,
    extraSections,
    sampleRecognized,
    detectedContainer: container ? container.key : null,
    ...(emptyOreWarning ? { emptyOreWarning: true } : {})
  };

  if (emptyOreWarning) {
    report.error =
      `检测到 "${container.key}" 为空（识别到 0 条矿脉）。官方 /world/state 接口必须携带 ?tunnels=... 参数才会返回矿脉冷却数据，否则会返回空的 "ore": {}。为避免把全部矿脉误标为「可挖取」，已拦截本次推断。请点击上方「打开官方 /world/state」链接重新获取。`;
  } else if (entries.length === 0 && extraSections.length === 0) {
    report.error =
      "未识别到任何已知矿脉 ID（如 aldanore-t1-v1）。你可以展开「原始结构诊断」查看字段，或确认粘贴的是 /world/state 返回的完整 JSON。";
  }

  return report;
}
