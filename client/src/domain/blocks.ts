/**
 * Blocks (2026-12-24, spec "Steadier time blocks and transitions"):
 * plain time blocks with three cues that work with the app closed, and a
 * one-line "where I was" note carried from one session of a block to the next.
 *
 * Blocks never touch the task record and have no state to answer for: a block
 * is coming up, on now, or past. There is deliberately no done, missed,
 * overdue or completion rate anywhere in this file. Times are Adelaide clock
 * times ("HH:MM"), so 8 am stays 8 am when daylight saving changes.
 */
import { buildCalendar } from "./calendarModel";
import { leaveByInstants, notificationSettings, inQuietHours } from "./notifications";
import { reminderInstants } from "./reminders";
import { ICONS, withIcon } from "./taskIcon";
import { aidSettings, fiveNow, quietSpans, stopFive } from "./timeAids";
import {
  adelaideClock,
  adelaideToInstant,
  daysBetween,
  formatTime,
  isDate,
  isTime,
  minutesToTime,
  shiftDays,
  timeToMinutes,
  weekdayOf,
} from "./time";
import type { Task, Workspace } from "./types";

// ---------------------------------------------------------------------------
// Records

export type BlockStrength = "gentle" | "normal" | "tough";
export type BlockColour = "blue" | "teal" | "sand" | "lilac" | "slate" | "peach";
export const BLOCK_COLOURS: readonly BlockColour[] = ["blue", "teal", "sand", "lilac", "slate", "peach"];
/** A small, plain set: a block's icon is a word picture, not a status. */
export const BLOCK_ICONS: readonly string[] = ICONS;

export interface BlockCueSettings {
  /** Minutes before the end for the heads-up; 0 = no heads-up. */
  headsUpMinutes: number;
  /** Cues are spoken in the phone's own voice. */
  spoken: boolean;
  /** "Work. 40 minutes left." every 15 min (blocks up to an hour) or 30 (longer). */
  timeLeft: boolean;
  strength: BlockStrength;
  /** Heads-up may come up to 3 minutes earlier; wording and buzz vary. */
  vary: boolean;
  /** The heads-up's job, e.g. "save and tidy the bench". Empty = none. */
  job: string;
  /** Cue even in quiet hours. */
  ignoreQuiet: boolean;
}

export interface TimeBlock {
  id: string;
  name: string;
  colour: BlockColour;
  icon: string | null;
  /** Adelaide clock time, "HH:MM". */
  start: string;
  minutes: number;
  /** Weekdays it repeats on (0 = Sunday). Empty = one day only (firstDate). */
  repeat: number[];
  firstDate: string;
  lastDate: string | null;
  linkedTaskId: string | null;
  linkedProjectId: string | null;
  cues: BlockCueSettings;
  /** Optional steps inside the block (at most 8), ticked per day. */
  steps: string[];
  /** What you get when you tap Done, e.g. "coffee". Shown and said at Done. */
  reward?: string;
  createdAt: string;
  updatedAt: string;
  /** Deleting a block that has notes retires it, so the notes survive. */
  retiredAt: string | null;
}

/** A change to one day only. Sliding writes these and leaves the block alone. */
export interface BlockDay {
  blockId: string;
  date: string;
  start?: string;
  minutes?: number;
  skipped?: boolean;
  /** Steps ticked today (indexes into the block's steps). */
  ticks?: number[];
  /** When you tapped Done today. Only ever set by you; nothing is shown when it isn't. */
  done?: string;
}

export interface BlockNote {
  id: string;
  blockId: string;
  date: string;
  text: string;
  source: "voice" | "typed";
  createdAt: string;
  clearedAt: string | null;
}

export type CueKind = "start" | "time-left" | "heads-up" | "stop" | "way-back";
export type CueResponse = "answered" | "skipped" | "none";

/** What a cue did. Kept 90 days; never summed into a score. */
export interface CueEvent {
  id: string;
  blockId: string;
  date: string;
  kind: CueKind;
  dueAt: string;
  firedAt: string | null;
  response: CueResponse;
}

/** What the phone last said about its cues (shown as "Cues are on, next at 10:50"). */
export interface BlockPhoneStatus {
  cuesOn: boolean;
  /** Why cues are off, in plain words, when they are. */
  reason: string | null;
  nextCueAt: string | null;
  reportedAt: string;
  /** The app (v14 on) plays the start, end and Just 5 min sounds itself. */
  chimes?: true;
}

/** Why a task went back to its zone's tray. Always optional; there is no "missed". */
export type TrayReason = "moved" | "blocked" | "not-today" | "done-early";
export const TRAY_REASONS: readonly TrayReason[] = ["moved", "blocked", "not-today", "done-early"];

/** A task sent back to its zone's tray. Kept 90 days; read as words, never a score. */
export interface TrayEvent {
  id: string;
  taskId: string;
  blockId: string;
  date: string;
  reason: TrayReason | null;
  at: string;
}

export interface BlocksStore {
  blocks: TimeBlock[];
  days: BlockDay[];
  notes: BlockNote[];
  cueEvents: CueEvent[];
  /** Back to tray (2026-12-27). Absent until the first one. */
  trayEvents?: TrayEvent[];
  /** Notes stay private from Claude and other AIs unless this is true. */
  shareNotesWithAI?: boolean;
  phone?: BlockPhoneStatus;
}

export const EMPTY_BLOCKS: BlocksStore = { blocks: [], days: [], notes: [], cueEvents: [] };
export const DEFAULT_CUES: BlockCueSettings = {
  headsUpMinutes: 10,
  spoken: true,
  timeLeft: false,
  strength: "normal",
  vary: false,
  job: "",
  ignoreQuiet: false,
};
export const BLOCK_NAME_LIMIT = 60;
export const BLOCK_NOTE_LIMIT = 300;
export const BLOCK_STEP_LIMIT = 8;
export const BLOCK_REWARD_LIMIT = 60;
export const CUE_EVENT_DAYS = 90;
/** Back-to-back: Start follows the note, or this long after Stop. */
export const BACK_TO_BACK_WAIT_MINUTES = 2;
/** No heads-up for blocks shorter than this (it would land on the start). */
export const HEADS_UP_MIN_BLOCK = 20;
export const STOP_REPEAT_MINUTES = 5;
export const MERGE_WINDOW_MINUTES = 2;
export const SUGGESTED_NAMES = ["Work", "Drive", "Home", "Rest"];

export function blocksOf(workspace: Pick<Workspace, "blocks">): BlocksStore {
  return workspace.blocks ?? EMPTY_BLOCKS;
}

