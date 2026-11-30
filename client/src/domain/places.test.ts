import { describe, expect, it } from "vitest";
import { createTask } from "./engine";
import { validateWorkspace } from "./transfer";
import {
  ARRIVAL_COOLDOWN_MS,
  addPlace,
  arrivalSpeech,
  arrivals,
  distanceMeters,
  googleMapsDirectionsUrl,
  nearGroups,
  parseCoordinates,
  removePlace,
  setTaskPlace,
  setTaskPlaceWhen,
  placeWhenOf,
  placesSnapshot,
  leavingSpeech,
  setTaskPlaceRemind,
  remindText,
  ringLines,
  setNotePlace,
  setNotePlaceWhen,
  setNotePlaceRepeat,
  noteOnceKey,
  updatePlace,
  leaveByMinute,
  type VisitState,
} from "./places";
import type { Task, Workspace } from "./types";

const NOW = "2026-10-27";
const BUNNINGS = { lat: -34.9331437, lng: 138.5754276 };
const CBD = { lat: -34.9285, lng: 138.6007 };

function task(title: string, extra: Partial<Task> = {}): Task {
  return createTask({ title, createdAt: `${NOW}T09:00:00`, ...extra }, NOW);
}
function base(tasks: Task[]): Workspace {
  return validateWorkspace({ version: 1, tasks, focus: null });
}
function withBunnings(tasks: Task[]) {
  const r = addPlace(base(tasks), { name: "Bunnings", ...BUNNINGS });
  expect(r.error).toBeNull();
  return { workspace: r.workspace, place: r.place! };
}

