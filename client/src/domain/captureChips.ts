/**
 * One-line capture with a chip row (owner-approved 2026-12-28):
 * When · Where · Why · More.
 *
 * The words Steadier understood while you type or speak are highlighted in
 * the box. Tap one to keep it as plain words ("un-parse"); tap it again to
 * let Steadier read it. "at <saved place>" fills Where; "#<home>" fills Why
 * when it names a project, an Imperative, Life Admin or Erosion Guard.
 *
 * Nothing here blocks saving: anything not set is fine.
 */
import { CATCH_ALL_LABEL, type CatchAll, type Imperative } from "./compass";
import { REPEAT_PRESETS, ruleForPreset, type RepeatPreset, type TaskSchedule } from "./time";
import type { Place, Project, Task } from "./types";

export type CaptureChip = "when" | "where" | "why" | "more";
export const CHIP_ORDER: CaptureChip[] = ["when", "where", "why", "more"];

export function nextChip(current: CaptureChip | null): CaptureChip | null {
  if (current === null) return "when";
  const i = CHIP_ORDER.indexOf(current);
  return i < CHIP_ORDER.length - 1 ? CHIP_ORDER[i + 1] : null;
}

export type WhyChoice =
  | { kind: "project"; id: string }
  | { kind: "imperative"; id: string }
  | { kind: "catch-all"; catchAll: CatchAll };

export interface WhyHomes {
  projects: Project[];
  imperatives: Imperative[];
}

const CATCH_ALLS: CatchAll[] = ["life-admin", "erosion-guard"];

export function sameWhy(a: WhyChoice | null, b: WhyChoice | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind === "catch-all" || b.kind === "catch-all")
    return a.kind === b.kind && (a as { catchAll: CatchAll }).catchAll === (b as { catchAll: CatchAll }).catchAll;
  return a.kind === b.kind && a.id === b.id;
}

export function whyLabel(why: WhyChoice | null, homes: WhyHomes): string | null {
  if (!why) return null;
  if (why.kind === "catch-all") return CATCH_ALL_LABEL[why.catchAll];
  if (why.kind === "project") return homes.projects.find(p => p.id === why.id)?.title ?? null;
  return homes.imperatives.find(i => i.id === why.id)?.title ?? null;
}

/** Put a Why on a draft task: a confirmed home, never a suggestion. */
export function applyWhy(task: Task, why: WhyChoice | null, homes: WhyHomes): Task {
  const compass = { ...task.compass, projectSuggested: false };
  if (!why) return task;
  if (why.kind === "project") {
    const project = homes.projects.find(p => p.id === why.id);
    if (!project) return task;
    return { ...task, projectId: project.id, purpose: task.purpose || project.purpose || "", compass };
  }
  if (why.kind === "imperative") {
    if (!homes.imperatives.some(i => i.id === why.id)) return task;
    return { ...task, compass: { ...compass, imperativeIds: [why.id], imperativesSuggested: false } };
  }
  return {
    ...task,
    projectId: null,
    compass: { ...compass, catchAll: why.catchAll, catchAllConfirmed: true, catchAllSince: task.createdAt },
  };
}

// ---------------------------------------------------------------------------
// Words kept as plain words (un-parsed). Each is swapped for a token the time
// parser cannot read, then swapped back in the title.

const OPEN = "";
const CLOSE = "";

export function protect(text: string, unparsed: string[]): { text: string; restore: (s: string) => string } {
  const kept: string[] = [];
  let out = text;
  for (const phrase of unparsed) {
    if (!phrase) continue;
    const at = out.indexOf(phrase);
    if (at < 0) continue;
    const token = `${OPEN}${String.fromCharCode(0xe100 + kept.length)}${CLOSE}`;
    kept.push(phrase);
    out = out.slice(0, at) + token + out.slice(at + phrase.length);
  }
  const restore = (s: string) =>
    s.replace(new RegExp(`${OPEN}([\\uE100-\\uEFFF])${CLOSE}`, "g"), (_m, ch: string) => kept[ch.charCodeAt(0) - 0xe100] ?? "");
  return { text: out, restore };
}

// ---------------------------------------------------------------------------
// "at <saved place>" and "#<home>"

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function matchHomeTag(tag: string, homes: WhyHomes): WhyChoice | null {
  const t = norm(tag);
  if (t.length < 3) return null;
  for (const c of CATCH_ALLS) {
    const label = norm(CATCH_ALL_LABEL[c]);
    if (label === t || (t.length >= 4 && label.startsWith(t))) return { kind: "catch-all", catchAll: c };
  }
  const named: { why: WhyChoice; title: string }[] = [
    ...homes.projects.filter(p => p.status === "active").map(p => ({ why: { kind: "project" as const, id: p.id }, title: p.title })),
    ...homes.imperatives.filter(i => i.status === "active").map(i => ({ why: { kind: "imperative" as const, id: i.id }, title: i.title })),
  ];
  const exact = named.filter(n => norm(n.title) === t);
  if (exact.length === 1) return exact[0].why;
  const loose = named.filter(
    n =>
      (t.length >= 4 && norm(n.title).startsWith(t)) ||
      n.title.toLowerCase().split(/[^a-z0-9]+/).some(w => w.length >= 3 && w === t)
  );
  return loose.length === 1 ? loose[0].why : null;
}

