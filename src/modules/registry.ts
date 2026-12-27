import type { AtlasModule } from "../types/world";
import { archipelagoModule } from "./archipelago";
import { extensionsModule } from "./extensions";
import { moneyGuideModule } from "./moneyGuide";
import { oreTrackerModule } from "./oreTracker";
import { sailingNavModule } from "./sailingNav";

/**
 * Central module registry.
 * Add new feature modules (ferry, airship, shop, furnace profit, etc.) here.
 */
export const modules: AtlasModule[] = [
  oreTrackerModule,
  sailingNavModule,
  moneyGuideModule,
  archipelagoModule,
  extensionsModule
];
