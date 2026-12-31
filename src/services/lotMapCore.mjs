export const LOT_HALF_SIZE_M = 14;

export function dist2(x1, z1, x2, z2) {
  return Math.hypot(x1 - x2, z1 - z2);
}

export function lotHalfSize(area) {
  if (typeof area === "number" && Number.isFinite(area) && area > 0) {
    return Math.sqrt(area) / 2;
  }
  return LOT_HALF_SIZE_M;
}

/**
 * Collect nearby named places so a lot can be located against harbour, mines and landmarks.
 * @param {{
 *   lot: { x: number, z: number },
 *   landmarks?: Array<{ id: string, name: string, short?: string, x: number, z: number }>,
 *   harbour?: { x: number, z: number } | null,
 *   tunnels?: Array<{ id: string, short?: string, kind?: string, mouth: { x: number, z: number } }>,
 *   city?: { x: number, z: number, name?: string } | null,
 *   towns?: Array<{ name: string, x: number, z: number }>
 * }} input
 */
export function collectNearbyPlaces(input) {
  const lot = input.lot;
  const places = [];

  for (const lm of input.landmarks ?? []) {
    places.push({
      id: lm.id,
      name: lm.name,
      short: lm.short || lm.name,
      kind: "landmark",
      x: lm.x,
      z: lm.z,
      dist: dist2(lot.x, lot.z, lm.x, lm.z)
    });
  }

  if (input.harbour) {
    places.push({
      id: "harbour",
      name: "港口",
      short: "⚓ 港口",
      kind: "harbour",
      x: input.harbour.x,
      z: input.harbour.z,
      dist: dist2(lot.x, lot.z, input.harbour.x, input.harbour.z)
    });
  }

  for (const tunnel of input.tunnels ?? []) {
    const isCatacomb = tunnel.kind === "catacomb";
    places.push({
      id: tunnel.id,
      name: isCatacomb ? "苍火墓窟" : `${tunnel.short ?? tunnel.id} 洞口`,
      short: isCatacomb ? "🔥 墓窟" : `${tunnel.short ?? "矿洞"}`,
      kind: isCatacomb ? "catacomb" : "tunnel",
      x: tunnel.mouth.x,
      z: tunnel.mouth.z,
      dist: dist2(lot.x, lot.z, tunnel.mouth.x, tunnel.mouth.z)
    });
  }

  if (input.city) {
    places.push({
      id: "city",
      name: input.city.name || "主城",
      short: "🏛️ 主城",
      kind: "city",
      x: input.city.x,
      z: input.city.z,
      dist: dist2(lot.x, lot.z, input.city.x, input.city.z)
    });
  }

  for (const town of input.towns ?? []) {
    places.push({
      id: `town:${town.name}`,
      name: town.name,
      short: town.name,
      kind: "town",
      x: town.x,
      z: town.z,
      dist: dist2(lot.x, lot.z, town.x, town.z)
    });
  }

  places.sort((a, b) => a.dist - b.dist || a.name.localeCompare(b.name, "zh-CN"));
  return places;
}

/**
 * Fit a local view around the selected lot and its nearest places, while keeping a minimum span
 * so a 28m lot stays readable.
 */
export function focusBoundsAroundLot(lot, places, options = {}) {
  const half = lotHalfSize(lot.area);
  const nearbyCount = options.nearbyCount ?? 4;
  const minSpan = options.minSpan ?? 420;
  const pad = options.pad ?? 70;
  let minX = lot.x - half;
  let maxX = lot.x + half;
  let minZ = lot.z - half;
  let maxZ = lot.z + half;

  for (const place of (places ?? []).slice(0, nearbyCount)) {
    minX = Math.min(minX, place.x);
    maxX = Math.max(maxX, place.x);
    minZ = Math.min(minZ, place.z);
    maxZ = Math.max(maxZ, place.z);
  }

  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (spanX < minSpan) {
    const extra = (minSpan - spanX) / 2;
    minX -= extra;
    maxX += extra;
  }
  if (spanZ < minSpan) {
    const extra = (minSpan - spanZ) / 2;
    minZ -= extra;
    maxZ += extra;
  }

  return { minX, maxX, minZ, maxZ };
}

export function islandFitBounds(islandBounds, extraPoints = [], pad = 80) {
  let minX = islandBounds[0];
  let minZ = islandBounds[1];
  let maxX = islandBounds[2];
  let maxZ = islandBounds[3];
  for (const p of extraPoints) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad
  };
}
