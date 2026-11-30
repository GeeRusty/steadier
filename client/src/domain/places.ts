/**
 * Places and location reminders (v2.7).
 *
 * A place is a saved spot ("Bunnings", "Work") with an arrival distance.
 * Tasks can belong to one place. While Steadier is open, the device's
 * position is compared with saved places to remind once per visit. The
 * live position is only ever held in memory on the device.
 */
import { adelaideTimestamp } from "../../../shared/time";
import type { DailyLogEntry, Place, PlaceRemind, Task, Workspace } from "./types";

export const MAX_PLACES = 50;
export const MIN_RADIUS = 50;
export const MAX_RADIUS = 2000;
export const DEFAULT_RADIUS = 150;
/** Readings vaguer than this are ignored for arrivals. */
export const MAX_USEFUL_ACCURACY = 1000;
/** A place cannot ring again within this time, even after leaving. */
export const ARRIVAL_COOLDOWN_MS = 30 * 60_000;

export interface Position {
  lat: number;
  lng: number;
  /** Metres (95% radius as reported by the device). */
  accuracy: number;
}

function stampFor(now?: string): string {
  return now === undefined
    ? adelaideTimestamp()
    : `${now.slice(0, 10)}T12:00:00`;
}
/** Note timestamps are instants (ISO), like the Daily Log's own. */
function instantFor(now?: string): string {
  return now ?? new Date().toISOString();
}
function freshId(): string {
  return `place-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function placesOf(workspace: Workspace): Place[] {
  return workspace.places ?? [];
}

/** Great-circle distance in metres. */
export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function describeDistance(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  if (metres < 10_000) return `${(metres / 1000).toFixed(1)} km`;
  return `${Math.round(metres / 1000)} km`;
}

function validCoordinates(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Build a Google Maps directions URL for a saved place without duplicating its address. */
export function googleMapsDirectionsUrl(
  place: Pick<Place, "lat" | "lng">
): string | null {
  if (!validCoordinates(place.lat, place.lng)) return null;
  const destination = encodeURIComponent(`${place.lat},${place.lng}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

/**
 * Read coordinates from "-34.92, 138.60" or a Google Maps link
 * (…/@-34.92,138.60,17z, ?q=-34.92,138.60, or !3d-34.92!4d138.60).
 */
export function parseCoordinates(
  text: string
): { lat: number; lng: number } | null {
  const t = text.trim();
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i,
    /^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const pattern of patterns) {
    const m = t.match(pattern);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (validCoordinates(lat, lng)) return { lat, lng };
  }
  return null;
}

export function clampRadius(radius: number): number {
  if (!Number.isFinite(radius)) return DEFAULT_RADIUS;
  return Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, Math.round(radius)));
}

export type PlaceResult =
  | { workspace: Workspace; place: Place; error: null }
  | { workspace: Workspace; place: null; error: string };

export function addPlace(
  workspace: Workspace,
  input: {
    name: string;
    address?: string;
    lat: number;
    lng: number;
    radius?: number;
  }
): PlaceResult {
  const name = input.name.trim().slice(0, 120);
  const places = placesOf(workspace);
  if (!name) return { workspace, place: null, error: "Give the place a name." };
  if (!validCoordinates(input.lat, input.lng))
    return {
      workspace,
      place: null,
      error: "That location could not be read.",
    };
  if (places.length >= MAX_PLACES)
    return {
      workspace,
      place: null,
      error: `You can save up to ${MAX_PLACES} places.`,
    };
  if (places.some(p => p.name.toLowerCase() === name.toLowerCase()))
    return {
      workspace,
      place: null,
      error: `You already have a place called ${name}.`,
    };
  const place: Place = {
    id: freshId(),
    name,
    address: (input.address ?? "").trim().slice(0, 300),
    lat: Math.round(input.lat * 1e6) / 1e6,
    lng: Math.round(input.lng * 1e6) / 1e6,
    radius: clampRadius(input.radius ?? DEFAULT_RADIUS),
  };
  return {
    workspace: { ...workspace, places: [...places, place] },
    place,
    error: null,
  };
}

