import type { AtlasModule } from "../types/world";
import { stateStore } from "../services/stateStore";
import { el } from "../utils/dom";

const PLANNED_MODULES = [
  {
    id: "ferry",
    title: "渡船航线时刻表",
    endpoint: "/world/ferry.json & /world/ferry",
    desc: "展示各岛港口靠港渡船、出发倒计时、目的港票价与跨岛搬矿路线建议。"
  },
  {
    id: "airship",
    title: "飞艇航班与天气停飞",
    endpoint: "/world/airship.json & /world/airship",
    desc: "监控 Aldanórë ↔ Anarnórë 飞艇班次、登艇窗口和天气停飞状态。"
  },
  {
    id: "shop",
    title: "海滨商行库存与补货",
    endpoint: "/world/shop",
    desc: "追踪种子/物资库存与补货倒计时，结合咖啡产区规划跨岛跑商。"
  },
  {
    id: "profit",
    title: "熔炉 / 烧炭 / 咖啡收益账本",
    endpoint: "/world/furnace · /world/roaster",
    desc: "对比铁锭、金锭、木炭与烘焙咖啡的单位时间铜币收益与燃料成本。"
  }
];

export const extensionsModule: AtlasModule = {
  id: "extensions",
  title: "扩展中心",
  description: "预留模块插槽、已检测状态字段与二次开发接入指南",
  mount(ctx) {
    const root = el("div", { className: "module-stack" });
    ctx.container.replaceChildren(root);

    const detectedCard = el("div", { className: "card" });
    const detectedBody = el("div", { className: "small muted" });
    detectedCard.appendChild(
      el("div", { className: "card-header" },
        el("h2", { className: "card-title", textContent: "最近一次 /world/state 检测到的扩展字段" }),
        el("button", { type: "button", className: "btn sm", textContent: "导入状态检测", onclick: () => ctx.onOpenSyncDialog() })
      )
    );
    detectedCard.appendChild(detectedBody);
    root.appendChild(detectedCard);

    const grid = el("div", { className: "cards-grid" });
    for (const m of PLANNED_MODULES) {
      grid.appendChild(
        el("div", { className: "card", style: "display:grid;gap:6px;" },
          el("div", { className: "card-header", style: "margin-bottom:0;" },
            el("h2", { className: "card-title", textContent: m.title }),
            el("span", { className: "badge badge-accent", textContent: "预留插槽" })
          ),
          el("div", { className: "small muted mono", textContent: m.endpoint }),
          el("p", { className: "small", style: "margin:0;", textContent: m.desc })
        )
      );
    }
    root.appendChild(grid);

    root.appendChild(
      el("div", { className: "card" },
        el("h2", { className: "card-title", textContent: "如何新增一个功能模块？" }),
        el("p", { className: "small muted", style: "margin:6px 0;" },
          "本项目采用模块注册表架构，新增功能（例如渡船时刻表、收益计算器）只需 2 步，不会改动已有矿脉监测代码："
        ),
        el("pre", {
          className: "code-block",
          textContent: `// 1. 新建 src/modules/ferry.ts 并导出 AtlasModule\nexport const ferryModule: AtlasModule = {\n  id: "ferry",\n  title: "渡船时刻",\n  description: "靠港与票价监控",\n  mount(ctx) { /* 渲染 DOM，可返回 updateTick/onStateChange/destroy */ }\n};\n\n// 2. 在 src/modules/registry.ts 的 modules 数组加入 ferryModule 即可自动生成分页！`
        })
      )
    );

    function renderDetected(): void {
      detectedBody.replaceChildren();
      const extras = stateStore.getMeta().extraSections;
      if (!extras || extras.length === 0) {
        detectedBody.textContent = "尚未检测到除矿脉外的其他字段。同步一次官方 /world/state JSON 后，这里会自动列出 trees / drops / fires / boats 等可拓展数据源。";
        return;
      }
      const row = el("div", { className: "btn-group" });
      for (const s of extras) {
        row.appendChild(
          el("span", {
            className: "badge badge-ready mono",
            textContent: `${s.key} (${s.type}: ${s.count})`
          })
        );
      }
      detectedBody.appendChild(row);
    }

    renderDetected();
    return {
      onStateChange: renderDetected,
      onShow: renderDetected
    };
  }
};
