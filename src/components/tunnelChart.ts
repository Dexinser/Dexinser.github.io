import {
  getLandmarkById,
  getLandmarksForIsland,
  type IslandLandmark,
  type LandmarkCategory
} from "../data/landmarks";
import type { Island, VeinStatus } from "../types/world";
import { stateStore, type ComputedVeinState } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { el, fmtRemaining, svgEl } from "../utils/dom";

export type ChartZoom = "world" | "island" | "tunnel";

export interface ChartSelection {
  zoom: ChartZoom;
  islandSlug: string | "all";
  tunnelId: string | "all";
  selectedVeinId: string | null;
}

export interface TunnelChartCallbacks {
  onSelectIsland: (slug: string) => void;
  onSelectTunnel: (tunnelId: string) => void;
  onSelectVein: (veinId: string) => void;
  onBackWorld: () => void;
  onBackIsland: () => void;
  onCopyLandmark?: (lm: IslandLandmark) => void;
}

export const ISLAND_CN: Record<string, string> = {
  aldanore: "树之地",
  anarnore: "日之地",
  narondo: "火之石",
  helkanore: "冰之地",
  laiquahresta: "绿岸",
  ehtele: "水泉",
  "tol-lome": "暮岛"
};

export const ISLAND_SHORT_CN: Record<string, string> = {
  aldanore: "树",
  anarnore: "日",
  narondo: "火",
  helkanore: "冰",
  laiquahresta: "绿",
  ehtele: "泉",
  "tol-lome": "暮"
};

const STATUS_COLORS: Record<VeinStatus, string> = {
  ready: "var(--ready)",
  imminent: "var(--imminent)",
  cooling: "var(--cooling)",
  stale: "var(--stale)",
  depleted: "var(--depleted)",
  fresh: "var(--fresh)",
  bare: "var(--bare)",
  unknown: "var(--muted)"
};

const STATUS_LABELS: Record<VeinStatus, string> = {
  ready: "可开采",
  imminent: "即将刷新",
  cooling: "冷却中",
  stale: "待核实",
  depleted: "已枯竭",
  fresh: "新矿痕",
  bare: "裸岩",
  unknown: "未记录"
};

function isHollowStatus(status: VeinStatus): boolean {
  return status === "depleted" || status === "bare";
}

function veinDisplayLabel(st: ComputedVeinState): string {
  return st.officialLabel || STATUS_LABELS[st.status];
}

function inspectorBadgeText(st: ComputedVeinState): string {
  if (st.status === "imminent" && st.readyAt) return `即将 ${fmtRemaining(st.remainingMs)}`;
  if (st.status === "cooling" && st.readyAt) return `冷却 ${fmtRemaining(st.remainingMs)}`;
  if (st.status === "stale") return `待核实 · ${st.staleReason}`;
  return veinDisplayLabel(st);
}

const LANDMARK_COLORS: Record<LandmarkCategory, string> = {
  shop: "#ec4899",
  work: "#14b8a6",
  port: "#3b82f6",
  land: "#8b5cf6"
};

const LANDMARK_CAT_LABELS: Record<LandmarkCategory, string> = {
  shop: "商行/NPC",
  work: "工坊/设施",
  port: "飞艇/交通",
  land: "靠岸泊位"
};

interface TooltipTarget {
  kind: "vein" | "tunnel" | "landmark";
  id: string;
}

interface HostTooltipState {
  shell: HTMLElement;
  tip: HTMLElement;
  target: TooltipTarget | null;
}

interface CameraState {
  scopeKey: string;
  scale: number;
  cx: number;
  cy: number;
}

const tooltipStates = new WeakMap<HTMLElement, HostTooltipState>();
const cameraStore = new WeakMap<HTMLElement, CameraState>();
const panAbortStore = new WeakMap<HTMLElement, AbortController>();
const landmarkVisibleStore = new WeakMap<HTMLElement, boolean>();

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const ZOOM_DETAIL_THRESHOLD = 1.85;
const DRAG_THRESHOLD_PX = 4;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatMiniVeinTag(st: ComputedVeinState): string {
  if (st.officialLabel) return st.officialLabel;
  if (st.status === "ready") return "可挖";
  if (st.status === "stale") return "旧";
  if (st.status === "depleted") return "枯";
  if (st.status === "unknown") return "--";
  if (st.status === "imminent" && !st.readyAt) return "快好";
  return fmtRemaining(st.remainingMs);
}

