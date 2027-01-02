export type Biome = "temperate" | "desert" | "volcanic";

export type VeinStatus = "ready" | "imminent" | "cooling" | "stale" | "depleted" | "fresh" | "bare" | "unknown";

export type OfficialStageKind = "ready" | "soon" | "fresh" | "bare" | "uncovered";

export type EntrySource = "state-json" | "manual" | "share" | "remote-api";

export type ThemePreference = "system" | "light" | "dark";

export interface HarbourPier {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  y: number;
}

export interface Harbour {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pier?: HarbourPier;
}

export interface IslandCounts {
  chunks: number;
  trees: number;
  rocks: number;
  tunnels: number;
  veins: number;
  lots: number;
}

export interface Island {
  id: number;
  slug: string;
  name: string;
  meaning: string;
  biome: Biome;
  center: [number, number];
  extent: [number, number];
  peak: number;
  top: number;
  bounds: [number, number, number, number];
  harbour: Harbour;
  tunnels: string[];
  counts: IslandCounts;
}

export interface TunnelMouth {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface Tunnel {
  id: string;
  short: string;
  islandId: number;
  islandSlug: string;
  kind?: "mine" | "catacomb" | string;
  mouth: TunnelMouth;
  width: number;
  height: number;
  length: number;
  veinCount: number;
  path: Array<[number, number, number]>;
  veinIds: string[];
}

export interface Vein {
  id: string;
  tunnelId: string;
  islandId: number;
  islandSlug: string;
  label: string;
  order: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  item: string;
  depth: number;
  isNew?: boolean;
  stage?: string | number | null;
}

export interface DynamicVeinEntry {
  id: string;
  tunnelId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  depleted: boolean;
  depletedRaw: number | null;
  stage: string | number | null;
}

export interface DynamicVeinStats {
  total: number;
  active: number;
  depleted: number;
  soon?: number;
  tunnelsCovered: number;
  byStage?: Record<string, number>;
}

export interface SyncHealth {
  ok: boolean;
  code: string;
  checkedAt: number;
  message: string;
}

export interface IslandStructureCount {
  signs: number;
  tents: number;
  billboards: number;
  hearths?: number;
}

export interface StructureSummary {
  signs: number;
  tents: number;
  billboards: number;
  hearths?: number;
  byIsland: Record<string, IslandStructureCount>;
}

export interface TunnelDistancePair {
  from: string;
  to: string;
  fromShort: string;
  toShort: string;
  distance: number;
}

export interface AreaOutline {
  x: number;
  z: number;
  outline: Array<[number, number]>;
}

export interface TownInfo {
  island: number;
  name: string;
  area: AreaOutline;
}

export interface ReserveInfo {
  id: string;
  name: string;
  kind: string;
  island: number;
  x: number;
  z: number;
  radius: number;
}

export interface WorldSnapshot {
  version: number;
  syncedAt: string;
  sourceBaseUrl: string;
  worldSize: number;
  spawn: TunnelMouth & { island: number };
  city: { island: number; area: AreaOutline } | null;
  towns: TownInfo[];
  reserves: ReserveInfo[];
  counts: IslandCounts;
  islands: Island[];
  tunnels: Tunnel[];
  veins: Vein[];
  tunnelDistances: Record<string, TunnelDistancePair[]>;
}

export interface VeinRuntimeEntry {
  veinId: string;
  status: "ready" | "cooling";
  readyAt?: number;
  updatedAt: number;
  source: EntrySource;
  note?: string;
}

export interface AppSettings {
  theme: ThemePreference;
  defaultRespawnMin: number;
  imminentThresholdSec: number;
  clockOffsetSec: number;
  soundEnabled: boolean;
  desktopNotifyEnabled: boolean;
  alert90Enabled: boolean;
  alert15Enabled: boolean;
  remoteApiUrl: string;
  pollIntervalSec: number;
  showUnknownInQueue: boolean;
}

export interface ExtraSectionInfo {
  key: string;
  type: "array" | "object" | "primitive";
  count: number;
}

export interface ParsedSample {
  veinId: string;
  status: "ready" | "cooling";
  readyAt?: number;
}

export interface ParsedStateReport {
  entries: VeinRuntimeEntry[];
  recognizedCount: number;
  readyInferredCount: number;
  coolingCount: number;
  readyExplicitCount: number;
  unknownKeys: string[];
  extraSections: ExtraSectionInfo[];
  sampleRecognized: ParsedSample[];
  detectedContainer: string | null;
  emptyOreWarning?: boolean;
  error?: string;
}

export interface SyncMeta {
  lastSyncAt: number | null;
  lastSource: EntrySource | null;
  lastSummary: string;
  extraSections: ExtraSectionInfo[];
}

export type TunnelHeatLevel = "bot" | "hot" | "warm" | "calm";

export interface TunnelHeatStat {
  samples: number;
  minLagSec: number;
  medianLagSec: number;
  fastRatio: number;
  level: TunnelHeatLevel;
}

export interface IslandBoatCount {
  total: number;
  anchored: number;
  sailing: number;
  byType: Record<string, number>;
}

export interface BoatSummary {
  total: number;
  anchored: number;
  sailing: number;
  byIsland: Record<string, IslandBoatCount>;
}

export interface GoldVeinEntry {
  id: string;
  tunnelId?: string;
  x?: number;
  z?: number;
  [key: string]: unknown;
}

export interface GoldHistoryItem {
  id: string;
  tunnelId?: string;
  x?: number;
  z?: number;
  seenAt: number;
  clearedAt: number | null;
}

export interface FerryRouteSpec {
  id: string;
  model: string;
  colour: string;
  stops: string[];
  seq: string[];
  hulls: number;
  cycle: number;
  offset: number;
  legs: unknown[];
}

export interface FerryServiceData {
  epoch: number;
  headway: number;
  dwell: number;
  routes: FerryRouteSpec[];
  fares: Record<string, Record<string, number>>;
}

export interface AirshipDeparture {
  k: string;
  depart: number;
  arrive: number;
  to: string;
  ship: string;
  grounded: boolean;
  island: string;
}

export interface AirshipFieldStatus {
  island: string;
  fare: number;
  boarding: {
    ship: string | null;
    to: string | null;
    depart: number | null;
    grounded: boolean;
  } | null;
  departures: AirshipDeparture[];
}

export interface AirshipServiceData {
  epoch: number;
  offset: number;
  cycle: number;
  model: string;
  fields: string[];
  weatherStatus: "clear" | "grounded";
  statusByField: Record<string, AirshipFieldStatus>;
}

export interface ShopSummary {
  soldCount: number;
  oldestSoldAt: number | null;
  newestSoldAt: number | null;
  shelfGroups: Record<string, number>;
}

export interface ShopServiceData {
  restockHour: number | null;
  prices: Record<string, number>;
  shops: Record<string, ShopSummary>;
}

export interface WaresItemQuote {
  buy: number | null;
  sell: number | null;
  stock: number | null;
}

export interface WaresServiceData {
  items: Record<string, WaresItemQuote>;
  rawCount: number;
}

export interface WorldServices {
  ferry: FerryServiceData | null;
  airship: AirshipServiceData | null;
  shop: ShopServiceData | null;
  wares?: WaresServiceData | null;
}

export type MineMode = "legacy" | "dynamic-v0126";

export interface LotEntry {
  id: string;
  x: number;
  z: number;
  y: number;
  area: number;
}

export interface LotsSnapshot {
  syncedAt: string;
  totalLots: number;
  islands: Record<string, LotEntry[]>;
}

export interface IslandLotMarketStat {
  total: number;
  claimed: number;
  available: number;
  minAvailablePrice: number | null;
  avgAvailablePrice: number | null;
  maxAvailablePrice: number | null;
}

export interface LotCoordMarketEntry {
  claimed: boolean;
  price: number | null;
  id?: string;
}

export interface LotMarketData {
  total: number;
  claimed: number;
  available: number;
  uniqueOwners: number;
  maxLotsPerOwner: number;
  multiLotOwners: number;
  ruleLimit: number | null;
  byIsland: Record<string, IslandLotMarketStat>;
  claimedIds: string[];
  prices: Record<string, number>;
  byCoord?: Record<string, LotCoordMarketEntry>;
}

export interface ModuleContext {
  container: HTMLElement;
  onNavigateModule: (moduleId: string) => void;
  onOpenSyncDialog: (prefill?: string) => void;
  onOpenSettingsDialog: () => void;
  showToast: (message: string, tone?: "info" | "ok" | "warn" | "danger") => void;
}

export interface AtlasModuleHandle {
  updateTick?: (now: number) => void;
  onStateChange?: () => void;
  onShow?: () => void;
  destroy?: () => void;
}

export interface AtlasModule {
  id: string;
  title: string;
  description: string;
  mount: (ctx: ModuleContext) => AtlasModuleHandle | void;
}
