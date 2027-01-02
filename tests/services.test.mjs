import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parseWorldStateInput } from "../src/services/parserCore.mjs";
import { classifyVeinStatus, shouldOverwriteVeinEntry } from "../src/services/freshnessCore.mjs";
import { classifyDynamicVein, countOfficialStages, uncoveredDynamicStatus } from "../src/services/dynamicStageCore.mjs";
import { collectNearbyPlaces, focusBoundsAroundLot, lotHalfSize } from "../src/services/lotMapCore.mjs";
import { buildLandRecommendations } from "../src/services/landRecommendCore.mjs";
import { evaluateCraftArbitrage } from "../src/services/craftProfitCore.mjs";
import { decodeShareHash, encodeShareHash } from "../src/services/shareCore.mjs";
import {
  buildTunnelHeat,
  classifyFetchError,
  sanitizeAirshipData,
  sanitizeDynamicVeins,
  sanitizeFerryData,
  sanitizeLotsData,
  sanitizeShopData,
  sanitizeWaresData,
  summarizeBoats,
  summarizeSchema,
  summarizeStructures,
  updateGoldHistory,
  updateHeatHistory
} from "../scripts/fetch-live-state.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../src/data/worldSnapshot.json"), "utf-8")
);

const allVeinIds = snapshot.veins.map((v) => v.id);
const veinToTunnel = Object.fromEntries(snapshot.veins.map((v) => [v.id, v.tunnelId]));
const veinIndexById = Object.fromEntries(snapshot.veins.map((v, i) => [v.id, i]));
const veinIdByIndex = snapshot.veins.map((v) => v.id);

test("worldSnapshot.json contains exact 7 islands, 15 tunnels (incl. catacomb), and 120 veins", () => {
  assert.equal(snapshot.islands.length, 7);
  assert.equal(snapshot.tunnels.length, 15);
  assert.equal(snapshot.veins.length, 120);

  const catacomb = snapshot.tunnels.find((t) => t.id === "aldanore-t5");
  assert.ok(catacomb, "aldanore-t5 should exist in snapshot");
  assert.equal(catacomb.kind, "catacomb");
  assert.equal(catacomb.veinCount, 0);

  for (const t of snapshot.tunnels) {
    assert.ok(t.length > 0, `tunnel ${t.id} should have positive length`);
    assert.ok(t.path.length >= 2, `tunnel ${t.id} should have path polyline`);
  }
  for (const v of snapshot.veins) {
    assert.ok(v.depth > 0, `vein ${v.id} should have positive depth`);
    assert.ok(veinToTunnel[v.id], `vein ${v.id} should link to a tunnel`);
  }
});

test("lotsSnapshot.json contains exact 682 lots across 7 islands", () => {
  const lots = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../src/data/lotsSnapshot.json"), "utf-8")
  );
  assert.equal(lots.totalLots, 682);
  assert.equal(Object.keys(lots.islands).length, 7);
  assert.equal(lots.islands.aldanore.length, 486);
  assert.equal(lots.islands.anarnore.length, 158);
  assert.equal(lots.islands.narondo.length, 17);
  assert.equal(lots.islands.ehtele.length, 8);
  assert.equal(lots.islands.laiquahresta.length, 6);
  assert.equal(lots.islands.helkanore.length, 5);
  assert.equal(lots.islands["tol-lome"].length, 2);
});

test("parserCore handles object map with Unix seconds, Unix ms, remaining seconds, ISO string, and 0=ready", () => {
  const now = 1798250000000;
  const payload = {
    ore: {
      "aldanore-t1-v1": Math.floor(now / 1000) + 1200, // Unix s (+20m)
      "aldanore-t1-v2": now + 1800 * 1000, // Unix ms (+30m)
      "aldanore-t1-v3": 600, // remaining sec (+10m)
      "aldanore-t1-v4": new Date(now + 300 * 1000).toISOString(), // ISO (+5m)
      "aldanore-t1-v5": 0 // ready now
    },
    boats: [{ id: "b1" }],
    trees: { cut: 2 }
  };

  const report = parseWorldStateInput(payload, {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    coveredTunnels: ["aldanore-t1"],
    now
  });

  assert.equal(report.detectedContainer, "ore");
  assert.equal(report.coolingCount, 4);
  assert.equal(report.readyExplicitCount, 1);
  // aldanore-t1 has 11 veins total; 5 explicit => 6 inferred ready
  assert.equal(report.readyInferredCount, 6);
  assert.equal(report.entries.length, 11);
  assert.equal(report.extraSections.length, 2);

  const byId = new Map(report.entries.map((e) => [e.veinId, e]));
  assert.equal(byId.get("aldanore-t1-v1").readyAt, (Math.floor(now / 1000) + 1200) * 1000);
  assert.equal(byId.get("aldanore-t1-v2").readyAt, now + 1800 * 1000);
  assert.equal(byId.get("aldanore-t1-v3").readyAt, now + 600 * 1000);
  assert.equal(byId.get("aldanore-t1-v4").readyAt, now + 300 * 1000);
  assert.equal(byId.get("aldanore-t1-v5").status, "ready");
  assert.equal(byId.get("aldanore-t1-v11").status, "ready");
});

