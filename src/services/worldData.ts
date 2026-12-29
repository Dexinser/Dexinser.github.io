import bundledSnapshot from "../data/worldSnapshot.json";
import type { Island, Tunnel, Vein, WorldSnapshot } from "../types/world";

const CDN_CACHE_KEY = "v2ex_world_atlas_static_cache_v1";
const CDN_BASE = "https://world-assets.v2ex.co/world-assets/data/1";

function loadInitialSnapshot(): WorldSnapshot {
  try {
    const cached = localStorage.getItem(CDN_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as WorldSnapshot;
      if (
        parsed &&
        Array.isArray(parsed.islands) &&
        Array.isArray(parsed.tunnels) &&
        Array.isArray(parsed.veins) &&
        parsed.veins.length >= 100
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to bundled snapshot
  }
  return bundledSnapshot as unknown as WorldSnapshot;
}

class WorldDataRegistry {
  snapshot: WorldSnapshot;
  islands: Island[] = [];
  miningIslands: Island[] = [];
  tunnels: Tunnel[] = [];
  veins: Vein[] = [];
  byIslandId = new Map<number, Island>();
  byIslandSlug = new Map<string, Island>();
  byTunnelId = new Map<string, Tunnel>();
  byVeinId = new Map<string, Vein>();
  veinToTunnel: Record<string, string> = {};
  veinIndexById: Record<string, number> = {};
  veinIdByIndex: string[] = [];
  allTunnelIds: string[] = [];
  allVeinIds: string[] = [];
  veinsByTunnel = new Map<string, Vein[]>();
  tunnelsByIsland = new Map<string, Tunnel[]>();

  constructor(snapshot: WorldSnapshot) {
    this.snapshot = snapshot;
    this.rebuildIndexes();
  }

  private rebuildIndexes(): void {
    this.islands = this.snapshot.islands;
    this.miningIslands = this.islands.filter((i) => i.tunnels.length > 0);
    this.tunnels = this.snapshot.tunnels;
    this.veins = this.snapshot.veins;

    this.byIslandId.clear();
    this.byIslandSlug.clear();
    this.byTunnelId.clear();
    this.byVeinId.clear();
    this.veinsByTunnel.clear();
    this.tunnelsByIsland.clear();
    this.veinToTunnel = {};
    this.veinIndexById = {};
    this.veinIdByIndex = [];
    this.allTunnelIds = [];
    this.allVeinIds = [];

    for (const isl of this.islands) {
      this.byIslandId.set(isl.id, isl);
      this.byIslandSlug.set(isl.slug, isl);
      this.tunnelsByIsland.set(isl.slug, []);
    }
    for (const t of this.tunnels) {
      this.byTunnelId.set(t.id, t);
      this.allTunnelIds.push(t.id);
      this.veinsByTunnel.set(t.id, []);
      const list = this.tunnelsByIsland.get(t.islandSlug);
      if (list) list.push(t);
    }
    this.veins.forEach((v, idx) => {
      this.byVeinId.set(v.id, v);
      this.veinToTunnel[v.id] = v.tunnelId;
      this.veinIndexById[v.id] = idx;
      this.veinIdByIndex.push(v.id);
      this.allVeinIds.push(v.id);
      const list = this.veinsByTunnel.get(v.tunnelId);
      if (list) list.push(v);
    });
  }

  getVeinDistance(aId: string, bId: string): number {
    const a = this.byVeinId.get(aId);
    const b = this.byVeinId.get(bId);
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  computeDepthOnTunnel(tunnelId: string, x: number, z: number): number {
    const tunnel = this.byTunnelId.get(tunnelId);
    const pathPts = tunnel?.path ?? [];
    if (pathPts.length < 2) return 0.1;
    let length = 0;
    const cum = [0];
    for (let i = 1; i < pathPts.length; i++) {
      const seg = Math.hypot(
        pathPts[i][0] - pathPts[i - 1][0],
        pathPts[i][1] - pathPts[i - 1][1],
        pathPts[i][2] - pathPts[i - 1][2]
      );
      length += seg;
      cum.push(length);
    }
    let bestDistSq = Infinity;
    let bestAlong = 0;
    for (let i = 0; i < pathPts.length - 1; i++) {
      const a = pathPts[i];
      const b = pathPts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / lenSq)) : 0;
      const dSq = (x - (a[0] + dx * t)) ** 2 + (z - (a[2] + dz * t)) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestAlong = cum[i] + (cum[i + 1] - cum[i]) * t;
      }
    }
    return Math.round(Math.max(bestAlong, 0.1) * 10) / 10;
  }

  buildOfficialStateUrl(tunnelIds?: string[]): string {
    const list = tunnelIds && tunnelIds.length > 0 ? tunnelIds : this.allTunnelIds;
    return `https://edge.v2ex.com/world/state?tunnels=${encodeURIComponent(list.join(","))}`;
  }

  async refreshStaticFromCdn(): Promise<WorldSnapshot> {
    const manifestRes = await fetch(`${CDN_BASE}/manifest.json`, { cache: "no-store" });
    if (!manifestRes.ok) throw new Error(`manifest HTTP ${manifestRes.status}`);
    const manifest = await manifestRes.json();

    const islands: Island[] = manifest.islands.map((isl: Island) => ({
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

    const tunnelIds = islands.flatMap((i) => i.tunnels);
    const tunnels: Tunnel[] = [];
    const veins: Vein[] = [];

    for (const tid of tunnelIds) {
      const res = await fetch(`${CDN_BASE}/tunnels/${tid}.json`, { cache: "no-store" });
      if (!res.ok) throw new Error(`tunnel ${tid} HTTP ${res.status}`);
      const raw = await res.json();
      const pathPts: Array<[number, number, number]> = Array.isArray(raw.path) ? raw.path : [];
      let length = 0;
      const cum = [0];
      for (let i = 1; i < pathPts.length; i++) {
        const seg = Math.hypot(
          pathPts[i][0] - pathPts[i - 1][0],
          pathPts[i][1] - pathPts[i - 1][1],
          pathPts[i][2] - pathPts[i - 1][2]
        );
        length += seg;
        cum.push(length);
      }
      const island = islands.find((i) => i.id === raw.island);
      const short = tid.includes("-") ? tid.split("-").pop()!.toUpperCase() : tid.toUpperCase();

      const tVeins: Vein[] = (raw.veins || []).map(
        (v: { id: string; x: number; y: number; z: number; yaw?: number; item?: string }, idx: number) => {
          let bestDistSq = Infinity;
          let bestAlong = 0;
          for (let i = 0; i < pathPts.length - 1; i++) {
            const a = pathPts[i];
            const b = pathPts[i + 1];
            const dx = b[0] - a[0];
            const dz = b[2] - a[2];
            const lenSq = dx * dx + dz * dz;
            const t = lenSq > 0 ? Math.max(0, Math.min(1, ((v.x - a[0]) * dx + (v.z - a[2]) * dz) / lenSq)) : 0;
            const dSq = (v.x - (a[0] + dx * t)) ** 2 + (v.z - (a[2] + dz * t)) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestAlong = cum[i] + (cum[i + 1] - cum[i]) * t;
            }
          }
          return {
            id: v.id,
            tunnelId: tid,
            islandId: raw.island,
            islandSlug: island ? island.slug : String(raw.island),
            label: `${short}-v${idx + 1}`,
            order: idx + 1,
            x: Math.round(v.x * 100) / 100,
            y: Math.round(v.y * 100) / 100,
            z: Math.round(v.z * 100) / 100,
            yaw: Math.round((v.yaw ?? 0) * 100) / 100,
            item: v.item || "iron_ore",
            depth: Math.round(Math.max(bestAlong, 0.1) * 10) / 10
          };
        }
      );

      tunnels.push({
        id: tid,
        short,
        islandId: raw.island,
        islandSlug: island ? island.slug : String(raw.island),
        mouth: raw.mouth,
        width: raw.width ?? 5,
        height: raw.height ?? 4,
        length: Math.round(length * 10) / 10,
        veinCount: tVeins.length,
        path: pathPts,
        veinIds: tVeins.map((v) => v.id)
      });
      veins.push(...tVeins);
    }

    const tunnelDistances: WorldSnapshot["tunnelDistances"] = {};
    for (const isl of islands) {
      if (isl.tunnels.length < 2) continue;
      const list = tunnels.filter((t) => t.islandId === isl.id);
      const pairs = [];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          pairs.push({
            from: list[i].id,
            to: list[j].id,
            fromShort: list[i].short,
            toShort: list[j].short,
            distance:
              Math.round(Math.hypot(list[i].mouth.x - list[j].mouth.x, list[i].mouth.z - list[j].mouth.z) * 10) /
              10
          });
        }
      }
      tunnelDistances[isl.slug] = pairs;
    }

    const next: WorldSnapshot = {
      version: manifest.version,
      syncedAt: new Date().toISOString(),
      sourceBaseUrl: CDN_BASE,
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

    this.snapshot = next;
    this.rebuildIndexes();
    try {
      localStorage.setItem(CDN_CACHE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    return next;
  }
}

export const worldData = new WorldDataRegistry(loadInitialSnapshot());

export function computeDepthOnTunnel(tunnelId: string, x: number, z: number): number {
  return worldData.computeDepthOnTunnel(tunnelId, x, z);
}
