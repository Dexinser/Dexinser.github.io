import { getLandmarksForIsland, type LandmarkCategory } from "../data/landmarks";
import {
  collectNearbyPlaces,
  focusBoundsAroundLot,
  islandFitBounds,
  lotHalfSize
} from "../services/lotMapCore.mjs";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import type { Island, LotEntry } from "../types/world";
import { el, svgEl } from "../utils/dom";
import { ISLAND_CN } from "./tunnelChart";

export interface LotMapView {
  islandSlug: string;
  lot: LotEntry;
  lots: LotEntry[];
  title?: string;
  priceLabel?: string;
  claimed?: boolean;
}

export interface LotMapCallbacks {
  onClose?: () => void;
  onCopy?: (coordText: string) => void;
}

interface CameraState {
  scopeKey: string;
  scale: number;
  cx: number;
  cy: number;
}

interface NearbyPlace {
  id: string;
  name: string;
  short: string;
  kind: string;
  x: number;
  z: number;
  dist: number;
}

const LANDMARK_COLORS: Record<LandmarkCategory, string> = {
  shop: "#ec4899",
  work: "#14b8a6",
  port: "#3b82f6",
  land: "#8b5cf6"
};

const cameraStore = new WeakMap<HTMLElement, CameraState>();
const panAbortStore = new WeakMap<HTMLElement, AbortController>();

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const DRAG_THRESHOLD_PX = 4;
const W = 760;
const H = 570;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function islandColor(island: Island): string {
  if (island.slug === "helkanore") return "var(--biome-icy)";
  if (island.biome === "desert") return "var(--biome-desert)";
  if (island.biome === "volcanic") return "var(--biome-volcanic)";
  return "var(--biome-temperate)";
}