export function cutExtras(
  text: string,
  places: Place[],
  homes: WhyHomes
): { text: string; placeId: string | null; why: WhyChoice | null } {
  let out = text;
  let placeId: string | null = null;
  const byLength = [...places].filter(p => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  for (const place of byLength) {
    const re = new RegExp(`(^|\\s)(?:at|@)\\s+(?:the\\s+)?${escape(place.name.trim())}(?=$|[\\s,.;!?])`, "i");
    const m = re.exec(out);
    if (m) {
      placeId = place.id;
      out = out.slice(0, m.index) + m[1] + out.slice(m.index + m[0].length);
      break;
    }
  }
  let why: WhyChoice | null = null;
  const tagRe = /(^|\s)#([\p{L}\p{N}_-]+)/gu;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(out))) {
    const found = matchHomeTag(m[2], homes);
    if (found) {
      why = found;
      out = out.slice(0, m.index) + m[1] + out.slice(m.index + m[0].length);
      break;
    }
  }
  return { text: out.replace(/\s{2,}/g, " "), placeId, why };
}

// ---------------------------------------------------------------------------
// Which words were understood: every word of the box that did not make it into
// the title, grouped into phrases.

export interface Span {
  start: number;
  end: number;
}

const PHRASE_START = new Set(["for", "remind", "reminder", "every", "each", "by", "due", "next", "at", "@"]);
const QUIET_WORDS = new Set(["at", "on", "for", "by", "and", "the", "a", "an", "to", "me", "in", ",", "-", "–", "—"]);
const wordKey = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}#]+|[^\p{L}\p{N}]+$/gu, "");

