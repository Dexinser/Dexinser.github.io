import { stateStore, type RemoteSnapshotPayload } from "./stateStore";

export interface PollStatus {
  state: "idle" | "polling" | "ok" | "error";
  message: string;
  lastAt: number | null;
  mode: "builtin" | "custom";
}

export interface FetchResult {
  ok: boolean;
  updated: boolean;
  message: string;
  syncedAt: number | null;
}

const DEFAULT_BUILTIN_INTERVAL_SEC = 60;

class RemotePoller {
  private timerId: number | null = null;
  private status: PollStatus = {
    state: "idle",
    message: "自动轮询同源 ./state.json（每 60 秒）",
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

    // Fetch immediately on startup/settings change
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

  async fetchOnce(force = false): Promise<FetchResult> {
    const { remoteApiUrl } = stateStore.getSettings();
    const customUrl = remoteApiUrl.trim();
    const isCustom = Boolean(customUrl);
    const sep = customUrl.includes("?") ? "&" : "?";
    const targetUrl = isCustom
      ? `${customUrl}${sep}t=${Date.now()}`
      : `./state.json?t=${Date.now()}`;

    this.setStatus({
      ...this.status,
      mode: isCustom ? "custom" : "builtin",
      state: "polling",
      message: isCustom ? "正在拉取自定义接口…" : "正在检查云端 ./state.json…"
    });

    try {
      const res = await fetch(targetUrl, {
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      if (!res.ok) {
        const msg = `HTTP ${res.status} 拉取失败`;
        this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: msg, lastAt: Date.now() });
        return { ok: false, updated: false, message: msg, syncedAt: null };
      }

      const data = (await res.json()) as RemoteSnapshotPayload;
      const { updated, report } = stateStore.applyRemoteSnapshot(
        data,
        isCustom ? "remote-api" : "state-json",
        force
      );

      const syncedAt =
        typeof data.syncedAt === "number"
          ? data.syncedAt
          : typeof data.serverNow === "number"
            ? Math.round(data.serverNow * 1000)
            : stateStore.getMeta().lastSyncAt;

      if (report && report.error) {
        this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: report.error, lastAt: Date.now() });
        return { ok: false, updated: false, message: report.error, syncedAt };
      }

      const msg = updated && report
        ? `已更新至最新快照（冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}）`
        : "当前已是最新云端快照";

      this.setStatus({
        state: "ok",
        mode: isCustom ? "custom" : "builtin",
        message: msg,
        lastAt: Date.now()
      });
      return { ok: true, updated, message: msg, syncedAt };
    } catch (err) {
      const msg = `网络或 CORS 错误：${err instanceof Error ? err.message : String(err)}`;
      this.setStatus({ state: "error", mode: isCustom ? "custom" : "builtin", message: msg, lastAt: Date.now() });
      return { ok: false, updated: false, message: msg, syncedAt: null };
    }
  }
}

export const remotePoller = new RemotePoller();