function applyCamera(
  svg: SVGSVGElement,
  cam: CameraState,
  zoomPctEl: HTMLElement,
  resetBtn: HTMLButtonElement,
  W: number,
  H: number
): void {
  const vbW = W / cam.scale;
  const vbH = H / cam.scale;
  const vbX = cam.cx - vbW / 2;
  const vbY = cam.cy - vbH / 2;
  svg.setAttribute("viewBox", `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
  svg.classList.toggle("zoomed-detail", cam.scale >= ZOOM_DETAIL_THRESHOLD);
  zoomPctEl.textContent = `${Math.round(cam.scale * 100)}%`;
  resetBtn.disabled = cam.scale <= 1.001 && Math.abs(cam.cx - W / 2) < 1 && Math.abs(cam.cy - H / 2) < 1;
}

function fmtClockShort(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function populateTooltip(tip: HTMLElement, target: TooltipTarget, now: number): void {
  tip.replaceChildren();

  if (target.kind === "landmark") {
    const lm = getLandmarkById(target.id);
    if (!lm) return;
    const isl = worldData.byIslandSlug.get(lm.islandSlug);
    const cn = isl ? ISLAND_CN[isl.slug] ?? isl.name : lm.islandSlug;
    tip.appendChild(
      el("div", { className: "chart-tooltip-head" },
        el("strong", { textContent: lm.name }),
        el("span", {
          className: "badge badge-accent",
          style: `border-color:${LANDMARK_COLORS[lm.cat]};color:${LANDMARK_COLORS[lm.cat]};background:var(--surface-2);`,
          textContent: LANDMARK_CAT_LABELS[lm.cat]
        })
      )
    );
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-meta mono",
        textContent: `${cn} · 坐标 (${Math.round(lm.x)}, ${Math.round(lm.z)})`
      })
    );
    tip.appendChild(el("div", { className: "small", textContent: lm.desc }));
    tip.appendChild(el("div", { className: "chart-tooltip-hint", textContent: "点击复制坐标" }));
    return;
  }

  if (target.kind === "vein") {
    const v = stateStore.getEffectiveVeinById(target.id);
    if (!v) return;
    const t = worldData.byTunnelId.get(v.tunnelId);
    const isl = worldData.byIslandSlug.get(v.islandSlug);
    const cn = isl ? ISLAND_CN[isl.slug] ?? isl.name : v.islandSlug;
    const st = stateStore.computeStatus(v.id, now);
    const watched = stateStore.isWatched(v.id);

    const head = el("div", { className: "chart-tooltip-head" },
      el("strong", { className: "mono", textContent: `${cn} · ${v.label}` }),
      v.isNew ? el("span", { className: "badge badge-new-vein", textContent: "动态池" }) : null,
      watched ? el("span", { className: "chart-tooltip-star", textContent: "★ 已盯防" }) : null,
      el("span", {
        className: `badge badge-${st.status === "unknown" ? "unknown" : st.status}`,
        textContent: veinDisplayLabel(st)
      })
    );
    tip.appendChild(head);

    let mainText = st.stageKind === "uncovered" ? "本次快照未覆盖该矿道" : "暂无记录（点击后可手动打卡）";
    let mainCls = "chart-tooltip-time";
    if (st.status === "ready") {
      mainText = veinDisplayLabel(st);
      mainCls = "chart-tooltip-time ready";
    } else if (st.status === "fresh") {
      mainText = veinDisplayLabel(st);
      mainCls = "chart-tooltip-time fresh";
    } else if (st.status === "bare" || st.status === "depleted") {
      mainText = veinDisplayLabel(st);
      mainCls = "chart-tooltip-time bare";
    } else if (st.status === "imminent" && !st.readyAt) {
      mainText = veinDisplayLabel(st);
      mainCls = "chart-tooltip-time imminent";
    } else if ((st.status === "imminent" || st.status === "cooling") && st.readyAt) {
      mainText = `还有 ${fmtRemaining(st.remainingMs)} 刷新（预计 ${fmtClockShort(st.readyAt)}）`;
      mainCls = `chart-tooltip-time ${st.status}`;
    } else if (st.status === "stale") {
      mainText = `待核实 · ${st.staleReason || "快照偏旧"}`;
      mainCls = "chart-tooltip-time stale";
    }
    tip.appendChild(el("div", { className: `${mainCls} mono`, textContent: mainText }));

    tip.appendChild(
      el("div", {
        className: "chart-tooltip-meta mono",
        textContent: `洞深 ${v.depth}m / ${t?.length ?? "?"}m · 坐标 (${Math.round(v.x)}, ${Math.round(v.z)})`
      })
    );
    tip.appendChild(el("div", { className: "chart-tooltip-hint", textContent: "点击选中 · 可在下方打卡或盯防" }));
    return;
  }

  // Tunnel badge summary tooltip
  const t = worldData.byTunnelId.get(target.id);
  if (!t) return;
  const isl = worldData.byIslandSlug.get(t.islandSlug);
  const cn = isl ? ISLAND_CN[isl.slug] ?? isl.name : t.islandSlug;

  if (t.kind === "catacomb") {
    tip.appendChild(
      el("div", { className: "chart-tooltip-head" },
        el("strong", { className: "mono", textContent: `🔥 ${cn} · 苍火墓窟` }),
        el("span", { className: "badge badge-catacomb mono", textContent: t.short })
      )
    );
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-meta mono",
        textContent: `地下石窟与 Boss 战入口 · 坐标 (${Math.round(t.mouth.x)}, ${Math.round(t.mouth.z)})`
      })
    );
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-time",
        textContent: "带武器与铁质提灯进入；先在吊篮火/集结火转化胆魄再推雾门！"
      })
    );
    tip.appendChild(el("div", { className: "chart-tooltip-hint", textContent: "下方 T5 卡片可一键复制坐标或看攻略" }));
    return;
  }

  const veins = stateStore.getEffectiveVeinsForTunnel(t.id);

  let ready = 0;
  let imminent = 0;
  let cooling = 0;
  let stale = 0;
  let depleted = 0;
  let fresh = 0;
  let bare = 0;
  let uncovered = 0;
  let soonest: { label: string; remainingMs: number; readyAt: number } | null = null;
  for (const v of veins) {
    const st = stateStore.computeStatus(v.id, now);
    if (st.status === "ready") ready++;
    else if (st.status === "stale") stale++;
    else if (st.status === "fresh") fresh++;
    else if (st.status === "bare" || st.status === "depleted") {
      if (st.status === "bare") bare++;
      else depleted++;
    } else if (st.stageKind === "uncovered") uncovered++;
    else if (st.status === "imminent" || st.status === "cooling") {
      if (st.status === "imminent") imminent++;
      else cooling++;
      if (st.readyAt && (!soonest || st.remainingMs < soonest.remainingMs)) {
        soonest = { label: v.label, remainingMs: st.remainingMs, readyAt: st.readyAt };
      }
    }
  }

  tip.appendChild(
    el("div", { className: "chart-tooltip-head" },
      el("strong", { className: "mono", textContent: `${cn} · ${t.short}` }),
      el("span", { className: "badge badge-accent mono", textContent: `${veins.length} 脉 · ${t.length}m` })
    )
  );
  tip.appendChild(
    el("div", {
      className: "chart-tooltip-meta mono",
      textContent: stateStore.getMineMode() === "dynamic-v0126"
        ? `可采 ${ready} · 即将复原 ${imminent} · 新矿痕 ${fresh} · 裸岩 ${bare}${uncovered > 0 ? ` · 未同步 ${uncovered}` : ""}`
        : `可挖 ${ready} · 即将 ${imminent} · 冷却 ${cooling}${depleted > 0 ? ` · 枯竭 ${depleted}` : ""}${stale > 0 ? ` · 待核实 ${stale}` : ""}`
    })
  );
  if (soonest) {
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-time mono",
        textContent: `最快刷新：${soonest.label} 还有 ${fmtRemaining(soonest.remainingMs)}（${fmtClockShort(soonest.readyAt)}）`
      })
    );
  } else if (imminent > 0) {
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-time imminent mono",
        textContent: `当前有 ${imminent} 脉即将复原`
      })
    );
  } else if (ready > 0) {
    tip.appendChild(el("div", { className: "chart-tooltip-time ready mono", textContent: `当前有 ${ready} 脉可采` }));
  } else if (fresh > 0 || bare > 0) {
    tip.appendChild(el("div", { className: "chart-tooltip-time muted", textContent: `新矿痕 ${fresh} · 裸岩 ${bare}` }));
  } else if (uncovered > 0) {
    tip.appendChild(el("div", { className: "chart-tooltip-time stale", textContent: "本次快照未覆盖该矿道" }));
  } else {
    tip.appendChild(el("div", { className: "chart-tooltip-time stale", textContent: "暂无有效冷却倒计时" }));
  }
  const heat = stateStore.getTunnelHeat(t.id);
  if (heat && "level" in heat) {
    const heatLabel =
      heat.level === "bot" ? "🔥 极卷" : heat.level === "hot" ? "⚡ 较热" : heat.level === "warm" ? "🌊 适中" : "🌿 冷清";
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-meta mono",
        textContent: `竞争热度：${heatLabel} · 中位被挖 +${heat.medianLagSec}s（近 ${heat.samples} 次）`
      })
    );
  }
  if (t.id === "aldanore-t4") {
    tip.appendChild(
      el("div", {
        className: "chart-tooltip-meta",
        textContent: "注：主岛锯木厂上方矿道尽头含 0.126.15 可开启木门（需带提灯）。"
      })
    );
  }
  tip.appendChild(el("div", { className: "chart-tooltip-hint", textContent: "点击放大查看单矿道剖面" }));
}

function positionTooltip(state: HostTooltipState, clientX: number, clientY: number): void {
  const { shell, tip } = state;
  const sRect = shell.getBoundingClientRect();
  const relX = clientX - sRect.left;
  const relY = clientY - sRect.top;
  const tRect = tip.getBoundingClientRect();
  const pad = 8;
  const offset = 14;

  let left = relX + offset;
  if (left + tRect.width + pad > sRect.width) {
    left = relX - tRect.width - offset;
  }
  left = clamp(left, pad, Math.max(pad, sRect.width - tRect.width - pad));

  let top = relY - tRect.height - offset;
  if (top < pad) {
    top = relY + offset;
  }
  top = clamp(top, pad, Math.max(pad, sRect.height - tRect.height - pad));

  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function bindTooltipHandlers(
  node: SVGElement,
  target: TooltipTarget,
  tipState: HostTooltipState
): void {
  const showAt = (clientX: number, clientY: number) => {
    tipState.target = target;
    populateTooltip(tipState.tip, target, Date.now());
    tipState.tip.hidden = false;
    positionTooltip(tipState, clientX, clientY);
  };
  const hide = () => {
    if (tipState.target?.kind === target.kind && tipState.target?.id === target.id) {
      tipState.target = null;
      tipState.tip.hidden = true;
    }
  };
  node.addEventListener("pointerenter", (e) => {
    const pe = e as PointerEvent;
    showAt(pe.clientX, pe.clientY);
  });
  node.addEventListener("pointermove", (e) => {
    if (!tipState.target || tipState.tip.hidden) return;
    const pe = e as PointerEvent;
    positionTooltip(tipState, pe.clientX, pe.clientY);
  });
  node.addEventListener("pointerleave", hide);
  node.addEventListener("focus", () => {
    const r = node.getBoundingClientRect();
    showAt(r.left + r.width / 2, r.top + r.height / 2);
  });
  node.addEventListener("blur", hide);
}

export function hideChartTooltip(host: HTMLElement): void {
  const state = tooltipStates.get(host);
  if (!state) return;
  state.target = null;
  state.tip.hidden = true;
}

function islandColor(island: Island): string {
  if (island.slug === "helkanore") return "var(--biome-icy)";
  if (island.biome === "desert") return "var(--biome-desert)";
  if (island.biome === "volcanic") return "var(--biome-volcanic)";
  return "var(--biome-temperate)";
}

function formatTunnelVeinTag(st: ComputedVeinState, depth: number): string {
  if (st.officialLabel) return st.officialLabel;
  if (st.status === "ready") return "可挖";
  if (st.status === "stale") return "待核实";
  if (st.status === "depleted") return "已枯竭";
  if (st.status === "unknown") return `${depth}m`;
  if (st.status === "imminent" && !st.readyAt) return "即将复原";
  return fmtRemaining(st.remainingMs);
}

/**
 * Simple 2D box de-collision pass so tunnel mouth badges never overlap each other.
 */
function resolveBoxCollisions(
  boxes: Array<{ x: number; y: number; w: number; h: number }>,
  W: number,
  H: number
): void {
  const padX = 12;
  const padTop = 24;
  const padBottom = 14;
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapX = (a.w + b.w) / 2 + 8 - Math.abs(a.x - b.x);
        const overlapY = (a.h + b.h) / 2 + 6 - Math.abs(a.y - b.y);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const shift = overlapY / 2 + 1;
            if (a.y <= b.y) {
              a.y -= shift;
              b.y += shift;
            } else {
              a.y += shift;
              b.y -= shift;
            }
          } else {
            const shift = overlapX / 2 + 1;
            if (a.x <= b.x) {
              a.x -= shift;
              b.x += shift;
            } else {
              a.x += shift;
              b.x -= shift;
            }
          }
        }
      }
    }
    for (const b of boxes) {
      b.x = clamp(b.x, padX + b.w / 2, W - padX - b.w / 2);
      b.y = clamp(b.y, padTop + b.h / 2, H - padBottom - b.h / 2);
    }
    if (!moved) break;
  }
}

export function renderTunnelChart(
  host: HTMLElement,
  selection: ChartSelection,
  callbacks: TunnelChartCallbacks,
  now = Date.now()
): void {
  // Clean up previous pan/zoom listeners so window listeners never leak across re-renders
  panAbortStore.get(host)?.abort();
  const abortController = new AbortController();
  const { signal } = abortController;
  panAbortStore.set(host, abortController);

  host.replaceChildren();

  const header = el("div", { className: "card-header" });
  const crumb = el("div", { className: "btn-group" });
  crumb.appendChild(
    el("button", {
      type: "button",
      className: `btn sm${selection.zoom === "world" ? " active" : ""}`,
      textContent: "七岛总览",
      onclick: () => callbacks.onBackWorld()
    })
  );

  if (selection.islandSlug !== "all") {
    const isl = worldData.byIslandSlug.get(selection.islandSlug);
    if (isl) {
      crumb.appendChild(el("span", { className: "muted small", textContent: "/" }));
      crumb.appendChild(
        el("button", {
          type: "button",
          className: `btn sm${selection.zoom === "island" ? " active" : ""}`,
          textContent: `${ISLAND_CN[isl.slug] ?? isl.name}`,
          onclick: () => callbacks.onBackIsland()
        })
      );
    }
  }

  if (selection.tunnelId !== "all") {
    const t = worldData.byTunnelId.get(selection.tunnelId);
    if (t) {
      const tVeins = stateStore.getEffectiveVeinsForTunnel(t.id);
      const allWatched = tVeins.length > 0 && tVeins.every((v) => stateStore.isWatched(v.id));
      crumb.appendChild(el("span", { className: "muted small", textContent: "/" }));
      crumb.appendChild(
        el("span", {
          className: "badge badge-accent mono",
          textContent: `${t.short} · ${t.length}m · ${tVeins.length}脉`
        })
      );
      crumb.appendChild(
        el("button", {
          type: "button",
          className: `btn sm${allWatched ? " star-active" : ""}`,
          textContent: allWatched ? "★ 已盯防整洞" : "☆ 盯防整条矿道",
          onclick: () => stateStore.watchTunnel(t.id)
        })
      );
    }
  }

  if (selection.zoom === "island" && selection.islandSlug !== "all") {
    const showLm = landmarkVisibleStore.get(host) ?? true;
    crumb.appendChild(
      el("button", {
        type: "button",
        className: `btn sm${showLm ? " active" : ""}`,
        textContent: showLm ? "地标：开" : "地标：关",
        title: "显示或隐藏岛屿重要设施、商行、咖啡馆与靠岸点",
        onclick: () => {
          landmarkVisibleStore.set(host, !showLm);
          renderTunnelChart(host, selection, callbacks, Date.now());
        }
      })
    );
  }

  header.appendChild(el("h2", { className: "card-title", textContent: "实测坐标矿脉海图" }));
  header.appendChild(crumb);
  host.appendChild(header);

  const shell = el("div", { className: "chart-shell" });
  const tip = el("div", { className: "chart-tooltip", role: "tooltip", hidden: true });
  const tipState: HostTooltipState = { shell, tip, target: null };
  tooltipStates.set(host, tipState);

  const W = 760;
  const H = 570;

  let svg: SVGSVGElement;
  if (selection.zoom === "tunnel" && selection.tunnelId !== "all") {
    svg = buildTunnelSvg(selection.tunnelId, selection.selectedVeinId, callbacks, tipState, now, W, H);
  } else if (selection.zoom === "island" && selection.islandSlug !== "all") {
    const showLm = landmarkVisibleStore.get(host) ?? true;
    svg = buildIslandSvg(selection.islandSlug, selection.selectedVeinId, callbacks, tipState, now, W, H, showLm);
  } else {
    svg = buildWorldSvg(callbacks, now, W, H);
  }

  shell.appendChild(svg);
  shell.appendChild(tip);

  // Camera state persists within the same zoom/island/tunnel scope across 1s/state re-renders
  const scopeKey = `${selection.zoom}:${selection.islandSlug}:${selection.tunnelId}`;
  const prevCam = cameraStore.get(host);
  const cam: CameraState =
    prevCam && prevCam.scopeKey === scopeKey
      ? prevCam
      : { scopeKey, scale: 1, cx: W / 2, cy: H / 2 };
  cameraStore.set(host, cam);

  const zoomOutBtn = el("button", {
    type: "button",
    className: "chart-zoom-btn",
    title: "缩小",
    "aria-label": "缩小地图",
    textContent: "−"
  });
  const zoomPctBtn = el("button", {
    type: "button",
    className: "chart-zoom-btn chart-zoom-pct mono",
    title: "点击重置到 100%",
    "aria-label": "重置缩放比例",
    textContent: "100%"
  });
  const zoomInBtn = el("button", {
    type: "button",
    className: "chart-zoom-btn",
    title: "放大",
    "aria-label": "放大地图",
    textContent: "+"
  });
  const resetBtn = el("button", {
    type: "button",
    className: "chart-zoom-btn",
    title: "复位视图",
    "aria-label": "复位地图视图",
    textContent: "复位"
  });
  const zoomControls = el("div", { className: "chart-zoom-controls", role: "group", "aria-label": "地图缩放控制" },
    zoomOutBtn,
    zoomPctBtn,
    zoomInBtn,
    resetBtn
  );
  shell.appendChild(zoomControls);

  const syncCamera = () => applyCamera(svg, cam, zoomPctBtn, resetBtn, W, H);
  const resetCamera = () => {
    cam.scale = 1;
    cam.cx = W / 2;
    cam.cy = H / 2;
    syncCamera();
  };
  const zoomAtClientPoint = (nextScaleRaw: number, clientX?: number, clientY?: number) => {
    const nextScale = clamp(nextScaleRaw, MIN_ZOOM, MAX_ZOOM);
    if (nextScale <= 1.001) {
      resetCamera();
      return;
    }
    const rect = svg.getBoundingClientRect();
    const vbW = W / cam.scale;
    const vbH = H / cam.scale;
    const vbX = cam.cx - vbW / 2;
    const vbY = cam.cy - vbH / 2;

    let fracX = 0.5;
    let fracY = 0.5;
    if (clientX !== undefined && clientY !== undefined && rect.width > 0 && rect.height > 0) {
      fracX = clamp((clientX - rect.left) / rect.width, 0, 1);
      fracY = clamp((clientY - rect.top) / rect.height, 0, 1);
    }
    const anchorX = vbX + fracX * vbW;
    const anchorY = vbY + fracY * vbH;

    const nextVbW = W / nextScale;
    const nextVbH = H / nextScale;
    cam.scale = nextScale;
    cam.cx = clamp(anchorX + (0.5 - fracX) * nextVbW, 0, W);
    cam.cy = clamp(anchorY + (0.5 - fracY) * nextVbH, 0, H);
    syncCamera();
  };

  zoomOutBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hideChartTooltip(host);
    zoomAtClientPoint(cam.scale / 1.35);
  }, { signal });
  zoomInBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hideChartTooltip(host);
    zoomAtClientPoint(cam.scale * 1.35);
  }, { signal });
  zoomPctBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hideChartTooltip(host);
    resetCamera();
  }, { signal });
  resetBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hideChartTooltip(host);
    resetCamera();
  }, { signal });

  // Mouse wheel zoom centered on cursor
  shell.addEventListener("wheel", (e) => {
    e.preventDefault();
    hideChartTooltip(host);
    const delta = clamp(e.deltaY, -120, 120);
    const factor = Math.exp(-delta * 0.0028);
    zoomAtClientPoint(cam.scale * factor, e.clientX, e.clientY);
  }, { passive: false, signal });

  // Drag-to-pan with click suppression so dragging never triggers unintended node clicks
  let dragState: {
    active: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
  } = { active: false, dragging: false, startX: 0, startY: 0, startCx: cam.cx, startCy: cam.cy };
  let suppressNextClick = false;

  shell.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest(".chart-zoom-controls")) return;
    dragState = {
      active: true,
      dragging: false,
      startX: e.clientX,
      startY: e.clientY,
      startCx: cam.cx,
      startCy: cam.cy
    };
  }, { signal });

  window.addEventListener("pointermove", (e) => {
    if (!dragState.active) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.dragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      dragState.dragging = true;
      shell.classList.add("is-dragging");
      hideChartTooltip(host);
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const svgDx = (dx / rect.width) * (W / cam.scale);
    const svgDy = (dy / rect.height) * (H / cam.scale);
    const minCx = cam.scale > 1.001 ? 0 : W * 0.2;
    const maxCx = cam.scale > 1.001 ? W : W * 0.8;
    const minCy = cam.scale > 1.001 ? 0 : H * 0.2;
    const maxCy = cam.scale > 1.001 ? H : H * 0.8;
    cam.cx = clamp(dragState.startCx - svgDx, minCx, maxCx);
    cam.cy = clamp(dragState.startCy - svgDy, minCy, maxCy);
    syncCamera();
  }, { signal });

  const endDrag = () => {
    if (!dragState.active) return;
    if (dragState.dragging) {
      suppressNextClick = true;
      queueMicrotask(() => {
        suppressNextClick = false;
      });
    }
    dragState.active = false;
    dragState.dragging = false;
    shell.classList.remove("is-dragging");
  };
  window.addEventListener("pointerup", endDrag, { signal });
  window.addEventListener("pointercancel", endDrag, { signal });

  shell.addEventListener("click", (e) => {
    if (!suppressNextClick) return;
    e.stopPropagation();
    e.preventDefault();
    suppressNextClick = false;
  }, { capture: true, signal });

  // Double-click empty area zooms in toward cursor (or resets when already deeply zoomed)
  svg.addEventListener("dblclick", (e) => {
    const target = e.target as Element | null;
    if (target?.closest(".vein-node, .mouth-badge, .chart-zoom-controls")) return;
    hideChartTooltip(host);
    if (cam.scale >= 4) resetCamera();
    else zoomAtClientPoint(cam.scale * 1.8, e.clientX, e.clientY);
  }, { signal });

  syncCamera();
  host.appendChild(shell);

  // Legend
  host.appendChild(
    el("div", { className: "chart-legend" },
      ...(stateStore.getMineMode() === "dynamic-v0126"
        ? [
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--ready);" }), "可采"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--imminent);" }), "即将复原"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--fresh);" }), "新矿痕"),
            el("span", null, el("span", { className: "legend-dot", style: "background:transparent;border:1.5px dashed var(--bare);" }), "裸岩"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--muted);" }), "未同步")
          ]
        : [
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--ready);" }), "可开采"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--imminent);" }), "即将刷新(≤5m)"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--cooling);" }), "冷却中"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--stale);" }), "待核实(偏旧)"),
            el("span", null, el("span", { className: "legend-dot", style: "background:transparent;border:1.5px dashed var(--depleted);" }), "已枯竭(空壳)"),
            el("span", null, el("span", { className: "legend-dot", style: "background:var(--muted);" }), "未记录")
          ]),
      el("span", null, el("span", { className: "legend-dot", style: "background:transparent;border:1.5px solid #06b6d4;" }), "动态池点位"),
      el("span", null, el("span", { style: "color:#ec4899;margin-right:3px;font-weight:700;" }, "◆"), "重要地标（悬停看说明 · 点击复制坐标）"),
      el("span", { className: "muted", textContent: "滚轮缩放 · 拖拽平移 · 悬停查看阶段 · 点击 T1/T2 放大矿道" })
    )
  );

  // Inspector bar for selected vein (with data-inspector-time for in-place tick updates)
  if (selection.selectedVeinId) {
    const v = stateStore.getEffectiveVeinById(selection.selectedVeinId);
    if (v) {
      const st = stateStore.computeStatus(v.id, now);
      const t = worldData.byTunnelId.get(v.tunnelId);
      const isl = worldData.byIslandSlug.get(v.islandSlug);
      const cn = isl ? ISLAND_CN[isl.slug] ?? isl.name : v.islandSlug;

      const statusBadge = el("span", {
        className: `badge badge-${st.status === "unknown" ? "unknown" : st.status} mono`,
        dataset: { inspectorBadge: v.id },
        textContent: inspectorBadgeText(st)
      });

      const watched = stateStore.isWatched(v.id);
      host.appendChild(
        el("div", { className: "inspector-bar" },
          el("div", null,
            el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" },
              el("strong", { className: "mono", textContent: `${cn} · ${v.label}` }),
              v.isNew ? el("span", { className: "badge badge-new-vein", textContent: "动态池" }) : null,
              statusBadge
            ),
            el("div", { className: "small muted mono", textContent: `坐标 (${v.x}, ${v.z}) · 洞深 ${v.depth}m / ${t?.length ?? "?"}m · ${v.id}` })
          ),
          el("div", { className: "btn-group" },
            el("button", {
              type: "button",
              className: `btn sm${watched ? " star-active" : ""}`,
              textContent: watched ? "★ 已盯防" : "☆ 盯防",
              onclick: () => stateStore.toggleWatch(v.id)
            }),
            el("button", { type: "button", className: "btn sm warn-btn", textContent: "刚刚挖走", onclick: () => stateStore.markMined(v.id) }),
            el("button", { type: "button", className: "btn sm ready-btn", textContent: "标记可挖", onclick: () => stateStore.markReady(v.id) }),
            st.entry ? el("button", { type: "button", className: "btn sm", textContent: "-1m", onclick: () => stateStore.adjustTime(v.id, -1) }) : null,
            st.entry ? el("button", { type: "button", className: "btn sm", textContent: "+1m", onclick: () => stateStore.adjustTime(v.id, 1) }) : null,
            st.entry ? el("button", { type: "button", className: "btn sm", textContent: "清除", onclick: () => stateStore.clearVein(v.id) }) : null
          )
        )
      );
    }
  }
}

/**
 * Lightweight 1-second patch inside existing SVG + inspector bar (zero DOM teardown!).
 */
export function patchChartCountdown(host: HTMLElement, now = Date.now()): void {
  const labels = host.querySelectorAll<SVGTextElement>("[data-vein-svg-label]");
  for (const elNode of labels) {
    const vid = elNode.dataset.veinSvgLabel;
    if (!vid) continue;
    const v = stateStore.getEffectiveVeinById(vid);
    if (!v) continue;
    const st = stateStore.computeStatus(vid, now);
    elNode.textContent = `${v.label} · ${formatTunnelVeinTag(st, v.depth)}`;
  }

  const miniLabels = host.querySelectorAll<SVGTextElement>("[data-vein-svg-mini-label]");
  for (const elNode of miniLabels) {
    const vid = elNode.dataset.veinSvgMiniLabel;
    if (!vid) continue;
    const v = stateStore.getEffectiveVeinById(vid);
    if (!v) continue;
    const st = stateStore.computeStatus(vid, now);
    elNode.textContent = `${v.label} ${formatMiniVeinTag(st)}`;
  }

  const badge = host.querySelector<HTMLElement>("[data-inspector-badge]");
  if (badge) {
    const vid = badge.dataset.inspectorBadge;
    if (vid) {
      const st = stateStore.computeStatus(vid, now);
      badge.textContent = inspectorBadgeText(st);
    }
  }

  const tipState = tooltipStates.get(host);
  if (tipState && tipState.target && !tipState.tip.hidden) {
    populateTooltip(tipState.tip, tipState.target, now);
  }
}

function addGridAndCompass(svg: SVGSVGElement, W: number, H: number, step = 76): void {
  const g = svgEl("g", { opacity: "0.7" });
  for (let x = step; x < W; x += step) {
    g.appendChild(svgEl("line", { x1: x, y1: 0, x2: x, y2: H, stroke: "var(--grid-line)", "stroke-width": 1 }));
  }
  for (let y = step; y < H; y += step) {
    g.appendChild(svgEl("line", { x1: 0, y1: y, x2: W, y2: y, stroke: "var(--grid-line)", "stroke-width": 1 }));
  }
  svg.appendChild(g);

  const rose = svgEl("g", { transform: `translate(${W - 38}, 38)`, opacity: "0.75" },
    svgEl("circle", { cx: 0, cy: 0, r: 16, fill: "var(--surface)", "fill-opacity": "0.65", stroke: "var(--border)", "stroke-width": 1 }),
    svgEl("path", { d: "M0 -11 L3 0 L0 11 L-3 0 Z", fill: "var(--muted)", opacity: "0.5" }),
    svgEl("path", { d: "M0 -11 L3 0 L-3 0 Z", fill: "var(--accent)" }),
    svgEl("text", { x: 0, y: -19, "text-anchor": "middle", fill: "var(--muted)", "font-size": 9.5, "font-family": "var(--mono)" }, "N -Z")
  );
  svg.appendChild(rose);
}

function buildWorldSvg(callbacks: TunnelChartCallbacks, now: number, W: number, H: number): SVGSVGElement {
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart-svg",
    role: "img",
    "aria-label": "V2EX WORLD 七岛矿脉总览海图"
  });
  addGridAndCompass(svg, W, H);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const isl of worldData.islands) {
    minX = Math.min(minX, isl.bounds[0]);
    maxX = Math.max(maxX, isl.bounds[2]);
    minZ = Math.min(minZ, isl.bounds[1]);
    maxZ = Math.max(maxZ, isl.bounds[3]);
  }
  const pad = 480;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const scale = Math.min((W - 56) / spanX, (H - 56) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  const islandLayer = svgEl("g");
  const labelLayer = svgEl("g");

  for (const isl of worldData.islands) {
    const x1 = sx(isl.bounds[0]);
    const y1 = sy(isl.bounds[1]);
    const rw = Math.max(22, sx(isl.bounds[2]) - x1);
    const rh = Math.max(18, sy(isl.bounds[3]) - y1);
    const cx = sx(isl.center[0]);
    const cy = sy(isl.center[1]);
    const hasMines = isl.tunnels.length > 0;
    const fill = islandColor(isl);

    let ready = 0, imminent = 0, cooling = 0, stale = 0, depleted = 0, fresh = 0, bare = 0, totalVeins = 0;
    if (hasMines) {
      for (const tid of isl.tunnels) {
        for (const v of stateStore.getEffectiveVeinsForTunnel(tid)) {
          totalVeins++;
          const st = stateStore.computeStatus(v.id, now).status;
          if (st === "ready") ready++;
          else if (st === "imminent") imminent++;
          else if (st === "cooling") cooling++;
          else if (st === "stale") stale++;
          else if (st === "fresh") fresh++;
          else if (st === "bare") bare++;
          else if (st === "depleted") depleted++;
        }
      }
    }

    const shapeGroup = svgEl("g", { style: hasMines ? "cursor:pointer" : "opacity:0.6" });
    shapeGroup.appendChild(
      svgEl("rect", {
        x: x1, y: y1, width: rw, height: rh,
        rx: Math.min(rw, rh) * 0.34,
        fill, "fill-opacity": hasMines ? "0.22" : "0.10",
        stroke: fill, "stroke-width": hasMines ? "1.8" : "1"
      })
    );

    if (hasMines) {
      for (const tid of isl.tunnels) {
        const t = worldData.byTunnelId.get(tid);
        if (!t) continue;
        shapeGroup.appendChild(
          svgEl("circle", {
            cx: sx(t.mouth.x), cy: sy(t.mouth.z), r: 3.2,
            fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 0.9
          })
        );
      }
      shapeGroup.addEventListener("click", () => callbacks.onSelectIsland(isl.slug));
    }
    islandLayer.appendChild(shapeGroup);

    // Top-most island pill label
    const cnName = ISLAND_CN[isl.slug] ?? isl.name;
    const islBoatCount = stateStore.getBoatSummary()?.byIsland[isl.slug]?.total ?? 0;
    const boatSuffix = islBoatCount > 0 ? ` · ⛵${islBoatCount}` : "";
    const sub = hasMines
      ? (stateStore.getMineMode() === "dynamic-v0126"
        ? `${isl.counts.tunnels}洞${totalVeins}脉 · 采${ready} 复${imminent} 痕${fresh} 岩${bare}${boatSuffix}`
        : `${isl.counts.tunnels}洞${totalVeins}脉 · 可${ready} 近${imminent} 冷${cooling}${depleted > 0 ? ` 枯${depleted}` : ""}${stale > 0 ? ` 旧${stale}` : ""}${boatSuffix}`)
      : (islBoatCount > 0 ? `无矿道 · ⛵${islBoatCount}` : "无矿道");
    const pillW = Math.max(hasMines ? 128 : 68, sub.length * 6.8 + 18) + (imminent > 0 ? 14 : 0);
    const pillH = hasMines ? 34 : 22;
    const lx = clamp(cx, pillW / 2 + 8, W - pillW / 2 - 8);
    const ly = clamp(cy, pillH / 2 + 8, H - pillH / 2 - 8);

    const lblGroup = svgEl("g", { style: hasMines ? "cursor:pointer" : "" });
    if (hasMines) {
      lblGroup.setAttribute("tabindex", "0");
      lblGroup.setAttribute("role", "button");
      lblGroup.setAttribute("aria-label", `${cnName} ${isl.name}，${isl.counts.tunnels}条矿道`);
      lblGroup.addEventListener("click", () => callbacks.onSelectIsland(isl.slug));
      lblGroup.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          callbacks.onSelectIsland(isl.slug);
        }
      });
    }
    lblGroup.appendChild(
      svgEl("rect", {
        x: lx - pillW / 2, y: ly - pillH / 2, width: pillW, height: pillH, rx: 7,
        fill: "var(--surface)", "fill-opacity": hasMines ? "0.94" : "0.82",
        stroke: hasMines ? (imminent > 0 ? "var(--imminent)" : fill) : "var(--border)",
        "stroke-width": hasMines ? 1.4 : 1
      })
    );
    if (imminent > 0) {
      const dotX = lx - pillW / 2 + 11;
      const dotY = ly - 5;
      lblGroup.appendChild(
        svgEl("circle", { cx: dotX, cy: dotY, r: 5.5, fill: "var(--imminent)", class: "vein-pulse" })
      );
      lblGroup.appendChild(
        svgEl("circle", { cx: dotX, cy: dotY, r: 3.1, fill: "var(--imminent)" })
      );
    }
    lblGroup.appendChild(
      svgEl("text", {
        x: lx + (imminent > 0 ? 5 : 0), y: ly + (hasMines ? -2 : 4),
        "text-anchor": "middle", fill: "var(--ink)",
        "font-size": hasMines ? 12 : 10.5, "font-weight": "700"
      }, hasMines ? `${cnName} · ${isl.name}` : cnName)
    );
    if (hasMines) {
      lblGroup.appendChild(
        svgEl("text", {
          x: lx, y: ly + 11.5,
          "text-anchor": "middle", fill: "var(--muted)",
          "font-size": 10, "font-family": "var(--mono)"
        }, sub)
      );
    }
    labelLayer.appendChild(lblGroup);
  }

  svg.appendChild(islandLayer);
  svg.appendChild(labelLayer);
  return svg;
}

function buildIslandSvg(
  islandSlug: string,
  selectedVeinId: string | null,
  callbacks: TunnelChartCallbacks,
  tipState: HostTooltipState,
  now: number,
  W: number,
  H: number,
  showLandmarks = true
): SVGSVGElement {
  const isl = worldData.byIslandSlug.get(islandSlug);
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart-svg",
    role: "img",
    "aria-label": `${isl?.name ?? islandSlug} 矿道分布图`
  });

  // Layer 1: Grid, compass, background tint, harbour
  addGridAndCompass(svg, W, H);
  if (!isl) return svg;

  const tunnels = worldData.tunnelsByIsland.get(islandSlug) ?? [];
  const landmarks = showLandmarks ? getLandmarksForIsland(islandSlug) : [];
  let minX = isl.harbour.x, maxX = isl.harbour.x, minZ = isl.harbour.z, maxZ = isl.harbour.z;
  for (const t of tunnels) {
    for (const p of t.path) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
    }
  }
  for (const lm of landmarks) {
    minX = Math.min(minX, lm.x); maxX = Math.max(maxX, lm.x);
    minZ = Math.min(minZ, lm.z); maxZ = Math.max(maxZ, lm.z);
  }
  const padX = Math.max(120, (maxX - minX) * 0.2);
  const padZ = Math.max(120, (maxZ - minZ) * 0.2);
  minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

  const spanX = Math.max(200, maxX - minX);
  const spanZ = Math.max(200, maxZ - minZ);
  const scale = Math.min((W - 76) / spanX, (H - 76) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  const color = islandColor(isl);
  svg.appendChild(
    svgEl("rect", {
      x: 16, y: 16, width: W - 32, height: H - 32, rx: 12,
      fill: color, "fill-opacity": "0.06", stroke: color, "stroke-opacity": "0.3", "stroke-width": 1.2
    })
  );

  // Island title corner chip
  const displayCn =
    isl.slug === "anarnore"
      ? "日之地（太阳岛）"
      : isl.slug === "aldanore"
        ? "树之地（主岛）"
        : (ISLAND_CN[isl.slug] ?? isl.name);
  svg.appendChild(
    svgEl("text", {
      x: 28, y: 38, fill: "var(--muted)", "font-size": 12, "font-weight": "700"
    }, `${displayCn} · ${isl.name}（点击 T 编号放大单洞）`)
  );

  const hx = sx(isl.harbour.x);
  const hy = sy(isl.harbour.z);
  svg.appendChild(svgEl("rect", { x: hx - 5, y: hy - 5, width: 10, height: 10, rx: 2, fill: "var(--surface)", stroke: "var(--ink)", "stroke-width": 1.5 }));
  svg.appendChild(
    svgEl("text", {
      x: clamp(hx + 10, 28, W - 120), y: clamp(hy + 4, 30, H - 22),
      fill: "var(--muted)", "font-size": 10.5, "font-family": "var(--mono)"
    }, `港口 (${Math.round(isl.harbour.x)}, ${Math.round(isl.harbour.z)})`)
  );

  // Layer 2: ALL tunnel corridor polylines
  const corridorLayer = svgEl("g");
  // Layer 3: ALL vein dots
  const veinLayer = svgEl("g");
  // Layer 3.5: Zoom-revealed mini vein detail labels (fade in when zoomed >= 185%)
  const zoomDetailLayer = svgEl("g", { class: "zoom-detail-layer" });
  // Layer 4: ALL mouth callout badges (ALWAYS top-most so veins can NEVER cover T1/T2!)
  const badgeLayer = svgEl("g");

  const badgeSpecs: Array<{
    tunnelId: string;
    short: string;
    mx: number;
    my: number;
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
    ready: number;
    imminent: number;
    isCatacomb?: boolean;
  }> = [];

  for (const t of tunnels) {
    const isCatacomb = t.kind === "catacomb";
    const pts = t.path.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[2]).toFixed(1)}`).join(" ");
    corridorLayer.appendChild(
      svgEl("polyline", {
        points: pts, fill: "none", stroke: isCatacomb ? "#a855f7" : color,
        "stroke-width": isCatacomb ? 7 : 6, "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-opacity": isCatacomb ? "0.7" : "0.35",
        style: "cursor:pointer"
      })
    );
    const hitLine = svgEl("polyline", {
      points: pts, fill: "none", stroke: isCatacomb ? "#7e22ce" : "var(--ink)",
      "stroke-width": 1.5, "stroke-opacity": "0.55", "stroke-linecap": "round", "stroke-linejoin": "round",
      style: "cursor:pointer"
    });
    hitLine.addEventListener("click", () => callbacks.onSelectTunnel(t.id));
    corridorLayer.appendChild(hitLine);

    let ready = 0, imminent = 0, depleted = 0, fresh = 0, bare = 0;
    const effVeins = stateStore.getEffectiveVeinsForTunnel(t.id);
    for (const v of effVeins) {
      const computed = stateStore.computeStatus(v.id, now);
      const st = computed.status;
      if (st === "ready") ready++;
      else if (st === "imminent") imminent++;
      else if (st === "fresh") fresh++;
      else if (st === "bare") bare++;
      else if (st === "depleted") depleted++;

      const vx = sx(v.x);
      const vy = sy(v.z);
      const watched = stateStore.isWatched(v.id);
      const node = svgEl("g", { class: "vein-node", tabindex: "0", role: "button", "aria-label": `${v.label}` });
      // Invisible expanded hit target so hovering small dots is effortless
      node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 9.5, fill: "transparent" }));
      bindTooltipHandlers(node, { kind: "vein", id: v.id }, tipState);
      node.addEventListener("click", () => callbacks.onSelectVein(v.id));
      node.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          callbacks.onSelectVein(v.id);
        }
      });
      if (st === "imminent") {
        node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 8.5, fill: "var(--imminent)", class: "vein-pulse" }));
        node.appendChild(svgEl("circle", {
          cx: vx, cy: vy, r: 5.5, fill: "none",
          stroke: "var(--imminent)", "stroke-width": 1.8,
          "vector-effect": "non-scaling-stroke", class: "vein-pulse-ring"
        }));
      }
      if (v.isNew) {
        node.appendChild(svgEl("circle", {
          cx: vx, cy: vy, r: 6.4, fill: "none",
          stroke: "#06b6d4", "stroke-width": 1.5
        }));
      }
      if (watched) {
        node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 7.4, fill: "none", stroke: "#f59e0b", "stroke-width": 1.4, "stroke-dasharray": "2 1.6" }));
      }
      node.appendChild(
        svgEl("circle", {
          cx: vx, cy: vy, r: selectedVeinId === v.id ? 5.8 : 4.2,
          fill: STATUS_COLORS[st],
          "fill-opacity": isHollowStatus(st) ? "0.35" : "1",
          stroke: selectedVeinId === v.id ? "var(--ink)" : isHollowStatus(st) ? STATUS_COLORS[st] : "var(--surface)",
          "stroke-width": selectedVeinId === v.id ? 1.8 : isHollowStatus(st) ? 1.3 : 0.9,
          ...(isHollowStatus(st) ? { "stroke-dasharray": "2 1.5" } : {})
        })
      );
      veinLayer.appendChild(node);

      const miniText = `${v.label} ${formatMiniVeinTag(computed)}`;
      zoomDetailLayer.appendChild(
        svgEl("text", {
          x: (vx + 5.5).toFixed(1),
          y: (vy + 2).toFixed(1),
          fill: "var(--ink)",
          "font-size": 5.2,
          "font-weight": "700",
          "font-family": "var(--mono)",
          class: "zoom-detail-label",
          "data-vein-svg-mini-label": v.id
        }, miniText)
      );
    }

    // Compute outward vector from tunnel interior so badge floats OUTSIDE mouth away from veins
    const mx = sx(t.mouth.x);
    const my = sy(t.mouth.z);
    const refPt = t.path[Math.min(3, Math.max(0, t.path.length - 1))];
    let dx = mx - sx(refPt[0]);
    let dy = my - sy(refPt[2]);
    const len = Math.hypot(dx, dy);
    if (len < 0.01) {
      dx = 0;
      dy = -1;
    } else {
      dx /= len;
      dy /= len;
    }

    const text = isCatacomb
      ? "🔥 苍火墓窟"
      : stateStore.getMineMode() === "dynamic-v0126"
        ? `${t.short}${ready > 0 ? ` · ${ready}采` : imminent > 0 ? ` · ${imminent}复` : fresh > 0 ? ` · ${fresh}痕` : bare > 0 ? ` · ${bare}岩` : ` · ${effVeins.length}脉`}`
        : `${t.short}${ready > 0 ? ` · ${ready}可` : imminent > 0 ? ` · ${imminent}近` : depleted > 0 ? ` · ${depleted}枯` : ` · ${effVeins.length}脉`}`;
    const w = Math.max(isCatacomb ? 88 : 66, text.length * 7.8 + 16);
    const h = 23;
    const dist = 36;
    badgeSpecs.push({
      tunnelId: t.id,
      short: t.short,
      mx,
      my,
      text,
      x: mx + dx * dist,
      y: my + dy * dist,
      w,
      h,
      ready,
      imminent,
      isCatacomb
    });
  }

  // De-collide mouth badges and keep inside viewport
  resolveBoxCollisions(badgeSpecs, W, H);

  for (const b of badgeSpecs) {
    const strokeColor = b.isCatacomb ? "#a855f7" : b.ready > 0 ? "var(--ready)" : b.imminent > 0 ? "var(--imminent)" : color;
    const g = svgEl("g", {
      class: "mouth-badge",
      style: "cursor:pointer",
      tabindex: "0",
      role: "button",
      "aria-label": `放大查看矿道 ${b.short}`
    });
    bindTooltipHandlers(g, { kind: "tunnel", id: b.tunnelId }, tipState);
    g.addEventListener("click", () => callbacks.onSelectTunnel(b.tunnelId));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        callbacks.onSelectTunnel(b.tunnelId);
      }
    });

    // Leader line + mouth dot underneath pill
    g.appendChild(
      svgEl("line", {
        x1: b.mx, y1: b.my, x2: b.x, y2: b.y,
        stroke: strokeColor, "stroke-width": 1.4, "stroke-dasharray": "3 2"
      })
    );
    if (b.imminent > 0) {
      g.appendChild(
        svgEl("circle", {
          cx: b.mx, cy: b.my, r: 6.5, fill: "none",
          stroke: "var(--imminent)", "stroke-width": 1.6,
          "vector-effect": "non-scaling-stroke", class: "vein-pulse-ring"
        })
      );
    }
    g.appendChild(
      svgEl("circle", {
        cx: b.mx, cy: b.my, r: 4.5,
        fill: strokeColor, stroke: "var(--surface)", "stroke-width": 1.4
      })
    );
    // Opaque pill badge on top of everything
    g.appendChild(
      svgEl("rect", {
        x: b.x - b.w / 2, y: b.y - b.h / 2, width: b.w, height: b.h, rx: 6,
        fill: "var(--surface)", stroke: strokeColor, "stroke-width": 1.6
      })
    );
    g.appendChild(
      svgEl("text", {
        x: b.x, y: b.y + 4,
        "text-anchor": "middle", fill: "var(--ink)",
        "font-size": 11.5, "font-weight": "700", "font-family": "var(--mono)"
      }, b.text)
    );
    badgeLayer.appendChild(g);
  }

  // Render pulsing gold diamond marker for any active wild gold entry with numeric coordinates on this island
  for (const gEntry of stateStore.getGoldEntries()) {
    if (typeof gEntry.x !== "number" || typeof gEntry.z !== "number") continue;
    const belongsHere =
      (typeof gEntry.tunnelId === "string" && gEntry.tunnelId.startsWith(`${islandSlug}-`)) ||
      (gEntry.x >= isl.bounds[0] - 200 && gEntry.x <= isl.bounds[2] + 200 && gEntry.z >= isl.bounds[1] - 200 && gEntry.z <= isl.bounds[3] + 200);
    if (!belongsHere) continue;
    const gx = sx(gEntry.x);
    const gy = sy(gEntry.z);
    veinLayer.appendChild(
      svgEl("g", { class: "gold-marker", "aria-label": `野生金矿 ${gEntry.id}` },
        svgEl("circle", { cx: gx, cy: gy, r: 9, fill: "#eab308", class: "vein-pulse" }),
        svgEl("polygon", {
          points: `${gx},${gy - 6} ${gx + 6},${gy} ${gx},${gy + 6} ${gx - 6},${gy}`,
          fill: "#facc15", stroke: "#713f12", "stroke-width": 1.2
        })
      )
    );
  }

  // Layer 3.7: Key landmarks (shops, coffee, roaster, garden, airfield, landing spots)
  const landmarkLayer = svgEl("g", { class: "landmark-layer" });
  if (landmarks.length > 0) {
    const lmBoxes: Array<{
      lm: IslandLandmark;
      px: number;
      py: number;
      x: number;
      y: number;
      w: number;
      h: number;
    }> = landmarks.map((lm) => {
      const px = sx(lm.x);
      const py = sy(lm.z);
      const w = Math.max(66, lm.short.length * 8.2 + 12);
      const h = 17;
      return { lm, px, py, x: px, y: py - 18, w, h };
    });

    resolveBoxCollisions(lmBoxes, W, H);

    for (const item of lmBoxes) {
      const { lm, px, py, x, y } = item;
      const lmColor = LANDMARK_COLORS[lm.cat];
      const g = svgEl("g", {
        class: "vein-node",
        tabindex: "0",
        role: "button",
        "aria-label": `${lm.name}，坐标 ${Math.round(lm.x)}, ${Math.round(lm.z)}`
      });
      bindTooltipHandlers(g, { kind: "landmark", id: lm.id }, tipState);
      const onActivate = () => callbacks.onCopyLandmark?.(lm);
      g.addEventListener("click", onActivate);
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onActivate();
        }
      });

      g.appendChild(
        svgEl("line", {
          x1: px, y1: py, x2: x, y2: y,
          stroke: lmColor, "stroke-width": 1, "stroke-opacity": "0.55", "stroke-dasharray": "2 2"
        })
      );
      g.appendChild(svgEl("circle", { cx: px, cy: py, r: 10, fill: "transparent" }));
      g.appendChild(
        svgEl("polygon", {
          points: `${px},${py - 5.2} ${px + 5.2},${py} ${px},${py + 5.2} ${px - 5.2},${py}`,
          fill: lmColor, stroke: "var(--surface)", "stroke-width": 1.3
        })
      );
      g.appendChild(
        svgEl("text", {
          x, y: y + 3.5,
          "text-anchor": "middle",
          fill: "var(--ink)",
          "font-size": 9.8,
          "font-weight": "700",
          class: "zoom-detail-label"
        }, lm.short)
      );
      landmarkLayer.appendChild(g);
    }
  }

  svg.appendChild(corridorLayer);
  svg.appendChild(veinLayer);
  svg.appendChild(zoomDetailLayer);
  svg.appendChild(landmarkLayer);
  svg.appendChild(badgeLayer);
  return svg;
}

