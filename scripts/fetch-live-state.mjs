import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

export const BATCHES = [
  ["aldanore-t1", "aldanore-t2", "aldanore-t3", "aldanore-t4", "aldanore-t5", "anarnore-t1", "anarnore-t2"],
  ["narondo-t1", "narondo-t2", "narondo-t3", "narondo-t4", "helkanore-t1", "helkanore-t2", "helkanore-t3", "helkanore-t4"]
];

export const COVERED_TUNNELS = BATCHES.flat();
const FORBIDDEN_TOKENS = ["PB3_SESSION", "cf_clearance", "A2O", "A2=", '"money":', '"balance":', '"passage":'];

// Exact 7-island bounds from worldSnapshot.json with a 600m coastal buffer for anchored boats
export const ISLAND_ID_SLUGS = {
  1: "aldanore",
  2: "laiquahresta",
  3: "anarnore",
  4: "ehtele",
  5: "narondo",
  6: "helkanore",
  7: "tol-lome"
};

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

/**
 * Strict allowlist sanitizer for /world/ferry.json + /world/ferry?island=1.
 * NEVER persists money, balance, passage tickets, or prices object.
 */
export function sanitizeFerryData(ferryStatic, ferryIsland1) {
  if (!ferryStatic || typeof ferryStatic !== "object") return null;
  const routes = Array.isArray(ferryStatic.routes)
    ? ferryStatic.routes
        .filter((r) => r && typeof r === "object" && typeof r.id === "string")
        .map((r) => ({
          id: String(r.id),
          model: typeof r.model === "string" ? r.model : "skarv",
          colour: typeof r.colour === "string" ? r.colour : "#2f7fc1",
          stops: Array.isArray(r.stops) ? r.stops.map((s) => String(s)) : [],
          seq: Array.isArray(r.seq) ? r.seq.map((s) => String(s)) : [],
          hulls: Number.isFinite(Number(r.hulls)) ? Number(r.hulls) : 1,
          cycle: Number.isFinite(Number(r.cycle)) ? Number(r.cycle) : 3840,
          offset: Number.isFinite(Number(r.offset)) ? Number(r.offset) : 0,
          legs: Array.isArray(r.legs) ? r.legs : []
        }))
    : [];

  const fares = {};
  if (ferryIsland1 && typeof ferryIsland1.fares === "object" && ferryIsland1.fares !== null) {
    for (const [routeId, destMap] of Object.entries(ferryIsland1.fares)) {
      if (!destMap || typeof destMap !== "object") continue;
      fares[routeId] = {};
      for (const [dest, val] of Object.entries(destMap)) {
        const num = Number(val);
        if (Number.isFinite(num)) fares[routeId][dest] = num;
      }
    }
  }

  return {
    epoch: Number.isFinite(Number(ferryStatic.epoch)) ? Number(ferryStatic.epoch) : 0,
    headway: Number.isFinite(Number(ferryStatic.headway)) ? Number(ferryStatic.headway) : 960,
    dwell: Number.isFinite(Number(ferryStatic.dwell)) ? Number(ferryStatic.dwell) : 120,
    routes,
    fares
  };
}

function sanitizeAirshipField(raw) {
  const f = raw && typeof raw.field === "object" ? raw.field : null;
  if (!f || typeof f.field !== "string") return null;
  const boarding =
    f.boarding && typeof f.boarding === "object"
      ? {
          ship: typeof f.boarding.ship === "string" ? f.boarding.ship : null,
          to: typeof f.boarding.to === "string" ? f.boarding.to : null,
          depart: Number.isFinite(Number(f.boarding.depart)) ? Number(f.boarding.depart) : null,
          grounded: Boolean(f.boarding.grounded)
        }
      : null;

  const departures = Array.isArray(f.departures)
    ? f.departures
        .filter((d) => d && typeof d === "object")
        .map((d) => ({
          k: d.k !== undefined ? String(d.k) : "",
          depart: Number.isFinite(Number(d.depart)) ? Number(d.depart) : 0,
          arrive: Number.isFinite(Number(d.arrive)) ? Number(d.arrive) : 0,
          to: typeof d.to === "string" ? d.to : "",
          ship: typeof d.ship === "string" ? d.ship : "",
          grounded: Boolean(d.grounded),
          island: typeof d.island === "string" ? d.island : f.field
        }))
    : [];

  return {
    island: String(f.field),
    fare: Number.isFinite(Number(f.fare)) ? Number(f.fare) : 30,
    boarding,
    departures
  };
}

/**
 * Strict allowlist sanitizer for /world/airship.json + ?island=1 + ?island=3.
 * NEVER persists money, balance, passage tickets, or raw price objects.
 */
