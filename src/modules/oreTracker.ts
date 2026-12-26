import type { AtlasModule, VeinStatus } from "../types/world";
import { renderTunnelChart, type ChartSelection } from "../components/tunnelChart";
import { remotePoller } from "../services/remotePoller";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { el, fmtClock, fmtRelativeAgo, fmtRemaining } from "../utils/dom";

const SOURCE_LABELS = {
  "state-json": "状态导入",
  manual: "手动打卡",
  share: "分享链接",
  "remote-api": "远程轮询"
} as const;

export const oreTrackerModule: AtlasModule = {
  id: "ore-tracker",
  title: "矿脉监测",
  description: "七岛 14 矿道 120 铁矿脉实时冷却监控与海图联动",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    const chartSel: ChartSelection = {
      zoom: "island",
      islandSlug: "aldanore",
      tunnelId: "all",
      selectedVeinId: null
    };
    let statusFilter: "all" | VeinStatus | "tracked" = "all";
    let searchQuery = "";
    let sortMode: "soonest" | "tunnel" | "depth" = "soonest";

    // Telemetry Strip
    const telemetry = el("div", { className: "telemetry-strip" });
    const kpiReady = el("div", { className: "metric-val ready", textContent: "0" });
    const kpiImminent = el("div", { className: "metric-val imminent", textContent: "0" });
    const kpiCooling = el("div", { className: "metric-val cooling", textContent: "0" });
    const kpiNext = el("div", { className: "metric-val", style: "font-size:17px;margin-top:3px;", textContent: "--:--" });
    const kpiNextSub = el("div", { className: "metric-sub", textContent: "暂无倒计时" });
    const kpiSyncSub = el("div", { className: "metric-sub", textContent: "尚未同步" });

    telemetry.appendChild(el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "可开采矿脉" }), kpiReady, el("div", { className: "metric-sub", textContent: `共 ${worldData.veins.length} 条固定矿脉` })));
    telemetry.appendChild(el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "即将刷新 (≤5m)" }), kpiImminent, el("div", { className: "metric-sub", textContent: "-90s 出发 · -15s 预瞄" })));
    telemetry.appendChild(el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "冷却中" }), kpiCooling, kpiSyncSub));
    telemetry.appendChild(el("div", { className: "metric-card" }, el("div", { className: "metric-label", textContent: "下一块刷新" }), kpiNext, kpiNextSub));
    root.appendChild(telemetry);

    // Data Freshness Banner (shown when snapshot > 15m old or stale veins exist)
    const freshnessBanner = el("div", { className: "banner warn", hidden: true });
    const freshnessTitle = el("div", { className: "banner-title", textContent: "数据新鲜度提醒" });
    const freshnessText = el("div", { className: "small muted" });
    freshnessBanner.appendChild(
      el("div", { className: "toolbar" },
        el("div", null, freshnessTitle, freshnessText),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "刷新云端状态",
            onclick: async () => {
              const res = await remotePoller.fetchOnce(true);
              ctx.showToast(res.message, res.ok ? (res.updated ? "ok" : "info") : "danger");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "手动粘贴同步",
            onclick: () => ctx.onOpenSyncDialog()
          })
        )
      )
    );
    root.appendChild(freshnessBanner);

    // Phase-shift advice banner
    const adviceBanner = el("div", { className: "banner" });
    const adviceTitle = el("div", { className: "banner-title", textContent: "错相推荐" });
    const adviceText = el("div", { className: "small muted", textContent: "同步 /world/state 或手动记录至少 2 条冷却矿脉后，会自动给出反抢矿错相建议。" });
    adviceBanner.appendChild(adviceTitle);
    adviceBanner.appendChild(adviceText);
    root.appendChild(adviceBanner);

    // 2-pane Dispatch Console
    const grid = el("div", { className: "dispatch-grid" });

    // Left Pane: Interactive SVG Cartography
    const mapCard = el("div", { className: "card" });
    grid.appendChild(mapCard);

    // Right Pane: Controls + Queue + Responsive Table
    const rightCol = el("div", { className: "module-stack" });

    // Filters Card
    const filterCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const islandBtnsRow = el("div", { className: "btn-group" });
    const tunnelBtnsRow = el("div", { className: "btn-group" });

    const statusSelect = el("select", { className: "input", "aria-label": "按状态筛选" },
      el("option", { value: "all", textContent: "全部状态" }),
      el("option", { value: "tracked", textContent: "仅已追踪" }),
      el("option", { value: "ready", textContent: "仅可开采" }),
      el("option", { value: "imminent", textContent: "仅即将刷新" }),
      el("option", { value: "cooling", textContent: "仅冷却中" }),
      el("option", { value: "stale", textContent: "仅待核实(偏旧)" }),
      el("option", { value: "unknown", textContent: "仅未记录" })
    );
    statusSelect.addEventListener("change", () => {
      statusFilter = statusSelect.value as typeof statusFilter;
      renderAll();
    });

    const sortSelect = el("select", { className: "input", "aria-label": "排序方式" },
      el("option", { value: "soonest", textContent: "按刷新时间排序" }),
      el("option", { value: "tunnel", textContent: "按矿道顺序" }),
      el("option", { value: "depth", textContent: "按洞深排序" })
    );
    sortSelect.addEventListener("change", () => {
      sortMode = sortSelect.value as typeof sortMode;
      renderAll();
    });

    const searchInput = el("input", {
      type: "search",
      className: "input",
      placeholder: "搜索如 T1-v9 或 aldanore",
      "aria-label": "搜索矿脉"
    });
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderAll();
    });

    filterCard.appendChild(islandBtnsRow);
    filterCard.appendChild(tunnelBtnsRow);
    filterCard.appendChild(el("div", { className: "toolbar" },
      el("div", { className: "btn-group" }, statusSelect, sortSelect),
      searchInput
    ));
    rightCol.appendChild(filterCard);

    // Upcoming Queue Card
    const queueCard = el("div", { className: "card" });
    queueCard.appendChild(el("div", { className: "card-header" },
      el("h2", { className: "card-title", textContent: "即将刷新队列" }),
      el("span", { className: "small muted", textContent: "点击卡片在海图定位" })
    ));
    const queueGrid = el("div", { className: "queue-grid" });
    queueCard.appendChild(queueGrid);
    rightCol.appendChild(queueCard);

    // Main Table
    const tableWrap = el("div", { tabindex: "0", role: "region", "aria-labelledby": "ore-table-caption", className: "table-wrapper" });
    const tableEl = el("table", null,
      el("caption", { id: "ore-table-caption", textContent: "矿脉冷却 / 复原明细" }),
      el("thead", null,
        el("tr", null,
          el("th", { textContent: "矿脉" }),
          el("th", { textContent: "位置 / 洞深" }),
          el("th", { textContent: "状态" }),
          el("th", { textContent: "剩余 / 复原时刻" }),
          el("th", { textContent: "来源" }),
          el("th", { textContent: "操作" })
        )
      )
    );
    const tbody = el("tbody");
    tableEl.appendChild(tbody);
    tableWrap.appendChild(tableEl);
    rightCol.appendChild(tableWrap);

    grid.appendChild(rightCol);
    root.appendChild(grid);

    const chartCallbacks = {
      onSelectIsland(slug: string) {
        chartSel.islandSlug = slug;
        chartSel.tunnelId = "all";
        chartSel.zoom = "island";
        renderAll();
      },
      onSelectTunnel(tunnelId: string) {
        const t = worldData.byTunnelId.get(tunnelId);
        if (t) chartSel.islandSlug = t.islandSlug;
        chartSel.tunnelId = tunnelId;
        chartSel.zoom = "tunnel";
        renderAll();
      },
      onSelectVein(veinId: string) {
        const v = worldData.byVeinId.get(veinId);
        if (v && chartSel.zoom === "world") {
          chartSel.islandSlug = v.islandSlug;
          chartSel.tunnelId = v.tunnelId;
          chartSel.zoom = "tunnel";
        }
        chartSel.selectedVeinId = veinId;
        renderAll();
      },
      onBackWorld() {
        chartSel.islandSlug = "all";
        chartSel.tunnelId = "all";
        chartSel.zoom = "world";
        renderAll();
      },
      onBackIsland() {
        if (chartSel.islandSlug !== "all") {
          chartSel.tunnelId = "all";
          chartSel.zoom = "island";
        } else {
          chartSel.zoom = "world";
        }
        renderAll();
      }
    };

    function renderFilterButtons(): void {
      islandBtnsRow.replaceChildren();
      islandBtnsRow.appendChild(
        el("button", {
          type: "button",
          className: `btn sm${chartSel.islandSlug === "all" ? " active" : ""}`,
          textContent: `全部四岛 (${worldData.veins.length})`,
          onclick: () => chartCallbacks.onBackWorld()
        })
      );
      for (const isl of worldData.miningIslands) {
        islandBtnsRow.appendChild(
          el("button", {
            type: "button",
            className: `btn sm${chartSel.islandSlug === isl.slug ? " active" : ""}`,
            textContent: `${isl.name} (${isl.counts.veins})`,
            onclick: () => chartCallbacks.onSelectIsland(isl.slug)
          })
        );
      }

      tunnelBtnsRow.replaceChildren();
      if (chartSel.islandSlug !== "all") {
        const tList = worldData.tunnelsByIsland.get(chartSel.islandSlug) ?? [];
        tunnelBtnsRow.appendChild(
          el("button", {
            type: "button",
            className: `btn sm${chartSel.tunnelId === "all" ? " active" : ""}`,
            textContent: "全部矿道",
            onclick: () => chartCallbacks.onBackIsland()
          })
        );
        for (const t of tList) {
          tunnelBtnsRow.appendChild(
            el("button", {
              type: "button",
              className: `btn sm mono${chartSel.tunnelId === t.id ? " active" : ""}`,
              textContent: `${t.short} (${t.veinCount})`,
              onclick: () => chartCallbacks.onSelectTunnel(t.id)
            })
          );
        }
      } else {
        tunnelBtnsRow.appendChild(el("span", { className: "small muted", textContent: "点击岛屿按钮可按矿道细分查看" }));
      }
    }

    function renderAll(now = Date.now()): void {
      renderFilterButtons();
      renderTunnelChart(mapCard, chartSel, chartCallbacks, now);

      // Compute global KPIs & cooling sorted list
      let readyCount = 0;
      let imminentCount = 0;
      let coolingCount = 0;
      let staleCount = 0;
      const coolingList: Array<{ id: string; label: string; tunnelId: string; islandSlug: string; readyAt: number; remainingMs: number; status: VeinStatus }> = [];

      for (const v of worldData.veins) {
        const st = stateStore.computeStatus(v.id, now);
        if (st.status === "ready") readyCount++;
        else if (st.status === "stale") staleCount++;
        else if (st.status === "imminent") {
          imminentCount++;
          coolingCount++;
          if (st.readyAt) coolingList.push({ id: v.id, label: v.label, tunnelId: v.tunnelId, islandSlug: v.islandSlug, readyAt: st.readyAt, remainingMs: st.remainingMs, status: st.status });
        } else if (st.status === "cooling") {
          coolingCount++;
          if (st.readyAt) coolingList.push({ id: v.id, label: v.label, tunnelId: v.tunnelId, islandSlug: v.islandSlug, readyAt: st.readyAt, remainingMs: st.remainingMs, status: st.status });
        }
      }
      coolingList.sort((a, b) => a.remainingMs - b.remainingMs);

      kpiReady.textContent = String(readyCount);
      kpiImminent.textContent = String(imminentCount);
      kpiCooling.textContent = String(coolingCount);

      const meta = stateStore.getMeta();
      const ageMs = meta.lastSyncAt ? now - meta.lastSyncAt : Infinity;
      kpiSyncSub.textContent = meta.lastSyncAt
        ? `${meta.lastSource ? SOURCE_LABELS[meta.lastSource] : "已同步"} · ${fmtRelativeAgo(meta.lastSyncAt, now)}${staleCount > 0 ? ` · 待核实 ${staleCount}` : ""}`
        : "尚未同步（点右上角同步）";

      if (staleCount > 0 || (meta.lastSyncAt && ageMs > 15 * 60 * 1000)) {
        freshnessBanner.hidden = false;
        freshnessTitle.textContent = meta.lastSyncAt
          ? `当前快照生成于 ${fmtRelativeAgo(meta.lastSyncAt, now)}（待核实 ${staleCount} 条）`
          : `当前有 ${staleCount} 条矿脉状态偏旧`;
        freshnessText.textContent = "超过预计刷新 10 分钟或快照偏旧的矿脉已标为「待核实」，避免误显示为全部可挖。配置 GitHub Secret V2EX_WORLD_COOKIE 后可每 5 分钟自动更新。";
      } else {
        freshnessBanner.hidden = true;
      }

      if (coolingList.length > 0) {
        const nxt = coolingList[0];
        const isl = worldData.byIslandSlug.get(nxt.islandSlug);
        kpiNext.textContent = fmtRemaining(nxt.remainingMs);
        kpiNextSub.textContent = `${isl?.name ?? nxt.islandSlug} · ${nxt.label}`;
      } else {
        kpiNext.textContent = readyCount > 0 ? "就绪" : "--:--";
        kpiNextSub.textContent = readyCount > 0 ? `有 ${readyCount} 条可挖` : "暂无倒计时";
      }

      // Phase-shift anti-stalker recommendation
      adviceBanner.className = "banner";
      if (coolingList.length >= 2) {
        const a = coolingList[0];
        const b = coolingList[1];
        const diffSec = Math.round((b.remainingMs - a.remainingMs) / 1000);
        const sameIsland = a.islandSlug === b.islandSlug;
        const sameTunnel = a.tunnelId === b.tunnelId;
        const dist = sameIsland ? Math.round(worldData.getVeinDistance(a.id, b.id)) : 9999;
        if ((!sameTunnel || dist > 60) && diffSec <= 180) {
          adviceBanner.classList.add("ok");
          adviceTitle.textContent = "错相绝佳窗口（可甩开竞争者）";
          const gapText = sameIsland ? `${sameTunnel ? "同洞" : "跨洞"}相距 ${dist}m` : "跨岛";
          adviceText.textContent = `若 #1「${a.label}」（${fmtRemaining(a.remainingMs)}）有人蹲守，直接放弃 #1、提前抢占 #2「${b.label}」（${fmtRemaining(b.remainingMs)}，晚 ${diffSec}s，${gapText}），对手不可能双吃。`;
        } else {
          adviceTitle.textContent = `当前最近两块：${a.label} → ${b.label}`;
          adviceText.textContent = `间隔 ${diffSec}s，${sameIsland ? `相距 ${dist}m` : "跨岛"}。若同洞太近易被连吃，可继续往队列后方找跨洞或 >60m 的矿点打包。`;
        }
      } else {
        adviceTitle.textContent = "错相建议";
        adviceText.textContent = "同步 /world/state 或手动记录至少 2 条冷却矿脉后，会自动给出反抢矿错相建议。";
      }

      // Upcoming queue (top 6)
      queueGrid.replaceChildren();
      if (coolingList.length === 0) {
        queueGrid.appendChild(
          el("div", { className: "small muted", textContent: "暂无冷却中的矿脉。点右上角「同步实时状态」粘贴 JSON，或在下方表格点「挖走」记录。" })
        );
      } else {
        for (const item of coolingList.slice(0, 6)) {
          const isl = worldData.byIslandSlug.get(item.islandSlug);
          queueGrid.appendChild(
            el("div", {
              className: `queue-card ${item.status === "imminent" ? "imminent" : ""}`,
              onclick: () => chartCallbacks.onSelectVein(item.id)
            },
              el("div", { className: "queue-top" },
                el("strong", { className: "mono", textContent: `${isl?.name.slice(0, 4) ?? ""} ${item.label}` }),
                el("span", { className: `badge ${item.status === "imminent" ? "badge-imminent" : "badge-cooling"}`, textContent: item.status === "imminent" ? "即将" : "冷却" })
              ),
              el("div", { className: "mono", style: "font-size:17px;font-weight:700;", textContent: fmtRemaining(item.remainingMs) }),
              el("div", { className: "small muted mono", textContent: `复原 ${fmtClock(item.readyAt)}` })
            )
          );
        }
      }

      // Filter table rows
      let rows = worldData.veins.map((v) => ({ v, st: stateStore.computeStatus(v.id, now) }));
      if (chartSel.islandSlug !== "all") {
        rows = rows.filter((r) => r.v.islandSlug === chartSel.islandSlug);
      }
      if (chartSel.tunnelId !== "all") {
        rows = rows.filter((r) => r.v.tunnelId === chartSel.tunnelId);
      }
      if (statusFilter === "tracked") {
        rows = rows.filter((r) => r.st.status !== "unknown");
      } else if (statusFilter !== "all") {
        rows = rows.filter((r) => r.st.status === statusFilter);
      }
      if (searchQuery) {
        rows = rows.filter(
          (r) =>
            r.v.id.toLowerCase().includes(searchQuery) ||
            r.v.label.toLowerCase().includes(searchQuery) ||
            r.v.islandSlug.toLowerCase().includes(searchQuery)
        );
      }

      if (sortMode === "soonest") {
        const rank: Record<VeinStatus, number> = { ready: 0, imminent: 1, cooling: 2, stale: 3, unknown: 4 };
        rows.sort((a, b) => {
          if (rank[a.st.status] !== rank[b.st.status]) return rank[a.st.status] - rank[b.st.status];
          if (a.st.remainingMs !== b.st.remainingMs) return a.st.remainingMs - b.st.remainingMs;
          return a.v.id.localeCompare(b.v.id);
        });
      } else if (sortMode === "depth") {
        rows.sort((a, b) => a.v.depth - b.v.depth);
      } else {
        rows.sort((a, b) => a.v.tunnelId.localeCompare(b.v.tunnelId) || a.v.order - b.v.order);
      }

      tbody.replaceChildren();
      if (rows.length === 0) {
        tbody.appendChild(
          el("tr", null, el("td", { colSpan: "6", className: "muted small", textContent: "没有匹配的矿脉，请调整筛选条件。" }))
        );
      } else {
        for (const { v, st } of rows) {
          const isl = worldData.byIslandSlug.get(v.islandSlug);
          const rowCls = [
            st.status === "ready" ? "row-ready" : st.status === "imminent" ? "row-imminent" : st.status === "stale" ? "row-stale" : "",
            chartSel.selectedVeinId === v.id ? "selected" : ""
          ].filter(Boolean).join(" ");

          const badge =
            st.status === "ready"
              ? el("span", { className: "badge badge-ready", textContent: "可开采" })
              : st.status === "imminent"
                ? el("span", { className: "badge badge-imminent", textContent: "即将刷新" })
                : st.status === "cooling"
                  ? el("span", { className: "badge badge-cooling", textContent: "冷却中" })
                  : st.status === "stale"
                    ? el("span", { className: "badge badge-stale", textContent: "待核实" })
                    : el("span", { className: "badge badge-unknown", textContent: "未记录" });

          const timeText =
            st.status === "ready"
              ? "可立即挖"
              : st.status === "stale"
                ? (st.staleReason || "快照偏旧，待重新同步")
                : st.status === "unknown" || !st.readyAt
                  ? "--:--"
                  : `${fmtRemaining(st.remainingMs)} (${fmtClock(st.readyAt)})`;

          const srcText = st.entry ? SOURCE_LABELS[st.entry.source] : "—";

          const actions = el("div", { className: "btn-group" },
            el("button", {
              type: "button",
              className: "btn sm warn-btn",
              textContent: "挖走",
              onclick: (e: Event) => {
                e.stopPropagation();
                stateStore.markMined(v.id);
              }
            }),
            el("button", {
              type: "button",
              className: "btn sm ready-btn",
              textContent: "可挖",
              onclick: (e: Event) => {
                e.stopPropagation();
                stateStore.markReady(v.id);
              }
            }),
            st.entry
              ? el("button", {
                  type: "button",
                  className: "btn sm",
                  textContent: "×",
                  title: "清除记录",
                  "aria-label": `清除 ${v.label} 记录`,
                  onclick: (e: Event) => {
                    e.stopPropagation();
                    stateStore.clearVein(v.id);
                  }
                })
              : null
          );

          const tr = el("tr", { className: rowCls, onclick: () => chartCallbacks.onSelectVein(v.id) },
            el("th", { textContent: `${isl?.name.slice(0, 3) ?? ""} ${v.label}` }),
            el("td", { dataset: { label: "位置 / 洞深" }, className: "mono small", textContent: `(${Math.round(v.x)}, ${Math.round(v.z)}) · ${v.depth}m` }),
            el("td", { dataset: { label: "状态" } }, badge),
            el("td", { dataset: { label: "剩余 / 复原" }, className: "mono", style: "font-weight:600;", textContent: timeText }),
            el("td", { dataset: { label: "来源" }, className: "small muted", textContent: srcText }),
            el("td", { dataset: { label: "操作" } }, actions)
          );
          tbody.appendChild(tr);
        }
      }
    }

    renderAll();
    return {
      updateTick: (now) => renderAll(now),
      onStateChange: () => renderAll(),
      onShow: () => renderAll()
    };
  }
};
