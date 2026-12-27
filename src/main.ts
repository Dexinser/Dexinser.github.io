import type { AtlasModuleHandle, ThemePreference } from "./types/world";
import { wireLightDismissFallback } from "./components/dialog";
import { renderSettingsDialogContent } from "./components/settingsDialog";
import { renderSyncDialogContent } from "./components/syncDialog";
import { modules } from "./modules/registry";
import { remotePoller } from "./services/remotePoller";
import { decodeShareHash, encodeShareHash } from "./services/shareLink";
import { parseWorldStateInput } from "./services/stateParser";
import { stateStore } from "./services/stateStore";
import { startLiveTicker } from "./services/ticker";
import { worldData } from "./services/worldData";
import { copyToClipboard, el, fmtClock } from "./utils/dom";

const tablist = document.getElementById("module-tablist") as HTMLElement;
const panelsHost = document.getElementById("module-panels") as HTMLElement;
const syncDialog = document.getElementById("sync-dialog") as HTMLDialogElement;
const syncDialogBody = document.getElementById("sync-dialog-body") as HTMLElement;
const settingsDialog = document.getElementById("settings-dialog") as HTMLDialogElement;
const settingsDialogBody = document.getElementById("settings-dialog-body") as HTMLElement;
const toastRegion = document.getElementById("toast-region") as HTMLElement;
const liveClock = document.getElementById("live-clock") as HTMLElement;
const brandSub = document.getElementById("brand-sub") as HTMLElement;

wireLightDismissFallback(syncDialog);
wireLightDismissFallback(settingsDialog);

function showToast(message: string, tone: "info" | "ok" | "warn" | "danger" = "info"): void {
  const node = el("div", { className: `toast ${tone}`, textContent: message });
  toastRegion.appendChild(node);
  window.setTimeout(() => {
    node.remove();
  }, 3600);
}

function applyTheme(theme: ThemePreference): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!meta) return;
  if (theme === "dark") meta.setAttribute("content", "dark");
  else if (theme === "light") meta.setAttribute("content", "light");
  else meta.setAttribute("content", "light dark");
}

function openSyncDialog(prefill = ""): void {
  renderSyncDialogContent({
    dialog: syncDialog,
    bodyHost: syncDialogBody,
    prefill,
    showToast
  });
  syncDialog.showModal();
}

function openSettingsDialog(): void {
  renderSettingsDialogContent({
    dialog: settingsDialog,
    bodyHost: settingsDialogBody,
    applyTheme,
    showToast
  });
  settingsDialog.showModal();
}

// Mount modules into accessible tabs
const tabButtons = new Map<string, HTMLButtonElement>();
const panelNodes = new Map<string, HTMLElement>();
const moduleHandles = new Map<string, AtlasModuleHandle>();
let activeModuleId = modules[0]?.id ?? "";

function activateModule(moduleId: string, focusTab = false): void {
  activeModuleId = moduleId;
  for (const mod of modules) {
    const active = mod.id === moduleId;
    const btn = tabButtons.get(mod.id);
    const panel = panelNodes.get(mod.id);
    if (btn) {
      btn.setAttribute("aria-selected", String(active));
      btn.tabIndex = active ? 0 : -1;
      if (active && focusTab) btn.focus();
    }
    if (panel) {
      panel.hidden = !active;
      if (active) panel.tabIndex = 0;
      else panel.removeAttribute("tabindex");
    }
  }
  moduleHandles.get(moduleId)?.onShow?.();
}

modules.forEach((mod, idx) => {
  const tabId = `tab-${mod.id}`;
  const panelId = `panel-${mod.id}`;

  const btn = el("button", {
    type: "button",
    role: "tab",
    className: "tab-btn",
    id: tabId,
    "aria-selected": String(idx === 0),
    textContent: mod.title
  });
  btn.tabIndex = idx === 0 ? 0 : -1;

  btn.addEventListener("click", () => activateModule(mod.id, false));
  btn.addEventListener("keydown", (e) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % modules.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + modules.length) % modules.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = modules.length - 1;
    if (next >= 0) {
      e.preventDefault();
      activateModule(modules[next].id, true);
    }
  });

  const panel = el("section", {
    role: "tabpanel",
    id: panelId,
    "aria-labelledby": tabId,
    hidden: idx !== 0
  });
  if (idx === 0) panel.tabIndex = 0;

  tablist.appendChild(btn);
  panelsHost.appendChild(panel);
  tabButtons.set(mod.id, btn);
  panelNodes.set(mod.id, panel);

  const handle = mod.mount({
    container: panel,
    onNavigateModule: (id) => activateModule(id, false),
    onOpenSyncDialog: (prefill) => openSyncDialog(prefill),
    onOpenSettingsDialog: () => openSettingsDialog(),
    showToast
  });
  if (handle) moduleHandles.set(mod.id, handle);
});

