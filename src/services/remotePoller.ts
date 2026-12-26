import { parseWorldStateInput } from "./stateParser";
import { stateStore } from "./stateStore";
import { worldData } from "./worldData";

export interface PollStatus {
  state: "idle" | "polling" | "ok" | "error";
  message: string;
  lastAt: number | null;
}

class RemotePoller {
  private timerId: number | null = null;
  private status: PollStatus = { state: "idle", message: "未配置自定义只读数据源", lastAt: null };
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
    const trimmed = remoteApiUrl.trim();
    if (!trimmed) {
      this.setStatus({ state: "idle", message: "未配置自定义只读数据源", lastAt: null });
      return;
    }
    const intervalMs = Math.max(10, Number(pollIntervalSec) || 30) * 1000;
    this.timerId = window.setInterval(() => {
      void this.fetchOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  async fetchOnce(): Promise<boolean> {
    const { remoteApiUrl, defaultRespawnMin } = stateStore.getSettings();
    const url = remoteApiUrl.trim();
    if (!url) {
      this.setStatus({ state: "idle", message: "未配置自定义只读数据源", lastAt: null });
      return false;
    }
    this.setStatus({ ...this.status, state: "polling", message: "正在拉取远程状态…" });
    try {
      const res = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
      if (!res.ok) {
        this.setStatus({ state: "error", message: `HTTP ${res.status} 拉取失败`, lastAt: Date.now() });
        return false;
      }
      const data = await res.json();
      const report = parseWorldStateInput(data, {
        knownVeinIds: worldData.allVeinIds,
        veinToTunnel: worldData.veinToTunnel,
        respawnMinutes: defaultRespawnMin,
        source: "remote-api"
      });
      if (report.error) {
        this.setStatus({ state: "error", message: report.error, lastAt: Date.now() });
        return false;
      }
      stateStore.applyParsedReport(report, "merge", "remote-api");
      this.setStatus({
        state: "ok",
        message: `同步成功：冷却 ${report.coolingCount} · 可挖 ${report.readyExplicitCount + report.readyInferredCount}`,
        lastAt: Date.now()
      });
      return true;
    } catch (err) {
      this.setStatus({
        state: "error",
        message: `网络或 CORS 错误：${err instanceof Error ? err.message : String(err)}`,
        lastAt: Date.now()
      });
      return false;
    }
  }
}

export const remotePoller = new RemotePoller();
