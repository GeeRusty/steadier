import type { View } from "./types";

/**
 * The bottom tabs (owner, 1 Dec 2026): Today · Calendar · Projects, then +.
 * Overview is folded into Today, All work is the folded section at the
 * bottom of Today, and the Pillars live on Projects.
 */
export interface MobileTab {
  key: "today" | "calendar" | "projects";
  view: View;
  label: string;
}

export const MOBILE_TABS: readonly MobileTab[] = [
  { key: "today", view: "attention", label: "Today" },
  { key: "calendar", view: "calendar", label: "Calendar" },
  { key: "projects", view: "projects", label: "Projects" },
];

export const MOBILE_QUICK_NAV_IDS = ["attention", "calendar", "projects"] as const satisfies readonly View[];