test("parserCore handles array format and mined_at timestamps", () => {
  const now = 1798250000000;
  const payload = {
    data: {
      veins: [
        { id: "helkanore-t1-v1", mined_at: now - 20 * 60 * 1000 }, // 40m left on 60m respawn
        { vein_id: "helkanore-t1-v2", available: true },
        { id: "narondo-t1-v1", remaining: 120 }
      ]
    }
  };

  const report = parseWorldStateInput(JSON.stringify(payload), {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    now,
    respawnMinutes: 60
  });

  assert.equal(report.detectedContainer, "data.veins");
  assert.equal(report.coolingCount, 2);
  assert.equal(report.readyExplicitCount, 1);

  const byId = new Map(report.entries.map((e) => [e.veinId, e]));
  assert.equal(byId.get("helkanore-t1-v1").readyAt, now + 40 * 60 * 1000);
  assert.equal(byId.get("helkanore-t1-v2").status, "ready");
  assert.equal(byId.get("narondo-t1-v1").readyAt, now + 120 * 1000);
});

test("parserCore cleanly reports signin error and invalid JSON", () => {
  const signinReport = parseWorldStateInput('{"error":"signin"}', { knownVeinIds: allVeinIds });
  assert.ok(signinReport.error?.includes("signin"));
  assert.equal(signinReport.entries.length, 0);

  const badJson = parseWorldStateInput("{bad json", { knownVeinIds: allVeinIds });
  assert.ok(badJson.error?.includes("JSON"));
  assert.equal(badJson.entries.length, 0);
});

test("shareCore round-trips entries compactly", () => {
  const now = 1798250000000;
  const entries = [
    { veinId: "aldanore-t1-v1", status: "cooling", readyAt: now + 900_000, updatedAt: now, source: "manual" },
    { veinId: "aldanore-t1-v2", status: "ready", updatedAt: now, source: "manual" },
    { veinId: "helkanore-t4-v10", status: "cooling", readyAt: now + 3500_000, updatedAt: now, source: "state-json" }
  ];

  const hash = encodeShareHash(entries, veinIndexById, now);
  assert.ok(hash.startsWith("#s="));
  assert.ok(hash.length < 120, `expected compact hash, got ${hash.length} chars`);

  const decoded = decodeShareHash(hash, veinIdByIndex, now);
  assert.ok(decoded);
  assert.equal(decoded.entries.length, 3);
  assert.equal(decoded.entries[0].veinId, "aldanore-t1-v1");
  assert.equal(decoded.entries[0].status, "cooling");
  assert.equal(decoded.entries[0].readyAt, now + 900_000);
  assert.equal(decoded.entries[1].status, "ready");
  assert.equal(decoded.entries[2].veinId, "helkanore-t4-v10");
  assert.equal(decoded.entries[2].readyAt, now + 3500_000);
});

test("economyData module defines valid Ada items and money routes", () => {
  const econText = fs.readFileSync(path.resolve(__dirname, "../src/data/economyData.ts"), "utf-8");
  for (const key of ["charcoal", "iron_ingot", "gold_ingot", "coffee_seed", "roasted_coffee", "flax_rope_sail"]) {
    assert.ok(econText.includes(`id: "${key}"`), `economyData missing item ${key}`);
  }
  assert.ok(econText.includes("180 ~ 250 铜/h"));
  assert.ok(econText.includes("500 ~ 1,000 铜/h"));
});

test("parserCore handles real V2EX depletedAt/respawnAt/now payload and sanitized liveStateSnapshot", () => {
  const livePayload = {
    ore: {
      "aldanore-t1-v1": { depletedAt: 1798258987, respawnAt: 1798262587 }
    },
    gold: {},
    now: 1798260235.9
  };
  const r = parseWorldStateInput(livePayload, {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    coveredTunnels: ["aldanore-t1"]
  });
  assert.equal(r.coolingCount, 1);
  assert.equal(r.readyInferredCount, 10);
  const v1 = r.entries.find((e) => e.veinId === "aldanore-t1-v1");
  assert.equal(v1?.readyAt, 1798262587000);

  const snapPath = path.resolve(__dirname, "../src/data/liveStateSnapshot.json");
  const snapRaw = fs.readFileSync(snapPath, "utf-8");
  for (const forbidden of ["PB3_SESSION", "cf_clearance", "A2O", "A2="]) {
    assert.ok(!snapRaw.includes(forbidden), `Sensitive key ${forbidden} must never appear in snapshot`);
  }
  const snap = JSON.parse(snapRaw);
  assert.equal(snap.coveredTunnels.length, 14);
  const full = parseWorldStateInput(snap, {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    coveredTunnels: snap.coveredTunnels
  });
  assert.equal(full.entries.length, 120);
  assert.equal(full.coolingCount + full.readyExplicitCount + full.readyInferredCount, 120);

  const pubPath = path.resolve(__dirname, "../public/state.json");
  const pubRaw = fs.readFileSync(pubPath, "utf-8");
  for (const forbidden of ["PB3_SESSION", "cf_clearance", "A2O", "A2="]) {
    assert.ok(!pubRaw.includes(forbidden), `Sensitive key ${forbidden} must never appear in public/state.json`);
  }
});

