import type { ParsedStateReport } from "../types/world";
import { parseWorldStateInput } from "../services/stateParser";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { el } from "../utils/dom";

export interface SyncDialogOptions {
  dialog: HTMLDialogElement;
  bodyHost: HTMLElement;
  prefill?: string;
  showToast: (msg: string, tone?: "info" | "ok" | "warn" | "danger") => void;
}

export function renderSyncDialogContent(opts: SyncDialogOptions): void {
  const { dialog, bodyHost, prefill = "", showToast } = opts;
  bodyHost.replaceChildren();

  const selectedTunnels = new Set<string>(worldData.allTunnelIds);
  let lastReport: ParsedStateReport | null = null;
  let applyMode: "merge" | "replace" = "merge";
  let inferMissingReady = true;

  const head = el("div", { className: "modal-head" },
    el("h2", { id: "sync-dialog-title", textContent: "同步实时矿脉状态（/world/state）" }),
    el("button", { type: "button", className: "btn sm", textContent: "关闭", onclick: () => dialog.close() })
  );
  bodyHost.appendChild(head);

  const hint = el("div", { className: "banner" },
    el("div", { className: "banner-title", textContent: "为什么需要“一键打开 + 粘贴”？" }),
    el("div", { className: "small muted" },
      "官方接口 edge.v2ex.com/world/state 需要你本人的 V2EX 登录 Cookie 且未开放跨域 CORS。打开下面链接 → 全选复制（Cmd+A / Cmd+C）→ 回到本页直接 Cmd+V 即可秒速解析并同步 120 条矿脉！"
    )
  );
  bodyHost.appendChild(hint);

  // Tunnel scope picker
  const scopeBox = el("div", { className: "field" });
  const scopeLabel = el("label", { textContent: "Step 1：选择要查询的矿道（默认全部 14 条）" });
  const presetRow = el("div", { className: "btn-group" });
  const checkGrid = el("div", { className: "checkbox-grid", style: "margin-top:6px;" });
  const checkMap = new Map<string, HTMLInputElement>();

  const stateLink = el("a", {
    className: "btn primary",
    target: "_blank",
    rel: "noopener noreferrer",
    textContent: "在新标签页打开官方 /world/state"
  });

  function updateLink(): void {
    const list = Array.from(selectedTunnels);
    stateLink.setAttribute("href", worldData.buildOfficialStateUrl(list.length ? list : undefined));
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

  presetRow.appendChild(el("button", { type: "button", className: "btn sm", textContent: "全图 14 洞", onclick: () => applyPreset(worldData.allTunnelIds) }));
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
    const cb = el("input", { type: "checkbox", checked: true });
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
  scopeBox.appendChild(el("div", { className: "btn-group", style: "margin-top:8px;" }, stateLink));
  bodyHost.appendChild(scopeBox);

  // Paste & Drop zone
  const dropzone = el("div", { className: "dropzone" });
  const textarea = el("textarea", {
    className: "input",
    rows: 7,
    placeholder: "Step 2：在这里粘贴 /world/state 返回的 JSON，或拖入 .json 文件（支持任意时间字段：Unix秒/毫秒、剩余秒、ISO时间、mined_at）"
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
    el("option", { value: "merge", textContent: "合并更新（保留其他矿脉）" }),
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
    const raw = textarea.value.trim();
    if (!raw) {
      lastReport = null;
      applyBtn.disabled = true;
      previewBox.appendChild(el("div", { className: "small muted", textContent: "等待粘贴 JSON… 解析预览会自动显示在这里。" }));
      return;
    }

    const report = parseWorldStateInput(raw, {
      knownVeinIds: worldData.allVeinIds,
      veinToTunnel: worldData.veinToTunnel,
      coveredTunnels: inferMissingReady ? Array.from(selectedTunnels) : [],
      respawnMinutes: stateStore.getSettings().defaultRespawnMin,
      source: "state-json"
    });
    lastReport = report;

    if (report.error && report.entries.length === 0) {
      applyBtn.disabled = true;
      previewBox.appendChild(el("div", { className: "badge badge-danger", textContent: "解析提示" }));
      previewBox.appendChild(el("p", { className: "small", style: "margin:6px 0 0;", textContent: report.error }));
      return;
    }

    applyBtn.disabled = report.entries.length === 0;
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

  textarea.addEventListener("input", runPreview);
  bodyHost.appendChild(previewBox);

  applyBtn.addEventListener("click", () => {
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
