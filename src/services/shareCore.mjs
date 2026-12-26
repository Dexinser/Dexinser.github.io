const HASH_PREFIX = "#s=";
const EPOCH_BASE_MS = 1700000000000; // compact offset base (unused for short deltas, used for timestamp anchor)

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === "function" ? btoa(binary) : Buffer.from(binary, "binary").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64url) {
  let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) b64 += "=";
  const binary =
    typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Pack runtime vein entries into a compact URL hash string (`#s=...`).
 * Format: [version=1, baseEpochSec, [[veinIndex, valueSec], ...]]
 * valueSec: -1 means ready now; >= 0 means readyAt = baseEpochSec + valueSec
 */
export function encodeShareHash(entries, veinIndexById, now = Date.now()) {
  const baseSec = Math.floor(now / 1000);
  const packed = [];
  for (const e of entries) {
    const idx = veinIndexById[e.veinId];
    if (idx === undefined) continue;
    if (e.status === "ready" || !e.readyAt) {
      packed.push([idx, -1]);
    } else {
      const targetSec = Math.round(e.readyAt / 1000);
      packed.push([idx, targetSec - baseSec]);
    }
  }
  const payload = JSON.stringify([1, baseSec - Math.floor(EPOCH_BASE_MS / 1000), packed]);
  return `${HASH_PREFIX}${toBase64Url(payload)}`;
}

/**
 * Decode a `#s=...` hash string back into VeinRuntimeEntry[].
 * Returns null if hash does not match or payload is invalid.
 */
export function decodeShareHash(hash, veinIdByIndex, now = Date.now()) {
  if (!hash || typeof hash !== "string") return null;
  const start = hash.indexOf(HASH_PREFIX);
  if (start === -1) return null;
  const token = hash.slice(start + HASH_PREFIX.length).split("&")[0].trim();
  if (!token) return null;
  try {
    const decoded = JSON.parse(fromBase64Url(token));
    if (!Array.isArray(decoded) || decoded[0] !== 1 || !Array.isArray(decoded[2])) {
      return null;
    }
    const baseSec = Number(decoded[1]) + Math.floor(EPOCH_BASE_MS / 1000);
    if (!Number.isFinite(baseSec)) return null;
    const entries = [];
    for (const pair of decoded[2]) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const idx = Number(pair[0]);
      const val = Number(pair[1]);
      if (!Number.isInteger(idx) || !Number.isFinite(val)) continue;
      const veinId = veinIdByIndex[idx];
      if (!veinId) continue;
      if (val === -1) {
        entries.push({ veinId, status: "ready", updatedAt: now, source: "share" });
      } else {
        const readyAt = (baseSec + val) * 1000;
        if (readyAt <= now) {
          entries.push({ veinId, status: "ready", updatedAt: now, source: "share" });
        } else {
          entries.push({ veinId, status: "cooling", readyAt, updatedAt: now, source: "share" });
        }
      }
    }
    return {
      entries,
      sharedAt: baseSec * 1000
    };
  } catch {
    return null;
  }
}
