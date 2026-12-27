import type { ThemePreference } from "../types/world";
import { remotePoller } from "../services/remotePoller";
import { playPreAimAlert } from "../services/sound";
import { stateStore } from "../services/stateStore";
import { worldData } from "../services/worldData";
import { el } from "../utils/dom";

export interface SettingsDialogOptions {
  dialog: HTMLDialogElement;
  bodyHost: HTMLElement;
  applyTheme: (theme: ThemePreference) => void;
  showToast: (msg: string, tone?: "info" | "ok" | "warn" | "danger") => void;
}

export function renderSettingsDialogContent(opts: SettingsDialogOptions): void {
  const { dialog, bodyHost, applyTheme, showToast } = opts;
  bodyHost.replaceChildren();
  const s = stateStore.getSettings();

  bodyHost.appendChild(
    el("div", { className: "modal-head" },
      el("h2", { id: "settings-dialog-title", textContent: "设置与扩展数据源" }),
      el("button", { type: "button", className: "btn sm", textContent: "关闭", onclick: () => dialog.close() })
    )
  );

  // Theme (3-state: system / light / dark)
  const themeSel = el("select", { id: "set-theme", className: "input" },
    el("option", { value: "system", textContent: `跟随系统（当前${matchMedia("(prefers-color-scheme: dark)").matches ? "深色" : "浅色"}）` }),
    el("option", { value: "light", textContent: "始终浅色" }),
    el("option", { value: "dark", textContent: "始终深色" })
  );
  themeSel.value = s.theme;

  const respawnInput = el("input", { id: "set-respawn", className: "input mono", type: "number", min: 1, max: 720, value: s.defaultRespawnMin });
  const imminentInput = el("input", { id: "set-imminent", className: "input mono", type: "number", min: 30, max: 1800, value: s.imminentThresholdSec });
  const offsetInput = el("input", { id: "set-clock-offset", className: "input mono", type: "number", min: -60, max: 60, step: 1, value: s.clockOffsetSec ?? 0 });

  bodyHost.appendChild(
    el("div", { className: "form-grid-2" },
      el("div", { className: "field" }, el("label", { for: "set-theme", textContent: "界面外观" }), themeSel),
      el("div", { className: "field" }, el("label", { for: "set-respawn", textContent: "默认矿脉刷新分钟" }), respawnInput),
      el("div", { className: "field" }, el("label", { for: "set-imminent", textContent: "「即将刷新」高亮阈值（秒）" }), imminentInput),
      el("div", { className: "field" },
        el("label", { for: "set-clock-offset", textContent: "倒计时校准偏移（秒，-60~+60）" }),
        offsetInput,
        el("span", { className: "small muted", textContent: "0 = 严格对齐 V2EX 服务端 respawnAt（实测偏差 ±0.1s）；填正数延后显示以匹配客户端刷新延迟，填负数提前提醒。" })
      )
    )
  );

  // Sound & Desktop notifications
  const soundCb = el("input", { type: "checkbox", checked: s.soundEnabled });
  const notifySupported = typeof Notification !== "undefined";
  const notifyCb = el("input", {
    type: "checkbox",
    checked: s.desktopNotifyEnabled && notifySupported && Notification.permission === "granted",
    disabled: !notifySupported
  });
  const notifyStatus = el("span", {
    className: "small muted",
    textContent: !notifySupported
      ? "当前浏览器不支持桌面通知"
      : Notification.permission === "granted"
        ? "已授权桌面通知"
        : Notification.permission === "denied"
          ? "浏览器已拦截通知权限，请在地址栏解锁"
          : "勾选时将请求浏览器通知权限"
  });
  notifyCb.addEventListener("change", async () => {
    if (!notifySupported) return;
    if (notifyCb.checked && Notification.permission !== "granted") {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          notifyCb.checked = false;
          notifyStatus.textContent = perm === "denied" ? "通知权限已被拒绝" : "未授予通知权限";
          return;
        }
        notifyStatus.textContent = "已授权桌面通知";
      } catch {
        notifyCb.checked = false;
        notifyStatus.textContent = "请求通知权限失败";
      }
    }
  });
  const a90Cb = el("input", { type: "checkbox", checked: s.alert90Enabled });
  const a15Cb = el("input", { type: "checkbox", checked: s.alert15Enabled });

  bodyHost.appendChild(
    el("div", { className: "card", style: "padding:10px 12px;display:grid;gap:8px;" },
      el("div", { className: "card-header", style: "margin-bottom:2px;" },
        el("strong", { textContent: "刷新提醒（有盯防列表时仅提醒盯防矿脉）" }),
        el("button", { type: "button", className: "btn sm", textContent: "试听提示音", onclick: () => playPreAimAlert() })
      ),
      el("div", { className: "checkbox-grid" },
        el("label", { className: "check-pill" }, soundCb, "启用提示音"),
        el("label", { className: "check-pill" }, notifyCb, "启用桌面通知"),
        el("label", { className: "check-pill" }, a90Cb, "-90 秒出发提醒"),
        el("label", { className: "check-pill" }, a15Cb, "-15 秒预瞄提醒")
      ),
      notifyStatus
    )
  );

  // Custom read-only remote polling endpoint
  const apiUrlInput = el("input", {
    id: "set-api-url",
    className: "input mono",
    type: "url",
    value: s.remoteApiUrl,
    placeholder: "https://your-relay.example.com/world-state"
  });
  const pollSecInput = el("input", {
    id: "set-poll-sec",
    className: "input mono",
    type: "number",
    min: 10,
    max: 600,
    value: s.pollIntervalSec
  });
  const pollStatusEl = el("div", { className: "small muted", textContent: remotePoller.getStatus().message });

  bodyHost.appendChild(
    el("div", { className: "card", style: "padding:10px 12px;display:grid;gap:8px;" },
      el("strong", { textContent: "自定义只读数据源（可选 / 面向未来扩展）" }),
      el("div", { className: "small muted", textContent: "如果日后你自己部署了允许 CORS 的中转接口，或官方开放免登录状态接口，在此填入 URL 即可自动轮询刷新。" }),
      el("div", { className: "form-grid-2" },
        el("div", { className: "field" }, el("label", { for: "set-api-url", textContent: "只读 JSON 接口 URL" }), apiUrlInput),
        el("div", { className: "field" }, el("label", { for: "set-poll-sec", textContent: "轮询间隔（秒，≥10）" }), pollSecInput)
      ),
      el("div", { className: "toolbar" },
        pollStatusEl,
        el("button", {
          type: "button",
          className: "btn sm",
          textContent: "立即拉取测试",
          onclick: async () => {
            stateStore.updateSettings({
              remoteApiUrl: apiUrlInput.value.trim(),
              pollIntervalSec: Math.max(10, Number(pollSecInput.value) || 30)
            });
            const res = await remotePoller.fetchOnce(true);
            pollStatusEl.textContent = remotePoller.getStatus().message;
            showToast(res.message, res.ok ? "ok" : "danger");
          }
        })
      )
    )
  );

  // Refresh static CDN map snapshot
  const cdnBtn = el("button", {
    type: "button",
    className: "btn",
    textContent: "从官方 CDN 更新静态地图数据",
    onclick: async () => {
      cdnBtn.disabled = true;
      cdnBtn.textContent = "更新中…";
      try {
        const snap = await worldData.refreshStaticFromCdn();
        showToast(`已更新静态数据：${snap.islands.length} 岛 · ${snap.tunnels.length} 矿道 · ${snap.veins.length} 矿脉`, "ok");
        stateStore.updateSettings({});
      } catch (err) {
        showToast(`更新失败：${err instanceof Error ? err.message : String(err)}`, "danger");
      } finally {
        cdnBtn.disabled = false;
        cdnBtn.textContent = "从官方 CDN 更新静态地图数据";
      }
    }
  });

  const resetCloudBtn = el("button", {
    type: "button",
    className: "btn warn-btn",
    textContent: "重置为云端快照",
    onclick: async () => {
      resetCloudBtn.disabled = true;
      resetCloudBtn.textContent = "重置中…";
      try {
        const res = await remotePoller.fetchOnce(true, { resetLocal: true });
        showToast(res.message, res.ok ? "ok" : "danger");
      } finally {
        resetCloudBtn.disabled = false;
        resetCloudBtn.textContent = "重置为云端快照";
      }
    }
  });

  const clearBtn = el("button", {
    type: "button",
    className: "btn danger-btn",
    textContent: "清空本地记录",
    onclick: () => {
      stateStore.clearAll();
      showToast("已清空全部本地冷却记录", "info");
    }
  });

  bodyHost.appendChild(
    el("div", { className: "toolbar" },
      el("div", { className: "btn-group" }, cdnBtn, resetCloudBtn, clearBtn),
      el("button", {
        type: "button",
        className: "btn primary",
        textContent: "保存设置",
        onclick: () => {
          const nextTheme = themeSel.value as ThemePreference;
          const rawOffset = Number(offsetInput.value);
          const clampedOffset = Number.isFinite(rawOffset) ? Math.max(-60, Math.min(60, Math.round(rawOffset))) : 0;
          stateStore.updateSettings({
            theme: nextTheme,
            defaultRespawnMin: Math.max(1, Number(respawnInput.value) || 60),
            imminentThresholdSec: Math.max(30, Number(imminentInput.value) || 300),
            clockOffsetSec: clampedOffset,
            soundEnabled: soundCb.checked,
            desktopNotifyEnabled: notifyCb.checked,
            alert90Enabled: a90Cb.checked,
            alert15Enabled: a15Cb.checked,
            remoteApiUrl: apiUrlInput.value.trim(),
            pollIntervalSec: Math.max(10, Number(pollSecInput.value) || 30)
          });
          applyTheme(nextTheme);
          remotePoller.syncWithSettings();
          showToast("设置已保存", "ok");
          dialog.close();
        }
      })
    )
  );
}