// ---------------------------------------------------------------------------
// Validation (used on load and on every server change)

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function bad(message: string): never {
  throw new Error(`blocks: ${message}`);
}
function str(r: Json, key: string, max: number, allowEmpty = false): string {
  const v = r[key];
  if (typeof v !== "string" || v.length > max || (!allowEmpty && !v.trim())) bad(`${key} is not valid.`);
  return v;
}
function id(r: Json, key: string): string {
  const v = r[key];
  if (typeof v !== "string" || !ID.test(v)) bad(`${key} is not a valid id.`);
  return v;
}
function stamp(r: Json, key: string): string {
  const v = r[key];
  if (typeof v !== "string" || !STAMP.test(v)) bad(`${key} is not a time stamp.`);
  return v;
}
function optStamp(r: Json, key: string): string | null {
  return r[key] === null || r[key] === undefined ? null : stamp(r, key);
}
function date(r: Json, key: string): string {
  if (!isDate(r[key])) bad(`${key} is not a date.`);
  return r[key] as string;
}
function minutesField(v: unknown, min: number, max: number, name: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) bad(`${name} is not valid.`);
  return v;
}

function cuesField(v: unknown): BlockCueSettings {
  if (!isRecord(v)) bad("cue settings are missing.");
  const strength = v.strength;
  if (strength !== "gentle" && strength !== "normal" && strength !== "tough") bad("strength is not valid.");
  const bool = (key: string) => {
    if (typeof v[key] !== "boolean") bad(`${key} must be true or false.`);
    return v[key] as boolean;
  };
  return {
    headsUpMinutes: minutesField(v.headsUpMinutes, 0, 60, "headsUpMinutes"),
    spoken: bool("spoken"),
    timeLeft: bool("timeLeft"),
    strength,
    vary: bool("vary"),
    job: str(v, "job", 120, true),
    ignoreQuiet: bool("ignoreQuiet"),
  };
}

function blockField(v: unknown): TimeBlock {
  if (!isRecord(v)) bad("a block is not valid.");
  const colour = v.colour as BlockColour;
  if (!BLOCK_COLOURS.includes(colour)) bad("colour is not valid.");
  if (v.icon !== null && (typeof v.icon !== "string" || v.icon.length > 16)) bad("icon is not valid.");
  if (!isTime(v.start)) bad("start is not a time.");
  if (!Array.isArray(v.repeat) || v.repeat.some(d => typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 6))
    bad("repeat is not valid.");
  if (!Array.isArray(v.steps) || v.steps.length > BLOCK_STEP_LIMIT || v.steps.some(s => typeof s !== "string" || !s.trim() || s.length > 120))
    bad("steps are not valid.");
  const lastDate = v.lastDate === null ? null : date(v, "lastDate");
  const firstDate = date(v, "firstDate");
  if (lastDate && lastDate < firstDate) bad("lastDate is before firstDate.");
  return {
    id: id(v, "id"),
    name: str(v, "name", BLOCK_NAME_LIMIT),
    colour,
    icon: v.icon as string | null,
    start: v.start as string,
    minutes: minutesField(v.minutes, 5, 24 * 60, "minutes"),
    repeat: [...new Set(v.repeat as number[])].sort(),
    firstDate,
    lastDate,
    linkedTaskId: v.linkedTaskId === null ? null : id(v, "linkedTaskId"),
    linkedProjectId: v.linkedProjectId === null ? null : id(v, "linkedProjectId"),
    cues: cuesField(v.cues),
    steps: (v.steps as string[]).map(s => s.trim()),
    ...(v.reward === undefined || v.reward === null || v.reward === "" ? {} : { reward: str(v, "reward", BLOCK_REWARD_LIMIT).trim() }),
    createdAt: stamp(v, "createdAt"),
    updatedAt: stamp(v, "updatedAt"),
    retiredAt: optStamp(v, "retiredAt"),
  };
}

function dayField(v: unknown): BlockDay {
  if (!isRecord(v)) bad("a day change is not valid.");
  const out: BlockDay = { blockId: id(v, "blockId"), date: date(v, "date") };
  if (v.start !== undefined) {
    if (!isTime(v.start)) bad("a day's start is not a time.");
    out.start = v.start as string;
  }
  if (v.minutes !== undefined) out.minutes = minutesField(v.minutes, 1, 24 * 60, "a day's minutes");
  if (v.skipped !== undefined) {
    if (typeof v.skipped !== "boolean") bad("skipped must be true or false.");
    out.skipped = v.skipped;
  }
  if (v.ticks !== undefined) {
    if (!Array.isArray(v.ticks) || v.ticks.some(t => typeof t !== "number" || !Number.isInteger(t) || t < 0 || t >= BLOCK_STEP_LIMIT))
      bad("ticks are not valid.");
    out.ticks = [...new Set(v.ticks as number[])].sort();
  }
  if (v.done !== undefined) out.done = stamp(v, "done");
  return out;
}

function noteField(v: unknown): BlockNote {
  if (!isRecord(v)) bad("a note is not valid.");
  if (v.source !== "voice" && v.source !== "typed") bad("a note's source is not valid.");
  return {
    id: id(v, "id"),
    blockId: id(v, "blockId"),
    date: date(v, "date"),
    text: str(v, "text", BLOCK_NOTE_LIMIT),
    source: v.source,
    createdAt: stamp(v, "createdAt"),
    clearedAt: optStamp(v, "clearedAt"),
  };
}

const CUE_KINDS: readonly CueKind[] = ["start", "time-left", "heads-up", "stop", "way-back"];
function cueEventField(v: unknown): CueEvent {
  if (!isRecord(v)) bad("a cue event is not valid.");
  if (!CUE_KINDS.includes(v.kind as CueKind)) bad("a cue kind is not valid.");
  if (v.response !== "answered" && v.response !== "skipped" && v.response !== "none") bad("a cue response is not valid.");
  return {
    id: id(v, "id"),
    blockId: id(v, "blockId"),
    date: date(v, "date"),
    kind: v.kind as CueKind,
    dueAt: stamp(v, "dueAt"),
    firedAt: optStamp(v, "firedAt"),
    response: v.response,
  };
}

function trayEventField(v: unknown): TrayEvent {
  if (!isRecord(v)) bad("a tray event is not valid.");
  if (v.reason !== null && !TRAY_REASONS.includes(v.reason as TrayReason)) bad("a tray reason is not valid.");
  return {
    id: id(v, "id"),
    taskId: id(v, "taskId"),
    blockId: id(v, "blockId"),
    date: date(v, "date"),
    reason: v.reason as TrayReason | null,
    at: stamp(v, "at"),
  };
}