export function updatePlace(
  workspace: Workspace,
  placeId: string,
  changes: Partial<Pick<Place, "name" | "radius">> & {
    travelMinutes?: number | null;
    /** Move the place (Edit, 2026-11-30). Tasks and notes keep their link. */
    spot?: { lat: number; lng: number; address: string };
  }
): Workspace {
  const spot = changes.spot;
  const move =
    spot &&
    Number.isFinite(spot.lat) &&
    Number.isFinite(spot.lng) &&
    Math.abs(spot.lat) <= 90 &&
    Math.abs(spot.lng) <= 180
      ? { lat: spot.lat, lng: spot.lng, address: spot.address.trim().slice(0, 300) }
      : {};
  return {
    ...workspace,
    places: placesOf(workspace).map(p =>
      p.id !== placeId
        ? p
        : {
            ...p,
            ...(changes.name !== undefined && changes.name.trim()
              ? { name: changes.name.trim().slice(0, 120) }
              : {}),
            ...(changes.radius !== undefined
              ? { radius: clampRadius(changes.radius) }
              : {}),
            ...move,
          }
    ).map(p => {
      if (p.id !== placeId || changes.travelMinutes === undefined) return p;
      const { travelMinutes: _old, ...rest } = p;
      const minutes = changes.travelMinutes;
      return minutes && minutes > 0
        ? { ...rest, travelMinutes: Math.min(TRAVEL_MINUTE_CHOICES[TRAVEL_MINUTE_CHOICES.length - 1], Math.round(minutes)) }
        : rest;
    }),
  };
}

/** Choices for "Allow to get there" on a saved place (minutes). */
export const TRAVEL_MINUTE_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const;

/**
 * "Leave by" for a booked task at a place with a travel allowance: the start
 * minus the allowance. Null when the task has no place, the place has no
 * allowance, or the task has no booked start. No distance estimate is made.
 */
export function leaveByMinute(workspace: Workspace, task: Task, start: number | null): number | null {
  if (start === null || !task.placeId) return null;
  const place = placesOf(workspace).find(p => p.id === task.placeId);
  if (!place?.travelMinutes) return null;
  return Math.max(0, start - place.travelMinutes);
}

/** Remove a place; its tasks are kept and simply lose the place. */
export function removePlace(
  workspace: Workspace,
  placeId: string,
  now?: string
): Workspace {
  const place = placesOf(workspace).find(p => p.id === placeId);
  if (!place) return workspace;
  const stamp = stampFor(now);
  return {
    ...workspace,
    places: placesOf(workspace).filter(p => p.id !== placeId),
    tasks: workspace.tasks.map(task => {
      if (task.placeId !== placeId) return task;
      const { placeId: _drop, placeWhen: _when, placeRemind: _remind, ...rest } = task;
      return {
        ...rest,
        updatedAt: stamp,
        history: [
          ...task.history,
          { at: stamp, text: `Place ${place.name} was removed; task kept.` },
        ],
      };
    }),
    ...(workspace.dailyLog
      ? {
          dailyLog: workspace.dailyLog.map(note =>
            note.placeId === placeId ? { ...withoutNotePlace(note), updatedAt: stamp } : note
          ),
        }
      : {}),
  };
}

function withoutNotePlace(note: DailyLogEntry): DailyLogEntry {
  const { placeId: _p, placeWhen: _w, placeRepeat: _r, ...rest } = note;
  return rest;
}

