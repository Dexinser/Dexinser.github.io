/**
 * WORLD 0.126.16+ official vein stages.
 * Exact respawn timestamps are no longer published; the game exposes:
 *   depleted=false            -> 可采
 *   stage=soon                -> 即将复原
 *   stage=fresh               -> 新矿痕
 *   stage=bare                -> 裸岩
 */

export const OFFICIAL_STAGE_LABELS = {
  ready: "可采",
  soon: "即将复原",
  fresh: "新矿痕",
  bare: "裸岩",
  uncovered: "未同步"
};

export function normalizeDynamicStage(stage) {
  if (stage === null || stage === undefined) return "";
  return String(stage).trim().toLowerCase();
}

/**
 * Classify one sanitized dynamic vein into the official display stage.
 * Unknown depleted stages fall back to 裸岩, the most conservative official hint.
 */
export function classifyDynamicVein(dv) {
  if (!dv || typeof dv !== "object") {
    return uncoveredDynamicStatus();
  }

  if (!dv.depleted) {
    return {
      status: "ready",
      readyAt: null,
      remainingMs: 0,
      staleReason: "",
      statusDetail: OFFICIAL_STAGE_LABELS.ready,
      officialLabel: OFFICIAL_STAGE_LABELS.ready,
      stageKind: "ready"
    };
  }

  const stage = normalizeDynamicStage(dv.stage);
  if (stage === "soon") {
    return {
      status: "imminent",
      readyAt: null,
      remainingMs: 0,
      staleReason: "",
      statusDetail: OFFICIAL_STAGE_LABELS.soon,
      officialLabel: OFFICIAL_STAGE_LABELS.soon,
      stageKind: "soon"
    };
  }
  if (stage === "fresh") {
    return {
      status: "fresh",
      readyAt: null,
      remainingMs: 0,
      staleReason: "",
      statusDetail: OFFICIAL_STAGE_LABELS.fresh,
      officialLabel: OFFICIAL_STAGE_LABELS.fresh,
      stageKind: "fresh"
    };
  }

  return {
    status: "bare",
    readyAt: null,
    remainingMs: 0,
    staleReason: "",
    statusDetail: OFFICIAL_STAGE_LABELS.bare,
    officialLabel: OFFICIAL_STAGE_LABELS.bare,
    stageKind: "bare"
  };
}

export function uncoveredDynamicStatus() {
  return {
    status: "unknown",
    readyAt: null,
    remainingMs: 0,
    staleReason: "",
    statusDetail: "本次快照未覆盖该矿道",
    officialLabel: OFFICIAL_STAGE_LABELS.uncovered,
    stageKind: "uncovered"
  };
}

export function countOfficialStages(stats) {
  const byStage = stats && typeof stats.byStage === "object" && stats.byStage ? stats.byStage : {};
  const soon = Number(stats?.soon) || Number(byStage.soon) || 0;
  const fresh = Number(byStage.fresh) || 0;
  const bare = Number(byStage.bare) || 0;
  const ready = Number(stats?.active) || 0;
  return { ready, soon, fresh, bare };
}