export function sanitizeAirshipData(airshipStatic, field1Raw, field3Raw) {
  if (!airshipStatic || typeof airshipStatic !== "object") return null;
  const fieldsStatus = {};
  const f1 = sanitizeAirshipField(field1Raw);
  const f3 = sanitizeAirshipField(field3Raw);
  if (f1) fieldsStatus[f1.island] = f1;
  if (f3) fieldsStatus[f3.island] = f3;

  const allDepartures = [
    ...(f1?.departures ?? []),
    ...(f3?.departures ?? [])
  ];
  const anyGrounded =
    Boolean(f1?.boarding?.grounded) ||
    Boolean(f3?.boarding?.grounded) ||
    allDepartures.some((d) => d.grounded);

  return {
    epoch: Number.isFinite(Number(airshipStatic.epoch)) ? Number(airshipStatic.epoch) : 0,
    offset: Number.isFinite(Number(airshipStatic.offset)) ? Number(airshipStatic.offset) : 0,
    cycle: Number.isFinite(Number(airshipStatic.cycle)) ? Number(airshipStatic.cycle) : 1560,
    model: typeof airshipStatic.model === "string" ? airshipStatic.model : "halcyne",
    fields: Array.isArray(airshipStatic.fields) ? airshipStatic.fields.map((s) => String(s)) : ["aldanore", "anarnore"],
    weatherStatus: anyGrounded ? "grounded" : "clear",
    statusByField: fieldsStatus
  };
}

/**
 * Strict allowlist sanitizer for /world/shop.
 * NEVER persists user coins or payment structures.
 */
export function sanitizeShopData(shopRaw) {
  if (!shopRaw || typeof shopRaw !== "object") return null;
  const prices = {};
  if (shopRaw.prices && typeof shopRaw.prices === "object") {
    for (const [itemId, val] of Object.entries(shopRaw.prices)) {
      const p = val && typeof val === "object" ? Number(val.price) : Number(val);
      if (Number.isFinite(p)) prices[itemId] = p;
    }
  }

  const shops = {};
  if (shopRaw.shops && typeof shopRaw.shops === "object") {
    for (const [shopId, slots] of Object.entries(shopRaw.shops)) {
      if (!slots || typeof slots !== "object") continue;
      let soldCount = 0;
      let oldestSoldAt = null;
      let newestSoldAt = null;
      const shelfGroups = {};
      for (const [slotKey, tsVal] of Object.entries(slots)) {
        const ts = Number(tsVal);
        if (!Number.isFinite(ts) || ts <= 0) continue;
        soldCount++;
        if (oldestSoldAt === null || ts < oldestSoldAt) oldestSoldAt = ts;
        if (newestSoldAt === null || ts > newestSoldAt) newestSoldAt = ts;
        const prefix = slotKey.includes("-") ? slotKey.split("-")[0] : slotKey;
        shelfGroups[prefix] = (shelfGroups[prefix] || 0) + 1;
      }
      shops[shopId] = { soldCount, oldestSoldAt, newestSoldAt, shelfGroups };
    }
  }

  return {
    restockHour:
      typeof shopRaw.restockHour === "number" && Number.isFinite(shopRaw.restockHour)
        ? Number(shopRaw.restockHour.toFixed(4))
        : null,
    prices,
    shops
  };
}

/**
 * Strict zero-PII allowlist sanitizer for GET /world/wares.
 * Extracts ONLY item buy/sell/stock numbers. NEVER persists money, balance, coins,
 * passage, owner, username, member, bag, or inventory fields.
 */
