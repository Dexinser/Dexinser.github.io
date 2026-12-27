export const READY_STALE_MS = 8 * 60 * 1000; // Synced "ready" becomes stale after 8 min (matches 6-min sync cadence)
export const MANUAL_READY_STALE_MS = 10 * 60 * 1000; // Manual "ready" becomes stale after 10 min
export const EXPIRED_COOLING_GRACE_MS = 60 * 1000; // 1 min past expected respawn => stale

/**
 * Decide whether an incoming snapshot entry should overwrite an existing local entry.
 * Newer-wins rule guarantees manual "挖走" check-ins are never clobbered by older state.json.
 */
export function shouldOverwriteVeinEntry(existing, incomingUpdatedAt) {
  if (!existing) return true;
  const existingTs = typeof existing.updatedAt === "number" ? existing.updatedAt : 0;
  const incomingTs = typeof incomingUpdatedAt === "number" ? incomingUpdatedAt : 0;
  return incomingTs >= existingTs;
}

/**
 * Classify a vein's display status honestly so stale snapshots never masquerade
 * as guaranteed ready veins.
 */
export function classifyVeinStatus({
  entry,
  now = Date.now(),
  imminentThresholdSec = 300,
  clockOffsetMs = 0
}) {
  if (!entry) {
    return {
      status: "unknown",
      readyAt: null,
      remainingMs: Infinity,
      staleReason: "",
      statusDetail: ""
    };
  }

  const updatedAt = typeof entry.updatedAt === "number" ? entry.updatedAt : now;
  const ageMs = Math.max(0, now - updatedAt);

  // Explicitly ready (inferred or marked ready)
  if (entry.status === "ready" || !entry.readyAt) {
    const limitMs = entry.source === "manual" ? MANUAL_READY_STALE_MS : READY_STALE_MS;
    if (ageMs > limitMs) {
      const mins = Math.max(1, Math.floor(ageMs / 60000));
      return {
        status: "stale",
        readyAt: null,
        remainingMs: 0,
        staleReason: `${mins}分前可挖 · 待核实`,
        statusDetail: ""
      };
    }
    return {
      status: "ready",
      readyAt: null,
      remainingMs: 0,
      staleReason: "",
      statusDetail: ageMs > 60000 ? `${Math.floor(ageMs / 60000)}分前确认` : "刚刚确认可挖"
    };
  }

  const effectiveReadyAt = entry.readyAt + (Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0);
  const remainingMs = effectiveReadyAt - now;
  if (remainingMs > 0) {
    if (remainingMs <= imminentThresholdSec * 1000) {
      return {
        status: "imminent",
        readyAt: effectiveReadyAt,
        remainingMs,
        staleReason: "",
        statusDetail: "即将刷新"
      };
    }
    return {
      status: "cooling",
      readyAt: effectiveReadyAt,
      remainingMs,
      staleReason: "",
      statusDetail: "冷却中"
    };
  }

  // Passed expected respawn time
  const pastMs = Math.abs(remainingMs);
  if (pastMs <= EXPIRED_COOLING_GRACE_MS) {
    return {
      status: "ready",
      readyAt: effectiveReadyAt,
      remainingMs: 0,
      staleReason: "",
      statusDetail: "刚刷新 ≤1m"
    };
  }

  const pastMin = Math.max(1, Math.floor(pastMs / 60000));
  return {
    status: "stale",
    readyAt: effectiveReadyAt,
    remainingMs: 0,
    staleReason: `已过刷新 ${pastMin}m · 可能已挖`,
    statusDetail: ""
  };
}
