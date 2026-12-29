import liveStateSnapshot from "../data/liveStateSnapshot.json";
import type {
  AppSettings,
  BoatSummary,
  DynamicVeinEntry,
  DynamicVeinStats,
  EntrySource,
  GoldHistoryItem,
  GoldVeinEntry,
  LotEntry,
  LotMarketData,
  MineMode,
  ParsedStateReport,
  StructureSummary,
  SyncMeta,
  TunnelHeatStat,
  Vein,
  VeinRuntimeEntry,
  VeinStatus,
  WorldServices
} from "../types/world";
import { classifyVeinStatus, shouldOverwriteVeinEntry } from "./freshnessCore.mjs";
import { playDepartAlert, playPreAimAlert } from "./sound";
import { parseWorldStateInput } from "./stateParser";
import { worldData } from "./worldData";

const STATE_KEY = "v2ex_world_atlas_state_v1";
const SETTINGS_KEY = "v2ex_world_atlas_settings_v1";
const META_KEY = "v2ex_world_atlas_meta_v1";
const WATCH_KEY = "v2ex_world_atlas_watch_v1";
const TELEMETRY_KEY = "v2ex_world_atlas_telemetry_v1";

export interface WorldTelemetry {
  mineMode: MineMode;
  dynamicVeins: Record<string, DynamicVeinEntry[]>;
  dynamicVeinStats: DynamicVeinStats | null;
  structureSummary: StructureSummary | null;
  gold: GoldVeinEntry[];
  goldHistory: GoldHistoryItem[];
  tunnelHeat: Record<string, TunnelHeatStat>;
  boatSummary: BoatSummary | null;
  worldServices: WorldServices | null;
  lotMarket: LotMarketData | null;
}

const DEFAULT_TELEMETRY: WorldTelemetry = {
  mineMode: "legacy",
  dynamicVeins: {},
  dynamicVeinStats: null,
  structureSummary: null,
  gold: [],
  goldHistory: [],
  tunnelHeat: {},
  boatSummary: null,
  worldServices: null,
  lotMarket: null
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  defaultRespawnMin: 60,
  imminentThresholdSec: 300,
  clockOffsetSec: 0,
  soundEnabled: false,
  desktopNotifyEnabled: false,
  alert90Enabled: true,
  alert15Enabled: true,
  remoteApiUrl: "",
  pollIntervalSec: 30,
  showUnknownInQueue: false
};