test("classifyDynamicVein maps official WORLD stages to 可采/即将复原/新矿痕/裸岩", () => {
  assert.equal(classifyDynamicVein({ depleted: false, stage: null }).officialLabel, "可采");
  assert.equal(classifyDynamicVein({ depleted: false, stage: 0 }).status, "ready");
  assert.equal(classifyDynamicVein({ depleted: true, stage: "soon" }).officialLabel, "即将复原");
  assert.equal(classifyDynamicVein({ depleted: true, stage: "fresh" }).officialLabel, "新矿痕");
  assert.equal(classifyDynamicVein({ depleted: true, stage: "bare" }).officialLabel, "裸岩");
  assert.equal(classifyDynamicVein({ depleted: true, stage: "bare" }).status, "bare");
  assert.equal(classifyDynamicVein({ depleted: true, stage: null }).officialLabel, "裸岩");
  assert.equal(uncoveredDynamicStatus().officialLabel, "未同步");
  assert.deepEqual(
    countOfficialStages({ active: 1, soon: 3, byStage: { soon: 3, fresh: 5, bare: 1 } }),
    { ready: 1, soon: 3, fresh: 5, bare: 1 }
  );
});

test("classifyVeinStatus transitions old snapshots to stale strictly after 60s/8m", () => {
  const now = 1798270000000;
  assert.equal(classifyVeinStatus({ entry: null, now }).status, "unknown");
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "cooling", readyAt: now + 600_000, updatedAt: now, source: "state-json" },
      now,
      imminentThresholdSec: 300
    }).status,
    "cooling"
  );
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "cooling", readyAt: now + 180_000, updatedAt: now, source: "state-json" },
      now,
      imminentThresholdSec: 300
    }).status,
    "imminent"
  );
  // Respawned 30 seconds ago => still ready (within 60s grace)
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "cooling", readyAt: now - 30_000, updatedAt: now - 60 * 60_000, source: "state-json" },
      now
    }).status,
    "ready"
  );
  // Respawned 3 minutes ago without sync => stale!
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "cooling", readyAt: now - 3 * 60_000, updatedAt: now - 63 * 60_000, source: "state-json" },
      now
    }).status,
    "stale"
  );
  // Synced ready snapshot 6 min old => still ready (within 8 min window for 6-min sync cadence)
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "ready", updatedAt: now - 6 * 60_000, source: "state-json" },
      now
    }).status,
    "ready"
  );
  // Synced ready snapshot >8 min old => stale!
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "ready", updatedAt: now - 9 * 60_000, source: "state-json" },
      now
    }).status,
    "stale"
  );
  // Manual ready check-in 7 min old => still ready (10 min window)
  assert.equal(
    classifyVeinStatus({
      entry: { veinId: "a", status: "ready", updatedAt: now - 7 * 60_000, source: "manual" },
      now
    }).status,
    "ready"
  );
});

test("shouldOverwriteVeinEntry protects newer manual check-ins from older remote snapshots", () => {
  const manualTs = 1798271000000;
  const olderRemoteTs = manualTs - 5 * 60_000;
  const newerRemoteTs = manualTs + 60_000;

  const manualEntry = { veinId: "aldanore-t1-v1", status: "cooling", updatedAt: manualTs, source: "manual" };
  assert.equal(shouldOverwriteVeinEntry(null, olderRemoteTs), true);
  assert.equal(shouldOverwriteVeinEntry(manualEntry, olderRemoteTs), false);
  assert.equal(shouldOverwriteVeinEntry(manualEntry, newerRemoteTs), true);
});

test("parserCore blocks blind ready inference on empty ore:{} payload missing ?tunnels", () => {
  const barePayload = {
    tree: { t2_m2_165: { felledAt: 1798270257, regrowAt: 1798284657 } },
    ore: {},
    drops: [{ id: "d1", item: "wood" }],
    boats: [{ owner: 1, name: "Livid" }],
    gold: {},
    now: 1798271947.89735
  };

  const blocked = parseWorldStateInput(barePayload, {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    coveredTunnels: ["aldanore-t1", "aldanore-t2", "aldanore-t3", "aldanore-t4"]
  });
  assert.equal(blocked.emptyOreWarning, true);
  assert.equal(blocked.entries.length, 0);
  assert.equal(blocked.readyInferredCount, 0);
  assert.ok(blocked.error?.includes("?tunnels="));

  // Explicit opt-in override still works when user confirms all tunnels are truly clear
  const forced = parseWorldStateInput(barePayload, {
    knownVeinIds: allVeinIds,
    veinToTunnel,
    coveredTunnels: ["aldanore-t1"],
    allowEmptyInference: true
  });
  assert.equal(forced.emptyOreWarning, undefined);
  assert.equal(forced.error, undefined);
  assert.equal(forced.readyInferredCount, 11);
  assert.equal(forced.entries.length, 11);
});

test("classifyVeinStatus applies clockOffsetMs without altering updatedAt staleness", () => {
  const now = 1798350000000;
  const coolingEntry = {
    veinId: "aldanore-t1-v1",
    status: "cooling",
    readyAt: now + 60_000,
    updatedAt: now - 30_000,
    source: "state-json"
  };

  const base = classifyVeinStatus({ entry: coolingEntry, now, clockOffsetMs: 0 });
  const plus30 = classifyVeinStatus({ entry: coolingEntry, now, clockOffsetMs: 30_000 });
  const minus10 = classifyVeinStatus({ entry: coolingEntry, now, clockOffsetMs: -10_000 });

  assert.equal(base.remainingMs, 60_000);
  assert.equal(plus30.remainingMs, 90_000);
  assert.equal(plus30.readyAt, coolingEntry.readyAt + 30_000);
  assert.equal(minus10.remainingMs, 50_000);
  assert.equal(minus10.readyAt, coolingEntry.readyAt - 10_000);

  // Ready entry staleness must still depend strictly on updatedAt, unaffected by clockOffsetMs
  const staleReady = {
    veinId: "aldanore-t1-v2",
    status: "ready",
    updatedAt: now - 9 * 60_000,
    source: "state-json"
  };
  assert.equal(classifyVeinStatus({ entry: staleReady, now, clockOffsetMs: 60_000 }).status, "stale");
});

