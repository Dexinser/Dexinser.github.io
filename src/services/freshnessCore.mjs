export const READY_STALE_MS = 20 * 60 * 1000; // 20 min without fresh sync => stale
export const EXPIRED_COOLING_GRACE_MS = 10 * 60 * 1000; // 10 min past respawnAt without sync => stale

/**
 * Classify a vein's display status honestly so old snapshots never masquerade
 * as "all 120 veins guaranteed ready".
 */
export function classifyVeinStatus({
  entry,
  now = Date.now(),
  imminentThresholdSec = 300
}) {
  if (!entry) {
    return { status: "unknown", readyAt: null, remainingMs: Infinity, staleReason: "" };
  }

  const updatedAt = typeof entry.updatedAt === "number" ? entry.updatedAt : now;

  // Explicitly ready (inferred or marked ready)
  if (entry.status === "ready" || !entry.readyAt) {
    const ageMs = now - updatedAt;
    if (ageMs > READY_STALE_MS) {
      return {
        status: "stale",
        readyAt: null,
        remainingMs: 0,
        staleReason: `快照已过 ${Math.floor(ageMs / 60000)} 分钟未更新`
      };
    }
    return { status: "ready", readyAt: null, remainingMs: 0, staleReason: "" };
  }

  const remainingMs = entry.readyAt - now;
  if (remainingMs > 0) {
    if (remainingMs <= imminentThresholdSec * 1000) {
      return { status: "imminent", readyAt: entry.readyAt, remainingMs, staleReason: "" };
    }
    return { status: "cooling", readyAt: entry.readyAt, remainingMs, staleReason: "" };
  }

  // Passed expected respawn time
  const pastMs = Math.abs(remainingMs);
  if (pastMs <= EXPIRED_COOLING_GRACE_MS) {
    return { status: "ready", readyAt: entry.readyAt, remainingMs: 0, staleReason: "" };
  }

  return {
    status: "stale",
    readyAt: entry.readyAt,
    remainingMs: 0,
    staleReason: `已过预计刷新 ${Math.floor(pastMs / 60000)} 分钟，可能已被挖走`
  };
}
