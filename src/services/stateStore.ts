import liveStateSnapshot from "../data/liveStateSnapshot.json";
import type {
  AppSettings,
  EntrySource,
  ParsedStateReport,
  SyncMeta,
  VeinRuntimeEntry,
  VeinStatus
} from "../types/world";
import { classifyVeinStatus, shouldOverwriteVeinEntry } from "./freshnessCore.mjs";
import { playDepartAlert, playPreAimAlert } from "./sound";
import { parseWorldStateInput } from "./stateParser";
import { worldData } from "./worldData";

const STATE_KEY = "v2ex_world_atlas_state_v1";
const SETTINGS_KEY = "v2ex_world_atlas_settings_v1";
const META_KEY = "v2ex_world_atlas_meta_v1";

const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  defaultRespawnMin: 60,
  imminentThresholdSec: 300,
  soundEnabled: false,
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
  coveredTunnels?: string[];
  ore?: Record<string, unknown>;
  gold?: Record<string, unknown>;
  [key: string]: unknown;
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
  private settings: AppSettings;
  private meta: SyncMeta;
  private listeners = new Set<() => void>();
  private alerted90 = new Set<string>();
  private alerted15 = new Set<string>();

  constructor() {
    const rawEntries = readStorage<Record<string, VeinRuntimeEntry>>(STATE_KEY, {});
    for (const [k, v] of Object.entries(rawEntries)) {
      if (v && typeof v === "object" && v.veinId) {
        this.entries.set(k, v);
      }
    }
    this.settings = { ...DEFAULT_SETTINGS, ...readStorage<Partial<AppSettings>>(SETTINGS_KEY, {}) };
    this.meta = { ...DEFAULT_META, ...readStorage<Partial<SyncMeta>>(META_KEY, {}) };
    this.hydrateFromBundledLiveSnapshot();
  }

  private hydrateFromBundledLiveSnapshot(): void {
    const snap = liveStateSnapshot as RemoteSnapshotPayload;
    this.applyRemoteSnapshot(snap, "state-json", false);
  }

  /**
   * Apply a structured remote or bundled snapshot using per-vein newer-wins merge.
   * Never wipes out newer manual "挖走" check-ins with an older state.json snapshot!
   */
  applyRemoteSnapshot(
    snap: RemoteSnapshotPayload,
    source: EntrySource = "remote-api",
    force = false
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
    if (!force && snapTimeMs > 0 && snapTimeMs <= (this.meta.lastSyncAt ?? 0)) {
      return { updated: false, appliedCount: 0, skippedOlderCount: 0, syncedAt: effectiveNow, report: null };
    }

    const covered =
      Array.isArray(snap.coveredTunnels) && snap.coveredTunnels.length > 0
        ? snap.coveredTunnels
        : worldData.allTunnelIds;

    const report = parseWorldStateInput(snap, {
      knownVeinIds: worldData.allVeinIds,
      veinToTunnel: worldData.veinToTunnel,
      coveredTunnels: covered,
      now: effectiveNow,
      respawnMinutes: this.settings.defaultRespawnMin,
      source
    });

    if (report.error || report.entries.length === 0) {
      return { updated: false, appliedCount: 0, skippedOlderCount: 0, syncedAt: effectiveNow, report };
    }

    let appliedCount = 0;
    let skippedOlderCount = 0;
    for (const e of report.entries) {
      const existing = this.entries.get(e.veinId);
      if (!shouldOverwriteVeinEntry(existing, effectiveNow)) {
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

    const nextSyncAt = Math.max(this.meta.lastSyncAt ?? 0, effectiveNow);
    const syncAdvanced = nextSyncAt > (this.meta.lastSyncAt ?? 0);
    if (appliedCount > 0 || syncAdvanced) {
      this.meta = {
        lastSyncAt: nextSyncAt,
        lastSource: appliedCount > 0 ? source : this.meta.lastSource,
        lastSummary: `冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
        extraSections: report.extraSections
      };
      this.persistEntries();
      writeStorage(META_KEY, this.meta);
      this.emit();
    }

    return {
      updated: appliedCount > 0 || syncAdvanced,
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

  getAllEntries(): VeinRuntimeEntry[] {
    return Array.from(this.entries.values());
  }

  getEntry(veinId: string): VeinRuntimeEntry | null {
    return this.entries.get(veinId) ?? null;
  }

  computeStatus(veinId: string, now = Date.now()): ComputedVeinState {
    const entry = this.entries.get(veinId) ?? null;
    const classified = classifyVeinStatus({
      entry,
      now,
      imminentThresholdSec: this.settings.imminentThresholdSec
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
    if (!this.settings.soundEnabled) return;
    for (const [veinId, entry] of this.entries.entries()) {
      if (entry.status !== "cooling" || !entry.readyAt) continue;
      const remain = entry.readyAt - now;
      if (this.settings.alert90Enabled && remain <= 90000 && remain > 15000 && !this.alerted90.has(veinId)) {
        this.alerted90.add(veinId);
        playDepartAlert();
      }
      if (this.settings.alert15Enabled && remain <= 15000 && remain > -3000 && !this.alerted15.has(veinId)) {
        this.alerted15.add(veinId);
        playPreAimAlert();
      }
    }
  }
}

export const stateStore = new StateStore();