const DEFAULT_META: SyncMeta = {
  lastSyncAt: null,
  lastSource: null,
  lastSummary: "尚未同步实时状态",
  extraSections: []
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export interface ComputedVeinState {
  status: VeinStatus;
  readyAt: number | null;
  remainingMs: number;
  staleReason: string;
  statusDetail: string;
  entry: VeinRuntimeEntry | null;
}

export interface RemoteSnapshotPayload {
  syncedAt?: number;
  serverNow?: number;
  mineMode?: MineMode;
  coveredTunnels?: string[];
  ore?: Record<string, unknown>;
  dynamicVeins?: Record<string, DynamicVeinEntry[]>;
  dynamicVeinStats?: DynamicVeinStats | null;
  structureSummary?: StructureSummary | null;
  gold?: Record<string, unknown>;
  goldHistory?: GoldHistoryItem[];
  tunnelHeat?: Record<string, TunnelHeatStat>;
  boatSummary?: BoatSummary | null;
  worldServices?: WorldServices | null;
  lotMarket?: LotMarketData | null;
  [key: string]: unknown;
}

function formatDynamicStage(stage: string | number | null): string {
  if (stage === null || stage === undefined || String(stage).trim() === "") return "";
  const lower = String(stage).trim().toLowerCase();
  if (lower === "soon") return "即将复原 (soon)";
  if (lower === "bare") return "裸岩枯竭 (bare)";
  if (lower === "fresh") return "新矿痕 (fresh)";
  return `阶段 ${stage}`;
}

function normalizeGoldMap(rawGold: unknown): GoldVeinEntry[] {
  if (!rawGold || typeof rawGold !== "object") return [];
  const out: GoldVeinEntry[] = [];
  if (Array.isArray(rawGold)) {
    for (let i = 0; i < rawGold.length; i++) {
      const item = rawGold[i];
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `gold-${i}`;
      out.push({ ...rec, id });
    }
    return out;
  }
  for (const [id, val] of Object.entries(rawGold as Record<string, unknown>)) {
    if (val && typeof val === "object") {
      const rec = val as Record<string, unknown>;
      const tid =
        typeof rec.tunnel === "string"
          ? rec.tunnel
          : typeof rec.tunnelId === "string"
            ? rec.tunnelId
            : undefined;
      const entry: GoldVeinEntry = { ...rec, id };
      if (tid) entry.tunnelId = tid;
      if (typeof rec.x === "number" && Number.isFinite(rec.x)) entry.x = rec.x;
      if (typeof rec.z === "number" && Number.isFinite(rec.z)) entry.z = rec.z;
      out.push(entry);
    } else {
      const m = id.match(/^([a-z-]+-t\d+)/i);
      out.push({ id, ...(m ? { tunnelId: m[1] } : {}) });
    }
  }
  return out;
}

export interface ApplySnapshotResult {
  updated: boolean;
  appliedCount: number;
  skippedOlderCount: number;
  syncedAt: number | null;
  report: ParsedStateReport | null;
}

class StateStore {
  private entries = new Map<string, VeinRuntimeEntry>();
  private watchedVeinIds = new Set<string>();
  private dynamicVeinById = new Map<string, DynamicVeinEntry>();
  private claimedLotIdSet = new Set<string>();
  private telemetry: WorldTelemetry;
  private settings: AppSettings;
  private meta: SyncMeta;
  private listeners = new Set<() => void>();
  private alerted90 = new Set<string>();
  private alerted15 = new Set<string>();
  private alertedGold = new Set<string>();

  constructor() {
    const rawEntries = readStorage<Record<string, VeinRuntimeEntry>>(STATE_KEY, {});
    for (const [k, v] of Object.entries(rawEntries)) {
      if (v && typeof v === "object" && v.veinId) {
        this.entries.set(k, v);
      }
    }
    this.telemetry = { ...DEFAULT_TELEMETRY, ...readStorage<Partial<WorldTelemetry>>(TELEMETRY_KEY, {}) };
    this.rebuildDynamicVeinIndex();
    this.rebuildClaimedLotsIndex();
    const rawWatch = readStorage<string[]>(WATCH_KEY, []);
    if (Array.isArray(rawWatch)) {
      for (const vid of rawWatch) {
        if (typeof vid === "string" && (worldData.byVeinId.has(vid) || this.dynamicVeinById.has(vid))) {
          this.watchedVeinIds.add(vid);
        }
      }
    }
    this.settings = { ...DEFAULT_SETTINGS, ...readStorage<Partial<AppSettings>>(SETTINGS_KEY, {}) };
    this.meta = { ...DEFAULT_META, ...readStorage<Partial<SyncMeta>>(META_KEY, {}) };
    this.hydrateFromBundledLiveSnapshot();
  }

  private rebuildDynamicVeinIndex(): void {
    this.dynamicVeinById.clear();
    const map = this.telemetry.dynamicVeins;
    if (!map || typeof map !== "object") return;
    for (const list of Object.values(map)) {
      if (!Array.isArray(list)) continue;
      for (const dv of list) {
        if (dv && typeof dv.id === "string") {
          this.dynamicVeinById.set(dv.id, dv);
        }
      }
    }
  }

  private rebuildClaimedLotsIndex(): void {
    this.claimedLotIdSet.clear();
    const ids = this.telemetry.lotMarket?.claimedIds;
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      if (typeof id === "string" && id.trim()) {
        this.claimedLotIdSet.add(id.trim());
      }
    }
  }

  private hydrateFromBundledLiveSnapshot(): void {
    const snap = liveStateSnapshot as RemoteSnapshotPayload;
    this.applyRemoteSnapshot(snap, "state-json", false);
  }

  /**
   * Apply a structured remote or bundled snapshot using per-vein newer-wins merge.
   * Never wipes out newer manual "挖走" check-ins with an older state.json snapshot
   * unless `resetLocal` is explicitly true (e.g. user clicked "重置为云端快照").
   */
  applyRemoteSnapshot(
    snap: RemoteSnapshotPayload,
    source: EntrySource = "remote-api",
    force = false,
    resetLocal = false
  ): ApplySnapshotResult {
    if (!snap || typeof snap !== "object") {
      return { updated: false, appliedCount: 0, skippedOlderCount: 0, syncedAt: null, report: null };
    }

    const snapTimeMs =
      typeof snap.syncedAt === "number" && Number.isFinite(snap.syncedAt)
        ? snap.syncedAt
        : typeof snap.serverNow === "number" && Number.isFinite(snap.serverNow)
          ? Math.round(snap.serverNow * 1000)
          : 0;

    const effectiveNow = snapTimeMs > 0 ? snapTimeMs : Date.now();
    if (!force && !resetLocal && snapTimeMs > 0 && snapTimeMs <= (this.meta.lastSyncAt ?? 0)) {
      return { updated: false, appliedCount: 0, skippedOlderCount: 0, syncedAt: effectiveNow, report: null };
    }

    const covered =
      Array.isArray(snap.coveredTunnels) && snap.coveredTunnels.length > 0
        ? snap.coveredTunnels
        : worldData.allTunnelIds;
    const oreKeysCount =
      snap.ore && typeof snap.ore === "object" ? Object.keys(snap.ore).length : 0;
    const isDynamicV0126 =
      snap.mineMode === "dynamic-v0126" ||
      (oreKeysCount === 0 &&
        Array.isArray(snap.coveredTunnels) &&
        snap.coveredTunnels.length > 0 &&
        typeof snap.syncedAt === "number");

    const report = parseWorldStateInput(snap, {
      knownVeinIds: worldData.allVeinIds,
      veinToTunnel: worldData.veinToTunnel,
      coveredTunnels: covered,
      // In 0.126.15 dynamic mode (empty `ore: {}`), NEVER blindly infer all 120 veins as "ready"
      allowEmptyInference: false,
      now: effectiveNow,
      respawnMinutes: this.settings.defaultRespawnMin,
      source
    });

    const hasDynamicVeinsPayload =
      Boolean(snap.dynamicVeins && typeof snap.dynamicVeins === "object" && Object.keys(snap.dynamicVeins).length > 0);
    const hasValidOreReport = !report.error && report.entries.length > 0;
    if (!hasValidOreReport && !isDynamicV0126 && !hasDynamicVeinsPayload) {
      return { updated: false, appliedCount: 0, skippedOlderCount: 0, syncedAt: effectiveNow, report };
    }

    if (resetLocal) {
      this.entries.clear();
      this.alerted90.clear();
      this.alerted15.clear();
    }

    let appliedCount = 0;
    let skippedOlderCount = 0;
    if (hasValidOreReport) {
      for (const e of report.entries) {
        const existing = this.entries.get(e.veinId);
        if (!resetLocal && !shouldOverwriteVeinEntry(existing, effectiveNow)) {
          skippedOlderCount++;
          continue;
        }
        this.entries.set(e.veinId, { ...e, updatedAt: effectiveNow, source });
        appliedCount++;
        if (e.readyAt && e.readyAt - Date.now() > 90000) {
          this.alerted90.delete(e.veinId);
          this.alerted15.delete(e.veinId);
        }
      }
    }

    let telemetryChanged = false;
    const isFreshForTelemetry = resetLocal || force || effectiveNow >= (this.meta.lastSyncAt ?? 0);
    if (isFreshForTelemetry) {
      const nextMode: MineMode = isDynamicV0126 ? "dynamic-v0126" : "legacy";
      if (this.telemetry.mineMode !== nextMode) {
        this.telemetry.mineMode = nextMode;
        telemetryChanged = true;
      }
      if (snap.dynamicVeins && typeof snap.dynamicVeins === "object") {
        this.telemetry.dynamicVeins = snap.dynamicVeins;
        this.rebuildDynamicVeinIndex();
        telemetryChanged = true;
      }
      if ("dynamicVeinStats" in snap && snap.dynamicVeinStats !== undefined) {
        this.telemetry.dynamicVeinStats = snap.dynamicVeinStats ?? null;
        telemetryChanged = true;
      }
      if ("structureSummary" in snap && snap.structureSummary !== undefined) {
        this.telemetry.structureSummary = snap.structureSummary ?? null;
        telemetryChanged = true;
      }
      if ("gold" in snap && snap.gold !== undefined) {
        const nextGold = normalizeGoldMap(snap.gold);
        this.notifyNewGold(nextGold);
        this.telemetry.gold = nextGold;
        telemetryChanged = true;
      }
      if (Array.isArray(snap.goldHistory)) {
        this.telemetry.goldHistory = snap.goldHistory;
        telemetryChanged = true;
      }
      if (snap.tunnelHeat && typeof snap.tunnelHeat === "object") {
        this.telemetry.tunnelHeat = snap.tunnelHeat;
        telemetryChanged = true;
      }
      if (snap.boatSummary && typeof snap.boatSummary === "object") {
        this.telemetry.boatSummary = snap.boatSummary;
        telemetryChanged = true;
      }
      if (snap.worldServices && typeof snap.worldServices === "object") {
        this.telemetry.worldServices = snap.worldServices;
        telemetryChanged = true;
      }
      if ("lotMarket" in snap && snap.lotMarket !== undefined) {
        this.telemetry.lotMarket = snap.lotMarket ?? null;
        this.rebuildClaimedLotsIndex();
        telemetryChanged = true;
      }
      if (telemetryChanged) {
        writeStorage(TELEMETRY_KEY, this.telemetry);
      }
    }

    const nextSyncAt = resetLocal ? effectiveNow : Math.max(this.meta.lastSyncAt ?? 0, effectiveNow);
    const syncAdvanced = resetLocal || nextSyncAt > (this.meta.lastSyncAt ?? 0);
    if (appliedCount > 0 || syncAdvanced || telemetryChanged) {
      const dvs = this.telemetry.dynamicVeinStats;
      this.meta = {
        lastSyncAt: nextSyncAt,
        lastSource: appliedCount > 0 ? source : this.meta.lastSource,
        lastSummary: isDynamicV0126 && !hasValidOreReport
          ? dvs && dvs.total > 0
            ? `0.126.15 动态矿脉 · 可采 ${dvs.active}${dvs.soon ? ` / 即将 ${dvs.soon}` : ""} / 枯竭 ${dvs.depleted - (dvs.soon ?? 0)}`
            : "0.126.15 动态矿脉模式 · 已同步停船/渡船/飞艇/商行"
          : `冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
        extraSections: report.extraSections
      };
      this.persistEntries();
      writeStorage(META_KEY, this.meta);
      this.emit();
    }

    return {
      updated: appliedCount > 0 || syncAdvanced || telemetryChanged,
      appliedCount,
      skippedOlderCount,
      syncedAt: nextSyncAt,
      report
    };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private persistEntries(): void {
    const obj: Record<string, VeinRuntimeEntry> = {};
    for (const [k, v] of this.entries.entries()) obj[k] = v;
    writeStorage(STATE_KEY, obj);
  }

  private persistWatchlist(): void {
    writeStorage(WATCH_KEY, Array.from(this.watchedVeinIds));
  }

  isWatched(veinId: string): boolean {
    return this.watchedVeinIds.has(veinId);
  }

  getWatchedIds(): string[] {
    return Array.from(this.watchedVeinIds);
  }

  toggleWatch(veinId: string): boolean {
    if (!worldData.byVeinId.has(veinId) && !this.dynamicVeinById.has(veinId)) return false;
    let added = false;
    if (this.watchedVeinIds.has(veinId)) {
      this.watchedVeinIds.delete(veinId);
    } else {
      this.watchedVeinIds.add(veinId);
      added = true;
    }
    this.persistWatchlist();
    this.emit();
    return added;
  }

  /**
   * Toggle watch status for all veins in a tunnel.
   * Returns true if the tunnel was added to watchlist, false if removed.
   */
  watchTunnel(tunnelId: string): boolean {
    const veins = this.getEffectiveVeinsForTunnel(tunnelId);
    if (veins.length === 0) return false;
    const allWatched = veins.every((v) => this.watchedVeinIds.has(v.id));
    if (allWatched) {
      for (const v of veins) this.watchedVeinIds.delete(v.id);
    } else {
      for (const v of veins) this.watchedVeinIds.add(v.id);
    }
    this.persistWatchlist();
    this.emit();
    return !allWatched;
  }

  clearWatchlist(): void {
    if (this.watchedVeinIds.size === 0) return;
    this.watchedVeinIds.clear();
    this.persistWatchlist();
    this.emit();
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<AppSettings>): void {
    this.settings = { ...this.settings, ...partial };
    writeStorage(SETTINGS_KEY, this.settings);
    this.emit();
  }

  getMeta(): SyncMeta {
    return { ...this.meta };
  }

  getGoldEntries(): GoldVeinEntry[] {
    return this.telemetry.gold;
  }

  getGoldHistory(): GoldHistoryItem[] {
    return this.telemetry.goldHistory;
  }

  getTunnelHeat(tunnelId: string): TunnelHeatStat | null;
  getTunnelHeat(): Record<string, TunnelHeatStat>;
  getTunnelHeat(tunnelId?: string): TunnelHeatStat | Record<string, TunnelHeatStat> | null {
    if (tunnelId) return this.telemetry.tunnelHeat[tunnelId] ?? null;
    return this.telemetry.tunnelHeat;
  }

  getBoatSummary(): BoatSummary | null {
    return this.telemetry.boatSummary;
  }

  getWorldServices(): WorldServices | null {
    return this.telemetry.worldServices;
  }

  getLotMarket(): LotMarketData | null {
    return this.telemetry.lotMarket;
  }

  getLotMarketEntry(lot: LotEntry): { claimed: boolean; price: number | null } {
    const lm = this.telemetry.lotMarket;
    if (!lm) return { claimed: false, price: null };

    const directClaimed = this.claimedLotIdSet.has(lot.id);
    const directPrice =
      typeof lm.prices?.[lot.id] === "number" && Number.isFinite(lm.prices[lot.id])
        ? lm.prices[lot.id]
        : null;
    if (directClaimed || directPrice !== null) {
      return { claimed: directClaimed, price: directPrice };
    }

    const byCoord = lm.byCoord;
    if (byCoord && typeof byCoord === "object") {
      const rx = Math.round(lot.x);
      const rz = Math.round(lot.z);
      const exact = byCoord[`${rx},${rz}`];
      if (exact) {
        return { claimed: Boolean(exact.claimed), price: exact.price ?? null };
      }
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (dx === 0 && dz === 0) continue;
          const hit = byCoord[`${rx + dx},${rz + dz}`];
          if (hit) {
            return { claimed: Boolean(hit.claimed), price: hit.price ?? null };
          }
        }
      }
    }

    return { claimed: false, price: null };
  }

  isLotClaimed(lot: LotEntry): boolean {
    return this.getLotMarketEntry(lot).claimed;
  }

  getLotPrice(lot: LotEntry): number | null {
    return this.getLotMarketEntry(lot).price;
  }

  getMineMode(): MineMode {
    return this.telemetry.mineMode;
  }

  getDynamicVeins(): Record<string, DynamicVeinEntry[]> {
    return this.telemetry.dynamicVeins;
  }

  getDynamicVeinStats(): DynamicVeinStats | null {
    return this.telemetry.dynamicVeinStats;
  }

  getStructureSummary(): StructureSummary | null {
    return this.telemetry.structureSummary;
  }

  getDynamicVeinById(id: string): DynamicVeinEntry | null {
    return this.dynamicVeinById.get(id) ?? null;
  }

  getEffectiveVeinsForTunnel(tunnelId: string): Vein[] {
    const dynList = this.telemetry.dynamicVeins[tunnelId];
    if (!Array.isArray(dynList) || dynList.length === 0) {
      return worldData.veinsByTunnel.get(tunnelId) ?? [];
    }
    const tunnel = worldData.byTunnelId.get(tunnelId);
    const short = tunnel?.short ?? (tunnelId.includes("-") ? tunnelId.split("-").pop()!.toUpperCase() : tunnelId.toUpperCase());
    const islandId = tunnel?.islandId ?? 0;
    const islandSlug = tunnel?.islandSlug ?? (tunnelId.includes("-") ? tunnelId.split("-")[0] : tunnelId);
    let newCounter = 0;

    return dynList.map((dv, idx) => {
      const staticVein = worldData.byVeinId.get(dv.id);
      if (staticVein) {
        return {
          ...staticVein,
          x: dv.x,
          y: dv.y,
          z: dv.z,
          yaw: dv.yaw,
          depth: worldData.computeDepthOnTunnel(tunnelId, dv.x, dv.z),
          isNew: false,
          stage: dv.stage
        };
      }
      const vpMatch = dv.id.match(/-vp(\d+)$/i);
      if (vpMatch) {
        const slotNum = Number(vpMatch[1]);
        return {
          id: dv.id,
          tunnelId,
          islandId,
          islandSlug,
          label: `${short}-vp${vpMatch[1]}`,
          order: slotNum,
          x: dv.x,
          y: dv.y,
          z: dv.z,
          yaw: dv.yaw,
          item: "iron_ore",
          depth: worldData.computeDepthOnTunnel(tunnelId, dv.x, dv.z),
          isNew: true,
          stage: dv.stage
        };
      }
      newCounter++;
      return {
        id: dv.id,
        tunnelId,
        islandId,
        islandSlug,
        label: `${short}-新${newCounter}`,
        order: 100 + idx + 1,
        x: dv.x,
        y: dv.y,
        z: dv.z,
        yaw: dv.yaw,
        item: "iron_ore",
        depth: worldData.computeDepthOnTunnel(tunnelId, dv.x, dv.z),
        isNew: true,
        stage: dv.stage
      };
    });
  }

  getEffectiveVeinById(veinId: string): Vein | null {
    const dv = this.dynamicVeinById.get(veinId);
    if (dv) {
      const list = this.getEffectiveVeinsForTunnel(dv.tunnelId);
      const found = list.find((v) => v.id === veinId);
      if (found) return found;
    }
    return worldData.byVeinId.get(veinId) ?? null;
  }

  getAllEffectiveVeins(): Vein[] {
    const out: Vein[] = [];
    for (const t of worldData.tunnels) {
      if (t.kind === "catacomb") continue;
      out.push(...this.getEffectiveVeinsForTunnel(t.id));
    }
    return out;
  }

  private notifyNewGold(goldList: GoldVeinEntry[]): void {
    const wantSound = this.settings.soundEnabled;
    const wantNotify =
      this.settings.desktopNotifyEnabled &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted";
    const activeSet = new Set(goldList.map((g) => g.id));
    for (const prevId of Array.from(this.alertedGold)) {
      if (!activeSet.has(prevId)) this.alertedGold.delete(prevId);
    }
    for (const g of goldList) {
      if (this.alertedGold.has(g.id)) continue;
      this.alertedGold.add(g.id);
      if (wantSound) playPreAimAlert();
      if (wantNotify) {
        try {
          const where = g.tunnelId ?? (typeof g.x === "number" && typeof g.z === "number" ? `(${Math.round(g.x)}, ${Math.round(g.z)})` : "未知位置");
          new Notification("✨ 发现野生金矿！", {
            body: `${g.id} · ${where}`,
            tag: `v2ex-gold-${g.id}`
          });
        } catch {
          // Ignore notification errors
        }
      }
    }
  }

  getAllEntries(): VeinRuntimeEntry[] {
    return Array.from(this.entries.values());
  }

  getEntry(veinId: string): VeinRuntimeEntry | null {
    return this.entries.get(veinId) ?? null;
  }

  computeStatus(veinId: string, now = Date.now()): ComputedVeinState {
    const entry = this.entries.get(veinId) ?? null;
    const dv = this.dynamicVeinById.get(veinId);
    const hasNewerManual =
      Boolean(entry && entry.source === "manual" && entry.updatedAt > (this.meta.lastSyncAt ?? 0));

    if (dv && !hasNewerManual) {
      if (dv.depleted) {
        if (String(dv.stage ?? "").toLowerCase() === "soon") {
          return {
            status: "imminent",
            readyAt: null,
            remainingMs: 0,
            staleReason: "",
            statusDetail: "即将复原 (soon)",
            entry
          };
        }
        return {
          status: "depleted",
          readyAt: null,
          remainingMs: 0,
          staleReason: "",
          statusDetail: formatDynamicStage(dv.stage) || "已枯竭（空壳）",
          entry
        };
      }
      const lastSyncAt = this.meta.lastSyncAt;
      const maxFreshMs = 8 * 60 * 1000;
      if (lastSyncAt && now - lastSyncAt > maxFreshMs) {
        const ageMin = Math.floor((now - lastSyncAt) / 60000);
        return {
          status: "stale",
          readyAt: null,
          remainingMs: 0,
          staleReason: `快照已过 ${ageMin}m，待核实`,
          statusDetail: dv.stage !== null ? `stage ${dv.stage}` : "",
          entry
        };
      }
      return {
        status: "ready",
        readyAt: null,
        remainingMs: 0,
        staleReason: "",
        statusDetail: dv.stage !== null ? `可采 (${dv.stage})` : "动态可开采",
        entry
      };
    }

    const classified = classifyVeinStatus({
      entry,
      now,
      imminentThresholdSec: this.settings.imminentThresholdSec,
      clockOffsetMs: (this.settings.clockOffsetSec || 0) * 1000
    }) as {
      status: VeinStatus;
      readyAt: number | null;
      remainingMs: number;
      staleReason: string;
      statusDetail: string;
    };
    return {
      status: classified.status,
      readyAt: classified.readyAt,
      remainingMs: classified.remainingMs,
      staleReason: classified.staleReason,
      statusDetail: classified.statusDetail,
      entry
    };
  }

  markMined(veinId: string, respawnMin?: number, note?: string): void {
    const now = Date.now();
    const min = respawnMin ?? this.settings.defaultRespawnMin;
    this.entries.set(veinId, {
      veinId,
      status: "cooling",
      readyAt: now + Math.max(1, min) * 60 * 1000,
      updatedAt: now,
      source: "manual",
      note
    });
    this.alerted90.delete(veinId);
    this.alerted15.delete(veinId);
    this.persistEntries();
    this.emit();
  }

  markReady(veinId: string, note?: string): void {
    this.entries.set(veinId, {
      veinId,
      status: "ready",
      updatedAt: Date.now(),
      source: "manual",
      note
    });
    this.alerted90.delete(veinId);
    this.alerted15.delete(veinId);
    this.persistEntries();
    this.emit();
  }

  adjustTime(veinId: string, deltaMin: number): void {
    const cur = this.entries.get(veinId);
    if (!cur) return;
    const now = Date.now();
    const base = cur.readyAt ?? now;
    const nextReadyAt = base + deltaMin * 60 * 1000;
    if (nextReadyAt <= now) {
      this.entries.set(veinId, { ...cur, status: "ready", readyAt: nextReadyAt, updatedAt: now });
    } else {
      this.entries.set(veinId, { ...cur, status: "cooling", readyAt: nextReadyAt, updatedAt: now });
      if (nextReadyAt - now > 90000) this.alerted90.delete(veinId);
      if (nextReadyAt - now > 15000) this.alerted15.delete(veinId);
    }
    this.persistEntries();
    this.emit();
  }

  clearVein(veinId: string): void {
    if (!this.entries.delete(veinId)) return;
    this.alerted90.delete(veinId);
    this.alerted15.delete(veinId);
    this.persistEntries();
    this.emit();
  }

  clearAll(): void {
    this.entries.clear();
    this.alerted90.clear();
    this.alerted15.clear();
    this.meta = { ...DEFAULT_META };
    this.persistEntries();
    writeStorage(META_KEY, this.meta);
    this.emit();
  }

  applyParsedReport(
    report: ParsedStateReport,
    mode: "merge" | "replace" = "merge",
    source: EntrySource = "state-json"
  ): void {
    const now = Date.now();
    if (mode === "replace") {
      this.entries.clear();
      this.alerted90.clear();
      this.alerted15.clear();
    }
    for (const e of report.entries) {
      this.entries.set(e.veinId, { ...e, updatedAt: now, source });
      if (e.readyAt && e.readyAt - now > 90000) {
        this.alerted90.delete(e.veinId);
        this.alerted15.delete(e.veinId);
      }
    }
    this.meta = {
      lastSyncAt: now,
      lastSource: source,
      lastSummary: `冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
      extraSections: report.extraSections
    };
    this.persistEntries();
    writeStorage(META_KEY, this.meta);
    this.emit();
  }

  applySharedState(entries: VeinRuntimeEntry[], sharedAt: number): void {
    const stamp = sharedAt || Date.now();
    for (const e of entries) {
      this.entries.set(e.veinId, { ...e, updatedAt: stamp, source: "share" });
    }
    this.meta = {
      lastSyncAt: stamp,
      lastSource: "share",
      lastSummary: `已从分享链接载入 ${entries.length} 条矿脉状态`,
      extraSections: this.meta.extraSections
    };
    this.persistEntries();
    writeStorage(META_KEY, this.meta);
    this.emit();
  }

  checkAlerts(now = Date.now()): void {
    const wantSound = this.settings.soundEnabled;
    const wantNotify =
      this.settings.desktopNotifyEnabled &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted";
    if (!wantSound && !wantNotify) return;

    const filterByWatch = this.watchedVeinIds.size > 0;
    const offsetMs = (this.settings.clockOffsetSec || 0) * 1000;
    for (const [veinId, entry] of this.entries.entries()) {
      if (filterByWatch && !this.watchedVeinIds.has(veinId)) continue;
      if (entry.status !== "cooling" || !entry.readyAt) continue;
      const remain = entry.readyAt + offsetMs - now;
      const v = this.getEffectiveVeinById(veinId);
      const label = v ? `${v.islandSlug} · ${v.label}` : veinId;
      if (this.settings.alert90Enabled && remain <= 90000 && remain > 15000 && !this.alerted90.has(veinId)) {
        this.alerted90.add(veinId);
        if (wantSound) playDepartAlert();
        if (wantNotify) {
          try {
            new Notification(`准备出发 · ${label}`, {
              body: `还有约 ${Math.ceil(remain / 1000)} 秒刷新，可提前动身进洞。`,
              tag: `v2ex-ore-90-${veinId}`
            });
          } catch {
            // Ignore notification errors
          }
        }
      }
      if (this.settings.alert15Enabled && remain <= 15000 && remain > -3000 && !this.alerted15.has(veinId)) {
        this.alerted15.add(veinId);
        if (wantSound) playPreAimAlert();
        if (wantNotify) {
          try {
            new Notification(`预瞄抢矿 · ${label}`, {
              body: `还有约 ${Math.max(1, Math.ceil(remain / 1000))} 秒刷新！若游戏画面未刷出矿石，可在 00:02 时刷新游戏页绕开客户端同步延迟。`,
              tag: `v2ex-ore-15-${veinId}`
            });
          } catch {
            // Ignore notification errors
          }
        }
      }
    }
  }
}

export const stateStore = new StateStore();