export function validateBlocks(value: unknown): BlocksStore {
  if (!isRecord(value)) bad("must be an object.");
  const allowed = new Set(["blocks", "days", "notes", "cueEvents", "shareNotesWithAI", "phone", "trayEvents"]);
  if (Object.keys(value).some(k => !allowed.has(k))) bad("has unknown fields.");
  for (const key of ["blocks", "days", "notes", "cueEvents"]) if (!Array.isArray(value[key])) bad(`${key} must be a list.`);
  const blocks = (value.blocks as unknown[]).map(blockField);
  const ids = new Set<string>();
  for (const b of blocks) {
    if (ids.has(b.id)) bad(`block ${b.id} appears more than once.`);
    ids.add(b.id);
  }
  const days = (value.days as unknown[]).map(dayField).filter(d => ids.has(d.blockId));
  const dayKeys = new Set<string>();
  for (const d of days) {
    const key = `${d.blockId}|${d.date}`;
    if (dayKeys.has(key)) bad(`block ${d.blockId} has two changes on ${d.date}.`);
    dayKeys.add(key);
  }
  const notes = (value.notes as unknown[]).map(noteField).filter(n => ids.has(n.blockId));
  const noteIds = new Set<string>();
  for (const n of notes) {
    if (noteIds.has(n.id)) bad(`note ${n.id} appears more than once.`);
    noteIds.add(n.id);
  }
  const cueEvents = (value.cueEvents as unknown[]).map(cueEventField).filter(e => ids.has(e.blockId));
  const out: BlocksStore = { blocks, days, notes, cueEvents };
  if (value.trayEvents !== undefined) {
    if (!Array.isArray(value.trayEvents) || value.trayEvents.length > 2000) bad("trayEvents must be a list.");
    out.trayEvents = (value.trayEvents as unknown[]).map(trayEventField).filter(e => ids.has(e.blockId));
  }
  if (value.shareNotesWithAI !== undefined) {
    if (typeof value.shareNotesWithAI !== "boolean") bad("shareNotesWithAI must be true or false.");
    out.shareNotesWithAI = value.shareNotesWithAI;
  }
  if (value.phone !== undefined) {
    const p = value.phone;
    if (!isRecord(p) || typeof p.cuesOn !== "boolean") bad("phone status is not valid.");
    out.phone = {
      cuesOn: p.cuesOn,
      reason: p.reason === null ? null : str(p, "reason", 200),
      nextCueAt: optStamp(p, "nextCueAt"),
      reportedAt: stamp(p, "reportedAt"),
      ...(p.chimes === true ? { chimes: true as const } : {}),
    };
  }
  return out;
}

/** Links are one-way: a deleted task or project just clears the link. */
const withoutZone = (t: Task): Task => {
  const { zoneId: _gone, ...rest } = t;
  return rest;
};

export function pruneBlockLinks(workspace: Workspace): Workspace {
  if (!workspace.blocks) {
    if (!workspace.tasks.some(t => t.zoneId)) return workspace;
    return { ...workspace, tasks: workspace.tasks.map(t => (t.zoneId ? withoutZone(t) : t)) };
  }
  const taskIds = new Set(workspace.tasks.map(t => t.id));
  const projectIds = new Set(workspace.projects.map(p => p.id));
  let changed = false;
  const blocks = workspace.blocks.blocks.map(b => {
    const task = b.linkedTaskId && !taskIds.has(b.linkedTaskId) ? null : b.linkedTaskId;
    const project = b.linkedProjectId && !projectIds.has(b.linkedProjectId) ? null : b.linkedProjectId;
    if (task === b.linkedTaskId && project === b.linkedProjectId) return b;
    changed = true;
    return { ...b, linkedTaskId: task, linkedProjectId: project };
  });
  const blockIds = new Set(workspace.blocks.blocks.map(b => b.id));
  const strays = workspace.tasks.some(t => t.zoneId && !blockIds.has(t.zoneId));
  const tasks = strays
    ? workspace.tasks.map(t => (t.zoneId && !blockIds.has(t.zoneId) ? withoutZone(t) : t))
    : workspace.tasks;
  if (!changed && !strays) return workspace;
  return { ...workspace, tasks, blocks: changed ? { ...workspace.blocks, blocks } : workspace.blocks };
}

// ---------------------------------------------------------------------------
// One day

export interface DayBlock {
  block: TimeBlock;
  date: string;
  /** Minutes from midnight, Adelaide. */
  start: number;
  end: number;
  /** Moved, stretched or shortened today only. */
  changedToday: boolean;
  ticks: number[];
  /** You tapped Done today. */
  done: boolean;
}

export type BlockPhase = "coming" | "on" | "past";

export function occursOn(block: TimeBlock, day: string): boolean {
  if (day < block.firstDate) return false;
  if (block.lastDate && day > block.lastDate) return false;
  if (block.retiredAt && day >= block.retiredAt.slice(0, 10)) return false;
  if (!block.repeat.length) return day === block.firstDate;
  return block.repeat.includes(weekdayOf(day));
}

export function dayChange(store: BlocksStore, blockId: string, day: string): BlockDay | undefined {
  return store.days.find(d => d.blockId === blockId && d.date === day);
}

/** The blocks on a day, by start time, with today's changes applied. Skipped ones are left out. */
export function dayBlocks(store: BlocksStore, day: string): DayBlock[] {
  const out: DayBlock[] = [];
  for (const block of store.blocks) {
    if (!occursOn(block, day)) continue;
    const change = dayChange(store, block.id, day);
    if (change?.skipped) continue;
    const start = timeToMinutes(change?.start ?? block.start);
    const minutes = change?.minutes ?? block.minutes;
    out.push({
      block,
      date: day,
      start,
      end: start + minutes,
      changedToday: Boolean(change && (change.start || change.minutes)),
      ticks: change?.ticks ?? [],
      done: Boolean(change?.done),
    });
  }
  return out.sort((a, b) => a.start - b.start || a.block.name.localeCompare(b.block.name));
}

export function phaseOf(b: DayBlock, minute: number): BlockPhase {
  if (minute < b.start) return "coming";
  return minute < b.end ? "on" : "past";
}

/** Overlaps are allowed: the one that started last counts as current. */
export function currentBlock(list: DayBlock[], minute: number): DayBlock | null {
  const on = list.filter(b => phaseOf(b, minute) === "on");
  return on.length ? on.reduce((a, b) => (b.start >= a.start ? b : a)) : null;
}

export function nextBlock(list: DayBlock[], minute: number): DayBlock | null {
  return list.find(b => b.start > minute) ?? null;
}

export function timeLeftText(minutesLeft: number): string {
  if (minutesLeft < 60) return `${minutesLeft} min left`;
  const h = Math.floor(minutesLeft / 60);
  const m = minutesLeft % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}

/** "Runs into Rest at 12:00": a warning only; overlapping blocks still save. */
export function overlapWarning(store: BlocksStore, day: string, draft: { id?: string; start: number; end: number }): string | null {
  const other = dayBlocks(store, day).find(b => b.block.id !== draft.id && b.start < draft.end && draft.start < b.end);
  if (!other) return null;
  return other.start >= draft.start
    ? `Runs into ${other.block.name} at ${formatTime(minutesToTime(other.start))}`
    : `Starts during ${other.block.name} (till ${formatTime(minutesToTime(other.end))})`;
}

/** Booked tasks on a day, drawn as thin outlines on the Blocks day. */
export interface BookedOutline {
  taskId: string;
  title: string;
  start: number;
  end: number;
}

export function bookedOutlines(workspace: Workspace, day: string, tasks: Task[] = workspace.tasks): BookedOutline[] {
  const [cal] = buildCalendar(tasks, workspace.projects, [day], day);
  return cal.timed
    .filter(i => i.fixed && !i.done && i.start !== undefined && i.taskId)
    .map(i => ({ taskId: i.taskId!, title: i.title, start: i.start!, end: i.start! + Math.max(5, i.minutes ?? 30) }))
    .sort((a, b) => a.start - b.start);
}