test("fetch-live-state summarizeBoats strictly anonymizes PII and deduplicates by owner", () => {
  const summary = summarizeBoats([
    { owner: 101, name: "SecretUser", title: "MyPrivateShip", type: "vesper", x: -4580, z: -1340, at: "anchor" },
    { owner: 101, name: "SecretUser", title: "MyPrivateShip", type: "vesper", x: -4580, z: -1340, at: "anchor" }, // duplicate across batches
    { owner: 202, name: "AnotherUser", title: "IceBreaker", type: "tenma", x: -4723, z: -1348, at: "sail" },
    { owner: 303, name: "SeaSailor", title: "Drift", type: "bette", x: 9000, z: 9000, at: "sail" }
  ]);

  assert.equal(summary.total, 3);
  assert.equal(summary.anchored, 1);
  assert.equal(summary.sailing, 2);
  assert.equal(summary.byIsland.helkanore.total, 2);
  assert.equal(summary.byIsland.helkanore.byType.vesper, 1);
  assert.equal(summary.byIsland.helkanore.byType.tenma, 1);
  assert.equal(summary.byIsland["open-sea"].total, 1);

  const raw = JSON.stringify(summary);
  for (const pii of ["SecretUser", "MyPrivateShip", "AnotherUser", "IceBreaker", "SeaSailor", "-4580", "-4723", "101", "202"]) {
    assert.ok(!raw.includes(pii), `Anonymized boatSummary leaked PII token: ${pii}`);
  }
});

test("fetch-live-state heat history, tunnelHeat, goldHistory, and schema probe redact properly", () => {
  const prevOre = {
    "aldanore-t3-v1": { depletedAt: 1000, respawnAt: 4600 },
    "aldanore-t3-v2": { depletedAt: 1010, respawnAt: 4610 },
    "anarnore-t2-v1": { depletedAt: 1000, respawnAt: 4600 },
    "anarnore-t2-v2": { depletedAt: 1000, respawnAt: 4600 }
  };
  const nextOre = {
    "aldanore-t3-v1": { depletedAt: 4602, respawnAt: 8202 }, // +2s
    "aldanore-t3-v2": { depletedAt: 4613, respawnAt: 8213 }, // +3s
    "anarnore-t2-v1": { depletedAt: 4680, respawnAt: 8280 }, // +80s
    "anarnore-t2-v2": { depletedAt: 4690, respawnAt: 8290 }  // +90s
  };
  const hist = updateHeatHistory(prevOre, nextOre, {});
  assert.deepEqual(hist["aldanore-t3"], [2, 3]);
  assert.deepEqual(hist["anarnore-t2"], [80, 90]);

  const heat = buildTunnelHeat(hist);
  assert.equal(heat["aldanore-t3"].level, "bot");
  assert.equal(heat["aldanore-t3"].fastRatio, 1);
  assert.equal(heat["anarnore-t2"].level, "calm");

  const g1 = updateGoldHistory([], { "helkanore-t1-g1": { tunnel: "helkanore-t1", x: -4950, z: -2350 } }, 10000);
  assert.equal(g1.length, 1);
  assert.equal(g1[0].clearedAt, null);
  assert.equal(g1[0].tunnelId, "helkanore-t1");
  const g2 = updateGoldHistory(g1, {}, 20000);
  assert.equal(g2.length, 1);
  assert.equal(g2[0].clearedAt, 20000);

  const schema = summarizeSchema({ weather: "clear", windSpeed: 3.5, owner: "alice", balance: 999 });
  assert.equal(schema.weather, 'str("clear")');
  assert.equal(schema.windSpeed, "num(3.5)");
  assert.equal(schema.owner, "<redacted>");
  assert.equal(schema.balance, "<redacted>");
});

