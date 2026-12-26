import type { Island, VeinStatus } from "../types/world";
import { stateStore } from "../services/stateStore";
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
}

const STATUS_COLORS: Record<VeinStatus, string> = {
  ready: "var(--ready)",
  imminent: "var(--imminent)",
  cooling: "var(--cooling)",
  stale: "var(--stale)",
  unknown: "var(--muted)"
};

function islandColor(island: Island): string {
  if (island.slug === "helkanore") return "var(--biome-icy)";
  if (island.biome === "desert") return "var(--biome-desert)";
  if (island.biome === "volcanic") return "var(--biome-volcanic)";
  return "var(--biome-temperate)";
}

export function renderTunnelChart(
  host: HTMLElement,
  selection: ChartSelection,
  callbacks: TunnelChartCallbacks,
  now = Date.now()
): void {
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
          textContent: isl.name,
          onclick: () => callbacks.onBackIsland()
        })
      );
    }
  }

  if (selection.tunnelId !== "all") {
    const t = worldData.byTunnelId.get(selection.tunnelId);
    if (t) {
      crumb.appendChild(el("span", { className: "muted small", textContent: "/" }));
      crumb.appendChild(
        el("span", {
          className: "badge badge-accent mono",
          textContent: `${t.short} (${t.length}m · ${t.veinCount}脉)`
        })
      );
    }
  }

  header.appendChild(el("h2", { className: "card-title", textContent: "实测坐标矿脉海图" }));
  header.appendChild(crumb);
  host.appendChild(header);

  const shell = el("div", { className: "chart-shell" });
  const W = 760;
  const H = 570;

  let svg: SVGSVGElement;
  if (selection.zoom === "tunnel" && selection.tunnelId !== "all") {
    svg = buildTunnelSvg(selection.tunnelId, selection.selectedVeinId, callbacks, now, W, H);
  } else if (selection.zoom === "island" && selection.islandSlug !== "all") {
    svg = buildIslandSvg(selection.islandSlug, selection.selectedVeinId, callbacks, now, W, H);
  } else {
    svg = buildWorldSvg(callbacks, now, W, H);
  }

  shell.appendChild(svg);
  host.appendChild(shell);

  // Legend
  const legend = el("div", { className: "chart-legend" },
    el("span", null, el("span", { className: "legend-dot", style: "background:var(--ready);" }), "可开采"),
    el("span", null, el("span", { className: "legend-dot", style: "background:var(--imminent);" }), "即将刷新 (≤5m)"),
    el("span", null, el("span", { className: "legend-dot", style: "background:var(--cooling);" }), "冷却中"),
    el("span", null, el("span", { className: "legend-dot", style: "background:var(--stale);" }), "待核实(偏旧)"),
    el("span", null, el("span", { className: "legend-dot", style: "background:var(--muted);" }), "未记录"),
    el("span", { className: "muted", textContent: "点击岛屿 / 矿道 / 矿脉节点可钻取或快捷打卡" })
  );
  host.appendChild(legend);

  // Inspector bar for selected vein
  if (selection.selectedVeinId) {
    const v = worldData.byVeinId.get(selection.selectedVeinId);
    if (v) {
      const st = stateStore.computeStatus(v.id, now);
      const t = worldData.byTunnelId.get(v.tunnelId);
      const isl = worldData.byIslandSlug.get(v.islandSlug);
      const statusBadge =
        st.status === "ready"
          ? el("span", { className: "badge badge-ready", textContent: "可开采" })
          : st.status === "imminent"
            ? el("span", { className: "badge badge-imminent mono", textContent: `即将 ${fmtRemaining(st.remainingMs)}` })
            : st.status === "cooling"
              ? el("span", { className: "badge badge-cooling mono", textContent: `冷却 ${fmtRemaining(st.remainingMs)}` })
              : st.status === "stale"
                ? el("span", { className: "badge badge-stale", textContent: "待核实(快照偏旧)" })
                : el("span", { className: "badge badge-unknown", textContent: "未记录" });

      const bar = el("div", { className: "inspector-bar" },
        el("div", null,
          el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" },
            el("strong", { className: "mono", textContent: `${isl?.name ?? v.islandSlug} · ${v.label}` }),
            statusBadge
          ),
          el("div", { className: "small muted mono", textContent: `坐标 (${v.x}, ${v.z}) · 洞深 ${v.depth}m / ${t?.length ?? "?"}m · ID: ${v.id}` })
        ),
        el("div", { className: "btn-group" },
          el("button", { type: "button", className: "btn sm warn-btn", textContent: "刚刚挖走", onclick: () => stateStore.markMined(v.id) }),
          el("button", { type: "button", className: "btn sm ready-btn", textContent: "标记可挖", onclick: () => stateStore.markReady(v.id) }),
          st.entry ? el("button", { type: "button", className: "btn sm", textContent: "-1m", onclick: () => stateStore.adjustTime(v.id, -1) }) : null,
          st.entry ? el("button", { type: "button", className: "btn sm", textContent: "+1m", onclick: () => stateStore.adjustTime(v.id, 1) }) : null,
          st.entry ? el("button", { type: "button", className: "btn sm", textContent: "清除", onclick: () => stateStore.clearVein(v.id) }) : null
        )
      );
      host.appendChild(bar);
    }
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

  // Subtle compass rose top-right
  const cx = W - 40;
  const cy = 40;
  const rose = svgEl("g", { transform: `translate(${cx}, ${cy})`, opacity: "0.7" },
    svgEl("circle", { cx: 0, cy: 0, r: 18, fill: "none", stroke: "var(--muted)", "stroke-width": 1 }),
    svgEl("path", { d: "M0 -13 L3.2 0 L0 13 L-3.2 0 Z", fill: "var(--muted)", opacity: "0.55" }),
    svgEl("path", { d: "M0 -13 L3.2 0 L-3.2 0 Z", fill: "var(--accent)" }),
    svgEl("text", { x: 0, y: -22, "text-anchor": "middle", fill: "var(--muted)", "font-size": 10, "font-family": "var(--mono)" }, "N -Z")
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
  const pad = 420;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const scale = Math.min((W - 56) / spanX, (H - 56) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  for (const isl of worldData.islands) {
    const x1 = sx(isl.bounds[0]);
    const y1 = sy(isl.bounds[1]);
    const rw = Math.max(18, sx(isl.bounds[2]) - x1);
    const rh = Math.max(16, sy(isl.bounds[3]) - y1);
    const cx = sx(isl.center[0]);
    const cy = sy(isl.center[1]);
    const hasMines = isl.tunnels.length > 0;
    const fill = islandColor(isl);

    let ready = 0, imminent = 0, cooling = 0;
    if (hasMines) {
      for (const tid of isl.tunnels) {
        for (const v of worldData.veinsByTunnel.get(tid) ?? []) {
          const st = stateStore.computeStatus(v.id, now).status;
          if (st === "ready") ready++;
          else if (st === "imminent") imminent++;
          else if (st === "cooling") cooling++;
        }
      }
    }

    const group = svgEl("g", {
      style: hasMines ? "cursor:pointer" : "opacity:0.65"
    });
    if (hasMines) {
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `${isl.name}，${isl.counts.tunnels}条矿道，${isl.counts.veins}条矿脉`);
      group.addEventListener("click", () => callbacks.onSelectIsland(isl.slug));
      group.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          callbacks.onSelectIsland(isl.slug);
        }
      });
    }

    group.appendChild(
      svgEl("rect", {
        x: x1,
        y: y1,
        width: rw,
        height: rh,
        rx: Math.min(rw, rh) * 0.34,
        fill,
        "fill-opacity": hasMines ? "0.22" : "0.10",
        stroke: fill,
        "stroke-width": hasMines ? "1.8" : "1"
      })
    );

    // Plot harbour anchor
    group.appendChild(
      svgEl("circle", {
        cx: sx(isl.harbour.x),
        cy: sy(isl.harbour.z),
        r: 3,
        fill: "var(--ink)",
        opacity: "0.55"
      })
    );

    // Plot individual tunnels subtly inside mining islands
    if (hasMines) {
      for (const tid of isl.tunnels) {
        const t = worldData.byTunnelId.get(tid);
        if (!t) continue;
        group.appendChild(
          svgEl("circle", {
            cx: sx(t.mouth.x),
            cy: sy(t.mouth.z),
            r: 4,
            fill: "var(--accent)",
            stroke: "var(--surface)",
            "stroke-width": 1.2
          })
        );
      }
    }

    const labelY = cy - (hasMines ? 4 : 0);
    group.appendChild(
      svgEl("text", {
        x: cx,
        y: labelY,
        "text-anchor": "middle",
        fill: "var(--ink)",
        "font-size": hasMines ? 13 : 11,
        "font-weight": hasMines ? "700" : "500"
      }, isl.name)
    );

    const sub = hasMines
      ? `${isl.counts.tunnels}洞 ${isl.counts.veins}脉${ready + imminent + cooling > 0 ? ` · 绿${ready} 黄${imminent} 灰${cooling}` : ""}`
      : "无矿道";
    group.appendChild(
      svgEl("text", {
        x: cx,
        y: labelY + 15,
        "text-anchor": "middle",
        fill: "var(--muted)",
        "font-size": 10.5,
        "font-family": "var(--mono)"
      }, sub)
    );

    svg.appendChild(group);
  }

  return svg;
}