/** Set or clear a task's place, with a history line. */
export function setTaskPlace(
  task: Task,
  placeId: string | null,
  places: Place[],
  now?: string
): Task {
  if ((task.placeId ?? null) === placeId) return task;
  const stamp = stampFor(now);
  const place = placeId ? places.find(p => p.id === placeId) : undefined;
  if (placeId && !place) return task;
  const { placeId: _old, placeWhen, placeRemind, ...rest } = task;
  return {
    ...rest,
    ...(place ? { placeId: place.id } : {}),
    ...(place && placeWhen ? { placeWhen } : {}),
    ...(place && placeRemind ? { placeRemind } : {}),
    updatedAt: stamp,
    history: [
      ...task.history,
      {
        at: stamp,
        text: place ? `Place set: ${place.name}.` : "Place cleared.",
      },
    ],
  };
}

/** Drop task and note links to places that no longer exist (e.g. after a restore). */
export function prunePlaceLinks(workspace: Workspace): Workspace {
  const ids = new Set(placesOf(workspace).map(p => p.id));
  const stray = (id?: string) => !!id && !ids.has(id);
  const log = workspace.dailyLog;
  if (!workspace.tasks.some(t => stray(t.placeId)) && !log?.some(n => stray(n.placeId)))
    return workspace;
  return {
    ...workspace,
    tasks: workspace.tasks.map(t => {
      if (!stray(t.placeId)) return t;
      const { placeId: _drop, placeWhen: _when, placeRemind: _remind, ...rest } = t;
      return rest;
    }),
    ...(log ? { dailyLog: log.map(n => (stray(n.placeId) ? withoutNotePlace(n) : n)) } : {}),
  };
}

/** One crossing: arriving at a place, or leaving it. */
export type PlaceKind = "arrive" | "leave";
/** What a task or note is set to: one crossing, or both (2026-11-30). */
export type PlaceWhen = PlaceKind | "both";

export function placeWhenOf(item: { placeWhen?: "leave" | "both" }): PlaceWhen {
  return item.placeWhen === "leave" || item.placeWhen === "both" ? item.placeWhen : "arrive";
}

/** Whether a task or note rings on this crossing. */
export function ringsOn(item: { placeWhen?: "leave" | "both" }, kind: PlaceKind): boolean {
  const when = placeWhenOf(item);
  return when === "both" || when === kind;
}

const WHEN_HISTORY: Record<PlaceWhen, string> = {
  arrive: "Place reminder: when I arrive.",
  leave: "Place reminder: as I leave.",
  both: "Place reminder: when I arrive and as I leave.",
};

/** Ring on arrival (default), as you leave, or both; history notes the change. */
export function setTaskPlaceWhen(task: Task, when: PlaceWhen, now?: string): Task {
  if (!task.placeId || placeWhenOf(task) === when) return task;
  const stamp = stampFor(now);
  const { placeWhen: _old, ...rest } = task;
  return {
    ...rest,
    ...(when === "arrive" ? {} : { placeWhen: when }),
    updatedAt: stamp,
    history: [...task.history, { at: stamp, text: WHEN_HISTORY[when] }],
  };
}

/** Longest "Remind me to…" line (matches validation). */
export const PLACE_REMIND_MAX = 120;

/**
 * Set or clear one "Remind me to…" line. Lines for a crossing the task no
 * longer rings on are kept (so switching back restores them) but not shown.
 * Typing is not history-worthy; the editor autosaves.
 */
export function setTaskPlaceRemind(task: Task, kind: PlaceKind, text: string, now?: string): Task {
  if (!task.placeId) return task;
  const clean = text.slice(0, PLACE_REMIND_MAX);
  const current = task.placeRemind?.[kind] ?? "";
  if (clean === current) return task;
  const next: PlaceRemind = { ...(task.placeRemind ?? {}) };
  if (clean.trim()) next[kind] = clean;
  else delete next[kind];
  const { placeRemind: _old, ...rest } = task;
  return {
    ...rest,
    ...(next.arrive || next.leave ? { placeRemind: next } : {}),
    updatedAt: stampFor(now),
  };
}

