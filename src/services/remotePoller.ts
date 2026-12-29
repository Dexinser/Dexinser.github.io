import { stateStore, type RemoteSnapshotPayload } from "./stateStore";
import { fmtClock, fmtRelativeAgo } from "../utils/dom";

export interface PollStatus {
  state: "idle" | "polling" | "ok" | "error";
  message: string;
  lastAt: number | null;
  mode: "builtin" | "custom";
}

export interface FetchResult {
  ok: boolean;
  updated: boolean;
  stale: boolean;
  message: string;
  syncedAt: number | null;
}

const DEFAULT_BUILTIN_INTERVAL_SEC = 30;

class RemotePoller {
  private timerId: number | null = null;
  private status: PollStatus = {
    state: "idle",
    message: "自动轮询同源 ./state.json（每 30 秒）",
    lastAt: null,
    mode: "builtin"
  };
  private listeners = new Set<(s: PollStatus) => void>();

  subscribe(fn: (s: PollStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.status);
    return () => this.listeners.delete(fn);
  }

  private setStatus(next: PollStatus): void {
    this.status = next;
    for (const fn of this.listeners) fn(next);
  }

  getStatus(): PollStatus {
    return this.status;
  }

  syncWithSettings(): void {
    this.stop();
    const { remoteApiUrl, pollIntervalSec } = stateStore.getSettings();
    const customUrl = remoteApiUrl.trim();
    const isCustom = Boolean(customUrl);
    const intervalSec = isCustom
      ? Math.max(10, Number(pollIntervalSec) || 30)
      : DEFAULT_BUILTIN_INTERVAL_SEC;

    this.setStatus({
      state: "idle",
      mode: isCustom ? "custom" : "builtin",
      message: isCustom ? `自动轮询自定义接口（每 ${intervalSec} 秒）` : `自动轮询同源 ./state.json（每 ${intervalSec} 秒）`,
      lastAt: this.status.lastAt
    });

    void this.fetchOnce(false);
    this.timerId = window.setInterval(() => {
      void this.fetchOnce(false);
    }, intervalSec * 1000);
  }

  stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  async fetchOnce(force = false, options?: { resetLocal?: boolean }): Promise<FetchResult> {
    const resetLocal = Boolean(options?.resetLocal);
    const { remoteApiUrl } = stateStore.getSettings();
    const customUrl = remoteApiUrl.trim();
    const isCustom = Boolean(customUrl);
    const sep = customUrl.includes("?") ? "&" : "?";
    const forceParam = isCustom && force ? "&force=1" : "";
    const targetUrl = isCustom
      ? `${customUrl}${sep}t=${Date.now()}${forceParam}`
      : `./state.json?t=${Date.now()}`;

    this.setStatus({
      ...this.status,
      mode: isCustom ? "custom" : "builtin",
      state: "polling",
      message: isCustom ? "正在实时拉取中转接口…" : "正在检查云端 ./state.json…"
    });

    try {
      const res = await fetch(targetUrl, {
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      if (!res.ok) {
        const msg = `HTTP ${res.status} 拉取失败`;
        this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: msg, lastAt: Date.now() });
        return { ok: false, updated: false, stale: false, message: msg, syncedAt: null };
      }

      const data = (await res.json()) as RemoteSnapshotPayload;
      const result = stateStore.applyRemoteSnapshot(
        data,
        isCustom ? "remote-api" : "state-json",
        force || resetLocal,
        resetLocal
      );

      if (result.report && result.report.error && stateStore.getMineMode() !== "dynamic-v0126") {
        this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: result.report.error, lastAt: Date.now() });
        return { ok: false, updated: false, stale: false, message: result.report.error, syncedAt: result.syncedAt };
      }

      const now = Date.now();
      const rawSnapTime =
        typeof data.syncedAt === "number"
          ? data.syncedAt
          : typeof data.serverNow === "number"
            ? Math.round(data.serverNow * 1000)
            : result.syncedAt;
      const ageMs = rawSnapTime ? now - rawSnapTime : 0;
      const isStale = rawSnapTime ? ageMs > 10 * 60 * 1000 : false;
      const timeLabel = rawSnapTime ? `${fmtClock(rawSnapTime)}（${fmtRelativeAgo(rawSnapTime, now)}）` : "未知时间";

      let msg: string;
      const isDynamicEmpty =
        (data.mineMode === "dynamic-v0126" || stateStore.getMineMode() === "dynamic-v0126") &&
        (!result.report || result.report.entries.length === 0);
      if (isDynamicEmpty && result.updated) {
        msg = `已拉取 ${timeLabel} 快照（0.126.15 动态矿脉模式 · 渡船/飞艇/商行/停船已更新）`;
      } else if (resetLocal && result.updated && result.report) {
        msg = `已重置为云端快照（${timeLabel}）：冷却 ${result.report.coolingCount} · 可挖 ${result.report.readyExplicitCount + result.report.readyInferredCount}`;
      } else if (result.updated && result.report) {
        const skipNote = result.skippedOlderCount > 0 ? `，已保留 ${result.skippedOlderCount} 条更新的手动打卡` : "";
        msg = `已拉取 ${timeLabel} 快照：冷却 ${result.report.coolingCount} · 可挖 ${result.report.readyExplicitCount + result.report.readyInferredCount}${skipNote}`;
      } else if (isStale) {
        msg = `云端快照仍停留在 ${timeLabel}，暂未产生更新。如需秒级最新数据，请点「同步实时状态」或配置 Cloudflare Worker`;
      } else {
        msg = `云端已是最新：${timeLabel}`;
      }

      this.setStatus({
        state: "ok",
        mode: isCustom ? "custom" : "builtin",
        message: msg,
        lastAt: now
      });
      return { ok: true, updated: result.updated, stale: isStale, message: msg, syncedAt: rawSnapTime };
    } catch (err) {
      const msg = `网络或 CORS 错误：${err instanceof Error ? err.message : String(err)}`;
      this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: msg, lastAt: Date.now() });
      return { ok: false, updated: false, stale: false, message: msg, syncedAt: null };
    }
  }
}

export const remotePoller = new RemotePoller();
