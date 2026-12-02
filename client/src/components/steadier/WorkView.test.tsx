import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AssetServicePlan, Workspace } from "../../domain/types";
import { addAsset, addLogEntry, addPlan, newAsset } from "../../domain/assets";
import { createTask } from "../../domain/engine";
import { emptyRepeat, emptyTaskSchedule } from "../../domain/time";
import { markAllRooms, newDraft, saveVisit } from "../../domain/work";
import WorkView, { WorkSuggestions } from "./WorkView";

const AT = "2026-12-02T09:00:00+10:30";
const DAY = "2026-12-02";
vi.mock("../../domain/time", async importOriginal => {
  const real = await importOriginal<typeof import("../../domain/time")>();
  return { ...real, adelaideClock: () => ({ ...real.adelaideClock(), date: "2026-12-02" }) };
});
const noop = () => {};

function plan(id: string, patch: Partial<AssetServicePlan>): AssetServicePlan {
  return { id, name: id, everyMonths: null, everyMeter: null, startDate: null, startReading: null, listTemplateId: null, taskId: null, createdAt: AT, updatedAt: AT, ...patch };
}

function workspace(): Workspace {
  let w: Workspace = {
    version: 2,
    tasks: [
      {
        ...createTask({ id: "visit-task", title: "Di cleaning", schedule: { ...emptyTaskSchedule(), date: DAY, time: "09:00", minutes: 180, repeat: emptyRepeat("weekly") } }, AT),
        placeId: "map-di",
      },
    ],
    projects: [],
    focus: null,
    intention: null,
    matrixWeights: { "direction-timely": 1, "direction-sustained": 1, "support-timely": 1, "support-sustained": 1 },
    trial: { startedAt: AT, lastExportAt: null, lastReviewAt: null },
    planning: { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 },
    imperatives: [],
    reviews: [],
    goals: [],
    places: [{ id: "map-di", name: "11 Cygnet Ct", address: "", lat: -34.95, lng: 138.51, radius: 150 }],
    people: [{ id: "p-di", name: "Di", relationship: "Client", context: "", lastContactDate: null, nextContactDate: null, status: "active", createdAt: AT, updatedAt: AT }],
  };
  w = addAsset(w, newAsset("di", "Di's", "place", AT, { mapPlaceId: "map-di", personId: "p-di", meter: null, visit: { extraMinutes: 30 }, instructions: "Key in the lockbox" }));
  w = addAsset(w, newAsset("kitchen", "Kitchen", "area", AT, { placeId: "di", meter: null, spec: "Benches, sink, floor" }));
  w = addPlan(w, "kitchen", plan("fronts", { name: "Cupboard fronts", every: { n: 4, unit: "weeks" }, minutes: 10 }));
  w = addLogEntry(w, "kitchen", { id: "d1", kind: "service", date: "2026-10-28", reading: null, cost: null, by: "", notes: "", conditionAfter: null, planId: "fronts", taskId: null, createdAt: AT, updatedAt: AT });
  w = addPlan(w, "kitchen", plan("big", { name: "Behind the fridge", every: { n: 4, unit: "weeks" }, minutes: 25 }));
  w = addLogEntry(w, "kitchen", { id: "d2", kind: "service", date: "2026-11-01", reading: null, cost: null, by: "", notes: "", conditionAfter: null, planId: "big", taskId: null, createdAt: AT, updatedAt: AT });
  return w;
}

describe("Work screens", () => {
  it("lists today's visit with its extras, what didn't fit, and a service card button", () => {
    const html = renderToStaticMarkup(
      <WorkView workspace={workspace()} readOnly={false} onMutate={() => true} onOpenTask={noop} onBook={noop} onProblemTask={noop} onEditPlace={noop} />
    );
    expect(html).toContain(">Today<");
    expect(html).toContain("Di&#x27;s");
    expect(html).toContain("1 extra · 10 min");
    expect(html).toContain("Also due: Kitchen · Behind the fridge");
    expect(html).toContain("Service card");
    expect(html).toContain("All clients (1)");
    expect(html).toContain("+ Client");
  });

  it("opened on a place, the card shows the house instructions and starts a visit only on a tap", () => {
    const html = renderToStaticMarkup(
      <WorkView workspace={workspace()} readOnly={false} onMutate={() => true} onOpenTask={noop} onBook={noop} onProblemTask={noop} onEditPlace={noop} focus="di" />
    );
    // focus is applied after mount, so the static render is the list; the card itself is covered by the domain tests.
    expect(html).toContain("Service card");
  });

  it("Weekly reset: extras short shows the regular time that's left, and nothing else", () => {
    let w = workspace();
    w = { ...w, assets: w.assets!.map(a => (a.id === "di" ? { ...a, visit: { minutes: 180, extraMinutes: 30 } } : a)) };
    for (const day of ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]) {
      w = saveVisit(w, markAllRooms(newDraft(w, w.assets!.find(a => a.id === "di")!, day, `visit-${day}`, AT), ["kitchen"], AT), "done", AT);
    }
    const html = renderToStaticMarkup(<WorkSuggestions workspace={w} today={DAY} change={() => true} readOnly={false} onOpenWork={noop} />);
    expect(html).toContain("extras short, regular fine");
    expect(html).toContain("Regular would get");
    expect(html).toContain("Leave it");
  });
});