/** The words a notice uses for a task: its "Remind me to…" line, else its title. */
export function remindText(task: Task, kind: PlaceKind): string {
  const line = task.placeRemind?.[kind]?.trim();
  return line ? line : task.title;
}

function isOpen(task: Task): boolean {
  return task.state !== "done";
}

export function openTasksAt(tasks: Task[], placeId: string): Task[] {
  return tasks.filter(t => t.placeId === placeId && isOpen(t));
}

/** Open tasks at a place that ring on this crossing. */
export function openTasksFor(tasks: Task[], placeId: string, kind: PlaceKind): Task[] {
  return openTasksAt(tasks, placeId).filter(t => ringsOn(t, kind));
}

// ---- Notes with a place (2026-11-30): a note stays a note. ----

/** Set or clear a note's place. Clearing also clears its when and repeat. */
export function setNotePlace(
  note: DailyLogEntry,
  placeId: string | null,
  places: Place[],
  now?: string
): DailyLogEntry {
  if ((note.placeId ?? null) === placeId) return note;
  if (placeId && !places.some(p => p.id === placeId)) return note;
  const base = withoutNotePlace(note);
  return {
    ...base,
    ...(placeId
      ? {
          placeId,
          ...(note.placeWhen ? { placeWhen: note.placeWhen } : {}),
          ...(note.placeRepeat ? { placeRepeat: note.placeRepeat } : {}),
        }
      : {}),
    updatedAt: instantFor(now),
  };
}

export function setNotePlaceWhen(note: DailyLogEntry, when: PlaceWhen, now?: string): DailyLogEntry {
  if (!note.placeId || placeWhenOf(note) === when) return note;
  const { placeWhen: _old, ...rest } = note;
  return { ...rest, ...(when === "arrive" ? {} : { placeWhen: when }), updatedAt: instantFor(now) };
}

/** "once" (default): rings on the next crossing, then stays quiet. "every": every visit. */
export function setNotePlaceRepeat(note: DailyLogEntry, repeat: "once" | "every", now?: string): DailyLogEntry {
  if (!note.placeId || (note.placeRepeat === "every") === (repeat === "every")) return note;
  const { placeRepeat: _old, ...rest } = note;
  return { ...rest, ...(repeat === "every" ? { placeRepeat: "every" as const } : {}), updatedAt: instantFor(now) };
}

export function notesAt(log: DailyLogEntry[] | undefined, placeId: string): DailyLogEntry[] {
  return (log ?? []).filter(n => n.placeId === placeId);
}

export function notesFor(log: DailyLogEntry[] | undefined, placeId: string, kind: PlaceKind): DailyLogEntry[] {
  return notesAt(log, placeId).filter(n => ringsOn(n, kind));
}

/**
 * Key for "once" memory on a device: editing the note (text, place, when,
 * repeat) changes updatedAt, which arms it again.
 */
export function noteOnceKey(note: DailyLogEntry, kind: PlaceKind): string {
  return `${note.id}|${note.updatedAt}|${kind}`;
}

/** Notice text for a note: its first line, trimmed. */
export function noteRemindText(note: DailyLogEntry): string {
  const first = note.text.split("\n").map(l => l.trim()).find(Boolean) ?? note.text.trim();
  return first.length > 160 ? `${first.slice(0, 159)}…` : first;
}

export interface NearGroup {
  place: Place;
  /** Metres from the device, when known. */
  distance: number | null;
  /** Within the arrival distance now (or chosen with "I'm at…"). */
  here: boolean;
  tasks: Task[];
  /** Notes with this place (2026-11-30); empty when no notes were given. */
  notes: DailyLogEntry[];
}

/**
 * Places that have open tasks or notes: the place you said you are at first,
 * then places you are at, then nearest first (alphabetical when unknown).
 */