/** Recent names first (newest edited), then the suggestions, no repeats. */
export function recentNames(store: BlocksStore, limit = 6): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const byRecent = [...store.blocks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const name of [...byRecent.map(b => b.name), ...SUGGESTED_NAMES]) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Changes (all return a new workspace; nothing here touches a task)

function withStore(workspace: Workspace, store: BlocksStore): Workspace {
  return { ...workspace, blocks: store };
}

export interface BlockDraft {
  name: string;
  start: string;
  minutes: number;
  colour?: BlockColour;
  icon?: string | null;
  repeat?: number[];
  firstDate: string;
  lastDate?: string | null;
  linkedTaskId?: string | null;
  linkedProjectId?: string | null;
  cues?: Partial<BlockCueSettings>;
  steps?: string[];
  /** Empty or null clears it. */
  reward?: string | null;
}

function cleanReward(reward: string | null | undefined): string | undefined {
  const r = (reward ?? "").trim().slice(0, BLOCK_REWARD_LIMIT);
  return r || undefined;
}

function cleanSteps(steps: string[] | undefined): string[] {
  return (steps ?? []).map(s => s.trim().slice(0, 120)).filter(Boolean).slice(0, BLOCK_STEP_LIMIT);
}

/** The colour a new block gets: the colour last used with the same name, else the next in turn. */
export function colourFor(store: BlocksStore, name: string): BlockColour {
  const same = store.blocks.find(b => b.name.toLowerCase() === name.trim().toLowerCase());
  if (same) return same.colour;
  return BLOCK_COLOURS[store.blocks.length % BLOCK_COLOURS.length];
}

export function addBlock(workspace: Workspace, draft: BlockDraft, newId: string, at: string): Workspace {
  const store = blocksOf(workspace);
  const name = draft.name.trim().slice(0, BLOCK_NAME_LIMIT);
  if (!name || !isTime(draft.start) || draft.minutes < 5) return workspace;
  const block: TimeBlock = {
    id: newId,
    name,
    colour: draft.colour ?? colourFor(store, name),
    icon: draft.icon ?? null,
    start: draft.start,
    minutes: Math.min(24 * 60, Math.round(draft.minutes)),
    repeat: [...new Set(draft.repeat ?? [])].sort(),
    firstDate: draft.firstDate,
    lastDate: draft.lastDate ?? null,
    linkedTaskId: draft.linkedTaskId ?? null,
    linkedProjectId: draft.linkedProjectId ?? null,
    cues: { ...DEFAULT_CUES, ...(draft.cues ?? {}) },
    steps: cleanSteps(draft.steps),
    ...(cleanReward(draft.reward) ? { reward: cleanReward(draft.reward) } : {}),
    createdAt: at,
    updatedAt: at,
    retiredAt: null,
  };
  return withStore(workspace, { ...store, blocks: [...store.blocks, block] });
}

/**
 * Edit a block. A repeating block asks "Just today" or "Every time": just
 * today writes a day change (time and length only); every time edits the
 * block itself and drops today's change of the same block, if any.
 */
export function updateBlock(
  workspace: Workspace,
  blockId: string,
  draft: Partial<BlockDraft>,
  scope: "today" | "every",
  day: string,
  at: string
): Workspace {
  const store = blocksOf(workspace);
  const block = store.blocks.find(b => b.id === blockId);
  if (!block) return workspace;
  if (scope === "today") {
    const others = store.days.filter(d => !(d.blockId === blockId && d.date === day));
    const old = dayChange(store, blockId, day);
    const change: BlockDay = { ...(old ?? {}), blockId, date: day };
    if (draft.start !== undefined && isTime(draft.start)) change.start = draft.start;
    if (draft.minutes !== undefined) change.minutes = Math.max(1, Math.min(24 * 60, Math.round(draft.minutes)));
    return withStore(workspace, { ...store, days: [...others, change] });
  }
  const next: TimeBlock = {
    ...block,
    ...(draft.name !== undefined && draft.name.trim() ? { name: draft.name.trim().slice(0, BLOCK_NAME_LIMIT) } : {}),
    ...(draft.start !== undefined && isTime(draft.start) ? { start: draft.start } : {}),
    ...(draft.minutes !== undefined ? { minutes: Math.max(5, Math.min(24 * 60, Math.round(draft.minutes))) } : {}),
    ...(draft.colour !== undefined ? { colour: draft.colour } : {}),
    ...(draft.icon !== undefined ? { icon: draft.icon } : {}),
    ...(draft.repeat !== undefined ? { repeat: [...new Set(draft.repeat)].sort() } : {}),
    ...(draft.firstDate !== undefined ? { firstDate: draft.firstDate } : {}),
    ...(draft.lastDate !== undefined ? { lastDate: draft.lastDate } : {}),
    ...(draft.linkedTaskId !== undefined ? { linkedTaskId: draft.linkedTaskId } : {}),
    ...(draft.linkedProjectId !== undefined ? { linkedProjectId: draft.linkedProjectId } : {}),
    ...(draft.cues !== undefined ? { cues: { ...block.cues, ...draft.cues } } : {}),
    ...(draft.steps !== undefined ? { steps: cleanSteps(draft.steps) } : {}),
    updatedAt: at,
  };
  if (draft.reward !== undefined) {
    const reward = cleanReward(draft.reward);
    if (reward) next.reward = reward;
    else delete next.reward;
  }
  const timeChanged = draft.start !== undefined || draft.minutes !== undefined;
  const days = timeChanged
    ? store.days.flatMap(d => {
        if (d.blockId !== blockId || d.date !== day) return [d];
        const kept: BlockDay = { blockId, date: day, ...(d.skipped ? { skipped: true } : {}), ...(d.ticks ? { ticks: d.ticks } : {}), ...(d.done ? { done: d.done } : {}) };
        return kept.skipped || kept.ticks || kept.done ? [kept] : [];
      })
    : store.days;
  return withStore(workspace, { ...store, blocks: store.blocks.map(b => (b.id === blockId ? next : b)), days });
}

/** Skip a block today only (a repeating block stays as it is). */
export function skipToday(workspace: Workspace, blockId: string, day: string, skipped = true): Workspace {
  const store = blocksOf(workspace);
  const old = dayChange(store, blockId, day);
  const change: BlockDay = { ...(old ?? {}), blockId, date: day, skipped };
  if (!skipped) delete change.skipped;
  const others = store.days.filter(d => !(d.blockId === blockId && d.date === day));
  const empty = !change.skipped && !change.start && !change.minutes && !change.ticks?.length && !change.done;
  return withStore(workspace, { ...store, days: empty ? others : [...others, change] });
}

