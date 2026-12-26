import type { VeinRuntimeEntry } from "../types/world";
import {
  decodeShareHash as decodeRaw,
  encodeShareHash as encodeRaw
} from "./shareCore.mjs";

export interface DecodedShareSnapshot {
  entries: VeinRuntimeEntry[];
  sharedAt: number;
}

export function encodeShareHash(
  entries: VeinRuntimeEntry[],
  veinIndexById: Record<string, number>,
  now?: number
): string {
  return encodeRaw(entries, veinIndexById, now);
}

export function decodeShareHash(
  hash: string,
  veinIdByIndex: string[],
  now?: number
): DecodedShareSnapshot | null {
  return decodeRaw(hash, veinIdByIndex, now) as DecodedShareSnapshot | null;
}