export function nearGroups(
  tasks: Task[],
  places: Place[],
  position: Position | null,
  manualPlaceId: string | null,
  notes?: DailyLogEntry[]
): NearGroup[] {
  const groups = places
    .map(place => {
      const distance = position ? distanceMeters(position, place) : null;
      const here =
        place.id === manualPlaceId ||
        (distance !== null &&
          position !== null &&
          position.accuracy <= MAX_USEFUL_ACCURACY &&
          distance <= place.radius + Math.min(position.accuracy, place.radius));
      return { place, distance, here, tasks: openTasksAt(tasks, place.id), notes: notesAt(notes, place.id) };
    })
    .filter(g => g.tasks.length > 0 || g.notes.length > 0 || g.place.id === manualPlaceId);
  return groups.sort((a, b) => {
    if ((a.place.id === manualPlaceId) !== (b.place.id === manualPlaceId))
      return a.place.id === manualPlaceId ? -1 : 1;
    if (a.here !== b.here) return a.here ? -1 : 1;
    if (a.distance !== null && b.distance !== null)
      return a.distance - b.distance;
    if (a.distance !== null) return -1;
    if (b.distance !== null) return 1;
    return a.place.name.localeCompare(b.place.name);
  });
}

/** Per-place visit memory kept on the device. */
export interface VisitState {
  [placeId: string]: {
    inside: boolean;
    lastRang: number | null;
    /** Last leaving reminder (2026-11-29); absent in older saved state. */
    lastLeft?: number | null;
  };
}

export interface PlaceRing {
  place: Place;
  tasks: Task[];
  /** Notes at the place that ring on this crossing (2026-11-30). */
  notes: DailyLogEntry[];
}

/**
 * Compare a new reading with saved places. A place "arrives" when you go
 * from outside (or unknown) to inside it, it has open arrival tasks or
 * notes, and it has not rung on arrival in the last 30 minutes. It "leaves"
 * when you go from inside to clearly outside and it has open leaving tasks
 * or notes (same 30 minutes, counted separately). Leaving needs a clear
 * margin so standing at the edge does not ring repeatedly. A "once" note is
 * left out when noteAllowed says it has already rung on this device.
 */
export function arrivals(
  state: VisitState,
  places: Place[],
  tasks: Task[],
  position: Position,
  nowMs: number,
  notes: DailyLogEntry[] = [],
  noteAllowed: (note: DailyLogEntry, kind: PlaceKind) => boolean = () => true
): { state: VisitState; arrived: PlaceRing[]; left: PlaceRing[] } {
  if (
    !Number.isFinite(position.accuracy) ||
    position.accuracy > MAX_USEFUL_ACCURACY
  )
    return { state, arrived: [], left: [] };
  const next: VisitState = {};
  const arrived: PlaceRing[] = [];
  const left: PlaceRing[] = [];
  const cooled = (at: number | null | undefined) =>
    at === null || at === undefined || nowMs - at >= ARRIVAL_COOLDOWN_MS;
  const ringFor = (place: Place, kind: PlaceKind): PlaceRing => ({
    place,
    tasks: openTasksFor(tasks, place.id, kind),
    notes: notesFor(notes, place.id, kind).filter(n => noteAllowed(n, kind)),
  });
  for (const place of places) {
    const before = state[place.id] ?? { inside: false, lastRang: null };
    const slack = Math.min(position.accuracy, place.radius);
    const distance = distanceMeters(position, place);
    let inside = before.inside;
    if (!before.inside && distance <= place.radius + slack) inside = true;
    else if (before.inside && distance > place.radius * 1.5 + slack)
      inside = false;
    let lastRang = before.lastRang;
    let lastLeft = before.lastLeft ?? null;
    if (inside && !before.inside) {
      const ring = ringFor(place, "arrive");
      if ((ring.tasks.length || ring.notes.length) && cooled(lastRang)) {
        arrived.push(ring);
        lastRang = nowMs;
      }
    } else if (!inside && before.inside) {
      const ring = ringFor(place, "leave");
      if ((ring.tasks.length || ring.notes.length) && cooled(lastLeft)) {
        left.push(ring);
        lastLeft = nowMs;
      }
    }
    next[place.id] = { inside, lastRang, lastLeft };
  }
  return { state: next, arrived, left };
}

