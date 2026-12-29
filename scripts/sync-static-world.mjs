import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../src/data/worldSnapshot.json");
const LOTS_OUT_PATH = path.resolve(__dirname, "../src/data/lotsSnapshot.json");
const BASE_URL = "https://world-assets.v2ex.co/world-assets/data/1";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function dist2(x1, z1, x2, z2) {
  return Math.hypot(x1 - x2, z1 - z2);
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json"
    }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

function computeVeinDepthAlongPath(pathPts, vein) {
  if (!Array.isArray(pathPts) || pathPts.length === 0) return 0;
  // Cumulative distances along polyline segments
  const cum = [0];
  for (let i = 1; i < pathPts.length; i++) {
    cum.push(cum[i - 1] + dist3(pathPts[i - 1], pathPts[i]));
  }
  // Project vein onto nearest segment for accurate tunnel depth
  let bestDistSq = Infinity;
  let bestAlong = 0;
  for (let i = 0; i < pathPts.length - 1; i++) {
    const a = pathPts[i];
    const b = pathPts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const segLenSq = dx * dx + dz * dz;
    let t = 0;
    if (segLenSq > 0) {
      t = ((vein.x - a[0]) * dx + (vein.z - a[2]) * dz) / segLenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const px = a[0] + dx * t;
    const pz = a[2] + dz * t;
    const dSq = (vein.x - px) ** 2 + (vein.z - pz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestAlong = cum[i] + (cum[i + 1] - cum[i]) * t;
    }
  }
  return round1(Math.max(bestAlong, 0.1));
}

async function main() {
  console.log("Fetching manifest from", `${BASE_URL}/manifest.json`);
  const manifest = await fetchJson(`${BASE_URL}/manifest.json`);

  const islands = manifest.islands.map((isl) => ({
    id: isl.id,
    slug: isl.slug,
    name: isl.name,
    meaning: isl.meaning,
    biome: isl.biome,
    center: isl.center,
    extent: isl.extent,
    peak: isl.peak,
    top: isl.top,
    bounds: isl.bounds,
    harbour: isl.harbour,
    tunnels: Array.isArray(isl.tunnels) ? isl.tunnels : [],
    counts: isl.counts
  }));

  const tunnelIds = islands.flatMap((isl) => isl.tunnels);
  const tunnels = [];
  const veins = [];

  for (const tid of tunnelIds) {
    console.log("Fetching tunnel", tid);
    const raw = await fetchJson(`${BASE_URL}/tunnels/${tid}.json`);
    const pathPts = Array.isArray(raw.path)
      ? raw.path.map((p) => [round2(p[0]), round2(p[1]), round2(p[2])])
      : [];
    let length = 0;
    for (let i = 1; i < pathPts.length; i++) {
      length += dist3(pathPts[i - 1], pathPts[i]);
    }
    length = round1(length);

    const island = islands.find((i) => i.id === raw.island);
    const shortTunnel = tid.includes("-") ? tid.split("-").pop().toUpperCase() : tid.toUpperCase();

    const tunnelVeins = (raw.veins || []).map((v, idx) => {
      const depth = computeVeinDepthAlongPath(pathPts, v);
      const shortNum = idx + 1;
      return {
        id: v.id,
        tunnelId: tid,
        islandId: raw.island,
        islandSlug: island ? island.slug : String(raw.island),
        label: `${shortTunnel}-v${shortNum}`,
        order: shortNum,
        x: round2(v.x),
        y: round2(v.y),
        z: round2(v.z),
        yaw: round2(v.yaw ?? 0),
        item: v.item || "iron_ore",
        depth
      };
    });

    tunnels.push({
      id: tid,
      short: shortTunnel,
      islandId: raw.island,
      islandSlug: island ? island.slug : String(raw.island),
      kind: raw.kind || "mine",
      mouth: {
        x: round2(raw.mouth.x),
        y: round2(raw.mouth.y),
        z: round2(raw.mouth.z),
        yaw: round2(raw.mouth.yaw ?? 0)
      },
      width: raw.width ?? 5,
      height: raw.height ?? 4,
      length,
      veinCount: tunnelVeins.length,
      path: pathPts,
      veinIds: tunnelVeins.map((v) => v.id)
    });

    veins.push(...tunnelVeins);
  }

  // Compute mouth-to-mouth straight-line distances per mining island
  const tunnelDistances = {};
  for (const isl of islands) {
    if (isl.tunnels.length < 2) continue;
    const islTunnels = tunnels.filter((t) => t.islandId === isl.id);
    const pairs = [];
    for (let i = 0; i < islTunnels.length; i++) {
      for (let j = i + 1; j < islTunnels.length; j++) {
        const a = islTunnels[i];
        const b = islTunnels[j];
        pairs.push({
          from: a.id,
          to: b.id,
          fromShort: a.short,
          toShort: b.short,
          distance: round1(dist2(a.mouth.x, a.mouth.z, b.mouth.x, b.mouth.z))
        });
      }
    }
    tunnelDistances[isl.slug] = pairs;
  }

  const snapshot = {
    version: manifest.version,
    syncedAt: new Date().toISOString(),
    sourceBaseUrl: BASE_URL,
    worldSize: manifest.world_size,
    spawn: manifest.spawn,
    city: manifest.city,
    towns: manifest.towns || [],
    reserves: manifest.reserves || [],
    counts: manifest.counts,
    islands,
    tunnels,
    veins,
    tunnelDistances
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(snapshot, null, 2) + "\n", "utf-8");
  console.log(
    `Saved ${OUT_PATH}: ${islands.length} islands, ${tunnels.length} tunnels, ${veins.length} veins.`
  );

  // Sync compact 682-lot catalog across all 7 islands (omitting corners polygon arrays for bundle size)
  const lotsByIsland = {};
  let totalLots = 0;
  for (const isl of islands) {
    console.log("Fetching lots for island", isl.id, isl.slug);
    const lotsRaw = await fetchJson(`${BASE_URL}/lots/${isl.id}.json`);
    const list = Array.isArray(lotsRaw?.lots) ? lotsRaw.lots : [];
    lotsByIsland[isl.slug] = list.map((l) => ({
      id: String(l.id),
      x: round1(Number(l.x) || 0),
      z: round1(Number(l.z) || 0),
      y: round1(Number(l.y) || 0),
      area: Math.round(Number(l.area) || 784)
    }));
    totalLots += lotsByIsland[isl.slug].length;
  }
  const lotsSnapshot = {
    syncedAt: new Date().toISOString(),
    totalLots,
    islands: lotsByIsland
  };
  await fs.writeFile(LOTS_OUT_PATH, JSON.stringify(lotsSnapshot) + "\n", "utf-8");
  console.log(`Saved ${LOTS_OUT_PATH}: ${totalLots} lots across ${islands.length} islands.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
