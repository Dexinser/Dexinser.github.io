import type { AtlasModule } from "../types/world";
import { ISLAND_CN } from "../components/tunnelChart";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { copyToClipboard, el, fmtClock, fmtRemaining, pad2, svgEl } from "../utils/dom";

function toMs(ts: number): number {
  return ts >= 1e12 ? ts : ts * 1000;
}

const ROUTE_NAMES: Record<string, string> = {
  north: "北线",
  northeast: "东北线",
  east: "东线",
  west: "西线",
  south: "南线",
  inner: "内海线"
};

const DAY_ANCHOR_KEY = "v2ex_world_atlas_day_anchor_v1";
const DAY_CYCLE_SEC = 4 * 3600; // 4 real hours = 1 in-game day-night cycle

interface AnchorPoint {
  id: string;
  label: string;
  islandSlug: string;
  x: number;
  z: number;
  note: string;
}

const WIND_NAMES = ["正北 (N)", "东北 (NE)", "正东 (E)", "东南 (SE)", "正南 (S)", "西南 (SW)", "正西 (W)", "西北 (NW)"];

function bearingToCompass(deg: number): string {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return WIND_NAMES[idx];
}

function getDayAnchorSec(): number | null {
  try {
    const raw = localStorage.getItem(DAY_ANCHOR_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function setDayAnchorSec(anchorSec: number): void {
  try {
    localStorage.setItem(DAY_ANCHOR_KEY, String(Math.floor(anchorSec)));
  } catch {
    // Ignore storage errors
  }
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${pad2(m)}:${pad2(r)}`;
  return `${pad2(m)}:${pad2(r)}`;
}

function describePhase(posSec: number): { name: string; tip: string; cls: string } {
  const frac = ((posSec % DAY_CYCLE_SEC) + DAY_CYCLE_SEC) % DAY_CYCLE_SEC / DAY_CYCLE_SEC;
  if (frac < 0.08) return { name: "日出 / 黎明", tip: "光线渐亮，适合启航与识别岸线", cls: "badge-imminent" };
  if (frac < 0.48) return { name: "白天", tip: "视野清晰，陆地寻路与采矿最佳时段", cls: "badge-ready" };
  if (frac < 0.56) return { name: "日落 / 黄昏", tip: "即将入夜，准备靠岸或记下航向", cls: "badge-imminent" };
  return { name: "黑夜", tip: "19 世纪无光污染，阴雨夜极暗；可靠坐标导航或进矿洞", cls: "badge-cooling" };
}

function buildCompassSvg(bearingDeg: number): SVGSVGElement {
  const rad = ((bearingDeg - 90) * Math.PI) / 180;
  const x2 = 80 + Math.cos(rad) * 52;
  const y2 = 80 + Math.sin(rad) * 52;

  return svgEl("svg", {
    viewBox: "0 0 160 160",
    class: "compass-svg",
    role: "img",
    "aria-label": `航向罗盘 ${Math.round(bearingDeg)} 度`
  },
    svgEl("circle", { cx: 80, cy: 80, r: 64, fill: "var(--surface-2)", stroke: "var(--border)", "stroke-width": 2 }),
    svgEl("circle", { cx: 80, cy: 80, r: 44, fill: "none", stroke: "var(--border)", "stroke-width": 1, "stroke-dasharray": "3 3" }),
    svgEl("line", { x1: 80, y1: 14, x2: 80, y2: 146, stroke: "var(--grid-line)", "stroke-width": 1 }),
    svgEl("line", { x1: 14, y1: 80, x2: 146, y2: 80, stroke: "var(--grid-line)", "stroke-width": 1 }),
    svgEl("text", { x: 80, y: 12, "text-anchor": "middle", fill: "var(--accent)", "font-size": 11, "font-weight": "700", "font-family": "var(--mono)" }, "N -Z"),
    svgEl("text", { x: 80, y: 156, "text-anchor": "middle", fill: "var(--muted)", "font-size": 10, "font-family": "var(--mono)" }, "S +Z"),
    svgEl("text", { x: 8, y: 84, "text-anchor": "start", fill: "var(--muted)", "font-size": 10, "font-family": "var(--mono)" }, "W"),
    svgEl("text", { x: 152, y: 84, "text-anchor": "end", fill: "var(--muted)", "font-size": 10, "font-family": "var(--mono)" }, "E"),
    svgEl("line", {
      x1: 80, y1: 80, x2: x2.toFixed(1), y2: y2.toFixed(1),
      stroke: "var(--accent)", "stroke-width": 3, "stroke-linecap": "round"
    }),
    svgEl("circle", { cx: x2.toFixed(1), cy: y2.toFixed(1), r: 5, fill: "var(--imminent)", stroke: "var(--surface)", "stroke-width": 1.5 }),
    svgEl("circle", { cx: 80, cy: 80, r: 4.5, fill: "var(--ink)" })
  );
}

export const sailingNavModule: AtlasModule = {
  id: "sailing-nav",
  title: "航海与气象",
  description: "4 小时昼夜时钟、航海方位罗盘、锚点推荐与匿名停船拥挤度",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    const anchorPoints: AnchorPoint[] = [
      ...worldData.islands.map((isl) => ({
        id: `harbour:${isl.slug}`,
        label: `${ISLAND_CN[isl.slug] ?? isl.name} 港口（${isl.name}）`,
        islandSlug: isl.slug,
        x: Math.round(isl.harbour.x),
        z: Math.round(isl.harbour.z),
        note: isl.tunnels.length > 0 ? `${isl.counts.tunnels} 洞 / ${isl.counts.veins} 脉` : "无矿道"
      })),
      {
        id: "anchor:helk-south",
        label: "冰之地 · 南岸矿船锚点（推荐一锚通吃 T4/T2/T3）",
        islandSlug: "helkanore",
        x: -4580,
        z: -1340,
        note: "串联 28 脉总陆路仅 ~1,580m，比官方港口少走 520m+"
      },
      {
        id: "anchor:helk-nw",
        label: "冰之地 · 西北 T1 外海锚点",
        islandSlug: "helkanore",
        x: -5120,
        z: -2560,
        note: "距 T1 洞口仅 ~200m 平路，避免翻山"
      },
      {
        id: "anchor:helk-se",
        label: "冰之地 · 东南 T4 正南锚点",
        islandSlug: "helkanore",
        x: -4260,
        z: -1340,
        note: "快刷 T4+T2（19 脉），总陆路仅 ~800m"
      }
    ];

    let fromId = "harbour:aldanore";
    let toId = "anchor:helk-south";

    // Card 0A: Live Airship Halcyne & Weather Grounding Status
    const airshipWeatherBadge = el("span", { className: "badge badge-unknown", textContent: "气象同步中…" });
    const airshipBody = el("div", { className: "cards-grid" });
    const airshipCard = el("div", { className: "card", style: "display:grid;gap:10px;" },
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("div", { className: "btn-group" },
          el("h2", { className: "card-title", textContent: "飞艇 Halcyne & 实时气象停飞" }),
          airshipWeatherBadge
        ),
        el("span", { className: "small muted", textContent: "树之地 Aldanórë ↔ 日之地 Anarnórë · 票价 30 铜" })
      ),
      airshipBody
    );
    root.appendChild(airshipCard);

    function renderAirship(now = Date.now()): void {
      airshipBody.replaceChildren();
      const airship = stateStore.getWorldServices()?.airship;
      if (!airship) {
        airshipWeatherBadge.className = "badge badge-unknown";
        airshipWeatherBadge.textContent = "等待云端同步";
        airshipBody.appendChild(el("div", { className: "small muted", textContent: "暂无飞艇与气象状态，下一次同步完成后自动显示。" }));
        return;
      }

      if (airship.weatherStatus === "grounded") {
        airshipWeatherBadge.className = "badge badge-danger";
        airshipWeatherBadge.textContent = "⛈️ 恶劣天气 · 飞艇停飞中";
      } else {
        airshipWeatherBadge.className = "badge badge-ready";
        airshipWeatherBadge.textContent = "☀️ 气象正常 · 飞艇正常通航";
      }

      const orderedFields = ["aldanore", "anarnore"].filter((k) => airship.statusByField[k]);
      for (const fk of Object.keys(airship.statusByField)) {
        if (!orderedFields.includes(fk)) orderedFields.push(fk);
      }

      for (const fk of orderedFields) {
        const f = airship.statusByField[fk];
        const fromCn = ISLAND_CN[fk] ?? fk;
        const list = el("div", { style: "display:grid;gap:6px;" });
        if (!f.departures || f.departures.length === 0) {
          list.appendChild(el("div", { className: "small muted", textContent: "暂无近期班次数据" }));
        } else {
          for (const d of f.departures.slice(0, 4)) {
            const depMs = toMs(d.depart);
            const arrMs = toMs(d.arrive);
            const waitMs = depMs - now;
            const toCn = ISLAND_CN[d.to] ?? d.to;
            const statusCls = d.grounded ? "badge-danger" : waitMs <= 0 ? "badge-unknown" : waitMs <= 180_000 ? "badge-imminent" : "badge-ready";
            const statusTxt = d.grounded ? "停飞" : waitMs <= 0 ? "已起飞" : fmtRemaining(waitMs);
            list.appendChild(
              el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);" },
                el("div", { className: "small mono" },
                  el("strong", { textContent: `${d.ship || "Halcyne"}` }),
                  ` → ${toCn} · ${fmtClock(depMs)}-${fmtClock(arrMs)}`
                ),
                el("span", {
                  className: `badge ${statusCls} mono`,
                  dataset: { airshipDepart: String(depMs), airshipGrounded: d.grounded ? "1" : "0" },
                  textContent: statusTxt
                })
              )
            );
          }
        }
        airshipBody.appendChild(
          el("div", { className: "metric-card", style: "gap:6px;" },
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;" },
              el("strong", { className: "small", textContent: `起降场：${fromCn} (${fk})` }),
              el("span", { className: "badge badge-unknown mono", textContent: `票价 ${f.fare} 铜` })
            ),
            list
          )
        );
      }
    }

    function patchAirshipTick(now: number): void {
      const nodes = airshipBody.querySelectorAll<HTMLElement>("[data-airship-depart]");
      for (const n of nodes) {
        if (n.dataset.airshipGrounded === "1") {
          n.textContent = "停飞";
          continue;
        }
        const depMs = Number(n.dataset.airshipDepart);
        if (!Number.isFinite(depMs)) continue;
        const waitMs = depMs - now;
        n.textContent = waitMs <= 0 ? "已起飞" : fmtRemaining(waitMs);
      }
    }

    // Card 0B: Live Ferry Timetable & Fares
    const ferryMetaEl = el("span", { className: "small muted", textContent: "无风期首选稳定跨岛交通" });
    const ferryBody = el("div", { className: "cards-grid" });
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:10px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "定时渡船时刻表 & 主岛票价" }),
          ferryMetaEl
        ),
        ferryBody
      )
    );

    function renderFerry(now = Date.now()): void {
      ferryBody.replaceChildren();
      const ferry = stateStore.getWorldServices()?.ferry;
      if (!ferry || !Array.isArray(ferry.routes) || ferry.routes.length === 0) {
        ferryBody.appendChild(el("div", { className: "small muted", textContent: "暂无渡船时刻数据，等待下一次云端同步后自动显示。" }));
        return;
      }

      ferryMetaEl.textContent = `每 ${Math.round(ferry.headway / 60)} 分钟发船 · 码头停靠 ${Math.round(ferry.dwell / 60)} 分钟（无风也可航行）`;
      const nowSec = now / 1000;
      for (const r of ferry.routes) {
        const headway = Math.max(60, ferry.headway || 960);
        const mod = (((nowSec - ferry.epoch - (r.offset || 0)) % headway) + headway) % headway;
        const waitSec = headway - mod;
        const nextDepMs = now + waitSec * 1000;
        const stopsLabel = (r.stops.length > 0 ? r.stops : r.seq).map((s) => ISLAND_CN[s] ?? s).join(" ↔ ");
        const routeFares = ferry.fares?.[r.id] ?? {};
        const fareText = Object.entries(routeFares)
          .map(([dest, price]) => `${ISLAND_CN[dest] ?? dest} ${price}铜`)
          .join(" · ");

        ferryBody.appendChild(
          el("div", { className: "metric-card", style: "gap:5px;" },
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;" },
              el("strong", { className: "small", style: "display:inline-flex;align-items:center;gap:6px;" },
                el("span", { style: `inline-size:9px;block-size:9px;border-radius:50%;background:${r.colour || "#2f7fc1"};display:inline-block;` }),
                `${ROUTE_NAMES[r.id] ?? r.id} (${r.hulls} 船)`
              ),
              el("span", {
                className: `badge ${waitSec <= 120 ? "badge-imminent" : "badge-accent"} mono`,
                dataset: { ferryEpoch: String(ferry.epoch), ferryOffset: String(r.offset || 0), ferryHeadway: String(headway) },
                textContent: `${fmtRemaining(waitSec * 1000)} (${fmtClock(nextDepMs)})`
              })
            ),
            el("div", { className: "small", textContent: stopsLabel }),
            fareText ? el("div", { className: "small muted mono", textContent: `主岛出发票价：${fareText}` }) : null
          )
        );
      }
    }

    function patchFerryTick(now: number): void {
      const nowSec = now / 1000;
      const nodes = ferryBody.querySelectorAll<HTMLElement>("[data-ferry-headway]");
      for (const n of nodes) {
        const epoch = Number(n.dataset.ferryEpoch) || 0;
        const offset = Number(n.dataset.ferryOffset) || 0;
        const headway = Math.max(60, Number(n.dataset.ferryHeadway) || 960);
        const mod = (((nowSec - epoch - offset) % headway) + headway) % headway;
        const waitSec = headway - mod;
        n.textContent = `${fmtRemaining(waitSec * 1000)} (${fmtClock(now + waitSec * 1000)})`;
      }
    }

    // Card 1: 4-hour Day/Night Cycle Clock
    const dayPhaseBadge = el("span", { className: "badge badge-unknown", textContent: "未校准" });
    const dayMainText = el("div", { className: "small muted", textContent: "请在游戏中看到日出/正午/日落/午夜时点击下方对应按钮完成一次性校准（本地保存）。" });
    const dayMarker = el("div", { className: "day-marker", style: "left:0%;" });
    const dayBar = el("div", { className: "day-bar", "aria-label": "4 小时昼夜周期进度" }, dayMarker);
    const dayNextList = el("div", { className: "stat-row mono" });

    const calibrateRow = el("div", { className: "btn-group" },
      el("button", { type: "button", className: "btn sm", textContent: "现在刚日出", onclick: () => { setDayAnchorSec(Date.now() / 1000); updateDayClock(); ctx.showToast("已按「现在刚日出」校准 4 小时昼夜时钟", "ok"); } }),
      el("button", { type: "button", className: "btn sm", textContent: "现在正午", onclick: () => { setDayAnchorSec(Date.now() / 1000 - DAY_CYCLE_SEC * 0.25); updateDayClock(); ctx.showToast("已按「现在正午」校准", "ok"); } }),
      el("button", { type: "button", className: "btn sm", textContent: "现在刚日落", onclick: () => { setDayAnchorSec(Date.now() / 1000 - DAY_CYCLE_SEC * 0.5); updateDayClock(); ctx.showToast("已按「现在刚日落」校准", "ok"); } }),
      el("button", { type: "button", className: "btn sm", textContent: "现在午夜", onclick: () => { setDayAnchorSec(Date.now() / 1000 - DAY_CYCLE_SEC * 0.75); updateDayClock(); ctx.showToast("已按「现在午夜」校准", "ok"); } })
    );

    const dayCard = el("div", { className: "card", style: "display:grid;gap:10px;" },
      el("div", { className: "card-header", style: "margin-bottom:0;" },
        el("div", { className: "btn-group" },
          el("h2", { className: "card-title", textContent: "4 小时昼夜节律时钟" }),
          dayPhaseBadge
        ),
        el("span", { className: "small muted", textContent: "现实 4h = 游戏 1 昼夜（1 天固定 6 轮）" })
      ),
      dayBar,
      el("div", { className: "small muted", style: "display:flex;justify-content:space-between;" },
        el("span", { textContent: "日出 0%" }),
        el("span", { textContent: "正午 25%" }),
        el("span", { textContent: "日落 50%" }),
        el("span", { textContent: "午夜 75%" }),
        el("span", { textContent: "下次日出" })
      ),
      dayMainText,
      dayNextList,
      calibrateRow
    );
    root.appendChild(dayCard);

    function updateDayClock(now = Date.now()): void {
      const anchorSec = getDayAnchorSec();
      if (anchorSec === null) {
        dayPhaseBadge.className = "badge badge-unknown";
        dayPhaseBadge.textContent = "待校准";
        dayMarker.style.left = "0%";
        dayNextList.replaceChildren();
        return;
      }
      const nowSec = now / 1000;
      const posSec = ((nowSec - anchorSec) % DAY_CYCLE_SEC + DAY_CYCLE_SEC) % DAY_CYCLE_SEC;
      const pct = (posSec / DAY_CYCLE_SEC) * 100;
      const phase = describePhase(posSec);

      dayPhaseBadge.className = `badge ${phase.cls}`;
      dayPhaseBadge.textContent = `${phase.name} · ${Math.round(pct)}%`;
      dayMarker.style.left = `${pct.toFixed(1)}%`;
      dayMainText.textContent = phase.tip;

      const milestones = [
        { label: "日出", frac: 0 },
        { label: "正午", frac: 0.25 },
        { label: "日落", frac: 0.5 },
        { label: "午夜", frac: 0.75 }
      ]
        .map((m) => {
          const targetSec = m.frac * DAY_CYCLE_SEC;
          const waitSec = ((targetSec - posSec) % DAY_CYCLE_SEC + DAY_CYCLE_SEC) % DAY_CYCLE_SEC;
          return { ...m, waitSec, atMs: now + waitSec * 1000 };
        })
        .sort((a, b) => a.waitSec - b.waitSec)
        .slice(0, 3);

      dayNextList.replaceChildren(
        ...milestones.map((m) =>
          el("span", {
            className: "badge badge-unknown mono",
            textContent: `距${m.label} ${formatDuration(m.waitSec)} (${fmtClock(m.atMs)})`
          })
        )
      );
    }

    // Card 2: Sailing Compass & Anchor Planner
    const fromSel = el("select", { className: "input", "aria-label": "出发点" },
      ...anchorPoints.map((p) => el("option", { value: p.id, textContent: p.label }))
    );
    fromSel.value = fromId;
    const toSel = el("select", { className: "input", "aria-label": "目的地" },
      ...anchorPoints.map((p) => el("option", { value: p.id, textContent: p.label }))
    );
    toSel.value = toId;

    const compassHost = el("div", { style: "display:grid;place-items:center;" });
    const routeStats = el("div", { style: "display:grid;gap:8px;" });

    function renderRoute(now = Date.now()): void {
      const fromPt = anchorPoints.find((p) => p.id === fromId) ?? anchorPoints[0];
      const toPt = anchorPoints.find((p) => p.id === toId) ?? anchorPoints[1];
      const dx = toPt.x - fromPt.x;
      const dz = toPt.z - fromPt.z;
      const dist = Math.round(Math.hypot(dx, dz));
      // North is -Z, East is +X
      const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
      const bearing = ((deg % 360) + 360) % 360;
      const dirName = bearingToCompass(bearing);

      compassHost.replaceChildren(buildCompassSvg(bearing));

      const destVeins = worldData.veins.filter((v) => v.islandSlug === toPt.islandSlug);
      let ready = 0;
      let imm = 0;
      for (const v of destVeins) {
        const st = stateStore.computeStatus(v.id, now).status;
        if (st === "ready") ready++;
        else if (st === "imminent") imm++;
      }
      const boats = stateStore.getBoatSummary()?.byIsland[toPt.islandSlug];
      const destCoord = `${toPt.x}, ${toPt.z}`;

      routeStats.replaceChildren(
        el("div", { className: "btn-group" },
          el("span", { className: "badge badge-accent mono", textContent: `航向 ${Math.round(bearing)}° · ${dirName}` }),
          el("span", { className: "badge badge-unknown mono", textContent: `直线距离 ${dist.toLocaleString()} m` }),
          destVeins.length > 0 ? el("span", { className: `badge ${ready > 0 ? "badge-ready" : "badge-cooling"} mono`, textContent: `目标岛 可挖 ${ready} / 即将 ${imm}` }) : null,
          boats ? el("span", { className: "badge badge-imminent mono", textContent: `附近停船 ${boats.anchored} · 航行 ${boats.sailing}` }) : null
        ),
        el("div", { className: "small muted mono", textContent: `起点 (${fromPt.x}, ${fromPt.z}) → 终点 (${destCoord}) · ${toPt.note}` }),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: `复制终点坐标 (${destCoord})`,
            onclick: async () => {
              const ok = await copyToClipboard(destCoord);
              ctx.showToast(ok ? `已复制坐标：${destCoord}` : `复制失败：${destCoord}`, ok ? "ok" : "warn");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "⇄ 互换起终点",
            onclick: () => {
              const tmp = fromId;
              fromId = toId;
              toId = tmp;
              fromSel.value = fromId;
              toSel.value = toId;
              renderRoute();
            }
          })
        )
      );
    }

    fromSel.addEventListener("change", () => { fromId = fromSel.value; renderRoute(); });
    toSel.addEventListener("change", () => { toId = toSel.value; renderRoute(); });

    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:12px;" },
        el("h2", { className: "card-title", textContent: "航海罗盘 & 最佳锚点规划" }),
        el("div", { className: "form-grid-2" },
          el("div", { className: "field" }, el("label", { textContent: "出发点" }), fromSel),
          el("div", { className: "field" }, el("label", { textContent: "目的地 / 锚点" }), toSel)
        ),
        el("div", { className: "compass-grid" }, compassHost, routeStats)
      )
    );

    // Card 3: Anonymized Boat Density across all islands
    const boatsBody = el("div", { style: "display:grid;gap:10px;" });
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:10px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("h2", { className: "card-title", textContent: "七岛匿名停船拥挤度" }),
          el("span", { className: "small muted", textContent: "仅聚合数量与船型，不展示任何玩家 ID / 船名 / 精确坐标" })
        ),
        boatsBody
      )
    );

    function renderBoatSummary(): void {
      boatsBody.replaceChildren();
      const summary = stateStore.getBoatSummary();
      if (!summary) {
        boatsBody.appendChild(el("div", { className: "small muted", textContent: "暂无停船统计数据，等待下一次云端同步后自动显示。" }));
        return;
      }
      boatsBody.appendChild(
        el("div", { className: "btn-group" },
          el("span", { className: "badge badge-accent mono", textContent: `全图船只 ${summary.total}` }),
          el("span", { className: "badge badge-unknown mono", textContent: `抛锚停靠 ${summary.anchored}` }),
          el("span", { className: "badge badge-ready mono", textContent: `海上航行 ${summary.sailing}` })
        )
      );

      const grid = el("div", { className: "cards-grid" });
      const orderedSlugs = [...worldData.islands.map((i) => i.slug), "open-sea"];
      for (const slug of orderedSlugs) {
        const stat = summary.byIsland[slug];
        if (!stat || stat.total === 0) continue;
        const isl = worldData.byIslandSlug.get(slug);
        const title = slug === "open-sea" ? "公海航行中" : `${ISLAND_CN[slug] ?? slug} · ${isl?.name ?? slug}`;
        const typesText = Object.entries(stat.byType)
          .sort((a, b) => b[1] - a[1])
          .map(([t, c]) => `${t}×${c}`)
          .join(" / ");
        const crowdCls = isl && isl.tunnels.length > 0 ? (stat.anchored >= 4 ? "badge-danger" : stat.anchored >= 2 ? "badge-imminent" : "badge-ready") : "badge-unknown";
        grid.appendChild(
          el("div", { className: "metric-card" },
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;" },
              el("strong", { className: "small", textContent: title }),
              el("span", { className: `badge ${crowdCls} mono`, textContent: `⛵ ${stat.total}` })
            ),
            el("div", { className: "small muted mono", textContent: `停靠 ${stat.anchored} · 航行 ${stat.sailing}` }),
            el("div", { className: "small muted mono", textContent: typesText })
          )
        );
      }
      boatsBody.appendChild(grid);
    }

    // Card 4: Sailing & Weather Tips
    root.appendChild(
      el("div", { className: "cards-grid" },
        el("div", { className: "card", style: "display:grid;gap:6px;" },
          el("h2", { className: "card-title", textContent: "无风 / 顶风出海应对" }),
          el("ul", { className: "small muted", style: "margin:0;padding-left:18px;display:grid;gap:4px;" },
            el("li", null, "顶风时不要正对风向硬顶，尝试偏离顶风方向 45°~60° 走之字形抢风。"),
            el("li", null, "风速近似 0 的无风期，优先改乘定时渡船（Ferry）或飞艇（Halcyne 号，主岛↔太阳岛，26 分钟一班）。"),
            el("li", null, "游戏支持离线航行：起风后对齐罗盘方位，即使关闭标签页，船也会继续按航向航行。")
          )
        ),
        el("div", { className: "card", style: "display:grid;gap:6px;" },
          el("h2", { className: "card-title", textContent: "冰之地（Helkanórë）三套停船锚点" }),
          el("ul", { className: "small muted", style: "margin:0;padding-left:18px;display:grid;gap:4px;" },
            el("li", null, "一锚通吃 3 洞（28 脉）：停南岸 (-4580, -1340)，顺走 T4→T2→T3，比官方港口省 520m+。"),
            el("li", null, "全清 4 洞（37 脉）：清完南岸 3 洞后西行绕至西北锚点 (-5120, -2560) 平路进 T1。"),
            el("li", null, "飞艇 Halcyne 停飞条件：遇雷暴、雨、雪、雨夹雪、大雾、大风会自动停飞（起飞后不退票）。")
          )
        )
      )
    );

    // Card 5: Aldanórë Penny-Farthing Bicycle Rental (0.132.11 ~ 0.134.6)
    const bikeModels = [
      { name: "赤轮", style: "轻快迅捷", price: "15 铜 / 15 分钟", cargo: "1 行载货", tone: "badge-danger" },
      { name: "绳编", style: "编织车架", price: "14 铜 / 15 分钟", cargo: "2 行载货", tone: "badge-accent" },
      { name: "红帆", style: "张开红翼", price: "12 铜 / 15 分钟", cargo: "1 行载货", tone: "badge-imminent" },
      { name: "飞鸿", style: "黑色旅行款", price: "10 铜 / 15 分钟", cargo: "2 行载货", tone: "badge-ready" }
    ];
    root.appendChild(
      el("div", { className: "card", style: "display:grid;gap:10px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("div", { className: "btn-group" },
            el("h2", { className: "card-title", textContent: "🚲 Aldanórë 高轮自行车租赁（0.133.3 / 0.134.6）" }),
            el("span", { className: "badge badge-ready", textContent: "主岛 12 辆 · 3 处停车架" })
          ),
          el("span", { className: "small muted", textContent: "15 分钟 / 次 · 城内跑腿、运货与巡采野生麻利器" })
        ),
        el("div", { className: "telemetry-strip" },
          ...bikeModels.map((b) =>
            el("div", { className: "metric-card" },
              el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;" },
                el("strong", { className: "small", textContent: `${b.name}（${b.style}）` }),
                el("span", { className: `badge ${b.tone} mono`, textContent: b.cargo })
              ),
              el("div", { className: "mono", style: "font-size:13.5px;font-weight:700;margin-top:2px;", textContent: b.price }),
              el("div", { className: "metric-sub", textContent: "主岛共配 3 辆" })
            )
          )
        ),
        el("ul", { className: "small muted", style: "margin:0;padding-left:18px;display:grid;gap:4px;" },
          el("li", null, "三处专属石座铁架停车架（城里 9 辆立架，另外 3 辆仍在矿洞口）：仓库旁的路口、锯木厂前的草地、渡轮码头的登岸处；看着车按 E 直接在架前朝外出发，附近下车自动立回架上，逾期货物整齐留在架后。"),
          el("li", null, "夜间亮灯与地图标出（0.133.3 / 0.134.6）：空闲可租车夜晚亮灯，小地图可见，大地图同一停车架 3 辆并排标出。"),
          el("li", null, "第三人称骑行视角（0.134.6）：键鼠 F 切换 + 滚轮缩放；手柄 R3 切换 + 方向键上下缩放；手机点击地名旁「第三人称」按钮；自动避障并记住偏好。"),
          el("li", null, "骑行、储物与续租：按 Tab（手柄 X）打开随车储物格；下坡自动轻刹控速，遇墙/码头/崖边自动稳停；租期最后 2 分钟内长按 E（手柄 Y）原地无感续租，到期专属保留 2 分钟。")
        )
      )
    );

    renderAirship();
    renderFerry();
    updateDayClock();
    renderRoute();
    renderBoatSummary();

    return {
      updateTick: (now) => {
        updateDayClock(now);
        patchAirshipTick(now);
        patchFerryTick(now);
      },
      onStateChange: () => {
        renderAirship();
        renderFerry();
        renderRoute();
        renderBoatSummary();
      },
      onShow: () => {
        renderAirship();
        renderFerry();
        updateDayClock();
        renderRoute();
        renderBoatSummary();
      }
    };
  }
};