/** The lines a notice lists: tasks' Remind me lines (or titles), then notes. */
export function ringLines(ring: PlaceRing, kind: PlaceKind): string[] {
  return [
    ...ring.tasks.map(t => remindText(t, kind)),
    ...ring.notes.map(noteRemindText),
  ];
}

function spoken(lines: string[]): { one: boolean; list: string } {
  const names = lines.slice(0, 3);
  const more = lines.length > 3 ? `, and ${lines.length - 3} more` : "";
  return { one: lines.length === 1, list: `${names.join(", ")}${more}` };
}

export function arrivalSpeech(place: Place, lines: string[]): string {
  const { one, list } = spoken(lines);
  return one
    ? `You're at ${place.name}. One thing here: ${list}.`
    : `You're at ${place.name}. ${lines.length} things here: ${list}.`;
}

export function leavingSpeech(place: Place, lines: string[]): string {
  const { one, list } = spoken(lines);
  return one
    ? `Leaving ${place.name}. Before you go: ${list}.`
    : `Leaving ${place.name}. ${lines.length} things before you go: ${list}.`;
}

/** Android watches places at no less than this (its geofences are unreliable below). */
export const BACKGROUND_MIN_RADIUS = 100;
/** Android's own limit on watched places per app. */
export const BACKGROUND_MAX_PLACES = 100;
/** Task titles sent per place and kind; the notice shows the first few. */
const SNAPSHOT_TITLES = 6;

export interface SnapshotKind {
  /** Open tasks (v8 phones read count, titles and firstTaskId; tasks only). */
  count: number;
  /** Each task's "Remind me to…" line, else its title. */
  titles: string[];
  firstTaskId: string | null;
  /** Notes at the place (2026-11-30; APK v9 and later). */
  notes: { id: string; text: string; once: boolean; key: string }[];
}

export interface PlacesSnapshotEntry {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** The radius the phone watches: never under 100 m. */
  radius: number;
  arrive: SnapshotKind;
  leave: SnapshotKind;
}

export interface PlacesSnapshot {
  version: 1;
  places: PlacesSnapshotEntry[];
  quietHours: { on: boolean; from: string; to: string };
}

/**
 * What the phone needs to remind with Steadier closed: saved places, the
 * words for their open tasks and notes. Read only; nothing about the phone
 * goes back. The format stays version 1 so v8 phones keep working.
 */
export function placesSnapshot(
  workspace: Workspace,
  quietHours: { on: boolean; from: string; to: string },
  /** Notifications › Place reminders. Off sends no places, so the phone stops watching. */
  on = true
): PlacesSnapshot {
  const tasks = workspace.tasks;
  const pick = (placeId: string, kind: PlaceKind): SnapshotKind => {
    const open = openTasksFor(tasks, placeId, kind);
    return {
      count: open.length,
      titles: open.slice(0, SNAPSHOT_TITLES).map(t => remindText(t, kind).slice(0, 120)),
      firstTaskId: open[0]?.id ?? null,
      notes: notesFor(workspace.dailyLog, placeId, kind)
        .slice(0, SNAPSHOT_TITLES)
        .map(n => ({
          id: n.id,
          text: noteRemindText(n),
          once: n.placeRepeat !== "every",
          key: noteOnceKey(n, kind),
        })),
    };
  };
  return {
    version: 1,
    places: (on ? placesOf(workspace) : [])
      .slice(0, BACKGROUND_MAX_PLACES)
      .map(place => ({
        id: place.id,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        radius: Math.max(BACKGROUND_MIN_RADIUS, place.radius),
        arrive: pick(place.id, "arrive"),
        leave: pick(place.id, "leave"),
      })),
    quietHours: { ...quietHours },
  };
}