test("fetch-live-state worldServices sanitizers strip money, balance, passage, and coins", () => {
  const ferry = sanitizeFerryData(
    {
      epoch: 0,
      headway: 960,
      dwell: 120,
      routes: [{ id: "north", model: "skarv", colour: "#2f7fc1", stops: ["aldanore", "narondo"], seq: ["aldanore", "narondo"], hulls: 4, cycle: 3840, offset: 0, legs: [] }]
    },
    {
      fares: { north: { narondo: 19 } },
      money: { gold: 0, silver: 58, copper: 7, balance: 5807 },
      passage: { ticket: "secret-ticket" }
    }
  );
  assert.equal(ferry.routes.length, 1);
  assert.equal(ferry.fares.north.narondo, 19);
  const ferryRaw = JSON.stringify(ferry);
  for (const forbidden of ["money", "balance", "passage", "5807", "secret-ticket"]) {
    assert.ok(!ferryRaw.includes(forbidden), `ferry leaked ${forbidden}`);
  }

  const airship = sanitizeAirshipData(
    { epoch: 0, offset: 0, cycle: 1560, model: "halcyne", fields: ["aldanore", "anarnore"] },
    {
      field: {
        field: "aldanore",
        fare: 30,
        boarding: { ship: "air-1", to: "anarnore", depart: 1798372000, grounded: true },
        departures: [{ k: "1", depart: 1798372000, arrive: 1798372600, to: "anarnore", ship: "air-1", grounded: true, island: "aldanore" }]
      },
      money: { balance: 9999 },
      passage: "private"
    },
    {
      field: {
        field: "anarnore",
        fare: 30,
        boarding: null,
        departures: [{ k: "2", depart: 1798372100, arrive: 1798372700, to: "aldanore", ship: "air-2", grounded: false, island: "anarnore" }]
      },
      money: { balance: 9999 }
    }
  );
  assert.equal(airship.weatherStatus, "grounded");
  assert.equal(airship.statusByField.aldanore.departures.length, 1);
  assert.equal(airship.statusByField.anarnore.departures.length, 1);
  const airRaw = JSON.stringify(airship);
  for (const forbidden of ["money", "balance", "passage", "9999", "private"]) {
    assert.ok(!airRaw.includes(forbidden), `airship leaked ${forbidden}`);
  }

  const shop = sanitizeShopData({
    restockHour: 4.41473014,
    prices: { hemp_seed: { price: 5, coins: 999 }, coffee_seed: { price: 8, coins: 888 } },
    shops: { "oceanside-store": { "e1-1": 1798361050, "e1-2": 1798361080, "e2-1": 1798361090 } }
  });
  assert.equal(shop.prices.hemp_seed, 5);
  assert.equal(shop.prices.coffee_seed, 8);
  assert.equal(shop.shops["oceanside-store"].soldCount, 3);
  assert.equal(shop.shops["oceanside-store"].shelfGroups.e1, 2);
  assert.equal(shop.shops["oceanside-store"].newestSoldAt, 1798361090);
  assert.ok(!JSON.stringify(shop).includes("coins"), "shop leaked coins");
});

test("fetch-live-state sanitizeDynamicVeins keeps allowlisted fields and computes stats", () => {
  const res = sanitizeDynamicVeins({
    "aldanore-t4": [
      { id: "aldanore-t4-vp4", x: 371.564, y: 12.904, z: 829.832, yaw: -1.69, depleted: true, stage: "bare", owner: "secretOwner", note: "private" },
      { id: "aldanore-t4-vp4", x: 371.564, y: 12.904, z: 829.832, yaw: -1.69, depleted: true, stage: "bare" }, // dedup keep latest
      { id: "aldanore-t4-vp13", x: 378.86, y: 12.47, z: 790.71, yaw: -1.68, depleted: true, stage: "soon" },
      { id: "aldanore-t4-vp19", x: 380.35, y: 11.43, z: 759.59, yaw: -1.38, depleted: true, stage: "fresh" }
    ],
    "helkanore-t1": [
      { id: "helkanore-t1-vp1", x: -4950.2, y: 5, z: -2350.8, yaw: 0.2, depleted: false, stage: 0 },
      { invalid: true }
    ]
  });

  assert.equal(res.dynamicVeinStats.tunnelsCovered, 2);
  assert.equal(res.dynamicVeinStats.total, 4);
  assert.equal(res.dynamicVeinStats.active, 1);
  assert.equal(res.dynamicVeinStats.depleted, 3);
  assert.equal(res.dynamicVeinStats.soon, 1);
  assert.deepEqual(res.dynamicVeinStats.byStage, { bare: 1, soon: 1, fresh: 1, 0: 1 });

  const vp4 = res.dynamicVeins["aldanore-t4"][0];
  assert.equal(vp4.depleted, true);
  assert.equal(vp4.depletedRaw, null);
  assert.equal(vp4.stage, "bare");
  assert.equal(vp4.x, 371.56);

  const raw = JSON.stringify(res);
  for (const forbidden of ["secretOwner", "private", "note", "owner"]) {
    assert.ok(!raw.includes(forbidden), `dynamicVeins leaked ${forbidden}`);
  }
});

test("fetch-live-state summarizeStructures deduplicates and strips text/URLs/owner/coords", () => {
  const ss = summarizeStructures(
    [
      { id: "s1", x: 100, z: 200, text: "PrivateShopPromo", owner: "alice" },
      { id: "s1", x: 100, z: 200, text: "Duplicate", owner: "alice" },
      { x: -4580.1, z: -1340.2, text: "IceSign" }
    ],
    [
      { x: 250, z: -100, owner: "bob", label: "CampBob" },
      { x: 250.2, z: -100.1, owner: "charlie" } // dedup by rounded (x, z) => 1 tent
    ],
    [
      { id: "b1", x: 3000, z: 2000, imageUrl: "https://evil.example/secret.png", title: "MyAd", owner: "dave" }
    ],
    {
      h1: { id: "h1", x: -415, z: 620, owner: "eve", label: "SecretHearth" },
      h2: { id: "h1", x: -415, z: 620, owner: "eve" }, // dedup by id => 1 hearth
      h3: { id: "h3", x: 3010, z: 2010, owner: "frank" }
    }
  );

  assert.equal(ss.signs, 2);
  assert.equal(ss.tents, 1);
  assert.equal(ss.billboards, 1);
  assert.equal(ss.hearths, 2);
  assert.equal(ss.byIsland.aldanore.signs, 1);
  assert.equal(ss.byIsland.aldanore.tents, 1);
  assert.equal(ss.byIsland.aldanore.hearths, 1);
  assert.equal(ss.byIsland.helkanore.signs, 1);
  assert.equal(ss.byIsland.anarnore.billboards, 1);
  assert.equal(ss.byIsland.anarnore.hearths, 1);

  const raw = JSON.stringify(ss);
  for (const forbidden of ["PrivateShopPromo", "IceSign", "CampBob", "SecretHearth", "https://evil.example/secret.png", "MyAd", "alice", "bob", "charlie", "dave", "eve", "frank", "-4580", "-415", "3000", "2000"]) {
    assert.ok(!raw.includes(forbidden), `structureSummary leaked ${forbidden}`);
  }
});