function buildIslandSvg(
  islandSlug: string,
  selectedVeinId: string | null,
  callbacks: TunnelChartCallbacks,
  now: number,
  W: number,
  H: number
): SVGSVGElement {
  const isl = worldData.byIslandSlug.get(islandSlug);
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "chart-svg",
    role: "img",
    "aria-label": `${isl?.name ?? islandSlug} 矿道分布图`
  });
  addGridAndCompass(svg, W, H);
  if (!isl) return svg;

  const tunnels = worldData.tunnelsByIsland.get(islandSlug) ?? [];
  let minX = isl.harbour.x, maxX = isl.harbour.x, minZ = isl.harbour.z, maxZ = isl.harbour.z;
  for (const t of tunnels) {
    for (const p of t.path) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
    }
  }
  const padX = Math.max(120, (maxX - minX) * 0.16);
  const padZ = Math.max(120, (maxZ - minZ) * 0.16);
  minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

  const spanX = Math.max(200, maxX - minX);
  const spanZ = Math.max(200, maxZ - minZ);
  const scale = Math.min((W - 60) / spanX, (H - 60) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  // Background tint
  const color = islandColor(isl);
  svg.appendChild(
    svgEl("rect", {
      x: 16, y: 16, width: W - 32, height: H - 32, rx: 12,
      fill: color, "fill-opacity": "0.06", stroke: color, "stroke-opacity": "0.3", "stroke-width": 1.2
    })
  );

  // Harbour marker
  const hx = sx(isl.harbour.x);
  const hy = sy(isl.harbour.z);
  svg.appendChild(svgEl("rect", { x: hx - 5, y: hy - 5, width: 10, height: 10, rx: 2, fill: "var(--surface)", stroke: "var(--ink)", "stroke-width": 1.5 }));
  svg.appendChild(svgEl("text", { x: hx + 10, y: hy + 4, fill: "var(--muted)", "font-size": 11, "font-family": "var(--mono)" }, `港口 (${Math.round(isl.harbour.x)}, ${Math.round(isl.harbour.z)})`));

  // Draw tunnels
  for (const t of tunnels) {
    const pts = t.path.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[2]).toFixed(1)}`).join(" ");
    svg.appendChild(
      svgEl("polyline", {
        points: pts,
        fill: "none",
        stroke: color,
        "stroke-width": 7,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "stroke-opacity": "0.35",
        style: "cursor:pointer"
      })
    );
    const hitLine = svgEl("polyline", {
      points: pts,
      fill: "none",
      stroke: "var(--ink)",
      "stroke-width": 1.6,
      "stroke-opacity": "0.55",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      style: "cursor:pointer"
    });
    hitLine.addEventListener("click", () => callbacks.onSelectTunnel(t.id));
    svg.appendChild(hitLine);

    // Mouth badge
    const mx = sx(t.mouth.x);
    const my = sy(t.mouth.z);
    const mouthGroup = svgEl("g", { style: "cursor:pointer", tabindex: "0", role: "button", "aria-label": `放大矿道 ${t.short}` });
    mouthGroup.addEventListener("click", () => callbacks.onSelectTunnel(t.id));
    mouthGroup.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        callbacks.onSelectTunnel(t.id);
      }
    });
    mouthGroup.appendChild(svgEl("rect", { x: mx - 20, y: my - 26, width: 40, height: 18, rx: 5, fill: "var(--surface)", stroke: color, "stroke-width": 1.4 }));
    mouthGroup.appendChild(svgEl("text", { x: mx, y: my - 13, "text-anchor": "middle", fill: "var(--ink)", "font-size": 11, "font-weight": "700", "font-family": "var(--mono)" }, t.short));
    svg.appendChild(mouthGroup);

    // Veins along tunnel
    for (const v of worldData.veinsByTunnel.get(t.id) ?? []) {
      const st = stateStore.computeStatus(v.id, now).status;
      const vx = sx(v.x);
      const vy = sy(v.z);
      const node = svgEl("g", { class: "vein-node", tabindex: "0", role: "button", "aria-label": `${v.label}` });
      node.addEventListener("click", () => callbacks.onSelectVein(v.id));
      node.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          callbacks.onSelectVein(v.id);
        }
      });
      if (st === "imminent") {
        node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 8, fill: "var(--imminent)", class: "vein-pulse" }));
      }
      node.appendChild(
        svgEl("circle", {
          cx: vx, cy: vy, r: selectedVeinId === v.id ? 7 : 5,
          fill: STATUS_COLORS[st],
          stroke: selectedVeinId === v.id ? "var(--ink)" : "var(--surface)",
          "stroke-width": selectedVeinId === v.id ? 2 : 1.2
        })
      );
      svg.appendChild(node);
    }
  }

  return svg;
}

function buildTunnelSvg(
  tunnelId: string,
  selectedVeinId: string | null,
  callbacks: TunnelChartCallbacks,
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

  const veins = worldData.veinsByTunnel.get(tunnelId) ?? [];
  let minX = t.mouth.x, maxX = t.mouth.x, minZ = t.mouth.z, maxZ = t.mouth.z;
  for (const p of t.path) {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
  }
  for (const v of veins) {
    minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
    minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
  }
  const padX = Math.max(18, (maxX - minX) * 0.24);
  const padZ = Math.max(18, (maxZ - minZ) * 0.24);
  minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const scale = Math.min((W - 80) / spanX, (H - 80) / spanZ);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanZ * scale) / 2;
  const sx = (x: number) => offX + (x - minX) * scale;
  const sy = (z: number) => offY + (z - minZ) * scale;

  // Tunnel corridor wide stroke
  const pts = t.path.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[2]).toFixed(1)}`).join(" ");
  svg.appendChild(
    svgEl("polyline", {
      points: pts,
      fill: "none",
      stroke: "var(--surface)",
      "stroke-width": Math.max(16, t.width * scale * 2.2),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-opacity": "0.9"
    })
  );
  svg.appendChild(
    svgEl("polyline", {
      points: pts,
      fill: "none",
      stroke: "var(--border)",
      "stroke-width": 2,
      "stroke-dasharray": "6 6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
  );

  // Mouth marker
  const mx = sx(t.mouth.x);
  const my = sy(t.mouth.z);
  svg.appendChild(svgEl("circle", { cx: mx, cy: my, r: 9, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 }));
  svg.appendChild(
    svgEl("text", {
      x: mx, y: my - 15, "text-anchor": "middle",
      fill: "var(--accent)", "font-size": 12, "font-weight": "700", "font-family": "var(--mono)"
    }, `洞口 (${Math.round(t.mouth.x)}, ${Math.round(t.mouth.z)})`)
  );

  // Draw scale bar bottom-left (20m)
  const barPx = 20 * scale;
  svg.appendChild(svgEl("line", { x1: 24, y1: H - 24, x2: 24 + barPx, y2: H - 24, stroke: "var(--ink)", "stroke-width": 2.2 }));
  svg.appendChild(svgEl("line", { x1: 24, y1: H - 29, x2: 24, y2: H - 19, stroke: "var(--ink)", "stroke-width": 2 }));
  svg.appendChild(svgEl("line", { x1: 24 + barPx, y1: H - 29, x2: 24 + barPx, y2: H - 19, stroke: "var(--ink)", "stroke-width": 2 }));
  svg.appendChild(svgEl("text", { x: 24 + barPx / 2, y: H - 32, "text-anchor": "middle", fill: "var(--muted)", "font-size": 11, "font-family": "var(--mono)" }, "20m"));

  // Veins
  for (const v of veins) {
    const st = stateStore.computeStatus(v.id, now);
    const vx = sx(v.x);
    const vy = sy(v.z);
    const isSel = selectedVeinId === v.id;
    const node = svgEl("g", {
      class: "vein-node",
      tabindex: "0",
      role: "button",
      "aria-label": `${v.label}，深度 ${v.depth}米`
    });
    node.addEventListener("click", () => callbacks.onSelectVein(v.id));
    node.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        callbacks.onSelectVein(v.id);
      }
    });

    if (st.status === "imminent") {
      node.appendChild(svgEl("circle", { cx: vx, cy: vy, r: 15, fill: "var(--imminent)", class: "vein-pulse" }));
    }
    node.appendChild(
      svgEl("circle", {
        cx: vx, cy: vy, r: 14,
        fill: "none",
        stroke: isSel ? "var(--ink)" : "transparent",
        "stroke-width": 2.4,
        class: "vein-hit-ring",
        opacity: isSel ? "1" : "0"
      })
    );
    node.appendChild(
      svgEl("circle", {
        cx: vx, cy: vy, r: 10,
        fill: STATUS_COLORS[st.status],
        stroke: "var(--surface)",
        "stroke-width": 2
      })
    );
    node.appendChild(
      svgEl("text", {
        x: vx, y: vy + 3.5, "text-anchor": "middle",
        fill: "var(--surface)", "font-size": 9.5, "font-weight": "700", "font-family": "var(--mono)"
      }, `v${v.order}`)
    );

    const statusTag =
      st.status === "ready"
        ? "可挖"
        : st.status === "stale"
          ? "待核实"
          : st.status === "unknown"
            ? `${v.depth}m`
            : fmtRemaining(st.remainingMs);
    const labelOffsetX = v.order % 2 === 0 ? 15 : -15;
    const anchor = v.order % 2 === 0 ? "start" : "end";
    node.appendChild(
      svgEl("text", {
        x: vx + labelOffsetX, y: vy + 4,
        "text-anchor": anchor,
        fill: "var(--ink)",
        "font-size": 11,
        "font-weight": "600",
        "font-family": "var(--mono)"
      }, `${v.label} · ${statusTag}`)
    );

    svg.appendChild(node);
  }

  return svg;
}
