import type { AtlasModule } from "../types/world";
import { worldData } from "../services/worldData";
import { el } from "../utils/dom";

const BIOME_LABELS: Record<string, string> = {
  temperate: "温带森林",
  desert: "沙漠绿洲",
  volcanic: "火山 / 冰岩"
};

export const archipelagoModule: AtlasModule = {
  id: "archipelago",
  title: "七岛百科",
  description: "全图 7 座岛屿地理数据、港口坐标与洞口间距矩阵",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    root.appendChild(
      el("div", { className: "banner" },
        el("div", { className: "banner-title", textContent: `世界静态快照（版本 v${worldData.snapshot.version}）` }),
        el("div", {
          className: "small muted",
          textContent: `同步时间：${new Date(worldData.snapshot.syncedAt).toLocaleString()} · 总地块 ${worldData.snapshot.counts.lots} · 总树木 ${worldData.snapshot.counts.trees.toLocaleString()} · 总岩石 ${worldData.snapshot.counts.rocks.toLocaleString()} · 矿道 ${worldData.snapshot.counts.tunnels} · 铁矿脉 ${worldData.snapshot.counts.veins}`
        })
      )
    );

    const grid = el("div", { className: "cards-grid" });

    for (const isl of worldData.islands) {
      const hasMines = isl.tunnels.length > 0;
      const distPairs = worldData.snapshot.tunnelDistances[isl.slug] ?? [];

      const card = el("div", { className: "card", style: "display:grid;gap:6px;" },
        el("div", { className: "card-header", style: "margin-bottom:0;" },
          el("div", null,
            el("h2", { className: "card-title", textContent: isl.name }),
            el("div", { className: "small muted", textContent: `${isl.meaning} · ${BIOME_LABELS[isl.biome] ?? isl.biome}` })
          ),
          el("span", {
            className: `badge ${hasMines ? "badge-ready" : "badge-unknown"}`,
            textContent: hasMines ? `${isl.counts.tunnels} 洞 / ${isl.counts.veins} 脉` : "无矿道"
          })
        ),
        el("div", { className: "stat-row mono" },
          el("span", { textContent: `中心 (${isl.center[0]}, ${isl.center[1]})` }),
          el("span", { textContent: `最高峰 ${Math.round(isl.top)}m` }),
          el("span", { textContent: `港口 (${Math.round(isl.harbour.x)}, ${Math.round(isl.harbour.z)})` })
        ),
        el("div", { className: "stat-row" },
          el("span", { textContent: `地块 ${isl.counts.lots}` }),
          el("span", { textContent: `树木 ${isl.counts.trees.toLocaleString()}` }),
          el("span", { textContent: `岩石 ${isl.counts.rocks.toLocaleString()}` })
        )
      );

      if (distPairs.length > 0) {
        const pills = el("div", { className: "dist-pills" });
        for (const p of distPairs) {
          pills.appendChild(
            el("span", {
              className: "badge badge-unknown mono",
              textContent: `${p.fromShort}↔${p.toShort} ${Math.round(p.distance)}m`
            })
          );
        }
        card.appendChild(el("div", { className: "small muted", style: "margin-top:4px;", textContent: "洞口直线间距：" }));
        card.appendChild(pills);
      }

      if (hasMines) {
        card.appendChild(
          el("div", { style: "margin-top:6px;" },
            el("button", {
              type: "button",
              className: "btn sm",
              textContent: "前往矿脉监测查看",
              onclick: () => ctx.onNavigateModule("ore-tracker")
            })
          )
        );
      }

      grid.appendChild(card);
    }

    root.appendChild(grid);
  }
};