test("fetch-live-state sanitizeLotsData handles canonical claims map, numeric byCoord, and strips ALL PII", () => {
  // 1. Canonical IDs + claims map + ruleLimit
  const canonical = sanitizeLotsData({
    1: {
      maxLots: 10,
      lots: [
        { id: "aldanore-l1", x: 10, z: 20 },
        { id: "aldanore-l2", x: 40, z: 50 },
        { id: "aldanore-l3", x: 70, z: 80 }
      ],
      prices: { "aldanore-l1": 15000, "aldanore-l2": 8000, "aldanore-l3": 12000 },
      claims: {
        "aldanore-l1": { owner: "alice_secret", username: "Alice", money: 99999, balance: 88888 }
      }
    },
    6: {
      lots: [
        { id: "helkanore-l1", x: -4200, z: -1500, price: 48000 },
        { id: "helkanore-l2", x: -4150, z: -1510, price: 50000 }
      ],
      claims: {
        "helkanore-l1": { owner: "alice_secret" },
        "helkanore-l2": { member: "bob_secret", passage: "secret-pass" }
      }
    }
  });

  assert.equal(canonical.total, 5);
  assert.equal(canonical.claimed, 3);
  assert.equal(canonical.available, 2);
  assert.equal(canonical.uniqueOwners, 2);
  assert.equal(canonical.maxLotsPerOwner, 2);
  assert.equal(canonical.multiLotOwners, 1);
  assert.equal(canonical.ruleLimit, 10);
  assert.deepEqual(canonical.claimedIds, ["aldanore-l1", "helkanore-l2", "helkanore-l1"].sort());
  assert.equal(canonical.byIsland.aldanore.minAvailablePrice, 8000);
  assert.equal(canonical.byIsland.aldanore.maxAvailablePrice, 12000);
  assert.equal(canonical.byIsland.aldanore.avgAvailablePrice, 10000);
  assert.equal(canonical.byIsland.helkanore.available, 0);
  assert.equal(canonical.byIsland.helkanore.minAvailablePrice, null);
  assert.equal(canonical.byCoord, undefined);

  const canonRaw = JSON.stringify(canonical);
  for (const forbidden of ["alice_secret", "Alice", "bob_secret", "99999", "88888", "secret-pass", "\"owner\"", "\"username\"", "\"member\"", "\"money\"", "\"balance\"", "\"passage\""]) {
    assert.ok(!canonRaw.includes(forbidden), `sanitizeLotsData (canonical) leaked ${forbidden}`);
  }

  // 2. Numeric lot IDs + array claims => populates byCoord
  const numeric = sanitizeLotsData({
    7: {
      lots: [
        { id: 1681, x: 2423.8, z: -2946.2, price: 50000 },
        { id: 1682, x: 2401.2, z: -2990.7, price: 48900 }
      ],
      claims: [
        { lot_id: 1681, owner_id: "owner_777" }
      ]
    }
  });

  assert.equal(numeric.total, 2);
  assert.equal(numeric.claimed, 1);
  assert.equal(numeric.available, 1);
  assert.equal(numeric.uniqueOwners, 1);
  assert.equal(numeric.maxLotsPerOwner, 1);
  assert.equal(numeric.byCoord["2424,-2946"].claimed, true);
  assert.equal(numeric.byCoord["2424,-2946"].price, 50000);
  assert.equal(numeric.byCoord["2401,-2991"].claimed, false);
  assert.equal(numeric.byCoord["2401,-2991"].price, 48900);
  assert.ok(!JSON.stringify(numeric).includes("owner_777"), "numeric lots leaked owner_id");
});

test("lot map helpers size 28m plots and rank nearby landmarks", () => {
  assert.equal(lotHalfSize(784), 14);
  assert.equal(lotHalfSize(null), 14);

  const nearby = collectNearbyPlaces({
    lot: { x: 14, z: 794.9 },
    landmarks: [
      { id: "edda", name: "海滨商行（艾达）", short: "艾达商行", x: -104, z: 1051 },
      { id: "store", name: "升石货栈", short: "货栈仓库", x: 224, z: 989 }
    ],
    harbour: { x: -106.69, z: 1235.67 },
    tunnels: [{ id: "aldanore-t4", short: "T4", mouth: { x: 372, z: 864 } }],
    city: { x: 75.63, z: 1008.95, name: "主城" }
  });

  assert.ok(nearby.length >= 5);
  assert.equal(nearby[0].id, "city");
  assert.ok(nearby[0].dist < nearby[1].dist);
  assert.ok(nearby.some((p) => p.id === "city"));
  assert.ok(nearby.some((p) => p.id === "harbour"));

  const focus = focusBoundsAroundLot({ x: 14, z: 794.9, area: 784 }, nearby);
  assert.ok(focus.minX < 14 && focus.maxX > 14);
  assert.ok(focus.minZ < 794.9 && focus.maxZ > 794.9);
  assert.ok(focus.maxX - focus.minX >= 420);
  assert.ok(focus.maxZ - focus.minZ >= 420);
});

