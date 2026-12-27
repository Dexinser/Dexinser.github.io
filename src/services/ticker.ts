/**
 * Background-safe 1-second ticker using an inline Blob Web Worker.
 * Chrome/Edge aggressively throttle main-thread `setInterval` in background tabs
 * (often to once every 30-60s), which stalls tab-title countdowns and alerts
 * while the user plays V2EX WORLD in another tab. Web Workers are exempt from
 * that aggressive throttling.
 */
export function startLiveTicker(onTick: () => void, intervalMs = 1000): () => void {
  let worker: Worker | null = null;
  let blobUrl: string | null = null;
  let fallbackTimer: number | null = null;

  const canUseWorker =
    typeof Worker !== "undefined" &&
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function";

  if (canUseWorker) {
    try {
      const source = `setInterval(() => postMessage(0), ${Math.max(250, Math.round(intervalMs))});`;
      const blob = new Blob([source], { type: "application/javascript" });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = () => onTick();
      worker.onerror = () => {
        if (worker) {
          worker.terminate();
          worker = null;
        }
        if (fallbackTimer === null) {
          fallbackTimer = window.setInterval(onTick, intervalMs);
        }
      };
    } catch {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = null;
      }
      worker = null;
      fallbackTimer = window.setInterval(onTick, intervalMs);
    }
  } else {
    fallbackTimer = window.setInterval(onTick, intervalMs);
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") onTick();
  };
  const onFocus = () => onTick();

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", onFocus);

  return () => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    }
    if (fallbackTimer !== null) {
      window.clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", onFocus);
  };
}
