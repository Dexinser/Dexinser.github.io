import liveStateSnapshot from "../data/liveStateSnapshot.json";
import type {
  AppSettings,
  EntrySource,
  ParsedStateReport,
  SyncMeta,
  VeinRuntimeEntry,
  VeinStatus
} from "../types/world";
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
  entry: VeinRuntimeEntry | null;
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
    const snap = liveStateSnapshot as {
      syncedAt?: number;
      serverNow?: number;
      coveredTunnels?: string[];
      ore?: Record<string, { depletedAt?: number; respawnAt?: number }>;
      gold?: Record<string, unknown>;
    };
    if (!snap || typeof snap.syncedAt !== "number" || !snap.ore) return;
    if (Object.keys(snap.ore).length === 0) return;

    const currentSyncAt = this.meta.lastSyncAt ?? 0;
    if (snap.syncedAt <= currentSyncAt) return;

    const report = parseWorldStateInput(
      { ore: snap.ore, gold: snap.gold ?? {}, now: snap.serverNow },
      {
        knownVeinIds: worldData.allVeinIds,
        veinToTunnel: worldData.veinToTunnel,
        coveredTunnels: snap.coveredTunnels ?? worldData.allTunnelIds,
        respawnMinutes: this.settings.defaultRespawnMin,
        source: "state-json"
      }
    );

    if (report.entries.length === 0) return;

    this.entries.clear();
    this.alerted90.clear();
    this.alerted15.clear();
    for (const e of report.entries) {
      this.entries.set(e.veinId, e);
    }
    this.meta = {
      lastSyncAt: snap.syncedAt,
      lastSource: "state-json",
      lastSummary: `预置快照：冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
      extraSections: report.extraSections
    };
    this.persistEntries();
    writeStorage(META_KEY, this.meta);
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
    if (!entry) {
      return { status: "unknown", readyAt: null, remainingMs: Infinity, entry: null };
    }
    if (entry.status === "ready" || !entry.readyAt) {
      return { status: "ready", readyAt: null, remainingMs: 0, entry };
    }
    const remainingMs = entry.readyAt - now;
    if (remainingMs <= 0) {
      return { status: "ready", readyAt: entry.readyAt, remainingMs: 0, entry };
    }
    if (remainingMs <= this.settings.imminentThresholdSec * 1000) {
      return { status: "imminent", readyAt: entry.readyAt, remainingMs, entry };
    }
    return { status: "cooling", readyAt: entry.readyAt, remainingMs, entry };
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
    if (mode === "replace") {
      this.entries.clear();
      this.alerted90.clear();
      this.alerted15.clear();
    }
    for (const e of report.entries) {
      this.entries.set(e.veinId, { ...e, source });
      if (e.readyAt && e.readyAt - Date.now() > 90000) {
        this.alerted90.delete(e.veinId);
        this.alerted15.delete(e.veinId);
      }
    }
    this.meta = {
      lastSyncAt: Date.now(),
      lastSource: source,
      lastSummary: `冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
      extraSections: report.extraSections
    };
    this.persistEntries();
    writeStorage(META_KEY, this.meta);
    this.emit();
  }

  applySharedState(entries: VeinRuntimeEntry[], sharedAt: number): void {
    for (const e of entries) {
      this.entries.set(e.veinId, { ...e, source: "share" });
    }
    this.meta = {
      lastSyncAt: sharedAt || Date.now(),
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