/** Deleting a block with notes retires it (notes survive); one without notes goes. */
export function deleteBlock(workspace: Workspace, blockId: string, at: string): { workspace: Workspace; retired: boolean } {
  const store = blocksOf(workspace);
  const hasNotes = store.notes.some(n => n.blockId === blockId);
  if (hasNotes) {
    return {
      retired: true,
      workspace: withStore(workspace, {
        ...store,
        blocks: store.blocks.map(b => (b.id === blockId ? { ...b, retiredAt: at, updatedAt: at } : b)),
      }),
    };
  }
  const tasks = workspace.tasks.some(t => t.zoneId === blockId) ? workspace.tasks.map(t => (t.zoneId === blockId ? withoutZone(t) : t)) : workspace.tasks;
  return {
    retired: false,
    workspace: withStore({ ...workspace, tasks }, {
      ...store,
      blocks: store.blocks.filter(b => b.id !== blockId),
      days: store.days.filter(d => d.blockId !== blockId),
      cueEvents: store.cueEvents.filter(e => e.blockId !== blockId),
      ...(store.trayEvents ? { trayEvents: store.trayEvents.filter(e => e.blockId !== blockId) } : {}),
    }),
  };
}

export function tickStep(workspace: Workspace, blockId: string, day: string, index: number): Workspace {
  const store = blocksOf(workspace);
  const old = dayChange(store, blockId, day);
  const ticks = new Set(old?.ticks ?? []);
  if (ticks.has(index)) ticks.delete(index);
  else ticks.add(index);
  const change: BlockDay = { ...(old ?? {}), blockId, date: day, ticks: [...ticks].sort() };
  if (!change.ticks!.length) delete change.ticks;
  const others = store.days.filter(d => !(d.blockId === blockId && d.date === day));
  const empty = !change.skipped && !change.start && !change.minutes && !change.ticks && !change.done;
  return withStore(workspace, { ...store, days: empty ? others : [...others, change] });
}

export type SlideBy = 10 | 15 | 30 | "now";

export interface SlideResult {
  workspace: Workspace;
  moved: string[];
  /** Booked tasks the slid blocks now run into. The task stays; you choose. */
  clashes: { blockName: string; taskTitle: string; at: number }[];
}

/**
 * Slide the rest: every block that hasn't started today moves later. "now"
 * starts the first of them now and keeps the gaps between the rest. Only
 * blocks move; booked tasks stay put, and any clash is named.
 */
export function slideRest(workspace: Workspace, day: string, minute: number, by: SlideBy | number, tasks: Task[] = workspace.tasks): SlideResult {
  const store = blocksOf(workspace);
  const waiting = dayBlocks(store, day).filter(b => b.start > minute);
  if (!waiting.length) return { workspace, moved: [], clashes: [] };
  const shift = by === "now" ? minute - waiting[0].start : by;
  if (shift === 0) return { workspace, moved: [], clashes: [] };
  const days = [...store.days];
  const moved: string[] = [];
  for (const b of waiting) {
    const newStart = b.start + shift;
    if (newStart >= 24 * 60) continue;
    const i = days.findIndex(d => d.blockId === b.block.id && d.date === day);
    const change: BlockDay = { ...(i >= 0 ? days[i] : {}), blockId: b.block.id, date: day, start: minutesToTime(newStart) };
    if (i >= 0) days[i] = change;
    else days.push(change);
    moved.push(b.block.id);
  }
  const next = withStore(workspace, { ...store, days });
  const booked = bookedOutlines(workspace, day, tasks);
  const clashes = dayBlocks(blocksOf(next), day)
    .filter(b => moved.includes(b.block.id))
    .flatMap(b =>
      booked
        .filter(t => t.start < b.end && b.start < t.end && !(t.start < b.end - shift && b.start - shift < t.end))
        .map(t => ({ blockName: b.block.name, taskTitle: t.title, at: t.start }))
    );
  return { workspace: next, moved, clashes };
}

export function clashText(clashes: SlideResult["clashes"]): string | null {
  if (!clashes.length) return null;
  const c = clashes[0];
  const more = clashes.length > 1 ? ` (and ${clashes.length - 1} more)` : "";
  return `${c.blockName} now runs into ${c.taskTitle} at ${formatTime(minutesToTime(c.at))}${more}. The task stays where it is.`;
}

/** "10 more" and "Keep going": push today's end out. */
export function extendToday(workspace: Workspace, blockId: string, day: string, extra: number): Workspace {
  const store = blocksOf(workspace);
  const b = dayBlocks(store, day).find(x => x.block.id === blockId);
  if (!b) return workspace;
  return updateBlock(workspace, blockId, { minutes: Math.min(24 * 60 - b.start, b.end - b.start + extra) }, "today", day, "");
}

/** "Stop now" / "Finished": today's end becomes now (at least a minute in). */
export function endNow(workspace: Workspace, blockId: string, day: string, minute: number): Workspace {
  const store = blocksOf(workspace);
  const b = dayBlocks(store, day).find(x => x.block.id === blockId);
  if (!b || minute >= b.end) return workspace;
  return updateBlock(workspace, blockId, { minutes: Math.max(1, minute - b.start) }, "today", day, "");
}

/**
 * Done: only ever tapped by you. A block still running ends now. Tapping
 * again (Undo) takes the mark away; a block you never tap shows nothing.
 */
export function markDone(workspace: Workspace, blockId: string, day: string, minute: number, at: string, done = true): Workspace {
  let next = workspace;
  if (done) next = endNow(next, blockId, day, minute);
  const store = blocksOf(next);
  if (!dayBlocks(store, day).some(b => b.block.id === blockId) && done) return workspace;
  const old = dayChange(store, blockId, day);
  if (done && old?.done) return next;
  const change: BlockDay = { ...(old ?? {}), blockId, date: day };
  if (done) change.done = at;
  else delete change.done;
  const others = store.days.filter(d => !(d.blockId === blockId && d.date === day));
  const empty = !change.skipped && !change.start && !change.minutes && !change.ticks?.length && !change.done;
  return withStore(next, { ...store, days: empty ? others : [...others, change] });
}

/** "65 minutes on it." From the start to when you tapped Done (or the end, if sooner). */
export function doneMinutes(b: DayBlock, minute: number): number {
  return Math.max(1, Math.min(b.end, minute) - b.start);
}

export function doneText(name: string, minutes: number, reward: string | undefined): string {
  const time = minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`;
  return `${name} done. ${time} on it.${reward ? ` Your reward: ${reward}.` : ""}`;
}

/** The Weekly reset: what you marked done this week, as words. Nothing about what wasn't. */
export function weekDoneWords(store: BlocksStore, today: string): string | null {
  const from = shiftDays(today, -6);
  const names = new Map(store.blocks.map(b => [b.id, b.name]));
  const byName = new Map<string, string[]>();
  for (const d of [...store.days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!d.done || d.date < from || d.date > today) continue;
    const name = names.get(d.blockId) ?? "Block";
    const day = new Intl.DateTimeFormat("en-AU", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d.date}T12:00:00Z`));
    byName.set(name, [...(byName.get(name) ?? []), day]);
  }
  if (!byName.size) return null;
  return `Done: ${[...byName].map(([name, days]) => `${name} (${days.join(", ")})`).join(", ")}.`;
}

// ---------------------------------------------------------------------------
// Notes

/** The note played at the next Start: the last one saved for that block. */
export function lastNote(store: BlocksStore, blockId: string): BlockNote | null {
  let best: BlockNote | null = null;
  for (const n of store.notes)
    if (n.blockId === blockId && !n.clearedAt && (!best || n.createdAt > best.createdAt)) best = n;
  return best;
}