export function sanitizeWaresData(waresRaw) {
  if (!waresRaw || typeof waresRaw !== "object") return null;
  const items = {};
  const ensureItem = (rawKey) => {
    const id = String(rawKey).trim();
    if (!id) return null;
    if (!items[id]) items[id] = { buy: null, sell: null, stock: null };
    return items[id];
  };
  const toNum = (v) => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return null;
  };
  const ingestEntry = (key, val) => {
    const rec = ensureItem(key);
    if (!rec) return;
    if (typeof val === "number" || typeof val === "string") {
      const n = toNum(val);
      if (n !== null && rec.buy === null) rec.buy = n;
      return;
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) return;
    const buy = toNum(val.buy ?? val.buyPrice ?? val.buy_price ?? val.bid ?? val.adaBuy ?? val.ada_buy);
    const sell = toNum(val.sell ?? val.sellPrice ?? val.sell_price ?? val.ask ?? val.price ?? val.cost);
    const stock = toNum(val.stock ?? val.qty ?? val.count ?? val.amount ?? val.available);
    if (buy !== null) rec.buy = buy;
    if (sell !== null) rec.sell = sell;
    if (stock !== null) rec.stock = stock;
  };

  const ingestCollection = (col, forcedField = null) => {
    if (!col || typeof col !== "object") return;
    if (Array.isArray(col)) {
      for (const el of col) {
        if (!el || typeof el !== "object") continue;
        const id = el.id ?? el.item ?? el.key ?? el.code ?? el.name;
        if (!id || typeof id === "object") continue;
        if (forcedField) {
          const rec = ensureItem(id);
          const n = toNum(el[forcedField] ?? el.price ?? el.value ?? el.amount);
          if (rec && n !== null) rec[forcedField] = n;
        } else {
          ingestEntry(id, el);
        }
      }
      return;
    }
    for (const [k, v] of Object.entries(col)) {
      if (forcedField) {
        const rec = ensureItem(k);
        const n = v && typeof v === "object" ? toNum(v[forcedField] ?? v.price ?? v.value) : toNum(v);
        if (rec && n !== null) rec[forcedField] = n;
      } else {
        ingestEntry(k, v);
      }
    }
  };

  // Probe standard container keys
  let foundContainer = false;
  if (waresRaw.items && typeof waresRaw.items === "object") {
    ingestCollection(waresRaw.items);
    foundContainer = true;
  }
  if (waresRaw.wares && typeof waresRaw.wares === "object") {
    ingestCollection(waresRaw.wares);
    foundContainer = true;
  }
  if (waresRaw.prices && typeof waresRaw.prices === "object") {
    ingestCollection(waresRaw.prices);
    foundContainer = true;
  }
  if (waresRaw.buy && typeof waresRaw.buy === "object") {
    ingestCollection(waresRaw.buy, "buy");
    foundContainer = true;
  }
  if (waresRaw.sell && typeof waresRaw.sell === "object") {
    ingestCollection(waresRaw.sell, "sell");
    foundContainer = true;
  }

  // Fallback if top-level itself is an array or map of items
  if (!foundContainer) {
    if (Array.isArray(waresRaw)) {
      ingestCollection(waresRaw);
    } else {
      for (const [k, v] of Object.entries(waresRaw)) {
        if (SENSITIVE_KEY_RE.test(k) || /^(bag|inventory|money|passage|error|message|ok|now|day|hour)$/i.test(k)) continue;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          const buy = toNum(v.buy ?? v.buyPrice ?? v.bid ?? v.adaBuy);
          const sell = toNum(v.sell ?? v.sellPrice ?? v.ask ?? v.price);
          const stock = toNum(v.stock ?? v.qty ?? v.count);
          if (buy !== null || sell !== null || stock !== null) {
            ingestEntry(k, v);
          }
        }
      }
    }
  }

  const rawCount = Object.keys(items).length;
  if (rawCount === 0) return null;
  return { items, rawCount };
}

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

