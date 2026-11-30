import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { Pass } = vi.hoisted(() => ({
  Pass: ({ children }: { children?: unknown }) => children as never,
}));
vi.mock("../ui/dialog", () => ({
  Dialog: Pass,
  DialogContent: Pass,
  DialogTitle: Pass,
  DialogDescription: Pass,
}));
vi.mock("../ui/alert-dialog", () => ({
  AlertDialog: () => null,
  AlertDialogAction: Pass,
  AlertDialogCancel: Pass,
  AlertDialogContent: Pass,
  AlertDialogDescription: Pass,
  AlertDialogFooter: Pass,
  AlertDialogHeader: Pass,
  AlertDialogTitle: Pass,
}));
import TaskEditor, { NewPlaceBox, PlaceRemindInputs } from "./TaskEditor";
import PlaceResult from "./PlaceResult";
import { createTask } from "../../domain/engine";
import type { Place } from "../../domain/types";

// Some child components rely on the app's automatic JSX runtime.
(globalThis as { React?: typeof React }).React = React;

const place: Place = { id: "p1", name: "Bunnings", address: "", lat: -34.92, lng: 138.56, radius: 150 };

function editor(task: ReturnType<typeof createTask>, withAdd = true) {
  return renderToStaticMarkup(
    <TaskEditor
      task={task}
      tasks={[task]}
      projects={[]}
      onClose={() => {}}
      onSave={() => true}
      onAutosave={() => ({ accepted: true }) as never}
      autosaveCloud={{ active: false, status: "idle" as never, pending: false, revision: 0, lastSyncedAt: null }}
      onDone={() => true}
      onRead={() => {}}
      places={[place]}
      onAddPlace={withAdd ? () => ({ place: null, error: "x" }) : undefined}
    />
  );
}

describe("task Place field", () => {
  it("offers three choices and one optional Remind me line", () => {
    const html = editor({ ...createTask({ title: "Screws" }), placeId: "p1" });
    expect(html).toContain("When I arrive");
    expect(html).toContain("As I leave");
    expect(html).toMatch(/aria-pressed="false"[^>]*>Both</);
    expect(html).toContain("Remind me to… (optional)");
    expect(html).toContain('maxLength="120"');
    expect(html).toContain("New place…");
    expect(html).toContain("Shown in Near me, and reminds you when you arrive or leave.");
  });

  it("hides New place… when read only", () => {
    const html = editor({ ...createTask({ title: "Screws" }), placeId: "p1" }, false);
    expect(html).not.toContain("New place…");
  });

  it("shows two lines when Both", () => {
    const task = {
      ...createTask({ title: "Screws" }),
      placeId: "p1",
      placeWhen: "both" as const,
      placeRemind: { arrive: "get 40 mm screws", leave: "check the receipt" },
    };
    const html = renderToStaticMarkup(<PlaceRemindInputs draft={task} onChange={() => {}} />);
    expect(html).toContain("When I arrive, remind me to…");
    expect(html).toContain("As I leave, remind me to…");
    expect(html).toContain('value="get 40 mm screws"');
    expect(html).toContain('value="check the receipt"');
    expect(html).not.toContain("(optional)");
  });

  it("New place box has name, search, results and a held Save and use", () => {
    const html = renderToStaticMarkup(
      <NewPlaceBox
        onAddPlace={() => ({ place: null, error: "x" })}
        onUse={() => {}}
        onCancel={() => {}}
        initialResults={[
          {
            name: "Kingston Park",
            address: "Kingston Park, SA",
            lat: -35.03,
            lng: 138.51,
            suburb: "Kingston Park",
            state: "SA",
            stateName: "South Australia",
            postcode: "5049",
            area: "City of Holdfast Bay",
            distanceKm: 14,
          },
        ]}
      />
    );
    expect(html).toContain("Name");
    expect(html).toContain("Search an address or business");
    expect(html).toContain(">Search<");
    expect(html).toContain("Kingston Park · SA 5049");
    expect(html).toContain("City of Holdfast Bay, South Australia · 14 km away");
    expect(html).toMatch(/disabled=""[^>]*>Save and use</);
    expect(html).toContain("Cancel");
  });

  it("puts a business name before its suburb and marks the chosen result", () => {
    const html = renderToStaticMarkup(
      <PlaceResult
        active
        onChoose={() => {}}
        result={{ name: "Bunnings Mile End", address: "", lat: -34.92, lng: 138.57, suburb: "Mile End", state: "SA", postcode: "5031" }}
      />
    );
    expect(html).toContain("Bunnings Mile End — Mile End · SA 5031");
    expect(html).toContain('class="place-result active"');
    expect(html).toContain('aria-pressed="true"');
  });
});