function applyCamera(
  svg: SVGSVGElement,
  cam: CameraState,
  zoomPctEl: HTMLElement,
  resetBtn: HTMLButtonElement,
  focusCam: CameraState
): void {
  const vbW = W / cam.scale;
  const vbH = H / cam.scale;
  const vbX = cam.cx - vbW / 2;
  const vbY = cam.cy - vbH / 2;
  svg.setAttribute("viewBox", `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
  zoomPctEl.textContent = `${Math.round(cam.scale * 100)}%`;
  resetBtn.disabled =
    Math.abs(cam.scale - focusCam.scale) < 0.02 &&
    Math.abs(cam.cx - focusCam.cx) < 1 &&
    Math.abs(cam.cy - focusCam.cy) < 1;
}

function addGridAndCompass(svg: SVGSVGElement): void {
  const g = svgEl("g", { opacity: "0.7" });
  for (let x = 76; x < W; x += 76) {
    g.appendChild(svgEl("line", { x1: x, y1: 0, x2: x, y2: H, stroke: "var(--grid-line)", "stroke-width": 1 }));
  }
  for (let y = 76; y < H; y += 76) {
    g.appendChild(svgEl("line", { x1: 0, y1: y, x2: W, y2: y, stroke: "var(--grid-line)", "stroke-width": 1 }));
  }
  svg.appendChild(g);
  svg.appendChild(
    svgEl("g", { transform: `translate(${W - 38}, 38)`, opacity: "0.75" },
      svgEl("circle", { cx: 0, cy: 0, r: 16, fill: "var(--surface)", "fill-opacity": "0.65", stroke: "var(--border)", "stroke-width": 1 }),
      svgEl("path", { d: "M0 -11 L3 0 L0 11 L-3 0 Z", fill: "var(--muted)", opacity: "0.5" }),
      svgEl("path", { d: "M0 -11 L3 0 L-3 0 Z", fill: "var(--accent)" }),
      svgEl("text", { x: 0, y: -19, "text-anchor": "middle", fill: "var(--muted)", "font-size": 9.5, "font-family": "var(--mono)" }, "N -Z")
    )
  );
}

function outlinePoints(
  outline: Array<[number, number]>,
  sx: (x: number) => number,
  sy: (z: number) => number
): string {
  return outline.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(" ");
}

function resolveBoxCollisions(
  boxes: Array<{ x: number; y: number; w: number; h: number }>,
  width: number,
  height: number
): void {
  for (let iter = 0; iter < 14; iter++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapX = (a.w + b.w) / 2 + 6 - Math.abs(a.x - b.x);
        const overlapY = (a.h + b.h) / 2 + 4 - Math.abs(a.y - b.y);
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
    for (const box of boxes) {
      box.x = clamp(box.x, 12 + box.w / 2, width - 12 - box.w / 2);
      box.y = clamp(box.y, 28 + box.h / 2, height - 16 - box.h / 2);
    }
    if (!moved) break;
  }
}

function nearbyPlacesFor(view: LotMapView): NearbyPlace[] {
  const isl = worldData.byIslandSlug.get(view.islandSlug);
  const city = worldData.snapshot.city;
  const towns = worldData.snapshot.towns
    .filter((t) => t.island === isl?.id)
    .map((t) => ({ name: t.name, x: t.area.x, z: t.area.z }));
  return collectNearbyPlaces({
    lot: view.lot,
    landmarks: getLandmarksForIsland(view.islandSlug),
    harbour: isl?.harbour ?? null,
    tunnels: worldData.tunnelsByIsland.get(view.islandSlug) ?? [],
    city: city && isl && city.island === isl.id ? { x: city.area.x, z: city.area.z, name: "主城" } : null,
    towns
  }) as NearbyPlace[];
}

function buildLotSvg(view: LotMapView): { svg: SVGSVGElement; focusCam: CameraState } {
  const isl = worldData.byIslandSlug.get(view.islandSlug);
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart-svg",
    role: "img",
    "aria-label": `${view.lot.id} 地块位置海图`
  });
  addGridAndCompass(svg);
  if (!isl) return { svg, focusCam: { scopeKey: view.lot.id, scale: 1, cx: W / 2, cy: H / 2 } };

  const landmarks = getLandmarksForIsland(view.islandSlug);
  const tunnels = worldData.tunnelsByIsland.get(view.islandSlug) ?? [];
  const nearby = nearbyPlacesFor(view);
  const extraPoints = [
    { x: view.lot.x, z: view.lot.z },
    { x: isl.harbour.x, z: isl.harbour.z },
    ...view.lots.map((l) => ({ x: l.x, z: l.z })),
    ...landmarks.map((lm) => ({ x: lm.x, z: lm.z })),
    ...tunnels.map((t) => ({ x: t.mouth.x, z: t.mouth.z }))
  ];
  const islandBounds = islandFitBounds(isl.bounds, extraPoints, 90);
  const spanX = Math.max(200, islandBounds.maxX - islandBounds.minX);
  const spanZ = Math.max(200, islandBounds.maxZ - islandBounds.minZ);
  const scale = Math.min((W - 76) / spanX, (H - 76) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - islandBounds.minX) * scale;
  const sy = (z: number) => offY + (z - islandBounds.minZ) * scale;

  const color = islandColor(isl);
  svg.appendChild(
    svgEl("rect", {
      x: 16, y: 16, width: W - 32, height: H - 32, rx: 12,
      fill: color, "fill-opacity": "0.05", stroke: color, "stroke-opacity": "0.28", "stroke-width": 1.2
    })
  );

  const x1 = sx(isl.bounds[0]);
  const y1 = sy(isl.bounds[1]);
  svg.appendChild(
    svgEl("rect", {
      x: x1,
      y: y1,
      width: Math.max(18, sx(isl.bounds[2]) - x1),
      height: Math.max(16, sy(isl.bounds[3]) - y1),
      rx: 18,
      fill: color,
      "fill-opacity": "0.12",
      stroke: color,
      "stroke-opacity": "0.45",
      "stroke-width": 1.4
    })
  );

  const city = worldData.snapshot.city;
  if (city && city.island === isl.id && city.area.outline.length >= 3) {
    svg.appendChild(
      svgEl("polygon", {
        points: outlinePoints(city.area.outline, sx, sy),
        fill: "var(--accent)",
        "fill-opacity": "0.12",
        stroke: "var(--accent)",
        "stroke-opacity": "0.55",
        "stroke-width": 1.2
      })
    );
    svg.appendChild(
      svgEl("text", {
        x: sx(city.area.x),
        y: sy(city.area.z) - 8,
        "text-anchor": "middle",
        fill: "var(--accent)",
        "font-size": 11,
        "font-weight": "700"
      }, "主城")
    );
  }

  for (const town of worldData.snapshot.towns.filter((t) => t.island === isl.id)) {
    if (town.area.outline.length < 3) continue;
    svg.appendChild(
      svgEl("polygon", {
        points: outlinePoints(town.area.outline, sx, sy),
        fill: "#3b82f6",
        "fill-opacity": "0.10",
        stroke: "#3b82f6",
        "stroke-opacity": "0.5",
        "stroke-width": 1.1
      })
    );
  }

  const lotLayer = svgEl("g", { class: "lot-layer" });
  const half = lotHalfSize(view.lot.area);
  for (const lot of view.lots) {
    if (lot.id === view.lot.id) continue;
    const claimed = stateStore.isLotClaimed(lot);
    const lx = sx(lot.x - half);
    const ly = sy(lot.z - half);
    const lw = Math.max(2.2, sx(lot.x + half) - lx);
    const lh = Math.max(2.2, sy(lot.z + half) - ly);
    lotLayer.appendChild(
      svgEl("rect", {
        x: lx,
        y: ly,
        width: lw,
        height: lh,
        rx: 0.8,
        fill: claimed ? "var(--muted)" : "var(--ready)",
        "fill-opacity": claimed ? "0.18" : "0.28",
        stroke: claimed ? "var(--muted)" : "var(--ready)",
        "stroke-opacity": "0.45",
        "stroke-width": 0.6
      })
    );
  }
  svg.appendChild(lotLayer);

  for (const t of tunnels) {
    const pts = t.path.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[2]).toFixed(1)}`).join(" ");
    const isCatacomb = t.kind === "catacomb";
    svg.appendChild(
      svgEl("polyline", {
        points: pts,
        fill: "none",
        stroke: isCatacomb ? "#a855f7" : color,
        "stroke-width": isCatacomb ? 5 : 4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "stroke-opacity": isCatacomb ? "0.7" : "0.38"
      })
    );
    svg.appendChild(
      svgEl("circle", {
        cx: sx(t.mouth.x),
        cy: sy(t.mouth.z),
        r: 4.2,
        fill: isCatacomb ? "#a855f7" : "var(--accent)",
        stroke: "var(--surface)",
        "stroke-width": 1.2
      })
    );
    svg.appendChild(
      svgEl("text", {
        x: sx(t.mouth.x) + 7,
        y: sy(t.mouth.z) - 6,
        fill: "var(--ink)",
        "font-size": 10,
        "font-weight": "700",
        "font-family": "var(--mono)",
        class: "zoom-detail-label"
      }, isCatacomb ? "墓窟" : t.short)
    );
  }

  const hx = sx(isl.harbour.x);
  const hy = sy(isl.harbour.z);
  svg.appendChild(svgEl("rect", {
    x: hx - 5, y: hy - 5, width: 10, height: 10, rx: 2,
    fill: "var(--surface)", stroke: "var(--ink)", "stroke-width": 1.5
  }));
  svg.appendChild(
    svgEl("text", {
      x: clamp(hx + 10, 28, W - 80),
      y: clamp(hy + 4, 30, H - 22),
      fill: "var(--muted)",
      "font-size": 10.5,
      "font-family": "var(--mono)",
      class: "zoom-detail-label"
    }, "港口")
  );

  const landmarkLayer = svgEl("g", { class: "landmark-layer" });
  const lmBoxes = landmarks.map((lm) => {
    const px = sx(lm.x);
    const py = sy(lm.z);
    const w = Math.max(66, lm.short.length * 8.2 + 12);
    return { lm, px, py, x: px, y: py - 16, w, h: 16 };
  });
  resolveBoxCollisions(lmBoxes, W, H);
  for (const item of lmBoxes) {
    const { lm, px, py, x, y } = item;
    const lmColor = LANDMARK_COLORS[lm.cat];
    landmarkLayer.appendChild(
      svgEl("g", { class: "lot-landmark" },
        svgEl("line", {
          x1: px, y1: py, x2: x, y2: y,
          stroke: lmColor, "stroke-width": 1, "stroke-opacity": "0.55", "stroke-dasharray": "2 2"
        }),
        svgEl("polygon", {
          points: `${px},${py - 5.4} ${px + 5.4},${py} ${px},${py + 5.4} ${px - 5.4},${py}`,
          fill: lmColor, stroke: "var(--surface)", "stroke-width": 1.3
        }),
        svgEl("text", {
          x,
          y: y + 3.5,
          "text-anchor": "middle",
          fill: "var(--ink)",
          "font-size": 10,
          "font-weight": "700",
          class: "zoom-detail-label"
        }, lm.short)
      )
    );
  }
  svg.appendChild(landmarkLayer);

  const selectedHalf = lotHalfSize(view.lot.area);
  const slx = sx(view.lot.x - selectedHalf);
  const sly = sy(view.lot.z - selectedHalf);
  const slw = Math.max(8, sx(view.lot.x + selectedHalf) - slx);
  const slh = Math.max(8, sy(view.lot.z + selectedHalf) - sly);
  const scx = sx(view.lot.x);
  const scy = sy(view.lot.z);

  const lineLayer = svgEl("g", { class: "lot-link-layer" });
  for (const place of nearby.slice(0, 3)) {
    lineLayer.appendChild(
      svgEl("line", {
        x1: scx,
        y1: scy,
        x2: sx(place.x),
        y2: sy(place.z),
        stroke: "var(--imminent)",
        "stroke-width": 1.2,
        "stroke-dasharray": "4 3",
        "stroke-opacity": "0.8"
      })
    );
  }
  svg.appendChild(lineLayer);

  svg.appendChild(
    svgEl("g", { class: "lot-selected" },
      svgEl("rect", {
        x: slx - 3,
        y: sly - 3,
        width: slw + 6,
        height: slh + 6,
        rx: 3,
        fill: "var(--imminent)",
        "fill-opacity": "0.18",
        class: "vein-pulse"
      }),
      svgEl("rect", {
        x: slx,
        y: sly,
        width: slw,
        height: slh,
        rx: 2,
        fill: "#f59e0b",
        "fill-opacity": "0.72",
        stroke: "var(--ink)",
        "stroke-width": 1.8
      }),
      svgEl("text", {
        x: scx,
        y: sly - 8,
        "text-anchor": "middle",
        fill: "var(--ink)",
        "font-size": 12,
        "font-weight": "800",
        "font-family": "var(--mono)",
        class: "zoom-detail-label"
      }, view.lot.id.replace(`${view.islandSlug}-`, ""))
    )
  );

  const displayCn = ISLAND_CN[isl.slug] ?? isl.name;
  svg.appendChild(
    svgEl("text", {
      x: 28, y: 38, fill: "var(--muted)", "font-size": 12, "font-weight": "700"
    }, `${displayCn} · ${view.lot.id} · (${Math.round(view.lot.x)}, ${Math.round(view.lot.z)})`)
  );

  const focus = focusBoundsAroundLot(view.lot, nearby);
  const focusCx = (sx(focus.minX) + sx(focus.maxX)) / 2;
  const focusCy = (sy(focus.minZ) + sy(focus.maxZ)) / 2;
  const focusW = Math.max(40, sx(focus.maxX) - sx(focus.minX));
  const focusH = Math.max(40, sy(focus.maxZ) - sy(focus.minZ));
  const focusScale = clamp(Math.min(W / focusW, H / focusH) * 0.92, 1.15, 4.2);

  return {
    svg,
    focusCam: {
      scopeKey: `${view.islandSlug}:${view.lot.id}`,
      scale: focusScale,
      cx: clamp(focusCx, 0, W),
      cy: clamp(focusCy, 0, H)
    }
  };
}