function round2(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Strict allowlist sanitizer for WORLD 0.126.15 dynamic `data.veins`.
 * Keeps ONLY geometry + depleted/stage fields; computes aggregate stats.
 */
export function sanitizeDynamicVeins(rawVeinsByTunnel) {
  const dynamicVeins = {};
  const byStage = {};
  let total = 0;
  let active = 0;
  let depleted = 0;
  let soon = 0;
  let tunnelsCovered = 0;

  if (!rawVeinsByTunnel || typeof rawVeinsByTunnel !== "object" || Array.isArray(rawVeinsByTunnel)) {
    return {
      dynamicVeins,
      dynamicVeinStats: { total: 0, active: 0, depleted: 0, soon: 0, tunnelsCovered: 0, byStage }
    };
  }

  for (const [tunnelId, rawList] of Object.entries(rawVeinsByTunnel)) {
    if (!Array.isArray(rawList)) continue;
    const seen = new Map();
    for (const v of rawList) {
      if (!v || typeof v !== "object") continue;
      if (typeof v.id !== "string" || !v.id.trim()) continue;
      const id = v.id.trim();
      const isDepleted = Boolean(v.depleted);
      const depletedRaw =
        typeof v.depleted === "number" && Number.isFinite(v.depleted) ? v.depleted : null;
      const stage =
        (typeof v.stage === "number" && Number.isFinite(v.stage)) || typeof v.stage === "string"
          ? v.stage
          : null;
      seen.set(id, {
        id,
        tunnelId,
        x: round2(v.x),
        y: round2(v.y),
        z: round2(v.z),
        yaw: round2(v.yaw),
        depleted: isDepleted,
        depletedRaw,
        stage
      });
    }
    const list = Array.from(seen.values());
    if (list.length > 0) {
      dynamicVeins[tunnelId] = list;
      tunnelsCovered++;
      for (const item of list) {
        total++;
        if (item.stage !== null && String(item.stage).trim() !== "") {
          const sk = String(item.stage).trim();
          byStage[sk] = (byStage[sk] || 0) + 1;
        }
        if (item.depleted) {
          depleted++;
          if (String(item.stage ?? "").toLowerCase() === "soon") {
            soon++;
          }
        } else {
          active++;
        }
      }
    }
  }

  return {
    dynamicVeins,
    dynamicVeinStats: { total, active, depleted, soon, tunnelsCovered, byStage }
  };
}

/**
 * Strictly anonymized island-level count summary for signs, tents, billboards, and hearths.
 * Deduplicates by id or rounded (x, z). NEVER stores text, owner, image URLs, or coords.
 */
export function summarizeStructures(signs, tents, billboards, hearths = []) {
  const byIsland = {};
  const ensureBucket = (slug) => {
    if (!byIsland[slug]) {
      byIsland[slug] = { signs: 0, tents: 0, billboards: 0, hearths: 0 };
    }
    return byIsland[slug];
  };

  const toList = (raw) => {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object") return Object.values(raw);
    return [];
  };

  const countKind = (items, field) => {
    const dedup = new Map();
    for (const it of toList(items)) {
      if (!it || typeof it !== "object") continue;
      const x = Number(it.x);
      const z = Number(it.z);
      const key =
        it.id !== undefined && it.id !== null && String(it.id).trim() !== ""
          ? `id:${String(it.id).trim()}`
          : `pos:${Number.isFinite(x) ? Math.round(x) : "na"}:${Number.isFinite(z) ? Math.round(z) : "na"}`;
      if (!dedup.has(key)) {
        dedup.set(key, { x, z });
      }
    }
    let count = 0;
    for (const pos of dedup.values()) {
      count++;
      const slug = classifyBoatIsland(pos.x, pos.z);
      ensureBucket(slug)[field]++;
    }
    return count;
  };

  return {
    signs: countKind(signs, "signs"),
    tents: countKind(tents, "tents"),
    billboards: countKind(billboards, "billboards"),
    hearths: countKind(hearths, "hearths"),
    byIsland
  };
}

const CANONICAL_LOT_ID_RE = /^[a-z-]+-l\d+$/i;

function extractOwnerHandle(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  if (typeof val === "object") {
    const candidate =
      val.owner ??
      val.owner_id ??
      val.ownerId ??
      val.member ??
      val.member_id ??
      val.memberId ??
      val.user ??
      val.user_id ??
      val.userId ??
      val.username ??
      val.handle ??
      val.name;
    if (candidate !== null && candidate !== undefined && typeof candidate !== "object") {
      const s = String(candidate).trim();
      return s ? s : null;
    }
  }
  return null;
}

function extractNumericPrice(val) {
  if (typeof val === "number" && Number.isFinite(val) && val >= 0) return val;
  if (val && typeof val === "object") {
    const p = Number(val.price ?? val.cost ?? val.amount);
    if (Number.isFinite(p) && p >= 0) return p;
  }
  return null;
}

/**
 * Strict allowlist sanitizer for GET /world/lots/{1..7}.
 * NEVER persists owner IDs, usernames, member handles, money, balance, or passage tickets.
 * Multiplicity metrics (uniqueOwners, maxLotsPerOwner, multiLotOwners) are computed in memory only.
 */
export function sanitizeLotsData(islandPayloads = {}) {
  const byIsland = {};
  const claimedSet = new Set();
  const prices = {};
  const byCoord = {};
  // Ephemeral in-memory map — NEVER serialized
  const ownerCounts = new Map();

  let total = 0;
  let claimed = 0;
  let available = 0;
  let ruleLimit = null;
  let hasNonCanonicalCoords = false;

  const trackOwner = (handle) => {
    if (!handle) return;
    ownerCounts.set(handle, (ownerCounts.get(handle) || 0) + 1);
  };

  for (const [islandIdStr, raw] of Object.entries(islandPayloads || {})) {
    const islandId = Number(islandIdStr);
    const slug = ISLAND_ID_SLUGS[islandId];
    if (!slug || !raw || typeof raw !== "object") continue;

    if (ruleLimit === null) {
      const lim = raw.maxLots ?? raw.max_lots ?? raw.claimLimit ?? raw.claim_limit ?? raw.limit;
      if (typeof lim === "number" && Number.isFinite(lim) && lim > 0) {
        ruleLimit = lim;
      }
    }

    const rawLots = Array.isArray(raw.lots)
      ? raw.lots
      : Array.isArray(raw)
        ? raw
        : [];
    const rawPrices = raw.prices && typeof raw.prices === "object" && !Array.isArray(raw.prices) ? raw.prices : {};
    const rawClaims = raw.claims;

    // Build ephemeral claim map for this island keyed by stringified lot id
    const claimByKey = new Map();
    if (Array.isArray(rawClaims)) {
      for (const c of rawClaims) {
        if (!c || typeof c !== "object") continue;
        const cid = c.id ?? c.lot_id ?? c.lotId ?? c.lot;
        if (cid === null || cid === undefined) continue;
        const key = String(cid).trim();
        if (!key) continue;
        claimByKey.set(key, c);
      }
    } else if (rawClaims && typeof rawClaims === "object") {
      for (const [k, v] of Object.entries(rawClaims)) {
        if (v !== null && v !== undefined && v !== false) {
          claimByKey.set(String(k).trim(), v);
        }
      }
    }

    const seenLotKeys = new Set();
    let islTotal = 0;
    let islClaimed = 0;
    const availPrices = [];

    const recordLot = (rawKey, lotObj) => {
      const key = String(rawKey).trim();
      if (!key || seenLotKeys.has(key)) return;
      seenLotKeys.add(key);

      const isCanonical = CANONICAL_LOT_ID_RE.test(key);
      const claimVal = claimByKey.get(key);
      const ownerFromLot = lotObj ? extractOwnerHandle(lotObj) : null;
      const ownerFromClaim = extractOwnerHandle(claimVal);
      const ownerHandle = ownerFromClaim ?? ownerFromLot;
      const isClaimed =
        claimVal !== undefined ||
        Boolean(lotObj?.claimed) ||
        Boolean(lotObj?.sold) ||
        ownerHandle !== null;

      let price = extractNumericPrice(rawPrices[key]);
      if (price === null && lotObj) {
        price = extractNumericPrice(lotObj.price ?? lotObj.cost ?? lotObj.value);
      }

      islTotal++;
      if (isClaimed) {
        islClaimed++;
        trackOwner(ownerHandle);
      } else if (price !== null) {
        availPrices.push(price);
      }

      if (isCanonical) {
        if (isClaimed) claimedSet.add(key);
        if (price !== null) prices[key] = price;
      } else {
        const lx = lotObj ? Number(lotObj.x) : NaN;
        const lz = lotObj ? Number(lotObj.z) : NaN;
        if (Number.isFinite(lx) && Number.isFinite(lz)) {
          hasNonCanonicalCoords = true;
          byCoord[`${Math.round(lx)},${Math.round(lz)}`] = {
            claimed: isClaimed,
            price,
            id: key
          };
        } else if (isClaimed) {
          claimedSet.add(key);
        }
        if (!Number.isFinite(lx) && price !== null) {
          prices[key] = price;
        }
      }
    };

    for (let i = 0; i < rawLots.length; i++) {
      const item = rawLots[i];
      if (!item || typeof item !== "object") continue;
      const id = item.id ?? item.lot_id ?? item.lotId ?? item.code ?? `${slug}-idx${i}`;
      recordLot(id, item);
    }

    // Handle islands where raw.lots is empty or missing a key listed in raw.claims/raw.prices
    for (const k of claimByKey.keys()) {
      if (!seenLotKeys.has(k)) {
        const claimVal = claimByKey.get(k);
        recordLot(k, claimVal && typeof claimVal === "object" ? claimVal : null);
      }
    }
    for (const k of Object.keys(rawPrices)) {
      if (!seenLotKeys.has(k)) {
        recordLot(k, null);
      }
    }

    const islAvailable = Math.max(0, islTotal - islClaimed);
    const minAvailablePrice = availPrices.length > 0 ? Math.min(...availPrices) : null;
    const maxAvailablePrice = availPrices.length > 0 ? Math.max(...availPrices) : null;
    const avgAvailablePrice =
      availPrices.length > 0
        ? Math.round(availPrices.reduce((sum, p) => sum + p, 0) / availPrices.length)
        : null;

    byIsland[slug] = {
      total: islTotal,
      claimed: islClaimed,
      available: islAvailable,
      minAvailablePrice,
      avgAvailablePrice,
      maxAvailablePrice
    };

    total += islTotal;
    claimed += islClaimed;
    available += islAvailable;
  }

  let maxLotsPerOwner = 0;
  let multiLotOwners = 0;
  for (const count of ownerCounts.values()) {
    if (count > maxLotsPerOwner) maxLotsPerOwner = count;
    if (count >= 2) multiLotOwners++;
  }

  const out = {
    total,
    claimed,
    available,
    uniqueOwners: ownerCounts.size,
    maxLotsPerOwner,
    multiLotOwners,
    ruleLimit,
    byIsland,
    claimedIds: Array.from(claimedSet).sort(),
    prices
  };
  if (hasNonCanonicalCoords) {
    out.byCoord = byCoord;
  }
  return out;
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

export function classifyFetchError(status, text = "") {
  const trimmed = String(text ?? "").trim();
  if (status === 409) {
    let isElsewhere = /"error"\s*:\s*"elsewhere"/i.test(trimmed) || trimmed.toLowerCase().includes("elsewhere");
    if (!isElsewhere && trimmed.startsWith("{")) {
      try {
        const j = JSON.parse(trimmed);
        if (j && j.error === "elsewhere") isElsewhere = true;
      } catch {
        // Ignore parse error
      }
    }
    if (isElsewhere) {
      return {
        code: "409_elsewhere",
        message: "HTTP 409 (elsewhere): 账号当前在游戏页面在线或旧 Cookie 会话已被顶掉"
      };
    }
  }
  if (status === 403 && trimmed.startsWith("{")) {
    try {
      const j = JSON.parse(trimmed);
      if (j.error === "signin" || j.error === "2fa") {
        return {
          code: `403_${j.error}`,
          message: `HTTP 403 (${j.error}): Cookie 已失效或缺少 A2O（2FA 验证），请重新抓包并更新 GitHub Secret V2EX_WORLD_COOKIE。`
        };
      }
    } catch {
      // Ignore parse error
    }
  }
  if (status === 403 && (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html") || /cloudflare|cf-challenge/i.test(trimmed))) {
    return {
      code: "403_cloudflare",
      message: "HTTP 403 (Cloudflare 校验): 云端运行环境 IP 触发了 Cloudflare 拦截，请改用 workers/state-relay/（Cloudflare Workers 边缘节点）或本地同步。"
    };
  }
  return {
    code: `http_${status}`,
    message: `HTTP ${status} 请求失败: ${trimmed.slice(0, 180)}`
  };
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
    const classified = classifyFetchError(res.status, text);
    const err = new Error(classified.message);
    err.code = classified.code;
    throw err;
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`返回内容不是合法 JSON: ${err.message}`);
  }
  return data;
}

async function fetchJsonOptional(endpoint, cookie) {
  const res = await fetch(`https://edge.v2ex.com${endpoint}`, {
    headers: {
      Accept: "application/json",
      Origin: "https://edge.v2ex.com",
      Referer: "https://edge.v2ex.com/world/",
      "User-Agent": UA,
      Cookie: cookie
    }
  });
  if (!res.ok) {
    throw new Error(`${endpoint} HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchWorldServices(cookie, fallback) {
  const prev = fallback && typeof fallback === "object" ? fallback : { ferry: null, airship: null, shop: null, wares: null };
  let ferry = prev.ferry ?? null;
  let airship = prev.airship ?? null;
  let shop = prev.shop ?? null;
  let wares = prev.wares ?? null;

  try {
    const [ferryStatic, ferryIsland1] = await Promise.all([
      fetchJsonOptional("/world/ferry.json", cookie),
      fetchJsonOptional("/world/ferry?island=1", cookie)
    ]);
    const cleaned = sanitizeFerryData(ferryStatic, ferryIsland1);
    if (cleaned) ferry = cleaned;
  } catch (err) {
    console.warn(`[WARN] ferry sync skipped: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const [airshipStatic, field1, field3] = await Promise.all([
      fetchJsonOptional("/world/airship.json", cookie),
      fetchJsonOptional("/world/airship?island=1", cookie),
      fetchJsonOptional("/world/airship?island=3", cookie)
    ]);
    const cleaned = sanitizeAirshipData(airshipStatic, field1, field3);
    if (cleaned) airship = cleaned;
  } catch (err) {
    console.warn(`[WARN] airship sync skipped: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const shopRaw = await fetchJsonOptional("/world/shop", cookie);
    try {
      console.log("[SHOP_SCHEMA]", JSON.stringify(summarizeSchema(shopRaw)));
    } catch {
      // Non-fatal schema probe
    }
    const cleaned = sanitizeShopData(shopRaw);
    if (cleaned) shop = cleaned;
  } catch (err) {
    console.warn(`[WARN] shop sync skipped: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const waresRaw = await fetchJsonOptional("/world/wares", cookie);
    try {
      console.log("[WARES_SCHEMA]", JSON.stringify(summarizeSchema(waresRaw)));
    } catch {
      // Non-fatal schema probe
    }
    const cleaned = sanitizeWaresData(waresRaw);
    if (cleaned) wares = cleaned;
  } catch (err) {
    console.warn(`[WARN] wares sync skipped: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { ferry, airship, shop, wares };
}

async function fetchLotsMarket(cookie, prevLotMarket) {
  const islandIds = Object.keys(ISLAND_ID_SLUGS).map(Number);
  const results = await Promise.allSettled(
    islandIds.map((id) => fetchJsonOptional(`/world/lots/${id}`, cookie))
  );

  const islandPayloads = {};
  let succeeded = 0;
  for (let i = 0; i < islandIds.length; i++) {
    const res = results[i];
    if (res.status === "fulfilled" && res.value && typeof res.value === "object") {
      islandPayloads[islandIds[i]] = res.value;
      succeeded++;
    } else if (res.status === "rejected") {
      console.warn(`[WARN] lots/${islandIds[i]} sync skipped: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`);
    }
  }

  if (succeeded === 0) {
    return prevLotMarket ?? null;
  }

  if (islandPayloads[1]) {
    try {
      console.log("[LOTS_SCHEMA]", JSON.stringify(summarizeSchema(islandPayloads[1])));
    } catch {
      // Non-fatal schema probe
    }
  }

  return sanitizeLotsData(islandPayloads);
}

function stableOreFingerprint(obj) {
  const ore = obj?.ore || {};
  const keys = Object.keys(ore).sort();
  const shopSold = Object.values(obj?.worldServices?.shop?.shops || {}).reduce(
    (sum, s) => sum + (Number(s?.soldCount) || 0),
    0
  );
  const dynVeins = obj?.dynamicVeins || {};
  const dynDigest = Object.keys(dynVeins)
    .sort()
    .map((tid) => [
      tid,
      (dynVeins[tid] || []).map((v) => `${v.id}:${v.depleted ? 1 : 0}:${v.stage ?? ""}`)
    ]);
  const ss = obj?.structureSummary;
  const waresItems = obj?.worldServices?.wares?.items || {};
  const waresDigest = Object.keys(waresItems)
    .sort()
    .map((k) => [k, waresItems[k]?.buy ?? null, waresItems[k]?.sell ?? null]);
  return JSON.stringify({
    ore: keys.map((k) => [k, ore[k]?.respawnAt ?? ore[k]?.depletedAt ?? ore[k]]),
    gold: obj?.gold || {},
    boats: obj?.boatSummary?.total ?? 0,
    airshipWeather: obj?.worldServices?.airship?.weatherStatus ?? null,
    shopSold,
    waresCount: obj?.worldServices?.wares?.rawCount ?? 0,
    waresDigest,
    dynamicVeinStats: obj?.dynamicVeinStats ?? null,
    dynDigest,
    structures: ss ? [ss.signs, ss.tents, ss.billboards, ss.hearths ?? 0] : null,
    lotsClaimed: obj?.lotMarket?.claimed ?? null,
    syncHealthCode: obj?.syncHealth?.code ?? null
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

  let allOre = {};
  let allGold = {};
  const allBoats = [];
  const allVeinsRaw = {};
  const allSigns = [];
  const allTents = [];
  const allBillboards = [];
  const allHearths = [];
  let probeTopKeys = [];
  let serverNow = null;
  let mineCount = 0;
  let stateSkipped409 = false;
  let syncHealth = null;

  try {
    for (let i = 0; i < BATCHES.length; i++) {
      const data = await fetchBatch(BATCHES[i], cookie);
      if (i === 0 && data && typeof data === "object") {
        probeTopKeys = Object.keys(data).slice(0, 20);
      }
      const ore = data?.ore && typeof data.ore === "object" ? data.ore : {};
      const gold = data?.gold && typeof data.gold === "object" ? data.gold : {};
      if (data?.veins && typeof data.veins === "object" && !Array.isArray(data.veins)) {
        Object.assign(allVeinsRaw, data.veins);
      }
      if (Array.isArray(data?.signs)) allSigns.push(...data.signs);
      if (Array.isArray(data?.tents)) allTents.push(...data.tents);
      if (Array.isArray(data?.billboards)) allBillboards.push(...data.billboards);
      if (Array.isArray(data?.hearths)) allHearths.push(...data.hearths);
      else if (data?.hearths && typeof data.hearths === "object") allHearths.push(...Object.values(data.hearths));
      if (Array.isArray(data?.mine)) mineCount += data.mine.length;
      else if (data?.mine && typeof data.mine === "object") mineCount += Object.keys(data.mine).length;
      Object.assign(allOre, ore);
      Object.assign(allGold, gold);
      if (Array.isArray(data?.boats)) {
        allBoats.push(...data.boats);
      }
      if (typeof data?.now === "number" && Number.isFinite(data.now)) {
        serverNow = data.now;
      }
      console.log(
        `Batch ${i + 1} (${BATCHES[i].length} tunnels): cooling=${Object.keys(ore).length}, dynamicVeinTunnels=${data?.veins && typeof data.veins === "object" ? Object.keys(data.veins).length : 0}, gold=${Object.keys(gold).length}`
      );
    }
  } catch (err) {
    if (err?.code === "409_elsewhere") {
      stateSkipped409 = true;
      console.warn(`[WARN] /world/state skipped (409_elsewhere): ${err.message}`);
      syncHealth = {
        ok: false,
        code: "409_elsewhere",
        checkedAt: Date.now(),
        message: "账号当前在游戏页面在线或旧 Cookie 会话已被顶掉（HTTP 409 elsewhere），云端矿脉抓取暂时跳过；可在页面点「手动粘贴最新」或关闭游戏页/更新 V2EX_WORLD_COOKIE"
      };
    } else {
      throw err;
    }
  }

  let nowSec;
  let nowMs;
  let dynamicVeins;
  let dynamicVeinStats;
  let structureSummary;
  let mineMode;
  let heatHistory;
  let tunnelHeat;
  let goldHistory;
  let boatSummary;

  if (stateSkipped409) {
    nowSec = typeof prevState?.serverNow === "number" && Number.isFinite(prevState.serverNow) ? prevState.serverNow : Date.now() / 1000;
    nowMs = typeof prevState?.syncedAt === "number" && Number.isFinite(prevState.syncedAt) ? prevState.syncedAt : Math.round(nowSec * 1000);
    mineMode = prevState?.mineMode ?? "dynamic-v0126";
    mineCount = typeof prevState?.mineCount === "number" && Number.isFinite(prevState.mineCount) ? prevState.mineCount : 0;
    allOre = prevState?.ore && typeof prevState.ore === "object" ? prevState.ore : {};
    dynamicVeins = prevState?.dynamicVeins && typeof prevState.dynamicVeins === "object" ? prevState.dynamicVeins : {};
    dynamicVeinStats = prevState?.dynamicVeinStats ?? { total: 0, active: 0, depleted: 0, soon: 0, tunnelsCovered: 0, byStage: {} };
    structureSummary = prevState?.structureSummary ?? { signs: 0, tents: 0, billboards: 0, hearths: 0, byIsland: {} };
    allGold = prevState?.gold && typeof prevState.gold === "object" ? prevState.gold : {};
    goldHistory = Array.isArray(prevState?.goldHistory) ? prevState.goldHistory : [];
    heatHistory = prevState?.heatHistory && typeof prevState.heatHistory === "object" ? prevState.heatHistory : {};
    tunnelHeat = prevState?.tunnelHeat && typeof prevState.tunnelHeat === "object" ? prevState.tunnelHeat : {};
    boatSummary = prevState?.boatSummary ?? { total: 0, anchored: 0, sailing: 0, byIsland: {} };
  } else {
    nowSec = serverNow ?? Date.now() / 1000;
    nowMs = Math.round(nowSec * 1000);
    const sanitizedDyn = sanitizeDynamicVeins(allVeinsRaw);
    dynamicVeins = sanitizedDyn.dynamicVeins;
    dynamicVeinStats = sanitizedDyn.dynamicVeinStats;
    structureSummary = summarizeStructures(allSigns, allTents, allBillboards, allHearths);
    mineMode = Object.keys(allOre).length === 0 ? "dynamic-v0126" : "legacy";
    syncHealth = { ok: true, code: "ok", checkedAt: nowMs, message: "云端同步正常" };

    // Compact zero-PII probe log showing ONLY sanitized vein samples and structure counts
    const sampleVeins = [];
    for (const list of Object.values(dynamicVeins)) {
      for (const v of list) {
        sampleVeins.push(v);
        if (sampleVeins.length >= 2) break;
      }
      if (sampleVeins.length >= 2) break;
    }
    console.log(
      "[VEINS_0126]",
      JSON.stringify({
        topKeys: probeTopKeys,
        veinTunnels: Object.keys(dynamicVeins).length,
        dynamicVeinStats,
        sampleVeins,
        structureSummary: {
          signs: structureSummary.signs,
          tents: structureSummary.tents,
          billboards: structureSummary.billboards,
          hearths: structureSummary.hearths
        }
      })
    );

    let baseHeatHistory = prevState?.heatHistory;
    if (!baseHeatHistory || typeof baseHeatHistory !== "object" || Object.keys(baseHeatHistory).length === 0) {
      baseHeatHistory = backfillHeatHistoryFromGit();
      console.log(`Backfilled heatHistory from git: tunnels=${Object.keys(baseHeatHistory).length}`);
    }
    heatHistory = updateHeatHistory(prevState?.ore, allOre, baseHeatHistory);
    tunnelHeat = buildTunnelHeat(heatHistory);
    goldHistory = updateGoldHistory(prevState?.goldHistory, allGold, nowMs);
    boatSummary = summarizeBoats(allBoats);
  }

  const [worldServices, lotMarket] = await Promise.all([
    fetchWorldServices(cookie, prevState?.worldServices),
    fetchLotsMarket(cookie, prevState?.lotMarket)
  ]);

  // Strict allowlist: NEVER persist personal fields, usernames, boat titles, lot owners, sign text, billboard URLs, exact player coords, money/balance, or cookies
  const sanitized = {
    syncedAt: nowMs,
    serverNow: nowSec,
    mineMode,
    mineCount,
    coveredTunnels: COVERED_TUNNELS,
    ore: allOre,
    dynamicVeins,
    dynamicVeinStats,
    structureSummary,
    gold: allGold,
    goldHistory,
    heatHistory,
    tunnelHeat,
    boatSummary,
    worldServices,
    lotMarket,
    syncHealth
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
    `Updated ${outPath}: mode=${mineMode}, cooling=${coolingCount}, dynamicVeins=${dynamicVeinStats.total}(active=${dynamicVeinStats.active},depleted=${dynamicVeinStats.depleted}), structures=(s=${structureSummary.signs},t=${structureSummary.tents},b=${structureSummary.billboards}), lotsClaimed=${lotMarket?.claimed ?? "na"}/${lotMarket?.total ?? "na"}, gold=${Object.keys(allGold).length}, boats=${boatSummary.total}, ferryRoutes=${worldServices.ferry?.routes?.length ?? 0}, airshipWeather=${worldServices.airship?.weatherStatus ?? "none"}, heatTunnels=${Object.keys(tunnelHeat).length}, serverNow=${nowSec}, dataChanged=${dataChanged}`
  );
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `data_changed=${dataChanged}\ncooling=${coolingCount}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  });
}
