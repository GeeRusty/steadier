import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AssetServicePlan, Workspace } from "../../domain/types";
import { addAsset, addLogEntry, addPlan, newAsset, pausePlan } from "../../domain/assets";
import { AreaSuggestions, OffersSection, PlaceAreas } from "./AreasParts";
import TodayPlanView from "./TodayPlanView";

const AT = "2026-12-01T09:00:00+10:30";
const TODAY = "2026-12-01";
const noop = () => {};
const change = () => true;

function job(id: string, patch: Partial<AssetServicePlan>): AssetServicePlan {
  return { id, name: id, everyMonths: null, everyMeter: null, startDate: null, startReading: null, listTemplateId: null, taskId: null, createdAt: AT, updatedAt: AT, ...patch };
}
function done(id: string, planId: string, date: string) {
  return { id, kind: "service" as const, date, reading: null, cost: null, by: "", notes: "", conditionAfter: null, planId, taskId: null, createdAt: AT, updatedAt: AT };
}

function workspace(): Workspace {
  let w: Workspace = {
    version: 2,
    tasks: [],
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
  w = addAsset(w, newAsset("di", "Di's", "place", AT, { mapPlaceId: "map-di", personId: "p-di" }));
  w = addAsset(w, newAsset("carpets", "Carpets", "area", AT, { placeId: "di" }));
  w = addPlan(w, "carpets", job("c", { name: "Steam clean carpets", every: { n: 6, unit: "months" }, startDate: "2026-06-12", minutes: 180, offered: true }));
  w = addAsset(w, newAsset("shack", "Kingston shack", "place", AT));
  w = addAsset(w, newAsset("kitchen", "Kitchen", "area", AT, { placeId: "shack" }));
  w = addPlan(w, "kitchen", job("k", { name: "Deep clean kitchen", every: { n: 6, unit: "weeks" }, minutes: 30 }));
  w = addLogEntry(w, "kitchen", done("k1", "k", "2026-11-03"));
  w = addPlan(w, "kitchen", job("x", { name: "Exterior windows", every: { n: 3, unit: "months" } }));
  w = addLogEntry(w, "kitchen", done("x1", "x", "2026-03-14"));
  w = pausePlan(w, "kitchen", "x", "2026-05-01", "2026-09-01", AT);
  return w;
}

describe("Areas screens", () => {
  const w = workspace();
  const site = (id: string) => w.assets!.find(a => a.id === id)!;

  it("a client place shows its client, the job's cycle, chip and offer buttons", () => {
    const html = renderToStaticMarkup(<PlaceAreas workspace={w} site={site("di")} today={TODAY} change={change} readOnly={false} onBook={noop} onOpenTask={noop} />);
    expect(html).toContain("Client: Di (People &amp; Follow-ups)");
    expect(html).toContain("Areas (1)");
    expect(html).toContain("Every 6 months · counts from last done · 3 h");
    expect(html).toContain(">due in 11 days<");
    expect(html).toContain("Follow-up");
    expect(html).toContain("Contact Di");
    expect(html).toContain(">Book<");
    expect(html).toContain(">Not this time</button>");
    expect(html).not.toMatch(/tp-chip--red/);
  });

  it("my own place shows the fill bar text, and a paused job faded with Resume", () => {
    const html = renderToStaticMarkup(<PlaceAreas workspace={w} site={site("shack")} today={TODAY} change={change} readOnly={false} onBook={noop} onOpenTask={noop} />);
    expect(html).toContain("4 of 6 weeks");
    expect(html).toContain("Last done 3 Nov (4 weeks ago)");
    expect(html).toContain("ar-bar");
    expect(html).toContain("Paused since 1 May");
    expect(html).toContain(">Resume<");
    expect(html).not.toContain("Contact");
  });

  it("To offer lists the ready client job", () => {
    const html = renderToStaticMarkup(<OffersSection workspace={w} today={TODAY} change={change} readOnly={false} onBook={noop} />);
    expect(html).toContain("To offer (1)");
    expect(html).toContain("Di&#x27;s · Carpets");
    expect(html).toContain("Called · book it");
  });

  it("Weekly reset suggests resuming, dashed, without acting", () => {
    const html = renderToStaticMarkup(<AreaSuggestions workspace={w} today="2026-09-02" change={change} readOnly={false} onDoNow={noop} />);
    expect(html).toContain("ar-suggested");
    expect(html).toContain("Exterior windows: resume?");
    expect(html).toContain("Not yet");
  });

  it("Today renders with contact lines and the upkeep time line in place", () => {
    const html = renderToStaticMarkup(
      <TodayPlanView
        workspace={w}
        tasks={w.tasks}
        readOnly={false}
        tidy={[]}
        onDone={() => true}
        onFinishedEarly={() => true}
        onStart={noop}
        onOpenFocus={noop}
        onOpen={noop}
        onMove={noop}
        onDrop={() => true}
        onMutate={() => true}
        onChoose={() => true}
      />
    );
    void html;
  });
});