export function renderLotMap(
  host: HTMLElement,
  view: LotMapView,
  callbacks: LotMapCallbacks = {}
): void {
  panAbortStore.get(host)?.abort();
  const abortController = new AbortController();
  const { signal } = abortController;
  panAbortStore.set(host, abortController);
  host.replaceChildren();

  const nearby = nearbyPlacesFor(view);
  const coordText = `${view.lot.x}, ${view.lot.z}`;
  const cn = ISLAND_CN[view.islandSlug] ?? view.islandSlug;

  host.appendChild(
    el("div", { className: "card-header" },
      el("div", null,
        el("h2", { className: "card-title", textContent: "地块位置海图" }),
        el("div", {
          className: "small muted",
          textContent: `${cn} · ${view.lot.id}${view.title ? ` · ${view.title}` : ""} · 海拔 ${view.lot.y}m`
        })
      ),
      el("div", { className: "btn-group" },
        el("button", {
          type: "button",
          className: "btn sm",
          textContent: "复制坐标",
          onclick: () => callbacks.onCopy?.(coordText)
        }),
        el("button", {
          type: "button",
          className: "btn sm",
          textContent: "关闭海图",
          onclick: () => callbacks.onClose?.()
        })
      )
    )
  );

  host.appendChild(
    el("div", { className: "lot-map-meta" },
      el("span", { className: "badge badge-imminent mono", textContent: `选中 ${view.lot.id}` }),
      view.claimed
        ? el("span", { className: "badge badge-depleted", textContent: "已认领" })
        : el("span", { className: "badge badge-ready", textContent: "可对照周边设施" }),
      view.priceLabel ? el("span", { className: "small mono", textContent: view.priceLabel }) : null,
      el("span", { className: "small mono muted", textContent: `(${coordText})` })
    )
  );

  const { svg, focusCam } = buildLotSvg(view);
  const shell = el("div", { className: "chart-shell" });
  shell.appendChild(svg);

  const prevCam = cameraStore.get(host);
  const cam: CameraState =
    prevCam && prevCam.scopeKey === focusCam.scopeKey
      ? prevCam
      : { ...focusCam };
  cameraStore.set(host, cam);

  const zoomOutBtn = el("button", { type: "button", className: "chart-zoom-btn", title: "缩小", "aria-label": "缩小地图", textContent: "−" });
  const zoomPctBtn = el("button", { type: "button", className: "chart-zoom-btn chart-zoom-pct mono", title: "点击看全岛", "aria-label": "查看全岛", textContent: "100%" });
  const zoomInBtn = el("button", { type: "button", className: "chart-zoom-btn", title: "放大", "aria-label": "放大地图", textContent: "+" });
  const resetBtn = el("button", { type: "button", className: "chart-zoom-btn", title: "回到地块附近", "aria-label": "回到地块附近", textContent: "地块" });
  const islandBtn = el("button", { type: "button", className: "chart-zoom-btn", title: "看全岛与全部地标", "aria-label": "看全岛与全部地标", textContent: "全岛" });
  shell.appendChild(
    el("div", { className: "chart-zoom-controls", role: "group", "aria-label": "地块海图缩放控制" },
      zoomOutBtn, zoomPctBtn, zoomInBtn, resetBtn, islandBtn
    )
  );

  const syncCamera = () => applyCamera(svg, cam, zoomPctBtn, resetBtn, focusCam);
  const resetCamera = () => {
    cam.scale = focusCam.scale;
    cam.cx = focusCam.cx;
    cam.cy = focusCam.cy;
    syncCamera();
  };
  const showIsland = () => {
    cam.scale = 1;
    cam.cx = W / 2;
    cam.cy = H / 2;
    syncCamera();
  };
  const zoomAtClientPoint = (nextScaleRaw: number, clientX?: number, clientY?: number) => {
    const nextScale = clamp(nextScaleRaw, MIN_ZOOM, MAX_ZOOM);
    if (nextScale <= 1.001) {
      showIsland();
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
    zoomAtClientPoint(cam.scale / 1.35);
  }, { signal });
  zoomInBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    zoomAtClientPoint(cam.scale * 1.35);
  }, { signal });
  zoomPctBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showIsland();
  }, { signal });
  resetBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    resetCamera();
  }, { signal });
  islandBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showIsland();
  }, { signal });

  shell.addEventListener("wheel", (e) => {
    e.preventDefault();
    const delta = clamp(e.deltaY, -120, 120);
    const factor = Math.exp(-delta * 0.0028);
    zoomAtClientPoint(cam.scale * factor, e.clientX, e.clientY);
  }, { passive: false, signal });

  let dragState = { active: false, dragging: false, startX: 0, startY: 0, startCx: cam.cx, startCy: cam.cy };
  shell.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest(".chart-zoom-controls")) return;
    dragState = { active: true, dragging: false, startX: e.clientX, startY: e.clientY, startCx: cam.cx, startCy: cam.cy };
  }, { signal });
  window.addEventListener("pointermove", (e) => {
    if (!dragState.active) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.dragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      dragState.dragging = true;
      shell.classList.add("is-dragging");
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const svgDx = (dx / rect.width) * (W / cam.scale);
    const svgDy = (dy / rect.height) * (H / cam.scale);
    cam.cx = clamp(dragState.startCx - svgDx, 0, W);
    cam.cy = clamp(dragState.startCy - svgDy, 0, H);
    syncCamera();
  }, { signal });
  const endDrag = () => {
    dragState.active = false;
    dragState.dragging = false;
    shell.classList.remove("is-dragging");
  };
  window.addEventListener("pointerup", endDrag, { signal });
  window.addEventListener("pointercancel", endDrag, { signal });

  syncCamera();
  host.appendChild(shell);

  host.appendChild(
    el("div", { className: "chart-legend" },
      el("span", null, el("span", { className: "legend-dot lot-legend-selected" }), "当前地块 28m×28m"),
      el("span", null, el("span", { className: "legend-dot", style: "background:var(--ready);" }), "其他未认领"),
      el("span", null, el("span", { className: "legend-dot", style: "background:var(--muted);" }), "已认领"),
      el("span", null, el("span", { style: "color:#ec4899;margin-right:3px;font-weight:700;" }, "◆"), "重要地标"),
      el("span", { className: "muted", textContent: "虚线连到最近 3 处地点 · 滚轮缩放 · 拖拽平移" })
    )
  );

  const nearbyList = el("div", { className: "lot-nearby-list" });
  nearbyList.appendChild(el("div", { className: "small muted", textContent: "附近重要地点（按直线距离）" }));
  if (nearby.length === 0) {
    nearbyList.appendChild(el("div", { className: "small muted", textContent: "这座岛暂无登记地标，可对照港口与全岛轮廓判断位置。" }));
  } else {
    for (const place of nearby.slice(0, 8)) {
      nearbyList.appendChild(
        el("div", { className: "lot-nearby-item" },
          el("span", { textContent: place.name }),
          el("span", { className: "mono small", textContent: `${Math.round(place.dist)}m` })
        )
      );
    }
  }
  host.appendChild(nearbyList);
}