/** Saves a note once: a note synced twice (offline, then again) is kept once. */
export function addNote(workspace: Workspace, note: BlockNote): Workspace {
  const store = blocksOf(workspace);
  if (store.notes.some(n => n.id === note.id)) return workspace;
  if (!store.blocks.some(b => b.id === note.blockId)) return workspace;
  const text = note.text.trim().slice(0, BLOCK_NOTE_LIMIT);
  if (!text) return workspace;
  return withStore(workspace, { ...store, notes: [...store.notes, { ...note, text }] });
}

export function clearNote(workspace: Workspace, noteId: string, at: string): Workspace {
  const store = blocksOf(workspace);
  return withStore(workspace, {
    ...store,
    notes: store.notes.map(n => (n.id === noteId && !n.clearedAt ? { ...n, clearedAt: at } : n)),
  });
}

export function notesFor(store: BlocksStore, blockId: string): BlockNote[] {
  return store.notes.filter(n => n.blockId === blockId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The Weekly reset's one folded line: notes from the last 7 days, no counts of misses. */
export function weekNotes(store: BlocksStore, today: string): { block: string; date: string; text: string }[] {
  const from = shiftDays(today, -6);
  const names = new Map(store.blocks.map(b => [b.id, b.name]));
  return store.notes
    .filter(n => n.date >= from && n.date <= today)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(n => ({ block: names.get(n.blockId) ?? "Block", date: n.date, text: n.text }));
}

/** Which cues got a response this week, by kind, as words, never a score. */
export function weekCueWords(store: BlocksStore, today: string): string | null {
  const from = shiftDays(today, -6);
  const answered = store.cueEvents.filter(e => e.date >= from && e.date <= today && e.response !== "none");
  if (!answered.length) return null;
  const kinds = [...new Set(answered.map(e => e.kind))];
  const words: Record<CueKind, string> = { start: "Start", "time-left": "time left", "heads-up": "heads-up", stop: "Stop", "way-back": "way back" };
  return `Cues you answered: ${kinds.map(k => words[k]).join(", ")}.`;
}

// ---------------------------------------------------------------------------
// Cues (worked out here; the Android app turns them into alarms)

export interface Cue {
  /** Stable per block, day and kind: the phone uses it to cancel moved cues. */
  id: string;
  blockId: string;
  date: string;
  kind: Exclude<CueKind, "way-back">;
  /** Epoch milliseconds. */
  at: number;
  /** What the notification says; a Start's "Last time: …" is added by the phone. */
  text: string;
  title: string;
  strength: BlockStrength;
  spoken: boolean;
  /** Cue anyway in quiet hours. */
  ignoreQuiet: boolean;
  /** A booked task's own reminder lands within 2 minutes: this cue joins it quietly. */
  joined: string | null;
  /** False: its chime is switched off (it still shows and buzzes). */
  sound: boolean;
  /** A booking marked quiet is on: it shows, with no sound, buzz or speech. */
  silent: boolean;
  /** Alternate buzz (vary on). */
  alt: boolean;
  /** Back-to-back Start: fires as soon as this block's Stop is answered or skipped. */
  afterStop: string | null;
  /** Stop only: block end, start and the next block, for the countdown and Way back. */
  endAt?: number;
  startAt?: number;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(options: T[], seed: string, vary: boolean): T {
  return vary ? options[hash(seed) % options.length] : options[0];
}

/** "Planning ends in 10 minutes. Next, Comwireit at 6pm." with the block's own job, when it has one. */
export function headsUpText(name: string, minutes: number, job: string, seed: string, vary: boolean, next: { name: string; at: string } | null = null): string {
  const first = pick([`${name} ends in ${minutes} minutes.`, `${minutes} minutes left in ${name}.`, `${minutes} minutes of ${name} to go.`], seed, vary);
  const landing = job.trim() ? ` Start landing: ${job.trim().replace(/\.$/, "")}.` : "";
  return `${first}${landing}${next ? ` Next, ${next.name} at ${next.at}.` : ""}`;
}

export function stopText(name: string, seed: string, vary: boolean): string {
  return pick([`${name}'s finished. Where are you up to?`, `That's ${name}. Where did you get to?`, `${name}'s done for now. Where are you up to?`], seed, vary);
}

export function startText(name: string, note: string | null): string {
  return note ? `Starting ${name}. Last time: ${note}` : `Starting ${name}.`;
}

export function timeLeftSpeech(name: string, left: number): string {
  if (left < 60) return `${name}. ${left} minutes left.`;
  const h = Math.floor(left / 60);
  const m = left % 60;
  return `${name}. ${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} minutes` : ""} left.`;
}

/** Varied heads-up comes up to 3 minutes earlier, never later. */
export function headsUpShift(blockId: string, day: string, vary: boolean): number {
  return vary ? hash(`${blockId}|${day}|hu`) % 4 : 0;
}

function instant(day: string, minute: number): number {
  // Minutes past midnight may run over into the next day.
  const extraDays = Math.floor(minute / (24 * 60));
  const m = minute - extraDays * 24 * 60;
  return adelaideToInstant(shiftDays(day, extraDays), minutesToTime(m)).getTime();
}

/** Task reminders and Leave by, to let a block cue within 2 minutes join them. */
function taskMoments(workspace: Workspace, fromMs: number, toMs: number): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  for (const task of workspace.tasks)
    for (const r of reminderInstants(task)) {
      const at = r.at.getTime();
      if (at >= fromMs - 5 * 60_000 && at <= toMs) out.push({ at, text: r.title });
    }
  for (const m of leaveByInstants(workspace)) {
    const at = m.at.getTime();
    if (at >= fromMs - 5 * 60_000 && at <= toMs) out.push({ at, text: `${m.title} for ${m.body.split(" · ")[0]}` });
  }
  return out;
}

/**
 * Every cue from now for the next `hours` (48 by default). Quiet hours drop a
 * cue unless its block cues anyway. Stop and Start are exact; only the
 * heads-up moves, and only earlier.
 */
export function cuesFor(workspace: Workspace, fromMs: number, hours = 48): Cue[] {
  const store = blocksOf(workspace);
  if (!store.blocks.length) return [];
  const toMs = fromMs + hours * 3_600_000;
  const settings = notificationSettings(workspace);
  const firstDay = new Date(fromMs);
  const startDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Adelaide" }).format(firstDay);
  const moments = taskMoments(workspace, fromMs, toMs);
  const aids = aidSettings(workspace);
  // Said out loud: plain titles, no icons.
  const titles = new Map(workspace.tasks.map(t => [t.id, t.title]));
  const cues: Cue[] = [];
  const dayCount = Math.ceil(hours / 24) + 1;
  for (let i = -1; i <= dayCount; i++) {
    const day = shiftDays(startDay, i);
    const list = dayBlocks(store, day);
    if (!list.length) continue;
    const quiet = quietSpans(workspace, day).map(s => [instant(day, s.start), instant(day, s.end)] as const);
    const booked = aids.headsUp ? bookedOutlines(workspace, day) : [];
    /** What starts once this block ends: a block, or a booking outside it. */
    const after = (b: DayBlock) => {
      const next = [...list.filter(o => o !== b).map(o => ({ name: o.block.name, start: o.start })), ...booked.map(t => ({ name: titles.get(t.taskId) ?? t.title, start: t.start }))]
        .filter(n => n.start >= b.end)
        .sort((x, y) => x.start - y.start)[0];
      return next ? { name: next.name, at: formatTime(minutesToTime(next.start % 1440)).replace(" ", "") } : null;
    };
    const first = cues.length;
    for (const b of list) {
      const c = b.block.cues;
      const name = b.block.name;
      const seed = `${b.block.id}|${day}`;
      const length = b.end - b.start;
      const base = { blockId: b.block.id, date: day, strength: c.strength, spoken: c.spoken, ignoreQuiet: c.ignoreQuiet, sound: true, silent: false, alt: false, joined: null, afterStop: null };
      // Back to back: another block ends at (or up to 2 min before) this start.
      const before = list.find(o => o !== b && o.end <= b.start && o.end >= b.start - BACK_TO_BACK_WAIT_MINUTES);
      const startMinute = before ? Math.max(b.start, before.end + BACK_TO_BACK_WAIT_MINUTES) : b.start;
      cues.push({
        ...base,
        id: `${b.block.id}:${day}:start`,
        kind: "start",
        at: instant(day, startMinute),
        title: name,
        text: startText(name, null),
        sound: aids.startChime,
        afterStop: before ? before.block.id : null,
        startAt: instant(day, b.start),
        endAt: instant(day, b.end),
      });
      const headsUp = aids.headsUp && c.headsUpMinutes > 0 && length >= HEADS_UP_MIN_BLOCK && c.headsUpMinutes < length;
      const huMinute = headsUp ? b.end - c.headsUpMinutes - headsUpShift(b.block.id, day, c.vary) : null;
      if (headsUp && huMinute !== null && huMinute > b.start) {
        cues.push({
          ...base,
          id: `${b.block.id}:${day}:heads-up`,
          kind: "heads-up",
          at: instant(day, huMinute),
          title: `${name} · ${c.headsUpMinutes} min left`,
          text: headsUpText(name, c.headsUpMinutes, c.job, `${seed}|hu`, c.vary, after(b)),
          spoken: c.spoken && aids.spokenHeadsUp,
          // Tough is for Start and Stop; the heads-up stays a normal cue.
          strength: c.strength === "tough" ? "normal" : c.strength,
          alt: c.vary && hash(`${seed}|alt`) % 2 === 1,
          endAt: instant(day, b.end),
        });
      }
      if (c.timeLeft) {
        const every = length <= 60 ? 15 : 30;
        for (let m = b.start + every; m < b.end; m += every) {
          const left = b.end - m;
          const nearOther = Math.abs(m - b.end) <= MERGE_WINDOW_MINUTES || (huMinute !== null && Math.abs(m - huMinute) <= MERGE_WINDOW_MINUTES);
          if (nearOther || (headsUp && left <= c.headsUpMinutes)) continue;
          cues.push({
            ...base,
            id: `${b.block.id}:${day}:time-left:${m}`,
            kind: "time-left",
            at: instant(day, m),
            title: `${name} · ${timeLeftText(left)}`,
            text: timeLeftSpeech(name, left),
            strength: c.strength === "tough" ? "normal" : c.strength,
            endAt: instant(day, b.end),
          });
        }
      }
      cues.push({
        ...base,
        id: `${b.block.id}:${day}:stop`,
        kind: "stop",
        at: instant(day, b.end),
        title: `${name} · finished`,
        text: stopText(name, `${seed}|stop`, c.vary),
        sound: aids.endChime,
        alt: c.vary && hash(`${seed}|alt2`) % 2 === 1,
        startAt: instant(day, b.start),
        endAt: instant(day, b.end),
      });
    }
    // A booking marked quiet: its cues show without a sound, and nothing is said.
    // At its very end sound is back.
    for (let k = first; k < cues.length; k++) {
      const cue = cues[k];
      if (!cue.ignoreQuiet && quiet.some(([from, to]) => cue.at >= from && cue.at < to)) cues[k] = { ...cue, silent: true, spoken: false, strength: "gentle" };
    }
  }
  return cues
    .filter(cue => cue.at >= fromMs - 60_000 && cue.at <= toMs)
    .filter(cue => cue.ignoreQuiet || !inQuietHours(settings, clockOf(cue.at)))
    .map(cue => {
      // A booked task's own reminder or Leave by goes first; a cue within 2 min joins it.
      const near = moments.find(m => Math.abs(m.at - cue.at) <= MERGE_WINDOW_MINUTES * 60_000);
      return near ? { ...cue, joined: near.text } : cue;
    })
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

function clockOf(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Adelaide", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
}

// ---------------------------------------------------------------------------
// The phone

export const BLOCKS_SNAPSHOT_VERSION = 1;

/** What the Android app reads (widget key; read only). Notes are the owner's own phone's. */
export function blocksSnapshot(workspace: Workspace, now: Date, extras: { focusRunning?: boolean } = {}) {
  const store = blocksOf(workspace);
  const nowMs = now.getTime();
  const settings = notificationSettings(workspace);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Adelaide" }).format(now);
  const lastNotes: Record<string, { text: string; createdAt: string }> = {};
  for (const b of store.blocks) {
    const n = lastNote(store, b.id);
    if (n) lastNotes[b.id] = { text: n.text, createdAt: n.createdAt };
  }
  const days = [today, shiftDays(today, 1)].flatMap(day =>
    dayBlocks(store, day).map(b => ({ blockId: b.block.id, name: withIcon(b.block.icon, b.block.name), colour: b.block.colour, date: day, startAt: instant(day, b.start), endAt: instant(day, b.end), done: b.done }))
  );
  const booked = bookedOutlines(workspace, today).map(t => ({ title: t.title, startAt: instant(today, t.start), endAt: instant(today, t.end) }));
  return {
    version: BLOCKS_SNAPSHOT_VERSION,
    generatedAt: now.toISOString(),
    quietHours: { on: settings.quietHours.on, from: settings.quietHours.from, to: settings.quietHours.to },
    focusRunning: extras.focusRunning ?? Boolean(workspace.focus?.running),
    blocks: store.blocks.filter(b => !b.retiredAt).map(b => ({ id: b.id, name: b.name, colour: b.colour, spoken: b.cues.spoken, strength: b.cues.strength, reward: b.reward ?? null })),
    lastNotes,
    days,
    booked,
    cues: [...cuesFor(workspace, nowMs), ...fiveCue(workspace, nowMs)],
  };
}

/**
 * Just 5 min, for the phone to ring with Steadier closed. Only to an app that
 * knows it (v14 on): an older one would show an empty notice.
 */
function fiveCue(workspace: Workspace, nowMs: number) {
  const five = blocksOf(workspace).phone?.chimes ? fiveNow(workspace, nowMs) : null;
  if (!five || five.ended) return [];
  const clock = adelaideClock(new Date(five.endsAt));
  const silent =
    inQuietHours(notificationSettings(workspace), minutesToTime(clock.minutes)) ||
    quietSpans(workspace, clock.date).some(s => s.start <= clock.minutes && clock.minutes < s.end);
  return [{
    id: `five:${five.endsAt}`,
    blockId: "five",
    date: clock.date,
    kind: "five" as const,
    at: five.endsAt,
    title: "5 minutes done",
    text: withIcon(five.task.icon, five.task.title),
    strength: "normal" as const,
    spoken: false,
    sound: aidSettings(workspace).fiveChime,
    silent,
    joined: null,
  }];
}

export interface PhoneAction {
  kind: "slide" | "extend" | "end" | "skip" | "done" | "five-stop";
  date: string;
  blockId?: string;
  /** slide: minutes (0 = "start from now", negative = undo); extend: extra minutes. */
  minutes?: number;
  /** Adelaide minute the action was taken (for slide "now" and end). */
  minute: number;
}

export interface PhoneSync {
  notes: BlockNote[];
  events: CueEvent[];
  actions: PhoneAction[];
  status?: Omit<BlockPhoneStatus, "reportedAt">;
}

/** Applies what the phone saved, offline or not. Notes and events land once. */
export function applyPhoneSync(workspace: Workspace, sync: PhoneSync, now: Date, today: string): { workspace: Workspace; notes: number } {
  let next = workspace;
  let added = 0;
  for (const note of sync.notes) {
    const before = next;
    next = addNote(next, note);
    if (next !== before) added += 1;
  }
  for (const a of sync.actions) {
    if (a.date !== today) continue; // stale: a slide from yesterday means nothing now
    // slide minutes: 0 = "start from now"; negative = Undo of a slide made on the lock screen.
    if (a.kind === "slide") next = slideRest(next, a.date, a.minute, a.minutes === 0 ? "now" : (a.minutes ?? 10)).workspace;
    else if (a.kind === "extend" && a.blockId) next = extendToday(next, a.blockId, a.date, Math.max(1, Math.min(120, a.minutes ?? 10)));
    else if (a.kind === "end" && a.blockId) next = endNow(next, a.blockId, a.date, a.minute);
    else if (a.kind === "skip" && a.blockId) next = skipToday(next, a.blockId, a.date);
    else if (a.kind === "done" && a.blockId) next = markDone(next, a.blockId, a.date, a.minute, stampOf(now));
    // Only an ended one: a timer started since then keeps going.
    else if (a.kind === "five-stop" && fiveNow(next, now.getTime())?.ended) next = stopFive(next);
  }
  const store = blocksOf(next);
  const known = new Map(store.cueEvents.map(e => [e.id, e]));
  for (const e of sync.events) {
    if (!store.blocks.some(b => b.id === e.blockId)) continue;
    const old = known.get(e.id);
    // A later answer replaces "none"; otherwise the first report stands.
    if (!old || (old.response === "none" && e.response !== "none")) known.set(e.id, e);
  }
  const cutoff = shiftDays(today, -CUE_EVENT_DAYS);
  const cueEvents = [...known.values()].filter(e => e.date >= cutoff).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const phone = sync.status
    ? { cuesOn: sync.status.cuesOn, reason: sync.status.reason, nextCueAt: sync.status.nextCueAt, reportedAt: stampOf(now), ...(sync.status.chimes ? { chimes: true as const } : {}) }
    : store.phone;
  next = withStore(next, { ...store, cueEvents, ...(phone ? { phone } : {}) });
  return { workspace: next, notes: added };
}

function stampOf(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Cue events older than 90 days go (also on load, so nothing old piles up). */
export function pruneCueEvents(store: BlocksStore, today: string): BlocksStore {
  const cutoff = shiftDays(today, -CUE_EVENT_DAYS);
  const kept = store.cueEvents.filter(e => e.date >= cutoff);
  return kept.length === store.cueEvents.length ? store : { ...store, cueEvents: kept };
}

/** "Cues are on, next at 10:50" or the reason they're off. */
export function phoneStatusLine(store: BlocksStore, now: Date): { on: boolean; text: string } {
  const p = store.phone;
  if (!p) return { on: false, text: "Cues run on the Android app. Connect the widget on Backups & trial, then open Blocks there once." };
  if (!p.cuesOn) return { on: false, text: `Cues are off: ${p.reason ?? "check the Android app"}.` };
  const age = daysBetween(p.reportedAt.slice(0, 10), now.toISOString().slice(0, 10));
  const stale = age >= 2 ? ` (phone last checked in ${age} days ago)` : "";
  if (!p.nextCueAt) return { on: true, text: `Cues are on${stale}.` };
  const next = new Date(p.nextCueAt);
  if (next.getTime() < now.getTime() - 60_000) return { on: true, text: `Cues are on${stale}.` };
  return { on: true, text: `Cues are on, next at ${formatTime(clockOf(next.getTime()))}${stale}.` };
}

/** Connector view: blocks without notes unless the owner shares them. Cue events and phone never go. */
export function blocksForAI(store: BlocksStore | undefined): BlocksStore | undefined {
  if (!store) return undefined;
  return {
    blocks: store.blocks,
    days: store.days,
    notes: store.shareNotesWithAI ? store.notes : [],
    cueEvents: [],
  };
}

export const BLOCKS_INFO =
  "Plain time blocks with cues that work with Steadier closed. At Stop you say where you're up to; you hear it when that block next starts. Never overdue.";

/** Checks what the phone sends before anything is saved. Throws on anything odd. */
export function parsePhoneSync(value: unknown): PhoneSync {
  if (!isRecord(value)) bad("sync must be an object.");
  const list = (key: string, max: number): unknown[] => {
    const v = value[key];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > max) bad(`${key} is not valid.`);
    return v;
  };
  const notes = list("notes", 200).map(noteField);
  const events = list("events", 1000).map(cueEventField);
  const actions = list("actions", 100).map(a => {
    if (!isRecord(a)) bad("an action is not valid.");
    if (a.kind !== "slide" && a.kind !== "extend" && a.kind !== "end" && a.kind !== "skip" && a.kind !== "done" && a.kind !== "five-stop") bad("an action kind is not valid.");
    const out: PhoneAction = { kind: a.kind, date: date(a, "date"), minute: minutesField(a.minute, 0, 24 * 60, "minute") };
    if (a.blockId !== undefined) out.blockId = id(a, "blockId");
    // slide: 0 = "start from now", negative = Undo of a slide made on the lock screen.
    if (a.minutes !== undefined) out.minutes = minutesField(a.minutes, a.kind === "slide" ? -120 : 0, 120, "minutes");
    return out;
  });
  let status: PhoneSync["status"];
  if (value.status !== undefined) {
    const s = value.status;
    if (!isRecord(s) || typeof s.cuesOn !== "boolean") bad("status is not valid.");
    status = {
      cuesOn: s.cuesOn,
      reason: s.reason === null || s.reason === undefined ? null : str(s, "reason", 200),
      nextCueAt: optStamp(s, "nextCueAt"),
      ...(s.chimes === true ? { chimes: true as const } : {}),
    };
  }
  return { notes, events, actions, ...(status ? { status } : {}) };
}