test("land recommendations skip claimed lots and prefer useful remaining plots", () => {
  const places = {
    city: { x: 75.63, z: 1008.95 },
    aldanoreHarbour: { x: -106.69, z: 1235.67 },
    store: { x: 224, z: 989 },
    edda: { x: -104, z: 1051 },
    saw: { x: 400, z: 969 },
    furnace: { x: 422, z: 934 },
    airfield: { x: 820, z: 1180 },
    catacomb: { x: -415, z: 620 },
    aldanoreMines: [
      { id: "aldanore-t1", short: "T1", x: 296, z: -112 },
      { id: "aldanore-t2", short: "T2", x: 116, z: -568 },
      { id: "aldanore-t3", short: "T3", x: -668, z: 360 },
      { id: "aldanore-t4", short: "T4", x: 372, z: 864 }
    ],
    anarnoreHarbour: { x: 2632.05, z: 1900.92 },
    cafe: { x: 2622, z: 1929 },
    town: { x: 2716.88, z: 2050.37 },
    roast: { x: 2702, z: 2158 },
    anarnoreAir: { x: 2812, z: 1960 },
    helkanoreHarbour: { x: -3893.86, z: -1692.98 },
    helkanoreMines: [
      { id: "helkanore-t2", short: "T2", x: -4232, z: -1736 },
      { id: "helkanore-t4", short: "T4", x: -4288, z: -1524 }
    ],
    narondoHarbour: { x: -877.48, z: -3071.17 },
    narondoMines: [{ id: "narondo-t1", short: "T1", x: -1676, z: -3696 }]
  };

  const lotsByIsland = {
    aldanore: [
      { id: "hub-near-store", x: 430, z: 900, y: 12 },
      { id: "cheap-near-city", x: 80, z: 980, y: 10 },
      { id: "cheap-near-t2", x: 100, z: -760, y: 6 },
      { id: "cheap-far", x: -300, z: -240, y: 15 },
      { id: "near-t3", x: -740, z: 390, y: 8 },
      { id: "near-t4-claimed", x: 390, z: 900, y: 8 },
      { id: "near-catacomb", x: -600, z: 720, y: 8 },
      { id: "near-air", x: 900, z: 1100, y: 10 },
      { id: "peak", x: 590, z: -210, y: 56 }
    ],
    anarnore: [
      { id: "anar-near-town", x: 2700, z: 2100, y: 8 },
      { id: "anar-far", x: 2517, z: 2748, y: 7 }
    ],
    helkanore: [{ id: "helka-near-t4", x: -4158, z: -1508, y: 6 }],
    narondo: [{ id: "naro-near-harbour", x: -1111, z: -3090, y: 6 }],
    "tol-lome": [{ id: "tol-claimed", x: 2424, z: -2946, y: 7 }]
  };

  const claimed = new Set(["near-t4-claimed", "cheap-near-city", "tol-claimed"]);
  const prices = {
    "hub-near-store": 18000,
    "cheap-near-city": 8000,
    "cheap-near-t2": 7600,
    "cheap-far": 8300,
    "near-t3": 13300,
    "near-t4-claimed": 42000,
    "near-catacomb": 22000,
    "near-air": 17900,
    peak: 11800,
    "anar-near-town": 9000,
    "anar-far": 10900,
    "helka-near-t4": 48500,
    "naro-near-harbour": 25600,
    "tol-claimed": 50000
  };

  const cards = buildLandRecommendations({
    lotsByIsland,
    getMarket: (lot) => ({ claimed: claimed.has(lot.id), price: prices[lot.id] ?? null }),
    places,
    islandAvailable: { helkanore: 1, "tol-lome": 0 },
    islandTotal: { helkanore: 5, "tol-lome": 2 }
  });

  const ids = cards.filter((c) => c.lot).map((c) => c.lot.id);
  assert.equal(new Set(ids).size, ids.length, "recommended lots must be unique");
  assert.ok(!ids.includes("near-t4-claimed"));
  assert.ok(!ids.includes("cheap-near-city"));
  assert.ok(!ids.includes("tol-claimed"));

  const byTier = Object.fromEntries(cards.map((c) => [c.tier, c]));
  assert.equal(byTier["主岛日常枢纽"].lot.id, "hub-near-store");
  assert.equal(byTier["1 金以内 · 主岛低预算"].lot.id, "cheap-far");
  assert.equal(byTier["矿工优选 · 距矿洞最近未售"].lot.id, "near-t3");
  assert.equal(byTier["刷本优选 · 距苍火墓窟最近未售"].lot.id, "near-catacomb");
  assert.equal(byTier["太阳岛入门 · 当前最近未售"].lot.id, "anar-near-town");
  assert.equal(byTier["高预算 · 冰岛稀缺未售"].lot.id, "helka-near-t4");
  assert.equal(byTier["火之石 · 低税率矿业中转"].lot.id, "naro-near-harbour");
  assert.equal(byTier["海景地标 · 主岛最高海拔未售"].lot.id, "peak");
  assert.equal(byTier["暮之岛 · 已售罄"].lot, null);
});