export function understoodSpans(raw: string, kept: string): Span[] {
  const words = [...raw.matchAll(/\S+/g)].map(m => ({ start: m.index!, end: m.index! + m[0].length, key: wordKey(m[0]) }));
  if (!words.length || words.length > 300) return [];
  const keep = (kept.match(/\S+/g) ?? []).map(wordKey);
  const n = words.length;
  const k = keep.length;
  // Longest common subsequence: the title's words, in order, inside the box.
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(k + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = k - 1; j >= 0; j--)
      table[i][j] = words[i].key && words[i].key === keep[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const inTitle = new Array<boolean>(n).fill(false);
  for (let i = 0, j = 0; i < n && j < k; ) {
    if (words[i].key && words[i].key === keep[j]) {
      inTitle[i] = true;
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  const spans: Span[] = [];
  let run: typeof words = [];
  const flush = () => {
    if (run.some(w => w.key && !QUIET_WORDS.has(w.key))) spans.push({ start: run[0].start, end: run[run.length - 1].end });
    run = [];
  };
  words.forEach((w, i) => {
    if (inTitle[i]) flush();
    else {
      // Each meaning is its own phrase, so one tap keeps just that one.
      if (run.length && (PHRASE_START.has(w.key) || raw[w.start] === "#")) flush();
      run.push(w);
    }
  });
  flush();
  return spans;
}

/** Where each kept-as-words phrase sits in the box. */
export function unparsedSpans(raw: string, unparsed: string[]): Span[] {
  const spans: Span[] = [];
  for (const phrase of unparsed) {
    const at = phrase ? raw.indexOf(phrase) : -1;
    if (at >= 0) spans.push({ start: at, end: at + phrase.length });
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Tapping at `index`: un-parse an understood phrase, or let Steadier read a kept one again. */
export function toggleAt(raw: string, index: number, understood: Span[], unparsed: string[]): string[] | null {
  const kept = unparsedSpans(raw, unparsed).find(s => index > s.start && index < s.end);
  if (kept) {
    const phrase = raw.slice(kept.start, kept.end);
    return unparsed.filter(p => p !== phrase);
  }
  const hit = understood.find(s => index > s.start && index < s.end);
  if (!hit) return null;
  return [...unparsed, raw.slice(hit.start, hit.end)];
}

// ---------------------------------------------------------------------------
// Why suggestion: a project or Imperative sharing a word with the title, or
// where earlier tasks with that word were filed. Shown dashed; only the
// owner's tap makes it the Why.

const COMMON = new Set(
  "with from that this have what when your about into after before just then them they their there will would could should call book check make sort send take".split(" ")
);
const keyWords = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 4 && !COMMON.has(w))
  );

export function suggestWhy(title: string, tasks: Task[], homes: WhyHomes): WhyChoice | null {
  const words = keyWords(title);
  if (!words.size) return null;
  const scores = new Map<string, { why: WhyChoice; score: number }>();
  const add = (why: WhyChoice, key: string, score: number) => {
    const cur = scores.get(key);
    scores.set(key, { why, score: (cur?.score ?? 0) + score });
  };
  for (const p of homes.projects.filter(p => p.status === "active")) {
    const hits = [...keyWords(p.title)].filter(w => words.has(w)).length;
    if (hits) add({ kind: "project", id: p.id }, `p:${p.id}`, hits * 2);
  }
  for (const i of homes.imperatives.filter(i => i.status === "active")) {
    const hits = [...keyWords(i.title)].filter(w => words.has(w)).length;
    if (hits) add({ kind: "imperative", id: i.id }, `i:${i.id}`, hits * 2);
  }
  const active = new Set(homes.projects.filter(p => p.status === "active").map(p => p.id));
  for (const t of tasks.slice(-400)) {
    if (!t.projectId || t.compass.projectSuggested || !active.has(t.projectId)) continue;
    const shared = [...keyWords(t.title)].filter(w => words.has(w)).length;
    if (shared) add({ kind: "project", id: t.projectId }, `p:${t.projectId}`, shared);
  }
  const ranked = [...scores.values()].sort((a, b) => b.score - a.score);
  if (!ranked.length || ranked[0].score < 2) return null;
  if (ranked[1] && ranked[1].score === ranked[0].score) return null;
  return ranked[0].why;
}

// ---------------------------------------------------------------------------
// When: what the picker changed, laid over what was typed or said.

export interface WhenPick {
  /** null = Anytime. */
  date?: string | null;
  time?: string | null;
  minutes?: number | null;
  repeat?: RepeatPreset | "none";
  /** Minutes before; null = no reminder. */
  remind?: number | null;
}

export const LENGTH_CHOICES = [15, 30, 45, 60, 90, 120, 180];
export const REMIND_CHOICES = [0, 5, 10, 15, 30, 60];
export const CAPTURE_REPEATS = REPEAT_PRESETS.filter(p => p.id !== "custom" && p.id !== "after");

export function applyWhen(parsed: TaskSchedule, pick: WhenPick, today: string, nowMinutes: number): TaskSchedule {
  const s: TaskSchedule = { ...parsed, reminders: [...parsed.reminders] };
  if (pick.date !== undefined) {
    s.date = pick.date;
    if (pick.date === null) {
      s.time = null;
      s.repeat = null;
    }
    if (s.flexibleWindow) delete s.flexibleWindow;
  }
  if (pick.time !== undefined) {
    s.time = pick.time;
    if (s.flexibleWindow) delete s.flexibleWindow;
    if (pick.time && !s.date) {
      const [h, m] = pick.time.split(":").map(Number);
      const tomorrow = new Date(`${today}T12:00:00Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      s.date = h * 60 + m <= nowMinutes ? tomorrow.toISOString().slice(0, 10) : today;
    }
  }
  if (pick.minutes !== undefined) s.minutes = pick.minutes;
  if (pick.repeat !== undefined) {
    s.repeat = pick.repeat === "none" ? null : ruleForPreset(pick.repeat, s.repeat);
    if (s.repeat && !s.date && !s.flexibleWindow) s.date = today;
  }
  if (pick.remind !== undefined) {
    s.reminders = pick.remind === null ? [] : [{ id: "rem-1", minutesBefore: pick.remind, anchor: "slot" }];
  }
  if (!s.time) s.reminders = s.reminders.filter(r => r.anchor === "deadline");
  // A time means booked.
  s.fixed = Boolean(s.time && s.date && !s.flexibleWindow);
  return s;
}

const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};

/** The When chip's words, e.g. "Tue 3pm–3:30pm", "Today", "by Fri". Empty = Anytime. */
export function whenText(s: TaskSchedule, deadline: string | null, today: string, friendly: (d: string, t: string) => string): string {
  const parts: string[] = [];
  if (s.flexibleWindow) parts.push(`${friendly(s.flexibleWindow.startDate, today)}–${friendly(s.flexibleWindow.endDate, today)}`);
  else if (s.date) parts.push(friendly(s.date, today));
  if (s.time) {
    const [h, m] = s.time.split(":").map(Number);
    const end = s.minutes ? h * 60 + m + s.minutes : null;
    parts.push(end !== null && end < 24 * 60 ? `${clock(s.time)}–${clock(`${Math.floor(end / 60)}:${end % 60}`)}` : clock(s.time));
  } else if (s.minutes) parts.push(`${s.minutes} min`);
  if (!parts.length && deadline) parts.push(`by ${friendly(deadline, today)}`);
  return parts.join(" ");
}
