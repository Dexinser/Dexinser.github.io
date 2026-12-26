import type { EntrySource, ParsedStateReport } from "../types/world";
import { parseWorldStateInput as parseRaw } from "./parserCore.mjs";

export interface ParseOptions {
  knownVeinIds: Iterable<string>;
  veinToTunnel?: Record<string, string>;
  coveredTunnels?: string[];
  allowEmptyInference?: boolean;
  now?: number;
  respawnMinutes?: number;
  source?: EntrySource;
}

export function parseWorldStateInput(rawInput: unknown, options: ParseOptions): ParsedStateReport {
  return parseRaw(rawInput, options) as ParsedStateReport;
}