test("fetch-live-state sanitizeWaresData parses object/array shapes and strips ALL PII", () => {
  const fromMap = sanitizeWaresData({
    money: { balance: 99999 },
    bag: [{ item: "secret_sword" }],
    owner: "alice_secret",
    username: "Alice",
    items: {
      lantern: { buy: 42, sell: 68, stock: 3, coins: 123 },
      iron_ingot: { buyPrice: 5, sellPrice: 20, qty: 15 },
      rubber: { bid: 14, ask: 26, count: 2 }
    }
  });
  assert.equal(fromMap.rawCount, 3);
  assert.deepEqual(fromMap.items.lantern, { buy: 42, sell: 68, stock: 3 });
  assert.deepEqual(fromMap.items.iron_ingot, { buy: 5, sell: 20, stock: 15 });
  assert.deepEqual(fromMap.items.rubber, { buy: 14, sell: 26, stock: 2 });
  const rawMap = JSON.stringify(fromMap);
  for (const forbidden of ["money", "balance", "99999", "secret_sword", "alice_secret", "Alice", "coins", "owner", "username", "bag"]) {
    assert.ok(!rawMap.includes(forbidden), `sanitizeWaresData (map) leaked ${forbidden}`);
  }

  const fromArr = sanitizeWaresData({
    wares: [
      { id: "iron_plate", buy: 24, sell: 40, stock: 1, owner: "bob" },
      { item: "guestbook", buy: 18, price: 32 }
    ]
  });
  assert.equal(fromArr.rawCount, 2);
  assert.deepEqual(fromArr.items.iron_plate, { buy: 24, sell: 40, stock: 1 });
  assert.deepEqual(fromArr.items.guestbook, { buy: 18, sell: 32, stock: null });
  assert.ok(!JSON.stringify(fromArr).includes("bob"), "sanitizeWaresData (array) leaked owner");

  assert.equal(sanitizeWaresData({ error: "too_far" }), null);
});

test("evaluateCraftArbitrage computes break-even thresholds, wild hemp mode, and best profit rankings", () => {
  const paidRes = evaluateCraftArbitrage({
    productPrices: { lantern: 30, iron_plate: 28, tent: 145 },
    freeWildHemp: false
  });
  const paidById = Object.fromEntries(paidRes.rows.map((r) => [r.id, r]));

  // Lantern: 3 iron (15) + 1 hemp (6) = 21 break-even; at 30c -> netGain 9, perIronIngot (30-6)/3 = 8
  assert.equal(paidById.lantern.breakEvenPrice, 21);
  assert.equal(paidById.lantern.netGain, 9);
  assert.equal(paidById.lantern.perIronIngot, 8);

  // Pure iron goods (4 iron ingots = 20 break-even)
  assert.equal(paidById.iron_plate.breakEvenPrice, 20);
  assert.equal(paidById.iron_chain.breakEvenPrice, 20);
  assert.equal(paidById.iron_sign.breakEvenPrice, 20);
  assert.equal(paidById.iron_plate.netGain, 8);
  assert.equal(paidById.iron_plate.perIronIngot, 7);

  // Tent: 5 iron (25) + 18 hemp (108) + 2 log (2) = 135 break-even; at 145c -> netGain 10, perIronIngot (145-110)/5 = 7
  assert.equal(paidById.tent.breakEvenPrice, 135);
  assert.equal(paidById.tent.netGain, 10);
  assert.equal(paidById.tent.perIronIngot, 7);

  // Best rankings in paid mode: tent has highest netGain (10), lantern has highest perIronIngot (8)
  assert.equal(paidRes.bestNetGainId, "tent");
  assert.equal(paidRes.bestPerIronId, "lantern");
  assert.equal(paidRes.rows[0].id, "tent");

  // Wild hemp mode (hemp = 0)
  const wildRes = evaluateCraftArbitrage({
    productPrices: { lantern: 30, iron_plate: 28, tent: 145 },
    freeWildHemp: true
  });
  const wildById = Object.fromEntries(wildRes.rows.map((r) => [r.id, r]));
  assert.equal(wildById.lantern.breakEvenPrice, 15);
  assert.equal(wildById.lantern.netGain, 15);
  assert.equal(wildById.lantern.perIronIngot, 10);
  assert.equal(wildById.tent.breakEvenPrice, 27);
  assert.equal(wildById.tent.netGain, 118);
  assert.equal(wildRes.bestNetGainId, "tent");
  assert.equal(wildRes.bestPerIronId, "tent");
});

test("fetch-live-state classifyFetchError identifies 409_elsewhere and 403/500 errors", () => {
  const e409 = classifyFetchError(409, '{"error":"elsewhere"}');
  assert.equal(e409.code, "409_elsewhere");
  assert.ok(e409.message.includes("409"));

  const e403Signin = classifyFetchError(403, '{"error":"signin"}');
  assert.equal(e403Signin.code, "403_signin");

  const e403TwoFa = classifyFetchError(403, '{"error":"2fa"}');
  assert.equal(e403TwoFa.code, "403_2fa");

  const e403Cf = classifyFetchError(403, "<!DOCTYPE html><html>Cloudflare cf-challenge</html>");
  assert.equal(e403Cf.code, "403_cloudflare");

  const e500 = classifyFetchError(500, "Internal Server Error");
  assert.equal(e500.code, "http_500");
  assert.ok(e500.message.includes("500"));
});
