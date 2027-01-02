import type { ParsedStateReport } from "../types/world";
import { parseWorldStateInput } from "../services/stateParser";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { el } from "../utils/dom";

const MAX_TUNNELS_PER_REQ = 8;

export interface SyncDialogOptions {
  dialog: HTMLDialogElement;
  bodyHost: HTMLElement;
  prefill?: string;
  showToast: (msg: string, tone?: "info" | "ok" | "warn" | "danger") => void;
}

export function renderSyncDialogContent(opts: SyncDialogOptions): void {
  const { dialog, bodyHost, prefill = "", showToast } = opts;
  bodyHost.replaceChildren();

  const batch1 = [
    ...(worldData.byIslandSlug.get("aldanore")?.tunnels ?? []),
    ...(worldData.byIslandSlug.get("anarnore")?.tunnels ?? [])
  ];
  const batch2 = [
    ...(worldData.byIslandSlug.get("narondo")?.tunnels ?? []),
    ...(worldData.byIslandSlug.get("helkanore")?.tunnels ?? [])
  ];

  // Default to Batch 1 (6 tunnels <= 8 limit) so clicking immediately returns HTTP 200
  const selectedTunnels = new Set<string>(batch1);
  let lastReport: ParsedStateReport | null = null;
  let lastDynamicPayload: Record<string, unknown> | null = null;
  let applyMode: "merge" | "replace" = "merge";
  let inferMissingReady = true;
  let allowEmptyInference = false;

  const head = el("div", { className: "modal-head" },
    el("h2", { id: "sync-dialog-title", textContent: "同步实时矿脉状态（/world/state）" }),
    el("button", { type: "button", className: "btn sm", textContent: "关闭", onclick: () => dialog.close() })
  );
  bodyHost.appendChild(head);

  const hint = el("div", { className: "banner" },
    el("div", { className: "banner-title", textContent: "官方单次最多查 8 条矿道（分 2 批粘贴即可全图更新）" }),
    el("div", { className: "small muted" },
      "edge.v2ex.com/world/state 一次传超过 8 条矿道会返回 400 bad-request。点「第 1 批（主岛+太阳岛 6 洞）」复制粘贴合并，再点「第 2 批（火岛+冰岛 8 洞）」粘贴合并，10 秒即可同步全图 120 脉！"
    )
  );
  bodyHost.appendChild(hint);

  // Tunnel scope picker
  const scopeBox = el("div", { className: "field" });
  const scopeLabel = el("label", { textContent: "Step 1：选择要查询的矿道（建议分 2 批，每批 ≤ 8 条）" });
  const presetRow = el("div", { className: "btn-group" });
  const checkGrid = el("div", { className: "checkbox-grid", style: "margin-top:6px;" });
  const linkRow = el("div", { className: "btn-group", style: "margin-top:8px;" });
  const limitWarn = el("div", { className: "small", style: "margin-top:4px;" });
  const checkMap = new Map<string, HTMLInputElement>();

  function updateLink(): void {
    const list = Array.from(selectedTunnels);
    linkRow.replaceChildren();
    limitWarn.replaceChildren();

    if (list.length === 0) {
      linkRow.appendChild(el("span", { className: "small muted", textContent: "请至少选择 1 条矿道" }));
      return;
    }

    if (list.length <= MAX_TUNNELS_PER_REQ) {
      linkRow.appendChild(
        el("a", {
          className: "btn primary",
          target: "_blank",
          rel: "noopener noreferrer",
          href: worldData.buildOfficialStateUrl(list),
          textContent: `打开官方 /world/state（已选 ${list.length} 洞）`
        })
      );
    } else {
      const part1 = list.slice(0, MAX_TUNNELS_PER_REQ);
      const part2 = list.slice(MAX_TUNNELS_PER_REQ);
      limitWarn.appendChild(
        el("span", {
          className: "badge badge-imminent",
          textContent: `官方单次上限 ${MAX_TUNNELS_PER_REQ} 条矿道，当前选了 ${list.length} 条（直接请求会 400），请分两次点开：`
        })
      );
      linkRow.appendChild(
        el("a", {
          className: "btn primary",
          target: "_blank",
          rel: "noopener noreferrer",
          href: worldData.buildOfficialStateUrl(part1),
          textContent: `打开前 ${part1.length} 条`
        })
      );
      linkRow.appendChild(
        el("a", {
          className: "btn warn-btn",
          target: "_blank",
          rel: "noopener noreferrer",
          href: worldData.buildOfficialStateUrl(part2),
          textContent: `打开剩余 ${part2.length} 条`
        })
      );
    }
  }

  function applyPreset(tunnelIds: string[]): void {
    selectedTunnels.clear();
    for (const id of tunnelIds) selectedTunnels.add(id);
    for (const [tid, cb] of checkMap.entries()) {
      cb.checked = selectedTunnels.has(tid);
    }
    updateLink();
    runPreview();
  }

  presetRow.appendChild(el("button", { type: "button", className: "btn sm primary", textContent: "第 1 批：主岛+太阳岛 (6洞)", onclick: () => applyPreset(batch1) }));
  presetRow.appendChild(el("button", { type: "button", className: "btn sm", textContent: "第 2 批：火岛+冰岛 (8洞)", onclick: () => applyPreset(batch2) }));
  for (const isl of worldData.miningIslands) {
    presetRow.appendChild(
      el("button", {
        type: "button",
        className: "btn sm",
        textContent: isl.name,
        onclick: () => applyPreset(isl.tunnels)
      })
    );
  }

  for (const t of worldData.tunnels) {
    const cb = el("input", { type: "checkbox", checked: selectedTunnels.has(t.id) });
    cb.addEventListener("change", () => {
      if (cb.checked) selectedTunnels.add(t.id);
      else selectedTunnels.delete(t.id);
      updateLink();
      runPreview();
    });
    checkMap.set(t.id, cb);
    const isl = worldData.byIslandSlug.get(t.islandSlug);
    checkGrid.appendChild(
      el("label", { className: "check-pill" }, cb, `${isl?.name.slice(0, 4) ?? t.islandSlug}-${t.short}`)
    );
  }

  updateLink();
  scopeBox.appendChild(scopeLabel);
  scopeBox.appendChild(presetRow);
  scopeBox.appendChild(checkGrid);
  scopeBox.appendChild(limitWarn);
  scopeBox.appendChild(linkRow);
  bodyHost.appendChild(scopeBox);

  // Paste & Drop zone
  const dropzone = el("div", { className: "dropzone" });
  const textarea = el("textarea", {
    className: "input",
    rows: 7,
    placeholder: "Step 2：在这里粘贴 /world/state 返回的 JSON，或拖入 .json 文件（已精确适配 depletedAt / respawnAt / now）"
  });
  textarea.value = prefill;

  dropzone.appendChild(el("label", { className: "small muted", style: "display:block;margin-bottom:4px;", textContent: "Step 2：粘贴 JSON 或拖拽 .json 文件到此处" }));
  dropzone.appendChild(textarea);

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      textarea.value = String(reader.result ?? "");
      allowEmptyInference = false;
      runPreview();
    };
    reader.readAsText(file);
  });

  bodyHost.appendChild(dropzone);

  // Options row
  const optRow = el("div", { className: "toolbar" });
  const inferCb = el("input", { type: "checkbox", checked: inferMissingReady });
  inferCb.addEventListener("change", () => {
    inferMissingReady = inferCb.checked;
    runPreview();
  });
  const modeSelect = el("select", { className: "input", "aria-label": "应用方式" },
    el("option", { value: "merge", textContent: "合并更新（推荐：分批粘贴不覆盖）" }),
    el("option", { value: "replace", textContent: "全量覆盖" })
  );
  modeSelect.addEventListener("change", () => {
    applyMode = modeSelect.value === "replace" ? "replace" : "merge";
  });

  optRow.appendChild(
    el("label", { className: "check-pill" }, inferCb, "所选矿道未在冷却表中的矿脉推断为可开采")
  );
  optRow.appendChild(modeSelect);
  bodyHost.appendChild(optRow);

  // Preview diagnostics
  const previewBox = el("div", { className: "card", style: "padding:10px 12px;" });
  const applyBtn = el("button", { type: "button", className: "btn primary", disabled: true, textContent: "确认同步到面板" });

  function runPreview(): void {
    previewBox.replaceChildren();
    lastDynamicPayload = null;
    const raw = textarea.value.trim();
    if (!raw) {
      lastReport = null;
      applyBtn.disabled = true;
      previewBox.appendChild(el("div", { className: "small muted", textContent: "等待粘贴 JSON… 解析预览会自动显示在这里。" }));
      return;
    }

    // Native 0.126+ / 0.134 dynamic `veins` JSON detection before legacy emptyOreWarning
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        const rawVeins = rec.veins;
        if (rawVeins && typeof rawVeins === "object" && !Array.isArray(rawVeins)) {
          const entries = Object.entries(rawVeins as Record<string, unknown>);
          let tunnelsCovered = 0;
          let total = 0;
          let active = 0;
          let soon = 0;
          let depleted = 0;
          for (const [, list] of entries) {
            if (!Array.isArray(list) || list.length === 0) continue;
            let tunnelValid = 0;
            for (const item of list) {
              if (!item || typeof item !== "object") continue;
              const v = item as Record<string, unknown>;
              if (typeof v.id !== "string" || !v.id.trim()) continue;
              tunnelValid++;
              total++;
              if (v.depleted) {
                depleted++;
                if (String(v.stage ?? "").toLowerCase() === "soon") soon++;
              } else {
                active++;
              }
            }
            if (tunnelValid > 0) tunnelsCovered++;
          }
          if (entries.length > 0 && total > 0) {
            lastDynamicPayload = rec;
            lastReport = null;
            applyBtn.disabled = false;
            previewBox.appendChild(
              el("div", { className: "btn-group" },
                el("span", {
                  className: "badge badge-ready",
                  textContent: `已识别 0.126+ 动态 veins 数据：覆盖 ${tunnelsCovered} 洞 · 共 ${total} 脉（可采 ${active} · 即将复原 ${soon} · 枯竭 ${depleted}）`
                })
              )
            );
            previewBox.appendChild(
              el("div", {
                className: "small muted",
                style: "margin-top:6px;",
                textContent: "点击下方「确认同步到面板」即可立即更新动态矿脉阶段、金矿雷达与提醒状态（支持分批粘贴合并）。"
              })
            );
            return;
          }
        }
      }
    } catch {
      // Fall through to legacy parser error diagnostics
    }

    const report = parseWorldStateInput(raw, {
      knownVeinIds: worldData.allVeinIds,
      veinToTunnel: worldData.veinToTunnel,
      coveredTunnels: inferMissingReady ? Array.from(selectedTunnels) : [],
      allowEmptyInference,
      respawnMinutes: stateStore.getSettings().defaultRespawnMin,
      source: "state-json"
    });
    lastReport = report;

    if (report.emptyOreWarning) {
      applyBtn.disabled = true;
      const warnBox = el("div", { className: "banner danger", style: "margin-top:4px;" },
        el("div", { className: "banner-title", textContent: "已拦截：矿脉数据为空（缺少 ?tunnels=... 参数）" }),
        el("p", { className: "small", style: "margin:4px 0 6px;", textContent: report.error ?? "" })
      );
      const overrideCb = el("input", { type: "checkbox", checked: allowEmptyInference });
      overrideCb.addEventListener("change", () => {
        allowEmptyInference = overrideCb.checked;
        runPreview();
      });
      warnBox.appendChild(
        el("label", { className: "check-pill", style: "align-self:flex-start;" }, overrideCb, "我已核实所选矿道确实全部无冷却，强制标为可挖")
      );
      previewBox.appendChild(warnBox);
      if (report.extraSections.length > 0) {
        previewBox.appendChild(
          el("div", {
            className: "small muted",
            style: "margin-top:6px;",
            textContent: `检测到其它字段：${report.extraSections.map((s) => `${s.key}(${s.count})`).join("、")}（说明此 JSON 可能是未带 ?tunnels= 的通用 /world/state 返回）`
          })
        );
      }
      return;
    }

    if (report.error && report.entries.length === 0) {
      applyBtn.disabled = true;
      previewBox.appendChild(el("div", { className: "badge badge-danger", textContent: "解析提示" }));
      previewBox.appendChild(el("p", { className: "small", style: "margin:6px 0 0;", textContent: report.error }));
      return;
    }

    applyBtn.disabled = report.entries.length === 0;
    if (allowEmptyInference && report.recognizedCount === 0 && report.readyInferredCount > 0) {
      const overrideCb = el("input", { type: "checkbox", checked: true });
      overrideCb.addEventListener("change", () => {
        allowEmptyInference = overrideCb.checked;
        runPreview();
      });
      previewBox.appendChild(
        el("div", { className: "banner warn", style: "margin-bottom:8px;" },
          el("label", { className: "check-pill", style: "align-self:flex-start;" }, overrideCb, "已强制启用空矿表推断（请确认所选矿道确实全部可挖）")
        )
      );
    }
    const summaryRow = el("div", { className: "btn-group" },
      el("span", { className: "badge badge-ready", textContent: `显式可挖 ${report.readyExplicitCount}` }),
      el("span", { className: "badge badge-accent", textContent: `推断可挖 ${report.readyInferredCount}` }),
      el("span", { className: "badge badge-imminent", textContent: `冷却中 ${report.coolingCount}` }),
      report.detectedContainer ? el("span", { className: "badge badge-unknown mono", textContent: `容器: ${report.detectedContainer}` }) : null
    );
    previewBox.appendChild(summaryRow);

    if (report.extraSections.length > 0) {
      previewBox.appendChild(
        el("div", {
          className: "small muted",
          style: "margin-top:6px;",
          textContent: `顺便检测到扩展字段：${report.extraSections.map((s) => `${s.key}(${s.count})`).join("、")}（已记录在「扩展中心」）`
        })
      );
    }

    if (report.unknownKeys.length > 0) {
      const details = el("details", { style: "margin-top:6px;" },
        el("summary", { className: "small muted", style: "cursor:pointer;", textContent: `原始结构诊断：${report.unknownKeys.length} 个未匹配字段` }),
        el("pre", { className: "code-block", textContent: report.unknownKeys.join("\n") })
      );
      previewBox.appendChild(details);
    }

    if (report.sampleRecognized.length > 0) {
      const sampleText = report.sampleRecognized
        .map((s) => `${s.veinId}: ${s.status}${s.readyAt ? ` (${new Date(s.readyAt).toLocaleTimeString()})` : ""}`)
        .join("\n");
      previewBox.appendChild(el("pre", { className: "code-block", textContent: `示例预览：\n${sampleText}` }));
    }
  }

  textarea.addEventListener("input", () => {
    allowEmptyInference = false;
    runPreview();
  });
  bodyHost.appendChild(previewBox);

  applyBtn.addEventListener("click", () => {
    if (lastDynamicPayload) {
      const stats = stateStore.applyDynamicStatePayload(lastDynamicPayload, Array.from(selectedTunnels), applyMode);
      showToast(
        `已同步动态矿脉：覆盖 ${stats.tunnelsCovered} 洞 · 共 ${stats.total} 脉（可采 ${stats.active} · 即将复原 ${stats.soon} · 枯竭 ${stats.depleted}）`,
        "ok"
      );
      dialog.close();
      return;
    }
    if (!lastReport || lastReport.entries.length === 0) return;
    stateStore.applyParsedReport(lastReport, applyMode, "state-json");
    showToast(
      `已同步 ${lastReport.entries.length} 条矿脉（冷却 ${lastReport.coolingCount}，可挖 ${lastReport.readyExplicitCount + lastReport.readyInferredCount}）`,
      "ok"
    );
    dialog.close();
  });

  const footer = el("div", { className: "toolbar", style: "justify-content:flex-end;" },
    el("button", { type: "button", className: "btn", textContent: "取消", onclick: () => dialog.close() }),
    applyBtn
  );
  bodyHost.appendChild(footer);

  runPreview();
}