// Wire header buttons
document.getElementById("btn-jump-money")?.addEventListener("click", () => {
  activateModule("money-guide", false);
  tablist.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
document.getElementById("btn-refresh-state")?.addEventListener("click", async () => {
  const res = await remotePoller.fetchOnce(true);
  showToast(res.message, res.ok ? (res.updated ? "ok" : res.stale ? "warn" : "info") : "danger");
});
document.getElementById("btn-open-sync")?.addEventListener("click", () => openSyncDialog());
document.getElementById("btn-open-settings")?.addEventListener("click", () => openSettingsDialog());
document.getElementById("btn-share-link")?.addEventListener("click", async () => {
  const entries = stateStore.getAllEntries();
  if (entries.length === 0) {
    showToast("当前没有可分享的矿脉记录，请先同步或手动打卡。", "warn");
    return;
  }
  const hash = encodeShareHash(entries, worldData.veinIndexById);
  const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
  const ok = await copyToClipboard(url);
  if (ok) {
    showToast(`已复制分享链接（含 ${entries.length} 条矿脉状态，朋友打开即看实时倒计时）`, "ok");
  } else {
    showToast("复制失败，请手动复制地址栏链接。", "danger");
    window.history.replaceState(null, "", hash);
  }
});

// Global paste handler for quick `/world/state` JSON import
window.addEventListener("paste", (e) => {
  if (syncDialog.open || settingsDialog.open) return;
  const target = e.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
  ) {
    return;
  }
  const text = e.clipboardData?.getData("text/plain")?.trim();
  if (!text || (!text.startsWith("{") && !text.startsWith("["))) return;

  const probe = parseWorldStateInput(text, {
    knownVeinIds: worldData.allVeinIds,
    veinToTunnel: worldData.veinToTunnel,
    respawnMinutes: stateStore.getSettings().defaultRespawnMin
  });
  if (probe.recognizedCount > 0 || probe.extraSections.length > 0 || probe.error?.includes("signin")) {
    e.preventDefault();
    openSyncDialog(text);
    showToast("已识别粘贴的 JSON，请在弹窗中核对并点击「确认同步」。", "info");
  }
});

// Initialize theme, share-hash import, and subtitle
applyTheme(stateStore.getSettings().theme);
brandSub.textContent = `${worldData.islands.length} 岛 · ${worldData.tunnels.length} 矿道 · ${worldData.veins.length} 矿脉 · 可扩展玩家工具`;

const shared = decodeShareHash(window.location.hash, worldData.veinIdByIndex);
if (shared && shared.entries.length > 0) {
  stateStore.applySharedState(shared.entries, shared.sharedAt);
  showToast(`已从分享链接载入 ${shared.entries.length} 条矿脉实时倒计时`, "ok");
  // Clean hash cleanly after importing so refreshes keep local state fresh
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}

// React to store updates
stateStore.subscribe(() => {
  brandSub.textContent = `${worldData.islands.length} 岛 · ${worldData.tunnels.length} 矿道 · ${worldData.veins.length} 矿脉 · 可扩展玩家工具`;
  for (const h of moduleHandles.values()) {
    h.onStateChange?.();
  }
});

// Start optional remote poller if configured
remotePoller.syncWithSettings();

// 1-second live tick
function tick(): void {
  const now = Date.now();
  liveClock.textContent = fmtClock(now);
  stateStore.checkAlerts(now);
  moduleHandles.get(activeModuleId)?.updateTick?.(now);
}

tick();
startLiveTicker(tick, 1000);
