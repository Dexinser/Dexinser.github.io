import type { AtlasModule, VeinStatus } from "../types/world";
import {
  ISLAND_CN,
  ISLAND_SHORT_CN,
  hideChartTooltip,
  patchChartCountdown,
  renderTunnelChart,
  type ChartSelection
} from "../components/tunnelChart";
import { remotePoller } from "../services/remotePoller";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { copyToClipboard, el, fmtClock, fmtRelativeAgo, fmtRemaining } from "../utils/dom";

const BASE_TITLE = "V2EX WORLD 矿脉海图与冷却监控";

const SOURCE_LABELS = {
  "state-json": "状态导入",
  manual: "手动打卡",
  share: "分享链接",
  "remote-api": "中转接口"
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
    let statusFilter: "all" | VeinStatus | "tracked" | "watched" | "soon10" = "all";
    let searchQuery = "";
    let sortMode: "soonest" | "tunnel" | "depth" = "soonest";
    let lastStatusSignature = "";
    let didAutoFocusCovered = false;

    // Top scope & snapshot freshness bar
    const scopePill = el("span", { className: "badge badge-accent", textContent: "当前视角：树之地" });
    const boatPill = el("span", { className: "badge badge-unknown mono", hidden: true });
    const freshnessPill = el("span", { className: "freshness-pill warn", textContent: "快照时间检查中…" });
    const offsetPill = el("span", { className: "badge badge-imminent mono", hidden: true });
    const quickSyncRow = el("div", { className: "toolbar" },
      el("div", { className: "btn-group" }, scopePill, boatPill, freshnessPill, offsetPill),
      el("div", { className: "btn-group" },
        el("button", {
          type: "button",
          className: "btn sm",
          textContent: "拉取云端",
          onclick: async () => {
            const res = await remotePoller.fetchOnce(true);
            ctx.showToast(res.message, res.ok ? (res.updated ? "ok" : res.stale ? "warn" : "info") : "danger");
          }
        }),
        el("button", {
          type: "button",
          className: "btn sm primary",
          textContent: "手动粘贴最新",
          onclick: () => ctx.onOpenSyncDialog()
        })
      )
    );
    root.appendChild(quickSyncRow);

    // 409 elsewhere Sync Health Diagnostic Banner
    const syncHealthTitle = el("div", { className: "banner-title", textContent: "云端矿脉抓取暂时跳过（HTTP 409 elsewhere）" });
    const syncHealthText = el("div", {
      className: "small muted",
      textContent: "账号当前在浏览器游戏标签页在线或旧 Cookie 会话已被顶掉，云端暂时保留上次矿脉快照（渡船/飞艇/商行/地块仍继续实时同步）。可点击右侧「手动粘贴最新」，或关闭游戏页 / 更新 GitHub Secret V2EX_WORLD_COOKIE 以恢复每 6 分钟自动同步。"
    });
    const syncHealthBanner = el("div", { className: "banner danger", hidden: true },
      el("div", { className: "toolbar" },
        el("div", null, syncHealthTitle, syncHealthText),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "手动粘贴最新（支持 0.134 动态 veins）",
            onclick: () => ctx.onOpenSyncDialog()
          })
        )
      )
    );
    root.appendChild(syncHealthBanner);

    // 0.126.15 Dynamic Ore Mode Notice Banner
    const dynamicBannerTitle = el("div", { className: "banner-title", textContent: "已适配 WORLD 0.126.15 动态矿脉机制" });
    const dynamicBannerText = el("div", {
      className: "small muted",
      textContent: "新版不再准点固定复原（部分旧矿脉枯竭但保留外观、并动态产生新矿脉），官方 /world/state 已切换为 veins 动态表。云端每 6 分钟同步矿脉状态、渡船、飞艇气象、商行货架和停船/设施统计。"
    });
    const dynamicStatsRow = el("div", { className: "btn-group", style: "margin-top:6px;" });
    const dynamicBanner = el("div", { className: "banner warn", hidden: true },
      el("div", { className: "toolbar" },
        el("div", null, dynamicBannerTitle, dynamicBannerText, dynamicStatsRow),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "查看墓窟与 Boss 攻略",
            onclick: () => ctx.onNavigateModule("catacomb-guide")
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "去买地选址",
            onclick: () => ctx.onNavigateModule("land-advisor")
          })
        )
      )
    );
    root.appendChild(dynamicBanner);

    // Wild Gold Radar Banner
    const goldBanner = el("div", { className: "banner gold-alert", hidden: true });
    root.appendChild(goldBanner);

    // Telemetry Strip (scoped to selected island / tunnel!)
    const telemetry = el("div", { className: "telemetry-strip" });
    const kpiReadyLabel = el("div", { className: "metric-label", textContent: "确认可挖" });
    const kpiReady = el("div", { className: "metric-val ready", textContent: "0" });
    const kpiReadySub = el("div", { className: "metric-sub", textContent: "" });
    const kpiImminentLabel = el("div", { className: "metric-label", textContent: "即将刷新 (≤5m)" });
    const kpiImminent = el("div", { className: "metric-val imminent", textContent: "0" });
    const kpiImminentSub = el("div", { className: "metric-sub", textContent: "-90s 出发 · -15s 预瞄" });
    const kpiCoolingLabel = el("div", { className: "metric-label", textContent: "冷却中" });
    const kpiCooling = el("div", { className: "metric-val cooling", textContent: "0" });
    const kpiStaleSub = el("div", { className: "metric-sub", textContent: "" });
    const kpiNextLabel = el("div", { className: "metric-label", textContent: "下一块刷新" });
    const kpiNext = el("div", { className: "metric-val", style: "font-size:17px;margin-top:3px;", textContent: "--:--" });
    const kpiNextSub = el("div", { className: "metric-sub", textContent: "暂无倒计时" });

    telemetry.appendChild(el("div", { className: "metric-card" }, kpiReadyLabel, kpiReady, kpiReadySub));
    telemetry.appendChild(el("div", { className: "metric-card" }, kpiImminentLabel, kpiImminent, kpiImminentSub));
    telemetry.appendChild(el("div", { className: "metric-card" }, kpiCoolingLabel, kpiCooling, kpiStaleSub));
    telemetry.appendChild(el("div", { className: "metric-card" }, kpiNextLabel, kpiNext, kpiNextSub));
    root.appendChild(telemetry);

    // Data Freshness Banner (shown when stale veins exist or snapshot > 10m old)
    const freshnessBanner = el("div", { className: "banner warn", hidden: true });
    const freshnessTitle = el("div", { className: "banner-title", textContent: "数据新鲜度提醒" });
    const freshnessText = el("div", { className: "small muted" });
    freshnessBanner.appendChild(
      el("div", { className: "toolbar" },
        el("div", null, freshnessTitle, freshnessText),
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: "btn sm warn-btn",
            textContent: "重置为云端快照",
            title: "清除本地手动记录或误粘贴，强制用云端 state.json 覆盖",
            onclick: async () => {
              const res = await remotePoller.fetchOnce(true, { resetLocal: true });
              ctx.showToast(res.message, res.ok ? "ok" : "danger");
            }
          }),
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "部署30秒实时中转说明",
            onclick: () => ctx.onNavigateModule("extensions")
          }),
          el("button", {
            type: "button",
            className: "btn sm primary",
            textContent: "立刻粘贴官方 JSON",
            onclick: () => ctx.onOpenSyncDialog()
          })
        )
      )
    );
    root.appendChild(freshnessBanner);

    // Phase-shift advice banner
    const adviceBanner = el("div", { className: "banner" });
    const adviceTitle = el("div", { className: "banner-title", textContent: "错相推荐" });
    const adviceText = el("div", { className: "small muted", textContent: "当前视角至少有 2 条冷却矿脉时，会自动给出反抢矿错相建议。" });
    adviceBanner.appendChild(adviceTitle);
    adviceBanner.appendChild(adviceText);
    root.appendChild(adviceBanner);

    // Island Tunnel Heat-Bar Strip (shown when viewing a mining island)
    const tunnelStrip = el("div", { className: "tunnel-strip", hidden: true });
    root.appendChild(tunnelStrip);

    // 2-pane Dispatch Console
    const grid = el("div", { className: "dispatch-grid" });

    // Left Pane: Interactive SVG Cartography
    const mapCard = el("div", { className: "card" });
    grid.appendChild(mapCard);

    // Right Pane: Controls + Queue + Responsive Table
    const rightCol = el("div", { className: "module-stack" });

    // Watchlist bar (shown when >= 1 vein watched)
    const watchBar = el("div", { className: "watch-bar", hidden: true });
    rightCol.appendChild(watchBar);

    // Filters Card
    const filterCard = el("div", { className: "card", style: "display:grid;gap:10px;" });
    const islandBtnsRow = el("div", { className: "btn-group" });
    const tunnelBtnsRow = el("div", { className: "btn-group" });

    const statusSelect = el("select", { className: "input", "aria-label": "按状态筛选" },
      el("option", { value: "all", textContent: "全部状态" }),
      el("option", { value: "watched", textContent: "★ 仅已盯防" }),
      el("option", { value: "soon10", textContent: "即将复原 / 10 分钟内刷新" }),
      el("option", { value: "ready", textContent: "仅可采" }),
      el("option", { value: "imminent", textContent: "仅即将复原" }),
      el("option", { value: "fresh", textContent: "仅新矿痕" }),
      el("option", { value: "bare", textContent: "仅裸岩" }),
      el("option", { value: "cooling", textContent: "仅冷却中" }),
      el("option", { value: "stale", textContent: "仅待核实 (偏旧)" }),
      el("option", { value: "depleted", textContent: "仅已枯竭" }),
      el("option", { value: "tracked", textContent: "仅已追踪" }),
      el("option", { value: "unknown", textContent: "仅未同步 / 未记录" })
    );
    statusSelect.addEventListener("change", () => {
      statusFilter = statusSelect.value as typeof statusFilter;
      renderStructure();
    });

    const sortSelect = el("select", { className: "input", "aria-label": "排序方式" },
      el("option", { value: "soonest", textContent: "按刷新时间排序" }),
      el("option", { value: "tunnel", textContent: "按矿道顺序" }),
      el("option", { value: "depth", textContent: "按洞深排序" })
    );
    sortSelect.addEventListener("change", () => {
      sortMode = sortSelect.value as typeof sortMode;
      renderStructure();
    });

    const searchInput = el("input", {
      type: "search",
      className: "input",
      placeholder: "搜索如 T1-v9 或 树 / 冰（按 / 聚焦）",
      "aria-label": "搜索矿脉"
    });
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderStructure();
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
    const queueTitle = el("h2", { className: "card-title", textContent: "当前视角即将刷新" });
    queueCard.appendChild(el("div", { className: "card-header" },
      queueTitle,
      el("span", { className: "small muted", textContent: "点击卡片在海图定位" })
    ));
    const queueGrid = el("div", { className: "queue-grid" });
    queueCard.appendChild(queueGrid);
    rightCol.appendChild(queueCard);

    // Main Table
    const tableWrap = el("div", { tabindex: "0", role: "region", "aria-labelledby": "ore-table-caption", className: "table-wrapper" });
    const tableEl = el("table", null,
      el("caption", { id: "ore-table-caption", textContent: "矿脉官方阶段明细：可采、即将复原、新矿痕、裸岩" }),
      el("thead", null,
        el("tr", null,
          el("th", { textContent: "矿脉" }),
          el("th", { textContent: "位置 / 洞深" }),
          el("th", { textContent: "状态" }),
          el("th", { textContent: "阶段 / 复原" }),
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
        renderStructure();
      },
      onSelectTunnel(tunnelId: string) {
        const t = worldData.byTunnelId.get(tunnelId);
        if (t) chartSel.islandSlug = t.islandSlug;
        chartSel.tunnelId = tunnelId;
        chartSel.zoom = "tunnel";
        renderStructure();
      },
      onSelectVein(veinId: string) {
        const v = worldData.byVeinId.get(veinId);
        if (v && chartSel.zoom === "world") {
          chartSel.islandSlug = v.islandSlug;
          chartSel.tunnelId = v.tunnelId;
          chartSel.zoom = "tunnel";
        }
        chartSel.selectedVeinId = veinId;
        renderStructure();
      },
      onBackWorld() {
        chartSel.islandSlug = "all";
        chartSel.tunnelId = "all";
        chartSel.zoom = "world";
        renderStructure();
      },
      onBackIsland() {
        if (chartSel.islandSlug !== "all") {
          chartSel.tunnelId = "all";
          chartSel.zoom = "island";
        } else {
          chartSel.zoom = "world";
        }
        renderStructure();
      },
      async onCopyLandmark(lm: { name: string; x: number; z: number }) {
        const coordText = `${Math.round(lm.x)}, ${Math.round(lm.z)}`;
        const ok = await copyToClipboard(coordText);
        ctx.showToast(ok ? `已复制 ${lm.name} 坐标：${coordText}` : coordText, ok ? "ok" : "warn");
      }
    };

    function getScopedVeins() {
      let list = stateStore.getAllEffectiveVeins();
      if (chartSel.islandSlug !== "all") list = list.filter((v) => v.islandSlug === chartSel.islandSlug);
      if (chartSel.tunnelId !== "all") list = list.filter((v) => v.tunnelId === chartSel.tunnelId);
      return list;
    }

    function maybeFocusCoveredScope(): void {
      if (didAutoFocusCovered) return;
      if (stateStore.getMineMode() !== "dynamic-v0126") return;
      const dyn = stateStore.getDynamicVeins();
      const covered = Object.keys(dyn).filter((tid) => Array.isArray(dyn[tid]) && dyn[tid].length > 0);
      if (covered.length === 0) return;
      const scopedHasLive = getScopedVeins().some((v) => Boolean(stateStore.getDynamicVeinById(v.id)));
      if (scopedHasLive) {
        didAutoFocusCovered = true;
        return;
      }
      const first = covered[0];
      const tunnel = worldData.byTunnelId.get(first);
      if (tunnel) {
        chartSel.islandSlug = tunnel.islandSlug;
        chartSel.tunnelId = first;
        chartSel.zoom = "tunnel";
        chartSel.selectedVeinId = null;
      }
      didAutoFocusCovered = true;
    }

    function computeStatusSignature(now: number): string {
      return stateStore.getAllEffectiveVeins().map((v) => stateStore.computeStatus(v.id, now).status[0]).join("");
    }

    function renderFilterButtons(now: number): void {
      const allVeins = stateStore.getAllEffectiveVeins();
      islandBtnsRow.replaceChildren();
      islandBtnsRow.appendChild(
        el("button", {
          type: "button",
          className: `btn sm${chartSel.islandSlug === "all" ? " active" : ""}`,
          textContent: `全部四岛 (${allVeins.length})`,
          onclick: () => chartCallbacks.onBackWorld()
        })
      );
      for (const isl of worldData.miningIslands) {
        const cn = ISLAND_CN[isl.slug] ?? isl.name;
        const islCount = allVeins.filter((v) => v.islandSlug === isl.slug).length;
        islandBtnsRow.appendChild(
          el("button", {
            type: "button",
            className: `btn sm${chartSel.islandSlug === isl.slug ? " active" : ""}`,
            textContent: `${cn} (${islCount})`,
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
          if (t.kind === "catacomb") {
            tunnelBtnsRow.appendChild(
              el("button", {
                type: "button",
                className: "btn sm mono",
                textContent: `🔥 ${t.short} 墓窟`,
                onclick: () => ctx.onNavigateModule("catacomb-guide")
              })
            );
            continue;
          }
          const tVeins = stateStore.getEffectiveVeinsForTunnel(t.id);
          let ready = 0;
          let imm = 0;
          let dep = 0;
          for (const v of tVeins) {
            const st = stateStore.computeStatus(v.id, now).status;
            if (st === "ready") ready++;
            else if (st === "imminent") imm++;
            else if (st === "fresh" || st === "bare" || st === "depleted") dep++;
          }
          const suffix = ready > 0 ? ` · ${ready}采` : imm > 0 ? ` · ${imm}复` : dep > 0 ? ` · ${dep}岩` : ` · ${tVeins.length}脉`;
          tunnelBtnsRow.appendChild(
            el("button", {
              type: "button",
              className: `btn sm mono${chartSel.tunnelId === t.id ? " active" : ""}`,
              textContent: `${t.short}${suffix}`,
              onclick: () => chartCallbacks.onSelectTunnel(t.id)
            })
          );
        }
      } else {
        tunnelBtnsRow.appendChild(el("span", { className: "small muted", textContent: "点击岛屿按钮可按矿道细分查看" }));
      }
    }

    function updateTelemetryAndBanners(now: number) {
      const scoped = getScopedVeins();
      const scopeLabel =
        chartSel.tunnelId !== "all"
          ? `${ISLAND_CN[chartSel.islandSlug] ?? ""} · ${worldData.byTunnelId.get(chartSel.tunnelId)?.short ?? ""} (${scoped.length}脉)`
          : chartSel.islandSlug !== "all"
            ? `${ISLAND_CN[chartSel.islandSlug] ?? chartSel.islandSlug} (${scoped.length}脉)`
            : `全图四岛 (${scoped.length}脉)`;
      scopePill.textContent = `当前视角：${scopeLabel}`;

      let readyCount = 0;
      let imminentCount = 0;
      let coolingCount = 0;
      let staleCount = 0;
      let depletedCount = 0;
      let freshCount = 0;
      let bareCount = 0;
      let uncoveredCount = 0;
      const coolingList: Array<{ id: string; label: string; tunnelId: string; islandSlug: string; readyAt: number; remainingMs: number; status: VeinStatus }> = [];
      const soonStageList: Array<{ id: string; label: string; tunnelId: string; islandSlug: string; statusDetail: string }> = [];

      for (const v of scoped) {
        const st = stateStore.computeStatus(v.id, now);
        if (st.status === "ready") readyCount++;
        else if (st.status === "stale") staleCount++;
        else if (st.status === "fresh") freshCount++;
        else if (st.status === "bare") bareCount++;
        else if (st.status === "depleted") depletedCount++;
        else if (st.stageKind === "uncovered") uncoveredCount++;
        else if (st.status === "imminent") {
          imminentCount++;
          if (st.readyAt) {
            coolingCount++;
            coolingList.push({ id: v.id, label: v.label, tunnelId: v.tunnelId, islandSlug: v.islandSlug, readyAt: st.readyAt, remainingMs: st.remainingMs, status: st.status });
          } else {
            soonStageList.push({ id: v.id, label: v.label, tunnelId: v.tunnelId, islandSlug: v.islandSlug, statusDetail: st.officialLabel || "即将复原" });
          }
        } else if (st.status === "cooling") {
          coolingCount++;
          if (st.readyAt) coolingList.push({ id: v.id, label: v.label, tunnelId: v.tunnelId, islandSlug: v.islandSlug, readyAt: st.readyAt, remainingMs: st.remainingMs, status: st.status });
        }
      }
      coolingList.sort((a, b) => a.remainingMs - b.remainingMs);

      const isDynamicModeEarly = stateStore.getMineMode() === "dynamic-v0126";
      if (isDynamicModeEarly) {
        kpiReadyLabel.textContent = "可采";
        kpiImminentLabel.textContent = "即将复原";
        kpiCoolingLabel.textContent = "新矿痕";
        kpiNextLabel.textContent = "裸岩";
        kpiReady.className = "metric-val ready";
        kpiImminent.className = "metric-val imminent";
        kpiCooling.className = "metric-val fresh";
        kpiNext.className = "metric-val bare";
        kpiNext.style.fontSize = "";
        kpiNext.style.marginTop = "";
        kpiReady.textContent = String(readyCount);
        kpiReadySub.textContent = uncoveredCount > 0 ? `视角共 ${scoped.length} 脉 · 未同步 ${uncoveredCount}` : `视角共 ${scoped.length} 条矿脉`;
        kpiImminent.textContent = String(imminentCount);
        kpiImminentSub.textContent = "官方阶段 soon";
        kpiCooling.textContent = String(freshCount);
        kpiStaleSub.textContent = "官方阶段 fresh";
        kpiNext.textContent = String(bareCount);
        kpiNextSub.textContent = "官方阶段 bare";
        queueTitle.textContent = "当前视角即将复原";
      } else {
        kpiReadyLabel.textContent = "确认可挖";
        kpiImminentLabel.textContent = "即将刷新 (≤5m)";
        kpiCoolingLabel.textContent = "冷却中";
        kpiNextLabel.textContent = "下一块刷新";
        kpiReady.className = "metric-val ready";
        kpiImminent.className = "metric-val imminent";
        kpiCooling.className = "metric-val cooling";
        kpiNext.className = "metric-val";
        kpiNext.style.fontSize = "17px";
        kpiNext.style.marginTop = "3px";
        kpiReady.textContent = String(readyCount);
        kpiReadySub.textContent = depletedCount > 0 ? `视角共 ${scoped.length} 脉 · 已枯竭 ${depletedCount}` : `视角共 ${scoped.length} 条矿脉`;
        kpiImminent.textContent = String(imminentCount);
        kpiImminentSub.textContent = "-90s 出发 · -15s 预瞄";
        kpiCooling.textContent = String(coolingCount);
        kpiStaleSub.textContent = staleCount > 0 ? `待核实(偏旧) ${staleCount} 条` : depletedCount > 0 ? `枯竭空壳 ${depletedCount} 条` : "状态均在有效期内";
        queueTitle.textContent = "当前视角即将刷新";
      }

      const meta = stateStore.getMeta();
      const syncHealth = stateStore.getSyncHealth();
      const is409Elsewhere = syncHealth?.code === "409_elsewhere";
      syncHealthBanner.hidden = !is409Elsewhere;
      if (is409Elsewhere && syncHealth?.checkedAt) {
        syncHealthTitle.textContent = `云端矿脉抓取暂时跳过（HTTP 409 elsewhere · 检测于 ${fmtClock(syncHealth.checkedAt)}）`;
      }
      const isDynamicMode = stateStore.getMineMode() === "dynamic-v0126";
      dynamicBanner.hidden = !isDynamicMode || is409Elsewhere;
      if (isDynamicMode) {
        dynamicStatsRow.replaceChildren();
        const dvs = stateStore.getDynamicVeinStats();
        const ss = stateStore.getStructureSummary();
        if (dvs && dvs.total > 0) {
          const soon = dvs.soon ?? 0;
          dynamicBanner.className = "banner ok";
          const fresh = dvs.byStage?.fresh ?? 0;
          const bare = dvs.byStage?.bare ?? 0;
          dynamicBannerTitle.textContent = "已接入官方矿脉阶段：可采 / 即将复原 / 新矿痕 / 裸岩";
          dynamicBannerText.textContent = "WORLD 0.126.16 起不再公布精确复原时刻，页面按官方 veins 阶段显示。未覆盖矿道标为「未同步」，不再沿用旧倒计时。";
          dynamicStatsRow.appendChild(
            el("span", {
              className: "badge badge-ready mono",
              textContent: `全服 ${dvs.total} 脉 · 可采 ${dvs.active} · 即将复原 ${soon} · 新矿痕 ${fresh} · 裸岩 ${bare} · 覆盖 ${dvs.tunnelsCovered} 洞`
            })
          );
        } else {
          dynamicBanner.className = "banner warn";
          dynamicBannerTitle.textContent = "已适配 WORLD 0.126.15 动态矿脉机制";
          dynamicBannerText.textContent = "新版不再准点固定复原（部分旧矿脉枯竭但保留外观、并动态产生新矿脉）。当前快照尚未包含 veins 明细，等待下次云端同步。";
        }
        if (ss) {
          const islCount = chartSel.islandSlug !== "all" ? ss.byIsland[chartSel.islandSlug] : null;
          const hearthCount = islCount ? (islCount.hearths ?? 0) : (ss.hearths ?? 0);
          const hearthSuffix = hearthCount > 0 ? ` · 🔥火堆 ${hearthCount}` : "";
          const labelText = islCount
            ? `本岛 🪧${islCount.signs} · ⛺${islCount.tents} · 🖼️${islCount.billboards}${hearthSuffix}（全图 🪧${ss.signs} · ⛺${ss.tents} · 🖼️${ss.billboards}${ss.hearths ? ` · 🔥${ss.hearths}` : ""}）`
            : `全图 🪧路标 ${ss.signs} · ⛺帐篷 ${ss.tents} · 🖼️招牌 ${ss.billboards}${hearthSuffix}`;
          dynamicStatsRow.appendChild(
            el("span", { className: "badge badge-unknown mono", textContent: labelText })
          );
        }
      }
      const boats = stateStore.getBoatSummary();
      if (boats) {
        if (chartSel.islandSlug !== "all") {
          const islBoats = boats.byIsland[chartSel.islandSlug];
          if (islBoats && islBoats.total > 0) {
            boatPill.hidden = false;
            boatPill.className = `badge ${islBoats.anchored >= 4 ? "badge-danger" : islBoats.anchored >= 2 ? "badge-imminent" : "badge-unknown"} mono`;
            boatPill.textContent = `⛵ ${islBoats.total} 船在附近（停 ${islBoats.anchored}）`;
          } else {
            boatPill.hidden = false;
            boatPill.className = "badge badge-ready mono";
            boatPill.textContent = "⛵ 附近暂无船";
          }
        } else {
          boatPill.hidden = false;
          boatPill.className = "badge badge-unknown mono";
          boatPill.textContent = `⛵ 全图 ${boats.total} 船（停 ${boats.anchored}）`;
        }
      } else {
        boatPill.hidden = true;
      }

      const activeGold = stateStore.getGoldEntries();
      const goldHist = stateStore.getGoldHistory();
      goldBanner.replaceChildren();
      if (activeGold.length > 0) {
        goldBanner.hidden = false;
        goldBanner.className = "banner gold-alert";
        goldBanner.appendChild(el("div", { className: "banner-title", textContent: `✨ 发现 ${activeGold.length} 块野生金矿！` }));
        const row = el("div", { className: "btn-group" });
        for (const g of activeGold) {
          const coordText = typeof g.x === "number" && typeof g.z === "number" ? `${Math.round(g.x)}, ${Math.round(g.z)}` : "";
          const tid = typeof g.tunnelId === "string" ? g.tunnelId : "";
          row.appendChild(
            el("span", {
              className: "badge badge-imminent mono",
              textContent: `${tid || g.id}${coordText ? ` (${coordText})` : ""}`
            })
          );
          if (coordText) {
            row.appendChild(
              el("button", {
                type: "button",
                className: "btn sm",
                textContent: "复制坐标",
                onclick: async () => {
                  const ok = await copyToClipboard(coordText);
                  ctx.showToast(ok ? `已复制金矿坐标：${coordText}` : coordText, ok ? "ok" : "warn");
                }
              })
            );
          }
          if (tid && worldData.byTunnelId.has(tid)) {
            row.appendChild(
              el("button", {
                type: "button",
                className: "btn sm primary",
                textContent: `定位 ${tid}`,
                onclick: () => chartCallbacks.onSelectTunnel(tid)
              })
            );
          }
        }
        goldBanner.appendChild(row);
      } else if (goldHist.length > 0) {
        const last = goldHist[goldHist.length - 1];
        goldBanner.hidden = false;
        goldBanner.className = "banner";
        goldBanner.appendChild(
          el("div", {
            className: "small muted mono",
            textContent: `金矿雷达：当前无活跃金矿 · 最近一次目击：${last.tunnelId || last.id}（${fmtClock(last.seenAt)}）`
          })
        );
      } else {
        goldBanner.hidden = true;
      }

      const offsetSec = stateStore.getSettings().clockOffsetSec || 0;
      if (offsetSec !== 0) {
        offsetPill.hidden = false;
        offsetPill.textContent = `校准 ${offsetSec > 0 ? `+${offsetSec}` : offsetSec}s`;
      } else {
        offsetPill.hidden = true;
      }
      const ageMs = meta.lastSyncAt ? now - meta.lastSyncAt : Infinity;
      const ageMin = meta.lastSyncAt ? Math.floor(ageMs / 60000) : Infinity;

      if (!meta.lastSyncAt) {
        freshnessPill.className = "freshness-pill danger";
        freshnessPill.textContent = "尚未同步数据";
      } else if (ageMin <= 8) {
        freshnessPill.className = "freshness-pill ok mono";
        freshnessPill.textContent = `数据 ${fmtClock(meta.lastSyncAt)} · ${fmtRelativeAgo(meta.lastSyncAt, now)}`;
      } else if (ageMin <= 15) {
        freshnessPill.className = "freshness-pill warn mono";
        freshnessPill.textContent = `数据 ${fmtClock(meta.lastSyncAt)} · ${fmtRelativeAgo(meta.lastSyncAt, now)}`;
      } else {
        freshnessPill.className = "freshness-pill danger mono";
        freshnessPill.textContent = `数据偏旧 ${fmtClock(meta.lastSyncAt)} · ${fmtRelativeAgo(meta.lastSyncAt, now)}`;
      }

      if (isDynamicMode) {
        if (ageMs > 10 * 60 * 1000) {
          freshnessBanner.hidden = false;
          freshnessTitle.textContent = meta.lastSyncAt
            ? `快照停留在 ${fmtClock(meta.lastSyncAt)}（${fmtRelativeAgo(meta.lastSyncAt, now)}）`
            : "尚未同步官方阶段";
          freshnessText.textContent =
            "页面继续显示最近一次同步到的官方阶段（可采 / 即将复原 / 新矿痕 / 裸岩）。快照偏旧时，洞内实际状态可能已经变化。";
        } else {
          freshnessBanner.hidden = true;
        }
      } else if (staleCount > 0 || ageMs > 10 * 60 * 1000) {
        freshnessBanner.hidden = false;
        freshnessTitle.textContent = meta.lastSyncAt
          ? `快照停留在 ${fmtClock(meta.lastSyncAt)}（${fmtRelativeAgo(meta.lastSyncAt, now)}），当前视角有 ${staleCount} 条待核实`
          : `当前视角有 ${staleCount} 条矿脉待核实`;
        freshnessText.textContent =
          "已过预计刷新 >1 分钟或快照超 8 分钟的可挖矿脉已标为「待核实」，防止误显示为可挖。提示：在矿洞发现已被挖走时可直接点该行「挖走」，手动打卡不会被旧快照覆盖。";
      } else {
        freshnessBanner.hidden = true;
      }

      if (!isDynamicMode) {
        if (coolingList.length > 0) {
          const nxt = coolingList[0];
          const shortCn = ISLAND_SHORT_CN[nxt.islandSlug] ?? "";
          kpiNext.textContent = fmtRemaining(nxt.remainingMs);
          kpiNextSub.textContent = `${shortCn} · ${nxt.label} (${fmtClock(nxt.readyAt)})`;
        } else if (imminentCount > 0) {
          kpiNext.textContent = "快好";
          kpiNextSub.textContent = `有 ${imminentCount} 条即将复原`;
        } else {
          kpiNext.textContent = readyCount > 0 ? "就绪" : "--:--";
          kpiNextSub.textContent = readyCount > 0 ? `有 ${readyCount} 条确认可挖` : "暂无倒计时";
        }
      }

      // Phase-shift anti-stalker recommendation (scoped)
      adviceBanner.className = "banner";
      if (isDynamicMode) {
        adviceTitle.textContent = "官方阶段说明";
        adviceText.textContent = "当前版本只提供可采、即将复原、新矿痕、裸岩四种提示，不再给出精确倒计时。优先查看「即将复原」和「可采」矿脉。";
      } else if (coolingList.length >= 2) {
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
        adviceText.textContent = "当前视角至少有 2 条冷却矿脉时，会自动给出反抢矿错相建议。";
      }

      return { coolingList, soonStageList };
    }

    function updateTabTitle(now: number, scopedCooling: Array<{ id: string; label: string; islandSlug: string; remainingMs: number }>): void {
      const watchedIds = stateStore.getWatchedIds();
      let target: { label: string; islandSlug: string; remainingMs: number } | null = null;
      if (watchedIds.length > 0) {
        let best = Infinity;
        for (const vid of watchedIds) {
          const st = stateStore.computeStatus(vid, now);
          if ((st.status === "cooling" || st.status === "imminent") && st.readyAt && st.remainingMs < best) {
            const v = worldData.byVeinId.get(vid);
            if (v) {
              best = st.remainingMs;
              target = { label: v.label, islandSlug: v.islandSlug, remainingMs: st.remainingMs };
            }
          }
        }
      } else if (scopedCooling.length > 0) {
        target = scopedCooling[0];
      }

      if (target) {
        const prefix = watchedIds.length > 0 ? "★ " : "";
        document.title = `${prefix}${fmtRemaining(target.remainingMs)} · ${target.label} | V2EX WORLD`;
      } else {
        document.title = BASE_TITLE;
      }
    }

    function renderTunnelStrip(now: number): void {
      tunnelStrip.replaceChildren();
      if (chartSel.islandSlug === "all") {
        tunnelStrip.hidden = true;
        return;
      }
      const tunnels = worldData.tunnelsByIsland.get(chartSel.islandSlug) ?? [];
      if (tunnels.length === 0) {
        tunnelStrip.hidden = true;
        return;
      }
      tunnelStrip.hidden = false;
      for (const t of tunnels) {
        if (t.kind === "catacomb") {
          const coordText = `${Math.round(t.mouth.x)}, ${Math.round(t.mouth.z)}`;
          tunnelStrip.appendChild(
            el("div", {
              className: "tunnel-card catacomb-card",
              role: "button",
              tabindex: "0",
              onclick: () => ctx.onNavigateModule("catacomb-guide"),
              onkeydown: (e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  ctx.onNavigateModule("catacomb-guide");
                }
              }
            },
              el("div", { className: "tunnel-card-head" },
                el("strong", { className: "mono", textContent: `🔥 ${t.short} · 苍火墓窟` }),
                el("button", {
                  type: "button",
                  className: "btn sm",
                  textContent: "复制坐标",
                  onclick: async (e: Event) => {
                    e.stopPropagation();
                    const ok = await copyToClipboard(coordText);
                    ctx.showToast(ok ? `已复制苍火墓窟坐标：${coordText}` : coordText, ok ? "ok" : "warn");
                  }
                })
              ),
              el("div", { className: "small muted mono", textContent: `入口 (${coordText}) · 海拔 ${Math.round(t.mouth.y)}m` }),
              el("div", { className: "btn-group" },
                el("span", { className: "badge badge-catacomb", textContent: "Boss 战 / 地下石窟" })
              ),
              el("div", { className: "small", textContent: "下方有大工工作台 · 点击查看升级与 Boss 攻略 →" })
            )
          );
          continue;
        }

        const veins = stateStore.getEffectiveVeinsForTunnel(t.id);
        let ready = 0;
        let imminent = 0;
        let cooling = 0;
        let stale = 0;
        let depleted = 0;
        let fresh = 0;
        let bare = 0;
        let unknown = 0;
        let soonest: { label: string; remainingMs: number } | null = null;
        for (const v of veins) {
          const st = stateStore.computeStatus(v.id, now);
          if (st.status === "ready") ready++;
          else if (st.status === "imminent") {
            imminent++;
            if (st.readyAt && (!soonest || st.remainingMs < soonest.remainingMs)) soonest = { label: v.label, remainingMs: st.remainingMs };
          } else if (st.status === "cooling") {
            cooling++;
            if (st.readyAt && (!soonest || st.remainingMs < soonest.remainingMs)) soonest = { label: v.label, remainingMs: st.remainingMs };
          } else if (st.status === "stale") stale++;
          else if (st.status === "fresh") fresh++;
          else if (st.status === "bare") bare++;
          else if (st.status === "depleted") depleted++;
          else unknown++;
        }
        const total = Math.max(1, veins.length);
        const allWatched = veins.length > 0 && veins.every((v) => stateStore.isWatched(v.id));
        const coordText = `${Math.round(t.mouth.x)}, ${Math.round(t.mouth.z)}`;
        const isActive = chartSel.tunnelId === t.id;
        const isDynamicMode = stateStore.getMineMode() === "dynamic-v0126";

        const heatBar = el("div", { className: "heat-bar", "aria-label": `${t.short} 状态分布` },
          ready > 0 ? el("span", { className: "heat-seg ready", style: `width:${(ready / total) * 100}%`, title: `可采 ${ready}` }) : null,
          imminent > 0 ? el("span", { className: "heat-seg imminent", style: `width:${(imminent / total) * 100}%`, title: `即将复原 ${imminent}` }) : null,
          cooling > 0 ? el("span", { className: "heat-seg cooling", style: `width:${(cooling / total) * 100}%`, title: `冷却 ${cooling}` }) : null,
          stale > 0 ? el("span", { className: "heat-seg stale", style: `width:${(stale / total) * 100}%`, title: `待核实 ${stale}` }) : null,
          fresh > 0 ? el("span", { className: "heat-seg fresh", style: `width:${(fresh / total) * 100}%`, title: `新矿痕 ${fresh}` }) : null,
          bare > 0 ? el("span", { className: "heat-seg bare", style: `width:${(bare / total) * 100}%`, title: `裸岩 ${bare}` }) : null,
          depleted > 0 ? el("span", { className: "heat-seg depleted", style: `width:${(depleted / total) * 100}%`, title: `已枯竭 ${depleted}` }) : null,
          unknown > 0 ? el("span", { className: "heat-seg unknown", style: `width:${(unknown / total) * 100}%`, title: `${isDynamicMode ? "未同步" : "未记录"} ${unknown}` }) : null
        );

        const nextEl = el("div", {
          className: "small mono",
          dataset: { tunnelNext: t.id },
          textContent: soonest
            ? `最快 ${soonest.label}: ${fmtRemaining(soonest.remainingMs)}`
            : imminent > 0
              ? `当前 ${imminent} 脉即将复原`
              : ready > 0
                ? `当前 ${ready} 脉可采`
                : fresh > 0 || bare > 0
                  ? `新矿痕 ${fresh} · 裸岩 ${bare}`
                  : unknown > 0 && isDynamicMode
                    ? "本次快照未覆盖"
                    : "暂无冷却倒计时"
        });

        const heatStat = stateStore.getTunnelHeat(t.id);
        let heatBadge: HTMLElement | null = null;
        if (heatStat && "level" in heatStat) {
          const label =
            heatStat.level === "bot"
              ? `🔥 极卷 · 中位 ${heatStat.medianLagSec}s`
              : heatStat.level === "hot"
                ? `⚡ 较热 · 中位 ${heatStat.medianLagSec}s`
                : heatStat.level === "warm"
                  ? `🌊 适中 · 中位 ${heatStat.medianLagSec}s`
                  : `🌿 冷清 · 中位 ${heatStat.medianLagSec}s`;
          const cls =
            heatStat.level === "bot"
              ? "badge-danger"
              : heatStat.level === "hot"
                ? "badge-imminent"
                : heatStat.level === "warm"
                  ? "badge-accent"
                  : "badge-ready";
          heatBadge = el("span", {
            className: `badge ${cls} heat-inline mono`,
            title: `近 ${heatStat.samples} 次刷新被挖统计：最快 +${heatStat.minLagSec}s，≤5s 占比 ${Math.round(heatStat.fastRatio * 100)}%`,
            textContent: label
          });
        }

        const card = el("div", {
          className: `tunnel-card${isActive ? " active" : ""}`,
          role: "button",
          tabindex: "0",
          onclick: () => chartCallbacks.onSelectTunnel(t.id),
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              chartCallbacks.onSelectTunnel(t.id);
            }
          }
        },
          el("div", { className: "tunnel-card-head" },
            el("strong", { className: "mono", textContent: `${t.short} · ${veins.length}脉` }),
            el("div", { className: "btn-group" },
              el("button", {
                type: "button",
                className: `btn sm${allWatched ? " star-active" : ""}`,
                textContent: allWatched ? "★" : "☆",
                title: allWatched ? "取消盯防整洞" : "盯防整条矿道",
                "aria-label": `${allWatched ? "取消" : ""}盯防 ${t.short}`,
                onclick: (e: Event) => {
                  e.stopPropagation();
                  const added = stateStore.watchTunnel(t.id);
                  ctx.showToast(added ? `已盯防 ${t.short} 全部 ${veins.length} 脉` : `已取消盯防 ${t.short}`, "info");
                }
              }),
              el("button", {
                type: "button",
                className: "btn sm",
                textContent: "复制坐标",
                title: `复制洞口坐标 (${coordText})`,
                onclick: async (e: Event) => {
                  e.stopPropagation();
                  const ok = await copyToClipboard(coordText);
                  ctx.showToast(ok ? `已复制 ${t.short} 洞口坐标：${coordText}` : `复制失败：${coordText}`, ok ? "ok" : "warn");
                }
              })
            )
          ),
          el("div", { className: "small muted mono", textContent: `洞口 (${coordText}) · 长 ${t.length}m` }),
          heatBadge ? el("div", null, heatBadge) : null,
          heatBar,
          el("div", { className: "small muted mono", textContent: isDynamicMode ? `采${ready} 复${imminent} 痕${fresh} 岩${bare}${unknown > 0 ? ` 未${unknown}` : ""}` : `可${ready} 近${imminent} 冷${cooling}${depleted > 0 ? ` 枯${depleted}` : ""}${stale > 0 ? ` 旧${stale}` : ""}` }),
          nextEl
        );
        tunnelStrip.appendChild(card);
      }
    }

    function renderWatchBar(): void {
      watchBar.replaceChildren();
      const watchedIds = stateStore.getWatchedIds();
      if (watchedIds.length === 0) {
        watchBar.hidden = true;
        return;
      }
      watchBar.hidden = false;
      const notifySupported = typeof Notification !== "undefined";
      const notifyReady = notifySupported && Notification.permission === "granted" && stateStore.getSettings().desktopNotifyEnabled;

      watchBar.appendChild(
        el("div", { className: "btn-group" },
          el("strong", { className: "small", textContent: `★ 已盯防 ${watchedIds.length} 脉` }),
          el("span", { className: "small muted", textContent: "（提醒与浏览器标签倒计时优先追踪盯防矿脉）" })
        )
      );
      watchBar.appendChild(
        el("div", { className: "btn-group" },
          el("button", {
            type: "button",
            className: `btn sm${statusFilter === "watched" ? " active" : ""}`,
            textContent: statusFilter === "watched" ? "显示全部" : "只看盯防",
            onclick: () => {
              statusFilter = statusFilter === "watched" ? "all" : "watched";
              statusSelect.value = statusFilter;
              renderStructure();
            }
          }),
          notifySupported && !notifyReady
            ? el("button", {
                type: "button",
                className: "btn sm primary",
                textContent: "开启桌面通知",
                onclick: async () => {
                  try {
                    const perm = await Notification.requestPermission();
                    if (perm === "granted") {
                      stateStore.updateSettings({ desktopNotifyEnabled: true });
                      ctx.showToast("已开启桌面通知（-90s 与 -15s 自动弹窗）", "ok");
                    } else {
                      ctx.showToast("浏览器未授予桌面通知权限", "warn");
                    }
                  } catch {
                    ctx.showToast("无法请求桌面通知权限", "danger");
                  }
                }
              })
            : null,
          el("button", {
            type: "button",
            className: "btn sm",
            textContent: "清空关注",
            onclick: () => {
              stateStore.clearWatchlist();
              if (statusFilter === "watched") {
                statusFilter = "all";
                statusSelect.value = "all";
              }
              ctx.showToast("已清空盯防列表", "info");
            }
          })
        )
      );
    }

    function renderStructure(now = Date.now()): void {
      maybeFocusCoveredScope();
      lastStatusSignature = computeStatusSignature(now);
      renderFilterButtons(now);
      renderTunnelStrip(now);
      renderWatchBar();
      renderTunnelChart(mapCard, chartSel, chartCallbacks, now);
      const { coolingList, soonStageList } = updateTelemetryAndBanners(now);
      updateTabTitle(now, coolingList);

      // Upcoming queue (top 6 in current scope)
      queueGrid.replaceChildren();
      if (coolingList.length === 0 && soonStageList.length === 0) {
        queueGrid.appendChild(
          el("div", { className: "small muted", textContent: stateStore.getMineMode() === "dynamic-v0126" ? "当前视角暂无「即将复原」矿脉。" : "当前视角暂无冷却中的矿脉。点「手动粘贴最新」或在表格点「挖走」即可开始计时。" })
        );
      } else if (coolingList.length === 0 && soonStageList.length > 0) {
        for (const item of soonStageList.slice(0, 6)) {
          const shortCn = ISLAND_SHORT_CN[item.islandSlug] ?? "";
          queueGrid.appendChild(
            el("div", {
              className: "queue-card imminent",
              onclick: () => chartCallbacks.onSelectVein(item.id)
            },
              el("div", { className: "queue-top" },
                el("strong", { className: "mono", textContent: `${shortCn} · ${item.label}` }),
                el("span", { className: "badge badge-imminent", textContent: "即将复原" })
              ),
              el("div", { className: "mono", style: "font-size:17px;font-weight:700;", textContent: "即将复原" }),
              el("div", { className: "small muted mono", textContent: item.statusDetail || "官方阶段 soon" })
            )
          );
        }
      } else {
        for (const item of coolingList.slice(0, 6)) {
          const shortCn = ISLAND_SHORT_CN[item.islandSlug] ?? "";
          queueGrid.appendChild(
            el("div", {
              className: `queue-card ${item.status === "imminent" ? "imminent" : ""}`,
              onclick: () => chartCallbacks.onSelectVein(item.id)
            },
              el("div", { className: "queue-top" },
                el("strong", { className: "mono", textContent: `${shortCn} · ${item.label}` }),
                el("span", { className: `badge ${item.status === "imminent" ? "badge-imminent" : "badge-cooling"}`, textContent: item.status === "imminent" ? "即将" : "冷却" })
              ),
              el("div", { className: "mono", style: "font-size:17px;font-weight:700;", dataset: { queueTime: item.id }, textContent: fmtRemaining(item.remainingMs) }),
              el("div", { className: "small muted mono", textContent: `复原 ${fmtClock(item.readyAt)}` })
            )
          );
        }
      }

      // Filter table rows
      let rows = getScopedVeins().map((v) => ({ v, st: stateStore.computeStatus(v.id, now) }));
      if (statusFilter === "tracked") {
        rows = rows.filter((r) => r.st.status !== "unknown");
      } else if (statusFilter === "watched") {
        rows = rows.filter((r) => stateStore.isWatched(r.v.id));
      } else if (statusFilter === "soon10") {
        rows = rows.filter(
          (r) =>
            (r.st.status === "imminent" && !r.st.readyAt) ||
            ((r.st.status === "imminent" || r.st.status === "cooling") && r.st.remainingMs <= 10 * 60 * 1000)
        );
      } else if (statusFilter !== "all") {
        rows = rows.filter((r) => r.st.status === statusFilter);
      }
      if (searchQuery) {
        rows = rows.filter((r) => {
          const cn = ISLAND_CN[r.v.islandSlug] ?? "";
          return (
            r.v.id.toLowerCase().includes(searchQuery) ||
            r.v.label.toLowerCase().includes(searchQuery) ||
            r.v.islandSlug.toLowerCase().includes(searchQuery) ||
            cn.includes(searchQuery)
          );
        });
      }

      if (sortMode === "soonest") {
        const rank: Record<VeinStatus, number> = { imminent: 0, ready: 1, fresh: 2, cooling: 3, stale: 4, unknown: 5, bare: 6, depleted: 7 };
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
          const shortCn = ISLAND_SHORT_CN[v.islandSlug] ?? "";
          const rowCls = [
            st.status === "ready" ? "row-ready" : st.status === "imminent" ? "row-imminent" : st.status === "stale" ? "row-stale" : st.status === "fresh" ? "row-fresh" : st.status === "bare" || st.status === "depleted" ? "row-depleted" : "",
            chartSel.selectedVeinId === v.id ? "selected" : ""
          ].filter(Boolean).join(" ");

          const badge = el("span", {
            className: `badge badge-${st.status === "unknown" ? "unknown" : st.status}`,
            textContent: st.officialLabel || "未记录"
          });

          const timeText =
            st.stageKind
              ? (st.statusDetail || st.officialLabel)
              : st.status === "ready"
                ? (st.statusDetail || "可立即挖")
                : st.status === "depleted"
                  ? (st.statusDetail || "已枯竭（空壳）")
                  : st.status === "imminent" && !st.readyAt
                    ? (st.statusDetail || "即将复原")
                    : st.status === "stale"
                      ? (st.staleReason || "快照偏旧，待重新同步")
                      : st.status === "unknown" || !st.readyAt
                        ? "--:--"
                        : `${fmtRemaining(st.remainingMs)} (${fmtClock(st.readyAt)})`;

          const srcText = st.entry ? SOURCE_LABELS[st.entry.source] : (stateStore.getDynamicVeinById(v.id) ? "动态 veins" : "—");

          const watched = stateStore.isWatched(v.id);
          const actions = el("div", { className: "btn-group" },
            el("button", {
              type: "button",
              className: `btn sm${watched ? " star-active" : ""}`,
              textContent: watched ? "★" : "☆",
              title: watched ? "取消盯防" : "加入盯防",
              "aria-label": `${watched ? "取消" : "加入"}盯防 ${v.label}`,
              onclick: (e: Event) => {
                e.stopPropagation();
                stateStore.toggleWatch(v.id);
              }
            }),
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

          tbody.appendChild(
            el("tr", { className: rowCls, onclick: () => chartCallbacks.onSelectVein(v.id) },
              el("th", null,
                el("span", { textContent: `${shortCn} · ${v.label}` }),
                v.isNew ? el("span", { className: "badge badge-new-vein", style: "margin-left:6px;", textContent: "动态" }) : null
              ),
              el("td", { dataset: { label: "位置 / 洞深" }, className: "mono small", textContent: `(${Math.round(v.x)}, ${Math.round(v.z)}) · ${v.depth}m` }),
              el("td", { dataset: { label: "状态" } }, badge),
              el("td", { dataset: { label: "剩余 / 复原" }, className: "mono", style: "font-weight:600;" },
                el("span", { dataset: { veinTime: v.id }, textContent: timeText })
              ),
              el("td", { dataset: { label: "来源" }, className: "small muted", textContent: srcText }),
              el("td", { dataset: { label: "操作" } }, actions)
            )
          );
        }
      }
    }

    /**
     * Smooth 1-second patch: updates ONLY text countdowns & KPIs.
     * Rebuilds structure ONLY if a vein crossed a status bucket boundary (e.g. cooling -> imminent -> ready -> stale).
     */
    function patchTick(now = Date.now()): void {
      const nextSig = computeStatusSignature(now);
      if (nextSig !== lastStatusSignature) {
        renderStructure(now);
        return;
      }

      const { coolingList } = updateTelemetryAndBanners(now);
      updateTabTitle(now, coolingList);
      patchChartCountdown(mapCard, now);

      const tunnelNextNodes = tunnelStrip.querySelectorAll<HTMLElement>("[data-tunnel-next]");
      for (const n of tunnelNextNodes) {
        const tid = n.dataset.tunnelNext;
        if (!tid) continue;
        let ready = 0;
        let imminent = 0;
        let fresh = 0;
        let bare = 0;
        let unknown = 0;
        let soonest: { label: string; remainingMs: number } | null = null;
        for (const v of stateStore.getEffectiveVeinsForTunnel(tid)) {
          const st = stateStore.computeStatus(v.id, now);
          if (st.status === "ready") ready++;
          else if (st.status === "imminent") {
            imminent++;
            if (st.readyAt && (!soonest || st.remainingMs < soonest.remainingMs)) {
              soonest = { label: v.label, remainingMs: st.remainingMs };
            }
          } else if (st.status === "cooling" && st.readyAt && (!soonest || st.remainingMs < soonest.remainingMs)) {
            soonest = { label: v.label, remainingMs: st.remainingMs };
          } else if (st.status === "fresh") fresh++;
          else if (st.status === "bare") bare++;
          else if (st.status === "unknown") unknown++;
        }
        n.textContent = soonest
          ? `最快 ${soonest.label}: ${fmtRemaining(soonest.remainingMs)}`
          : imminent > 0
            ? `当前 ${imminent} 脉即将复原`
            : ready > 0
              ? `当前 ${ready} 脉可采`
              : fresh > 0 || bare > 0
                ? `新矿痕 ${fresh} · 裸岩 ${bare}`
                : unknown > 0 && stateStore.getMineMode() === "dynamic-v0126"
                  ? "本次快照未覆盖"
                  : "暂无冷却倒计时";
      }

      const qNodes = queueGrid.querySelectorAll<HTMLElement>("[data-queue-time]");
      for (const n of qNodes) {
        const vid = n.dataset.queueTime;
        if (!vid) continue;
        const st = stateStore.computeStatus(vid, now);
        n.textContent = fmtRemaining(st.remainingMs);
      }

      const tNodes = tbody.querySelectorAll<HTMLElement>("[data-vein-time]");
      for (const n of tNodes) {
        const vid = n.dataset.veinTime;
        if (!vid) continue;
        const st = stateStore.computeStatus(vid, now);
        if (st.stageKind) n.textContent = st.statusDetail || st.officialLabel;
        else if (st.status === "ready") n.textContent = st.statusDetail || "可立即挖";
        else if (st.status === "depleted") n.textContent = st.statusDetail || "已枯竭（空壳）";
        else if (st.status === "imminent" && !st.readyAt) n.textContent = st.statusDetail || "即将复原";
        else if (st.status === "stale") n.textContent = st.staleReason || "快照偏旧，待重新同步";
        else if (st.status === "unknown" || !st.readyAt) n.textContent = "--:--";
        else n.textContent = `${fmtRemaining(st.remainingMs)} (${fmtClock(st.readyAt)})`;
      }
    }

    // Keyboard shortcuts: "/" focuses search; "Esc" clears selection & hides tooltip
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (e.key === "/" && !isEditable && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === "Escape") {
        hideChartTooltip(mapCard);
        if (chartSel.selectedVeinId) {
          chartSel.selectedVeinId = null;
          renderStructure();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);

    renderStructure();
    return {
      updateTick: (now) => patchTick(now),
      onStateChange: () => renderStructure(),
      onShow: () => renderStructure(),
      destroy: () => window.removeEventListener("keydown", onKeyDown)
    };
  }
};