function buildTunnelSvg(
  tunnelId: string,
  selectedVeinId: string | null,
  callbacks: TunnelChartCallbacks,
  tipState: HostTooltipState,
  now: number,
  W: number,
  H: number
): SVGSVGElement {
  const t = worldData.byTunnelId.get(tunnelId);
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart-svg",
    role: "img",
    "aria-label": `${t?.id ?? tunnelId} 单矿道剖面放大图`
  });
  addGridAndCompass(svg, W, H);
  if (!t) return svg;

  const veins = stateStore.getEffectiveVeinsForTunnel(tunnelId);
  let minX = t.mouth.x, maxX = t.mouth.x, minZ = t.mouth.z, maxZ = t.mouth.z;
  for (const p of t.path) {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
  }
  for (const v of veins) {
    minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
    minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
  }
  const padX = Math.max(22, (maxX - minX) * 0.3);
  const padZ = Math.max(22, (maxZ - minZ) * 0.25);
  minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

  const spanX = Math.max(10, maxX - minX);
  const spanZ = Math.max(10, maxZ - minZ);
  const scale = Math.min((W - 140) / spanX, (H - 90) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  // Layer 1: Corridor & scale bar
  const pts = t.path.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[2]).toFixed(1)}`).join(" ");
  svg.appendChild(
    svgEl("polyline", {
      points: pts, fill: "none", stroke: "var(--surface)",
      "stroke-width": Math.max(18, t.width * scale * 2.2),
      "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-opacity": "0.92"
    })
  );
  svg.appendChild(
    svgEl("polyline", {
      points: pts, fill: "none", stroke: "var(--border)",
      "stroke-width": 2, "stroke-dasharray": "6 6", "stroke-linecap": "round", "stroke-linejoin": "round"
    })
  );

  const barPx = clamp(20 * scale, 24, 140);
  svg.appendChild(svgEl("line", { x1: 24, y1: H - 22, x2: 24 + barPx, y2: H - 22, stroke: "var(--ink)", "stroke-width": 2.2 }));
  svg.appendChild(svgEl("line", { x1: 24, y1: H - 27, x2: 24, y2: H - 17, stroke: "var(--ink)", "stroke-width": 2 }));
  svg.appendChild(svgEl("line", { x1: 24 + barPx, y1: H - 27, x2: 24 + barPx, y2: H - 17, stroke: "var(--ink)", "stroke-width": 2 }));
  svg.appendChild(svgEl("text", { x: 24 + barPx / 2, y: H - 30, "text-anchor": "middle", fill: "var(--muted)", "font-size": 11, "font-family": "var(--mono)" }, "20m"));

  // Layer 2: Vein dots & mouth marker
  const dotLayer = svgEl("g");
  const labelLayer = svgEl("g");

  const mx = sx(t.mouth.x);
  const my = sy(t.mouth.z);
  const p1 = t.path[Math.min(1, t.path.length - 1)];
  let mdx = mx - sx(p1[0]);
  let mdy = my - sy(p1[2]);
  const mlen = Math.hypot(mdx, mdy);
  if (mlen < 0.01) { mdx = 0; mdy = -1; } else { mdx /= mlen; mdy /= mlen; }
  const mouthLabelX = clamp(mx + mdx * 26, 86, W - 86);
  const mouthLabelY = clamp(my + mdy * 26, 22, H - 22);

  dotLayer.appendChild(svgEl("circle", { cx: mx, cy: my, r: 8.5, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 }));
  labelLayer.appendChild(
    svgEl("rect", {
      x: mouthLabelX - 72, y: mouthLabelY - 12, width: 144, height: 22, rx: 6,
      fill: "var(--surface)", stroke: "var(--accent)", "stroke-width": 1.4
    })
  );
  labelLayer.appendChild(
    svgEl("text", {
      x: mouthLabelX, y: mouthLabelY + 3, "text-anchor": "middle",
      fill: "var(--accent)", "font-size": 11, "font-weight": "700", "font-family": "var(--mono)"
    }, `洞口 (${Math.round(t.mouth.x)}, ${Math.round(t.mouth.z)})`)
  );

  // Build label boxes on left/right side with vertical de-collision
  const labelSpecs: Array<{
    veinId: string;
    label: string;
    vx: number;
    vy: number;
    side: "left" | "right";
    ly: number;
    status: VeinStatus;
    text: string;
    w: number;
  }> = [];

  for (const v of veins) {
    const st = stateStore.computeStatus(v.id, now);
    const vx = sx(v.x);
    const vy = sy(v.z);
    const isSel = selectedVeinId === v.id;
    const watched = stateStore.isWatched(v.id);
    const node = svgEl("g", {
      class: "vein-node", tabindex: "0", role: "button",
      "aria-label": `${v.label}，深度 ${v.depth}米`
    });
    bindTooltipHandlers(node, { kind: "vein", id: v.id }, tipState);
    node.addEventListener("click", () => callbacks.onSelectVein(v.id));
    node.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        callbacks.onSelectVein(v.id);
      }
    });

    if (st.status === "imminent") {
      node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 15.5, fill: "var(--imminent)", class: "vein-pulse" }));
      node.appendChild(svgEl("circle", {
        cx: vx, cy: vy, r: 11, fill: "none",
        stroke: "var(--imminent)", "stroke-width": 2.2,
        "vector-effect": "non-scaling-stroke", class: "vein-pulse-ring"
      }));
    }
    if (v.isNew) {
      node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 11.4, fill: "none", stroke: "#06b6d4", "stroke-width": 2.0 }));
    }
    if (watched) {
      node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 12.2, fill: "none", stroke: "#f59e0b", "stroke-width": 1.8, "stroke-dasharray": "3 2" }));
    }
    node.appendChild(
      svgEl("circle", {
        cx: vx, cy: vy, r: 13.5, fill: "none",
        stroke: isSel ? "var(--ink)" : "transparent",
        "stroke-width": 2.4, class: "vein-hit-ring", opacity: isSel ? "1" : "0"
      })
    );
    node.appendChild(
      svgEl("circle", {
        cx: vx, cy: vy, r: 9.5,
        fill: STATUS_COLORS[st.status],
        "fill-opacity": isHollowStatus(st.status) ? "0.35" : "1",
        stroke: isHollowStatus(st.status) ? STATUS_COLORS[st.status] : "var(--surface)",
        "stroke-width": 2,
        ...(isHollowStatus(st.status) ? { "stroke-dasharray": "3 2" } : {})
      })
    );
    node.appendChild(
      svgEl("text", {
        x: vx, y: vy + 3.4, "text-anchor": "middle",
        fill: isHollowStatus(st.status) ? "var(--ink)" : "var(--surface)",
        "font-size": 9.2, "font-weight": "700", "font-family": "var(--mono)"
      }, /-vp(\d+)$/i.test(v.id) ? `p${v.order}` : (v.isNew ? "新" : `v${v.order}`))
    );
    dotLayer.appendChild(node);

    const side: "left" | "right" = v.order % 2 === 0 ? "right" : "left";
    const text = `${v.label} · ${formatTunnelVeinTag(st, v.depth)}`;
    labelSpecs.push({
      veinId: v.id,
      label: v.label,
      vx,
      vy,
      side,
      ly: vy,
      status: st.status,
      text,
      w: Math.max(98, text.length * 7.6 + 14)
    });
  }

  // De-collide labels per side so they never overlap
  for (const side of ["left", "right"] as const) {
    const group = labelSpecs.filter((s) => s.side === side).sort((a, b) => a.vy - b.vy);
    const minGap = 24;
    for (let i = 1; i < group.length; i++) {
      if (group[i].ly - group[i - 1].ly < minGap) {
        group[i].ly = group[i - 1].ly + minGap;
      }
    }
    // Pull back if bottom overflows
    if (group.length > 0 && group[group.length - 1].ly > H - 22) {
      let overflow = group[group.length - 1].ly - (H - 22);
      for (let i = group.length - 1; i >= 0 && overflow > 0; i--) {
        const shift = Math.min(overflow, group[i].ly - (22 + i * minGap));
        group[i].ly -= Math.max(0, shift);
        overflow -= Math.max(0, shift);
      }
    }
  }

  // Layer 3: Render pill labels on top
  for (const s of labelSpecs) {
    const isSel = selectedVeinId === s.veinId;
    const strokeColor = isSel ? "var(--ink)" : STATUS_COLORS[s.status];
    const lx = s.side === "right"
      ? clamp(s.vx + 20 + s.w / 2, s.w / 2 + 8, W - s.w / 2 - 8)
      : clamp(s.vx - 20 - s.w / 2, s.w / 2 + 8, W - s.w / 2 - 8);
    const lineEndX = s.side === "right" ? lx - s.w / 2 : lx + s.w / 2;

    const g = svgEl("g", { style: "cursor:pointer" });
    bindTooltipHandlers(g, { kind: "vein", id: s.veinId }, tipState);
    g.addEventListener("click", () => callbacks.onSelectVein(s.veinId));

    g.appendChild(
      svgEl("line", {
        x1: s.vx, y1: s.vy, x2: lineEndX, y2: s.ly,
        stroke: strokeColor, "stroke-width": 1, opacity: "0.55"
      })
    );
    g.appendChild(
      svgEl("rect", {
        x: lx - s.w / 2, y: s.ly - 10.5, width: s.w, height: 21, rx: 5,
        fill: "var(--surface)", "fill-opacity": "0.95", stroke: strokeColor, "stroke-width": isSel ? 1.8 : 1.1
      })
    );
    g.appendChild(
      svgEl("text", {
        x: lx, y: s.ly + 3.8, "text-anchor": "middle",
        fill: "var(--ink)", "font-size": 10.5, "font-weight": "600", "font-family": "var(--mono)",
        "data-vein-svg-label": s.veinId
      }, s.text)
    );
    labelLayer.appendChild(g);
  }

  // Render pulsing gold diamond marker for any active wild gold entry inside this tunnel
  for (const gEntry of stateStore.getGoldEntries()) {
    if (typeof gEntry.x !== "number" || typeof gEntry.z !== "number") continue;
    if (gEntry.tunnelId && gEntry.tunnelId !== tunnelId) continue;
    if (!gEntry.tunnelId) {
      if (gEntry.x < minX || gEntry.x > maxX || gEntry.z < minZ || gEntry.z > maxZ) continue;
    }
    const gx = sx(gEntry.x);
    const gy = sy(gEntry.z);
    dotLayer.appendChild(
      svgEl("g", { class: "gold-marker", "aria-label": `野生金矿 ${gEntry.id}` },
        svgEl("circle", { cx: gx, cy: gy, r: 16, fill: "#eab308", class: "vein-pulse" }),
        svgEl("polygon", {
          points: `${gx},${gy - 10} ${gx + 10},${gy} ${gx},${gy + 10} ${gx - 10},${gy}`,
          fill: "#facc15", stroke: "#713f12", "stroke-width": 1.8
        })
      )
    );
  }

  svg.appendChild(dotLayer);
  svg.appendChild(labelLayer);
  return svg;
}
