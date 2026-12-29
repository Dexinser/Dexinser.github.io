import type { AtlasModule } from "../types/world";
import { archipelagoModule } from "./archipelago";
import { catacombGuideModule } from "./catacombGuide";
import { extensionsModule } from "./extensions";
import { landAdvisorModule } from "./landAdvisor";
import { moneyGuideModule } from "./moneyGuide";
import { oreTrackerModule } from "./oreTracker";
import { sailingNavModule } from "./sailingNav";

/**
 * Central module registry.
 * Add new feature modules here.
 */
export const modules: AtlasModule[] = [
  oreTrackerModule,
  catacombGuideModule,
  landAdvisorModule,
  sailingNavModule,
  moneyGuideModule,
  archipelagoModule,
  extensionsModule
];