describe("places", () => {
  it("measures distance sensibly", () => {
    const d = distanceMeters(BUNNINGS, CBD);
    expect(d).toBeGreaterThan(2000);
    expect(d).toBeLessThan(3000);
  });

  it("reads coordinates and Google Maps links", () => {
    expect(parseCoordinates("-34.93, 138.58")).toEqual({
      lat: -34.93,
      lng: 138.58,
    });
    expect(
      parseCoordinates(
        "https://www.google.com/maps/place/Bunnings/@-34.9331,138.5754,17z"
      )
    ).toEqual({ lat: -34.9331, lng: 138.5754 });
    expect(
      parseCoordinates("https://maps.google.com/?q=-34.9331,138.5754")
    ).toEqual({ lat: -34.9331, lng: 138.5754 });
    expect(parseCoordinates("data=!3d-34.9331!4d138.5754")).toEqual({
      lat: -34.9331,
      lng: 138.5754,
    });
    expect(parseCoordinates("Bunnings")).toBeNull();
    expect(parseCoordinates("200, 10")).toBeNull();
  });

  it("builds directions from the saved Place coordinates and rejects invalid coordinates", () => {
    const { place } = withBunnings([]);
    expect(googleMapsDirectionsUrl(place)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=-34.933144%2C138.575428"
    );
    expect(googleMapsDirectionsUrl({ lat: 123, lng: 0 })).toBeNull();
  });

  it("refuses duplicate names and bad locations", () => {
    const { workspace } = withBunnings([]);
    expect(addPlace(workspace, { name: "bunnings", ...CBD }).error).toMatch(
      /already/
    );
    expect(addPlace(workspace, { name: "X", lat: 0, lng: 0 }).error).toMatch(
      /could not be read/
    );
    expect(addPlace(workspace, { name: " ", ...CBD }).error).toMatch(/name/);
  });

  it("sets and clears a task's place with history; removing a place keeps tasks", () => {
    const t = task("Buy screws");
    const { workspace, place } = withBunnings([t]);
    const placed = setTaskPlace(
      workspace.tasks[0],
      place.id,
      workspace.places!,
      NOW
    );
    expect(placed.placeId).toBe(place.id);
    expect(placed.history.at(-1)!.text).toBe("Place set: Bunnings.");
    const cleared = setTaskPlace(placed, null, workspace.places!, NOW);
    expect("placeId" in cleared).toBe(false);
    const w2 = removePlace({ ...workspace, tasks: [placed] }, place.id, NOW);
    expect(w2.places).toEqual([]);
    expect(w2.tasks).toHaveLength(1);
    expect("placeId" in w2.tasks[0]).toBe(false);
  });

  it("groups nearby tasks: chosen place first, then where you are, then nearest", () => {
    const { workspace, place } = withBunnings([]);
    const work = addPlace(workspace, { name: "Work", ...CBD });
    const places = work.workspace.places!;
    const tasks = [
      { ...task("Buy screws"), placeId: place.id },
      { ...task("Print forms"), placeId: work.place!.id },
      { ...task("Done one", { state: "done" }), placeId: place.id },
    ];
    const atWork = nearGroups(tasks, places, { ...CBD, accuracy: 20 }, null);
    expect(atWork.map(g => [g.place.name, g.here])).toEqual([
      ["Work", true],
      ["Bunnings", false],
    ]);
    expect(atWork[1].tasks.map(t => t.title)).toEqual(["Buy screws"]);
    const chosen = nearGroups(
      tasks,
      places,
      { ...CBD, accuracy: 20 },
      place.id
    );
    expect(chosen[0].place.name).toBe("Bunnings");
    expect(chosen[0].here).toBe(true);
    expect(
      nearGroups(tasks, places, null, null).map(g => g.place.name)
    ).toEqual(["Bunnings", "Work"]);
  });

  it("rings once per visit, not at the edge, and not again within 30 minutes", () => {
    const { workspace, place } = withBunnings([]);
    const places = workspace.places!;
    const tasks = [{ ...task("Buy screws"), placeId: place.id }];
    let state: VisitState = {};
    const at = (
      p: { lat: number; lng: number },
      accuracy: number,
      ms: number
    ) => {
      const r = arrivals(state, places, tasks, { ...p, accuracy }, ms);
      state = r.state;
      return r.arrived.map(a => a.place.name);
    };
    expect(at(CBD, 20, 0)).toEqual([]);
    expect(at(BUNNINGS, 20, 1000)).toEqual(["Bunnings"]);
    expect(at(BUNNINGS, 20, 2000)).toEqual([]); // still there
    expect(
      at({ lat: BUNNINGS.lat + 0.0017, lng: BUNNINGS.lng }, 20, 3000)
    ).toEqual([]); // edge, ~190 m
    expect(at(CBD, 20, 4000)).toEqual([]); // left
    expect(at(BUNNINGS, 20, 5000)).toEqual([]); // back too soon
    expect(at(CBD, 20, 6000)).toEqual([]);
    expect(at(BUNNINGS, 20, 6000 + ARRIVAL_COOLDOWN_MS)).toEqual(["Bunnings"]);
    // A vague reading is ignored entirely.
    expect(
      arrivals({}, places, tasks, { ...BUNNINGS, accuracy: 5000 }, 0).arrived
    ).toEqual([]);
    // No open tasks there: no ring.
    expect(
      arrivals({}, places, [], { ...BUNNINGS, accuracy: 10 }, 0).arrived
    ).toEqual([]);
  });

  it("speaks a short arrival line", () => {
    const { place } = withBunnings([]);
    expect(arrivalSpeech(place, ["Buy screws"])).toBe(
      "You're at Bunnings. One thing here: Buy screws."
    );
    expect(arrivalSpeech(place, ["A", "B", "C", "D"])).toBe(
      "You're at Bunnings. 4 things here: A, B, C, and 1 more."
    );
  });

  it("an optional travel allowance gives Leave by; none means nothing shows", () => {
    const t = task("Buy screws");
    const { workspace, place } = withBunnings([t]);
    const linked = { ...workspace, tasks: [{ ...workspace.tasks[0], placeId: place.id }] };
    const at9 = 9 * 60;
    expect(leaveByMinute(linked, linked.tasks[0], at9)).toBeNull();
    const set = updatePlace(linked, place.id, { travelMinutes: 20 });
    expect(set.places![0].travelMinutes).toBe(20);
    expect(leaveByMinute(set, set.tasks[0], at9)).toBe(at9 - 20);
    expect(leaveByMinute(set, set.tasks[0], null)).toBeNull();
    expect(leaveByMinute(set, t, at9)).toBeNull();
    // Saves and loads; clearing removes the key.
    const loaded = validateWorkspace(JSON.parse(JSON.stringify(set)));
    expect(loaded.places![0].travelMinutes).toBe(20);
    const cleared = updatePlace(set, place.id, { travelMinutes: null });
    expect("travelMinutes" in cleared.places![0]).toBe(false);
    expect(() => validateWorkspace(JSON.parse(JSON.stringify({ ...set, places: [{ ...set.places![0], travelMinutes: 0 }] })))).toThrow();
  });

  it("saves and loads places and task links; old records stay unchanged", () => {
    const t = task("Buy screws");
    const { workspace, place } = withBunnings([t]);
    const placed = {
      ...workspace,
      tasks: [{ ...workspace.tasks[0], placeId: place.id }],
    };
    const loaded = validateWorkspace(JSON.parse(JSON.stringify(placed)));
    expect(loaded.places).toEqual([place]);
    expect(loaded.tasks[0].placeId).toBe(place.id);
    // A workspace without places has no places key at all.
    expect("places" in base([t])).toBe(false);
    // Links to a missing place are dropped, the task is kept.
    const orphan = JSON.parse(JSON.stringify({ ...placed, places: [] }));
    const reloaded = validateWorkspace(orphan);
    expect(reloaded.tasks).toHaveLength(1);
    expect("placeId" in reloaded.tasks[0]).toBe(false);
    // Extra or bad place fields are refused.
    const bad = JSON.parse(JSON.stringify(placed));
    bad.places[0].lat = 123;
    expect(() => validateWorkspace(bad)).toThrow();
  });

  it("rings leaving tasks as you go, arrival tasks as you come, each once per 30 minutes", () => {
    const { workspace, place } = withBunnings([task("Buy screws"), task("Return trolley")]);
    const [a, b] = workspace.tasks.map(t => setTaskPlace(t, place.id, workspace.places!));
    const leaveTask = setTaskPlaceWhen(b, "leave", `${NOW}T10:00:00`);
    expect(placeWhenOf(leaveTask)).toBe("leave");
    expect(leaveTask.history.at(-1)!.text).toBe("Place reminder: as I leave.");
    const tasks = [a, leaveTask];
    const places = workspace.places!;
    const far = { lat: BUNNINGS.lat + 0.02, lng: BUNNINGS.lng, accuracy: 10 };
    const at = { ...BUNNINGS, accuracy: 10 };
    let r = arrivals({}, places, tasks, at, 0);
    expect(r.arrived.map(x => x.tasks.map(t => t.title))).toEqual([["Buy screws"]]);
    expect(r.left).toEqual([]);
    r = arrivals(r.state, places, tasks, far, 60_000);
    expect(r.left.map(x => x.tasks.map(t => t.title))).toEqual([["Return trolley"]]);
    expect(leavingSpeech(place, r.left[0].tasks.map(t => t.title))).toBe("Leaving Bunnings. Before you go: Return trolley.");
    // Back in and out again within 30 minutes: quiet.
    r = arrivals(r.state, places, tasks, at, 120_000);
    r = arrivals(r.state, places, tasks, far, 180_000);
    expect(r.arrived).toEqual([]);
    expect(r.left).toEqual([]);
    r = arrivals(r.state, places, tasks, at, ARRIVAL_COOLDOWN_MS + 200_000);
    r = arrivals(r.state, places, tasks, far, ARRIVAL_COOLDOWN_MS + 260_000);
    expect(r.left).toHaveLength(1);
  });

  it("keeps the leaving choice through save and load, and drops it with the place", () => {
    const { workspace, place } = withBunnings([task("Return trolley")]);
    const t = setTaskPlaceWhen(setTaskPlace(workspace.tasks[0], place.id, workspace.places!), "leave");
    const loaded = validateWorkspace(JSON.parse(JSON.stringify({ ...workspace, tasks: [t] })));
    expect(loaded.tasks[0].placeWhen).toBe("leave");
    const unplaced = setTaskPlace(t, null, workspace.places!);
    expect("placeWhen" in unplaced).toBe(false);
    // Without a place, leave is meaningless; a stray value is ignored or refused.
    expect(setTaskPlaceWhen(unplaced, "leave")).toBe(unplaced);
    const bad = JSON.parse(JSON.stringify({ ...workspace, tasks: [{ ...t, placeWhen: "soon" }] }));
    expect(() => validateWorkspace(bad)).toThrow();
    const removed = removePlace(validateWorkspace(JSON.parse(JSON.stringify({ ...workspace, tasks: [t] }))), place.id);
    expect("placeWhen" in removed.tasks[0]).toBe(false);
  });

  it("gives the phone places, open task titles and quiet hours, never under 100 m", () => {
    const { workspace, place } = withBunnings([task("Buy screws"), task("Old", { state: "done" } as Partial<Task>)]);
    const tasks = workspace.tasks.map(t => setTaskPlace(t, place.id, workspace.places!));
    const snap = placesSnapshot({ ...workspace, tasks }, { on: true, from: "21:00", to: "07:00" });
    expect(snap.version).toBe(1);
    expect(snap.places).toHaveLength(1);
    const entry = snap.places[0];
    expect(entry.radius).toBeGreaterThanOrEqual(100);
    expect(entry.arrive.titles).toEqual(["Buy screws"]);
    expect(entry.arrive.firstTaskId).toBe(tasks[0].id);
    expect(entry.leave).toEqual({ count: 0, titles: [], firstTaskId: null, notes: [] });
    expect(snap.quietHours).toEqual({ on: true, from: "21:00", to: "07:00" });
    // Nothing else from the workspace goes to the phone.
    expect(Object.keys(entry).sort()).toEqual(["arrive", "id", "lat", "leave", "lng", "name", "radius"]);
  });

  it("one task can ring both ways, each with its own Remind me line; lines survive save and load", () => {
    const { workspace, place } = withBunnings([task("Shed shelving")]);
    let t = setTaskPlace(workspace.tasks[0], place.id, workspace.places!);
    t = setTaskPlaceWhen(t, "both", `${NOW}T10:00:00`);
    expect(t.history.at(-1)!.text).toBe("Place reminder: when I arrive and as I leave.");
    t = setTaskPlaceRemind(t, "arrive", "get 40 mm screws");
    t = setTaskPlaceRemind(t, "leave", "check the trolley is back");
    expect(remindText(t, "arrive")).toBe("get 40 mm screws");
    expect(remindText(t, "leave")).toBe("check the trolley is back");
    const loaded = validateWorkspace(JSON.parse(JSON.stringify({ ...workspace, tasks: [t] })));
    expect(loaded.tasks[0].placeWhen).toBe("both");
    expect(loaded.tasks[0].placeRemind).toEqual({ arrive: "get 40 mm screws", leave: "check the trolley is back" });
    const snap = placesSnapshot(loaded, { on: false, from: "22:00", to: "07:00" });
    expect(snap.places[0].arrive.titles).toEqual(["get 40 mm screws"]);
    expect(snap.places[0].leave.titles).toEqual(["check the trolley is back"]);
    // Clearing a line falls back to the title; clearing both drops the field.
    t = setTaskPlaceRemind(setTaskPlaceRemind(t, "arrive", "  "), "leave", "");
    expect(remindText(t, "arrive")).toBe("Shed shelving");
    expect("placeRemind" in t).toBe(false);
    // Bad lines are refused on load; lines go with the place.
    const bad = JSON.parse(JSON.stringify({ ...workspace, tasks: [{ ...loaded.tasks[0], placeRemind: { arrive: "x".repeat(121) } }] }));
    expect(() => validateWorkspace(bad)).toThrow();
    const unplaced = setTaskPlace(loaded.tasks[0], null, workspace.places!);
    expect("placeRemind" in unplaced).toBe(false);
    expect("placeWhen" in unplaced).toBe(false);
  });

  it("both-ways tasks ring arriving and leaving; lines are what the notice says", () => {
    const { workspace, place } = withBunnings([task("Shed shelving")]);
    let t = setTaskPlaceWhen(setTaskPlace(workspace.tasks[0], place.id, workspace.places!), "both");
    t = setTaskPlaceRemind(t, "arrive", "get screws");
    const places = workspace.places!;
    const at = { ...BUNNINGS, accuracy: 10 };
    const far = { lat: BUNNINGS.lat + 0.02, lng: BUNNINGS.lng, accuracy: 10 };
    let r = arrivals({}, places, [t], at, 0);
    expect(ringLines(r.arrived[0], "arrive")).toEqual(["get screws"]);
    r = arrivals(r.state, places, [t], far, 60_000);
    expect(ringLines(r.left[0], "leave")).toEqual(["Shed shelving"]);
  });

  it("a note can have a place, stays a note, rings once by default, and goes with the place", () => {
    const { workspace, place } = withBunnings([]);
    const note = {
      id: "note-1",
      date: NOW,
      text: "Ask about the bulk discount\nthey said Tuesday",
      createdAt: "2026-11-30T01:00:00.000Z",
      updatedAt: "2026-11-30T01:00:00.000Z",
    };
    const placed = setNotePlace(note, place.id, workspace.places!, "2026-11-30T02:00:00.000Z");
    expect(placed.placeId).toBe(place.id);
    expect(placed.placeRepeat).toBeUndefined();
    const ws = { ...workspace, dailyLog: [placed] };
    const loaded = validateWorkspace(JSON.parse(JSON.stringify(ws)));
    expect(loaded.dailyLog![0].placeId).toBe(place.id);
    expect(loaded.tasks).toHaveLength(0);
    const at = { ...BUNNINGS, accuracy: 10 };
    const rang = new Set<string>();
    const allowed = (n: typeof placed, k: "arrive" | "leave") => n.placeRepeat === "every" || !rang.has(noteOnceKey(n, k));
    const r = arrivals({}, workspace.places!, [], at, 0, loaded.dailyLog, allowed);
    expect(ringLines(r.arrived[0], "arrive")).toEqual(["Ask about the bulk discount"]);
    rang.add(noteOnceKey(loaded.dailyLog![0], "arrive"));
    const again = arrivals({}, workspace.places!, [], at, ARRIVAL_COOLDOWN_MS * 2, loaded.dailyLog, allowed);
    expect(again.arrived).toEqual([]);
    // "every" rings every visit; editing re-arms a once note (new updatedAt).
    const every = setNotePlaceRepeat(placed, "every", "2026-11-30T03:00:00.000Z");
    expect(every.placeRepeat).toBe("every");
    expect(noteOnceKey(every, "arrive")).not.toBe(noteOnceKey(placed, "arrive"));
    expect(setNotePlaceWhen(placed, "leave").placeWhen).toBe("leave");
    // Snapshot: notes go to the phone separately from tasks (v8 phones ignore them).
    const snap = placesSnapshot({ ...workspace, dailyLog: [placed] }, { on: false, from: "22:00", to: "07:00" });
    expect(snap.places[0].arrive.count).toBe(0);
    expect(snap.places[0].arrive.notes).toEqual([
      { id: "note-1", text: "Ask about the bulk discount", once: true, key: noteOnceKey(placed, "arrive") },
    ]);
    // Removing the place keeps the note without a place.
    const removed = removePlace({ ...workspace, dailyLog: [placed] }, place.id);
    expect(removed.dailyLog![0].text).toBe(note.text);
    expect("placeId" in removed.dailyLog![0]).toBe(false);
    // A note pointing at a missing place loses the link on load.
    const orphan = validateWorkspace(JSON.parse(JSON.stringify({ ...workspace, places: [], dailyLog: [{ ...placed, placeWhen: "both" }] })));
    expect("placeId" in orphan.dailyLog![0]).toBe(false);
    expect("placeWhen" in orphan.dailyLog![0]).toBe(false);
    // Bad note place fields are refused.
    expect(() => validateWorkspace(JSON.parse(JSON.stringify({ ...ws, dailyLog: [{ ...placed, placeRepeat: "twice" }] })))).toThrow();
  });
  it("Near me shows notes under their place; a place with only notes still shows", () => {
    const { workspace, place } = withBunnings([]);
    const places = workspace.places!;
    const tasks = [{ ...task("Buy screws"), placeId: place.id }];
    const note = {
      id: "n1",
      date: NOW,
      text: "Check the paint aisle",
      createdAt: `${NOW}T09:00:00`,
      updatedAt: `${NOW}T09:00:00`,
    };
    // Without notes: unchanged, each group has an empty notes list.
    const plain = nearGroups(tasks, places, null, null);
    expect(plain.map(g => [g.place.name, g.notes.length])).toEqual([["Bunnings", 0]]);
    // Only a note at the place.
    const onlyNote = nearGroups([], places, null, null, [setNotePlace(note, place.id, places)]);
    expect(onlyNote.map(g => g.place.name)).toEqual(["Bunnings"]);
    expect(onlyNote[0].tasks).toEqual([]);
    expect(onlyNote[0].notes.map(n => n.id)).toEqual(["n1"]);
    // A note with no place adds no group.
    expect(nearGroups([], places, null, null, [note])).toEqual([]);
  });

  it("Edit: renames and moves a place, keeping its tasks linked; a bad spot is ignored", () => {
    const { workspace, place } = withBunnings([task("Buy screws")]);
    const tasks = workspace.tasks.map(t => setTaskPlace(t, place.id, workspace.places!));
    const moved = updatePlace({ ...workspace, tasks }, place.id, {
      name: "  Mum's ",
      spot: { lat: -34.99, lng: 138.52, address: "Kingston Park SA 5049" },
    });
    const p = moved.places![0];
    expect(p).toMatchObject({ id: place.id, name: "Mum's", lat: -34.99, lng: 138.52, address: "Kingston Park SA 5049", radius: place.radius });
    expect(moved.tasks[0].placeId).toBe(place.id);
    expect(validateWorkspace(JSON.parse(JSON.stringify(moved))).places![0].lat).toBe(-34.99);
    const bad = updatePlace(moved, place.id, { spot: { lat: Number.NaN, lng: 500, address: "x" } });
    expect(bad.places![0]).toMatchObject({ lat: -34.99, lng: 138.52, address: "Kingston Park SA 5049" });
  });

  it("Place reminders off: the phone gets no places, so it stops watching", () => {
    const { workspace, place } = withBunnings([task("Buy screws")]);
    const tasks = workspace.tasks.map(t => setTaskPlace(t, place.id, workspace.places!));
    const off = placesSnapshot({ ...workspace, tasks }, { on: true, from: "22:00", to: "07:00" }, false);
    expect(off.version).toBe(1);
    expect(off.places).toEqual([]);
    expect(off.quietHours).toEqual({ on: true, from: "22:00", to: "07:00" });
  });
});
