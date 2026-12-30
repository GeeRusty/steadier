import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { drumEntries, type DrumEntry } from "../../domain/dayDrum";
import { adelaideClock, clockAmPm, DEFAULT_PLANNING, minutesToTime, shiftDays, timeToMinutes } from "../../domain/time";
import { widgetSnapshot, type WidgetWeather } from "../../domain/widget";
import {
  barrelBookings,
  barrelDates,
  barrelWeeks,
  bookedMinutes,
  bookedText,
  dayTitle,
  freeGaps,
  mondayIndex,
  mondayOf,
  monthCells,
  monthTitle,
  sameMonth,
  shortDay,
  weekDates,
  weekLabel,
} from "../../domain/dayBarrel";
import { blocksOf, currentBlock, dayBlocks, type DayBlock } from "../../domain/blocks";
import type { Task, Workspace } from "../../domain/types";

/** Row height in px (three short lines fit); three rows show, the middle one is the slot. */
const ROW = 48;
const SIDE = 1;
const VISIBLE = SIDE * 2 + 1;
/** The bookings column and the view roll back this long after the finger lets go. A picked day stays until Back to today (owner, 30 Dec 2026). */
export const DRUM_SNAP_BACK_MS = 4000;

const clock = (m: number) => clockAmPm(minutesToTime(m));


// ---------------------------------------------------------------------------
// Weather for where the phone is (rounded to about 10 km before it leaves)

type Located = { weather: WidgetWeather | null; place: string };

function roughPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise(resolve => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    const ask = () =>
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: Math.round(pos.coords.latitude * 10) / 10, lng: Math.round(pos.coords.longitude * 10) / 10 }),
        () => resolve(null),
        { enableHighAccuracy: false, maximumAge: 30 * 60_000, timeout: 8000 }
      );
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (!perms?.query) return ask();
    perms
      .query({ name: "geolocation" as PermissionName })
      .then(state => (state.state === "denied" ? resolve(null) : ask()))
      .catch(ask);
  });
}

function useLocalWeather(): Located | null {
  const [located, setLocated] = useState<Located | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const point = await roughPosition();
      const query = point ? `?lat=${point.lat}&lng=${point.lng}` : "";
      try {
        const r = await fetch(`/api/steadier/weather${query}`, { credentials: "same-origin" });
        if (!r.ok) return;
        const body = (await r.json()) as Located;
        if (alive && body.weather) setLocated(body);
      } catch {
        // No weather is fine; nothing else depends on it.
      }
    };
    void load();
    const timer = window.setInterval(load, 15 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);
  return located;
}

export function weatherLine(w: WidgetWeather, place: string): string {
  const parts = [`${w.temp}° ${w.text}`.trim()];
  if (w.high !== null && w.low !== null) parts.push(`${w.high}°/${w.low}°`);
  if (w.rain !== null && w.rain >= 20) parts.push(`rain ${w.rain}%`);
  const at = adelaideClock(new Date(w.at)).minutes;
  parts.push(`${place === "Adelaide" ? "Adelaide · " : ""}${clock(at)}`);
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// The day line: one day's bookings across the hours

interface LineItem {
  taskId: string;
  start: number;
  end: number;
  likelyEnd?: number;
  done?: boolean;
  slipped?: boolean;
  clash?: boolean;
}

function lineWindow(items: { start: number; end: number }[], isToday: boolean, stripFrom: number, stripTo: number): [number, number] {
  let from = 7 * 60;
  let to = 21 * 60;
  if (isToday) {
    from = Math.min(stripFrom, ...items.map(i => Math.floor(i.start / 60) * 60));
    to = Math.min(24 * 60, Math.max(stripTo, ...items.map(i => Math.ceil(i.end / 60) * 60)));
  } else if (items.length) {
    from = Math.min(from, ...items.map(i => Math.floor(i.start / 60) * 60));
    to = Math.min(24 * 60, Math.max(to, Math.ceil(Math.max(...items.map(i => i.end)) / 60) * 60));
  }
  if (to <= from) to = from + 60;
  return [from, to];
}

function DayLine({
  items,
  blocks,
  isToday,
  minute,
  from,
  to,
  label,
  selected,
}: {
  items: LineItem[];
  blocks: DayBlock[];
  isToday: boolean;
  minute: number;
  from: number;
  to: number;
  label: string;
  selected: { start: number | null; end: number | null } | null;
}) {
  const pct = (m: number) => `${(Math.max(from, Math.min(to, m)) - from) / (to - from) * 100}%`;
  const step = to - from > 15 * 60 ? 180 : 120;
  const hours: number[] = [];
  for (let m = Math.ceil(from / 60) * 60; m <= to; m += 60) hours.push(m);
  return (
    <div className="dd-line" role="img" aria-label={`${label}: ${blocks.length} ${blocks.length === 1 ? "block" : "blocks"}, ${items.length} booked`}>
      <div className="dd-hours" aria-hidden="true">
        {hours.filter(m => m % step === 0).map(m => (
          <span key={m} className="dd-hour" style={{ left: pct(m) }}>
            {clock(m)}
          </span>
        ))}
      </div>
      <div className="dd-track" aria-hidden="true">
        {hours.map(m => (
          <span key={m} className="dd-tick" style={{ left: pct(m) }} />
        ))}
        {blocks.map(b => (
          <span
            key={b.block.id}
            className={`dd-zone bk-c-${b.block.colour}`}
            style={{ left: pct(b.start), width: `calc(${pct(b.end)} - ${pct(b.start)})` }}
          />
        ))}
        {items.map(it => {
          const end = Math.max(it.likelyEnd ?? it.end, it.start + 5);
          return (
            <span
              key={`${it.taskId}-${it.start}`}
              className={`dd-block${it.done ? " dd-block--done" : ""}${it.slipped && !it.done ? " dd-block--slipped" : ""}${it.clash && !it.done ? " dd-block--clash" : ""}`}
              style={{ left: pct(it.start), width: `calc(${pct(end)} - ${pct(it.start)})` }}
            />
          );
        })}
        {selected?.start != null && selected.end != null && selected.end > selected.start && (
          <span
            className="dd-outline"
            style={{ left: pct(selected.start), width: `calc(${pct(selected.end)} - ${pct(selected.start)})` }}
          />
        )}
        {isToday && minute >= from && minute <= to && <span className="dd-now" style={{ left: pct(minute) }} />}
      </div>
    </div>
  );
}

/** A small track for one day of the Week view: booked blocks between 7am and 9pm. */
function MiniTrack({ items, isToday, minute }: { items: LineItem[]; isToday: boolean; minute: number }) {
  const from = 7 * 60;
  const to = 21 * 60;
  const pct = (m: number) => ((Math.max(from, Math.min(to, m)) - from) / (to - from)) * 100;
  return (
    <span className="dd-mini" aria-hidden="true">
      {items.map(it => (
        <span
          key={`${it.taskId}-${it.start}`}
          className={`dd-mini-block${it.done ? " dd-block--done" : ""}`}
          style={{ left: `${pct(it.start)}%`, width: `${Math.max(1.5, pct(Math.max(it.likelyEnd ?? it.end, it.start + 5)) - pct(it.start))}%` }}
        />
      ))}
      {isToday && minute >= from && minute <= to && <span className="dd-mini-now" style={{ left: `${pct(minute)}%` }} />}
    </span>
  );
}

// ---------------------------------------------------------------------------
// One rolling column

interface WheelRow {
  key: string;
  faded?: boolean;
  className?: string;
  content: React.ReactNode;
  label: string;
}

/**
 * A rolling column. The parent owns which row sits in the slot (`index`); a
 * finger rolling it reports the new one through `onIndex`.
 */
function Wheel({
  rows,
  index,
  onIndex,
  onTap,
  onTouch,
  label,
  className,
}: {
  rows: WheelRow[];
  index: number;
  onIndex: (i: number) => void;
  onTap: (i: number) => void;
  /** true while a finger is on it, false when it lets go. */
  onTouch: (down: boolean) => void;
  label: string;
  className: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  /** While the wheel glides to a row the parent picked, rows it passes aren't choices. */
  const gliding = useRef<{ to: number; until: number } | null>(null);

  /** Tilt each row by its distance from the slot. No fading: the text stays easy to read. */
  const paint = useCallback(() => {
    const box = el.current;
    if (!box) return;
    const top = box.scrollTop;
    const items = box.querySelectorAll<HTMLElement>(".dd-row");
    items.forEach((row, i) => {
      const d = (i * ROW - top) / ROW;
      row.style.transform = `rotateX(${Math.max(-60, Math.min(60, -d * 22))}deg)`;
    });
    return Math.max(0, Math.min(items.length - 1, Math.round(top / ROW)));
  }, []);

  // Follow the parent: roll to its row when it changes (a new day, back to now).
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    const at = Math.round(box.scrollTop / ROW);
    if (at !== index) {
      gliding.current = { to: index, until: Date.now() + 800 };
      box.scrollTo({ top: index * ROW, behavior: Math.abs(at - index) > 3 ? "auto" : "smooth" });
    }
    paint();
  }, [index, rows.length, paint]);

  useEffect(() => () => void (frame.current !== null && cancelAnimationFrame(frame.current)), []);

  const onScroll = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const i = paint();
      const glide = gliding.current;
      if (glide) {
        if (i === glide.to || Date.now() > glide.until) gliding.current = null;
        return;
      }
      if (i !== undefined && i !== indexRef.current) onIndex(i);
    });
  };

  return (
    <div className={`dd-drum-wrap ${className}`} style={{ height: ROW * VISIBLE }}>
      <div className="dd-slot" aria-hidden="true" style={{ top: ROW * SIDE, height: ROW }} />
      <div
        ref={el}
        className="dd-drum"
        style={{ height: ROW * VISIBLE }}
        onScroll={onScroll}
        onPointerDown={() => {
          gliding.current = null;
          onTouch(true);
        }}
        onPointerUp={() => onTouch(false)}
        onPointerCancel={() => onTouch(false)}
        role="listbox"
        aria-label={label}
      >
        <div style={{ height: ROW * SIDE }} aria-hidden="true" />
        {rows.map((r, i) => (
          <button
            key={r.key}
            type="button"
            role="option"
            aria-selected={i === index}
            aria-label={r.label}
            className={`dd-row${r.className ? ` ${r.className}` : ""}${i === index ? " dd-row--centre" : ""}`}
            style={{ height: ROW }}
            onClick={() => onTap(i)}
          >
            {r.content}
          </button>
        ))}
        <div style={{ height: ROW * SIDE }} aria-hidden="true" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The barrel: Week · Day · Bookings, then Day | Week | Month

/** The bookings for one day of the roller (no day headings: the Day column names the day). */
export function dayRows(entries: DrumEntry[], day: number): DrumEntry[] {
  return entries.filter(e => e.day === day && e.kind !== "heading");
}

type BarrelView = "day" | "week" | "month";

/** One row of the Bookings column: a booking (or Now), a free gap, or nothing. */
interface BookingRow {
  key: string;
  entry: DrumEntry | null;
  free: { start: number; minutes: number } | null;
  time: string;
  title: string;
  faded: boolean;
  ticked: boolean;
  kind: string;
  taskId: string | null;
  start: number | null;
  end: number | null;
  blockId?: string;
}

function blockRow(b: DayBlock): BookingRow {
  return {
    key: `block:${b.block.id}:${b.start}`,
    entry: null,
    free: null,
    time: clock(b.start),
    title: `${b.block.icon ? `${b.block.icon} ` : ""}${b.block.name}`,
    faded: false,
    ticked: b.done,
    kind: "block",
    taskId: null,
    start: b.start,
    end: b.end,
    blockId: b.block.id,
  };
}

/** Puts a row in by its start time, after `after`, before anything starting then or later. */
function insertAt(rows: BookingRow[], row: BookingRow, after = -1, before = rows.length) {
  let at = rows.findIndex((r, i) => i > after && i < before && r.start !== null && r.start >= row.start!);
  if (at < 0) at = before;
  rows.splice(at, 0, row);
}

const freeText = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

function freeRow(date: string, g: { start: number; minutes: number }): BookingRow {
  return {
    key: `free:${date}:${g.start}`,
    entry: null,
    free: g,
    time: clock(g.start),
    title: `Free · ${freeText(g.minutes)}`,
    faded: false,
    ticked: false,
    kind: "free",
    taskId: null,
    start: g.start,
    end: g.start + g.minutes,
  };
}

export default function DayDrum({
  workspace,
  tasks,
  onOpenTask,
  onOpenBlock,
  onAddAt,
  date: pickedDate,
  onDate,
}: {
  workspace: Workspace;
  tasks: Task[];
  onOpenTask: (taskId: string) => void;
  onOpenBlock?: (blockId: string) => void;
  /** The day picked, when the page shows that day under the barrels. */
  date?: string;
  onDate?: (date: string) => void;
  /** + Add on a free gap: capture something on that day at that minute. */
  onAddAt?: (date: string, minute: number) => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(t => t + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const now = adelaideClock();
  const today = now.date;
  const planning = workspace.planning ?? DEFAULT_PLANNING;
  const dayStart = timeToMinutes(planning.dayStart);
  const dayEnd = timeToMinutes(planning.dayEnd);
  const snap = useMemo(
    () => widgetSnapshot(workspace, tasks, now.date, now.minutes, new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspace, tasks, now.date, now.minutes]
  );
  const entries = useMemo(() => drumEntries(snap, now.minutes), [snap, now.minutes]);
  const dates = useMemo(() => barrelDates(today), [today]);
  const weeks = useMemo(() => barrelWeeks(dates), [dates]);
  const others = useMemo(
    () => barrelBookings(workspace, tasks, today, dates.filter(d => d !== today)),
    [workspace, tasks, today, dates]
  );
  const todayItems = snap.days[0]?.items ?? [];
  const itemsFor = useCallback(
    (date: string): LineItem[] => (date === today ? todayItems : others.get(date) ?? []),
    [today, todayItems, others]
  );

  const blocksFor = useCallback((d: string) => dayBlocks(blocksOf(workspace), d), [workspace]);

  /** The Bookings column for a date: blocks and bookings, with free gaps of an hour or more from now on. */
  const rowsFor = useCallback(
    (date: string): BookingRow[] => {
      if (date === today) {
        const base: BookingRow[] = dayRows(entries, 0).map(e => ({
          key: e.key,
          entry: e,
          free: null,
          time: e.time,
          // The time column already says Now, so the slot is just the task's name.
          title: (e.kind === "now" && todayItems.find(i => i.taskId === e.taskId)?.title) || e.title,
          faded: e.faded,
          ticked: e.ticked,
          kind: e.kind,
          taskId: e.taskId,
          start: e.start,
          end: e.end,
        }));
        const blocks = blocksFor(date);
        const gaps = freeGaps(
          [...todayItems.filter(i => !i.done).map(i => ({ start: i.start, end: Math.max(i.end, i.likelyEnd) })), ...blocks],
          Math.max(dayStart, Math.ceil(now.minutes / 5) * 5),
          dayEnd
        );
        const nowAt = () => base.findIndex(r => r.kind === "now");
        const on = currentBlock(blocks, now.minutes);
        for (const g of gaps) insertAt(base, freeRow(date, g), nowAt());
        for (const b of blocks) {
          const nowRow = base[nowAt()];
          // Nothing booked now: the Now row names the block that's on.
          if (b === on && nowRow && !nowRow.taskId) Object.assign(nowRow, { ...blockRow(b), key: nowRow.key, kind: "now", time: "Now" });
          else if (b.start <= now.minutes) insertAt(base, blockRow(b), -1, Math.max(0, nowAt()));
          else insertAt(base, blockRow(b), nowAt());
        }
        return base;
      }
      const items = others.get(date) ?? [];
      const rows: BookingRow[] = items.map(i => ({
        key: `${date}:${i.taskId}:${i.start}`,
        entry: null,
        free: null,
        time: clock(i.start),
        title: i.title,
        faded: i.done,
        ticked: i.done,
        kind: "item",
        taskId: i.taskId,
        start: i.start,
        end: i.end,
      }));
      if (date > today) {
        for (const g of freeGaps([...items, ...blocksFor(date)], dayStart, dayEnd)) insertAt(rows, freeRow(date, g));
      }
      for (const b of blocksFor(date)) insertAt(rows, blockRow(b));
      return rows;
    },
    [today, entries, todayItems, others, blocksFor, dayStart, dayEnd, now.minutes]
  );

  const homeIndex = (rows: BookingRow[], date: string) => {
    if (date === today) return Math.max(0, rows.findIndex(r => r.kind === "now"));
    const first = rows.findIndex(r => r.free === null && (r.taskId || r.blockId));
    return first < 0 ? 0 : first;
  };

  const [ownDate, setOwnDate] = useState(today);
  const date = pickedDate ?? ownDate;
  const setDate = (d: string) => {
    setOwnDate(d);
    onDate?.(d);
  };
  const [view, setView] = useState<BarrelView>("day");
  const rows = useMemo(() => rowsFor(date), [rowsFor, date]);
  const [centre, setCentre] = useState(() => homeIndex(rowsFor(today), today));
  const timer = useRef<number | null>(null);
  const touching = useRef(false);
  const weather = useLocalWeather();

  const backToNow = useCallback(() => {
    setView("day");
    setCentre(homeIndex(rowsFor(date), date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, date, rowsFor]);
  const backRef = useRef(backToNow);
  backRef.current = backToNow;

  const armSnapBack = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (!touching.current) backRef.current();
    }, DRUM_SNAP_BACK_MS);
  }, []);
  const onTouch = (down: boolean) => {
    touching.current = down;
    if (down && timer.current !== null) window.clearTimeout(timer.current);
    if (!down) armSnapBack();
  };

  // Stay on Now as the day moves on, unless a finger has rolled away.
  const todayHome = homeIndex(rowsFor(today), today);
  useEffect(() => {
    if (timer.current === null && !touching.current && date === today && view === "day") setCentre(todayHome);
  }, [todayHome, date, today, view]);
  useEffect(() => () => void (timer.current !== null && window.clearTimeout(timer.current)), []);
  // Another day (or Back to today): its first booking, or Now, in the slot.
  useEffect(() => {
    setCentre(homeIndex(rowsFor(date), date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);
  // A new day: start again from today.
  useEffect(() => {
    setDate(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  const pickDate = (next: string) => {
    const d = next < dates[0] ? dates[0] : next > dates[dates.length - 1] ? dates[dates.length - 1] : next;
    setDate(d);
    setCentre(homeIndex(rowsFor(d), d));
    armSnapBack();
  };
  const pickView = (next: BarrelView) => {
    setView(next);
    armSnapBack();
  };
  const pickRow = (i: number) => {
    setCentre(i);
    if (!(date === today && i === todayHome)) armSnapBack();
  };
  const tapRow = (i: number) => {
    const r = rows[i];
    if (i === centre && r) {
      if (r.taskId) return onOpenTask(r.taskId);
      if (r.blockId && onOpenBlock) return onOpenBlock(r.blockId);
      if (r.free && onAddAt) return onAddAt(date, r.free.start);
    }
    pickRow(i);
  };

  const shown = rows.length ? rows : [{ key: "none", entry: null, free: null, time: "", title: "Nothing booked", faded: true, ticked: false, kind: "item", taskId: null, start: null, end: null } as BookingRow];
  const at = Math.min(centre, Math.max(0, shown.length - 1));
  const selected = shown[at] ?? null;
  const isToday = date === today;
  const items = itemsFor(date);
  const blocks = blocksFor(date);
  const [from, to] = lineWindow([...items, ...blocks], isToday, snap.stripFrom, snap.stripTo);
  const weekIndex = Math.max(0, weeks.indexOf(mondayOf(date)));
  const dayIndex = Math.max(0, dates.indexOf(date));
  const inRange = (d: string) => d >= dates[0] && d <= dates[dates.length - 1];

  /** Tap on the day line: a booking opens; a gap adds something there (today and later). */
  const tapLine = (event: React.MouseEvent<HTMLButtonElement>) => {
    const track = event.currentTarget.querySelector(".dd-track");
    if (!track) return;
    const box = track.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
    const minute = Math.round(from + x * (to - from));
    const hit = items.find(i => minute >= i.start && minute <= Math.max(i.likelyEnd ?? i.end, i.start + 10));
    if (hit) return onOpenTask(hit.taskId);
    const zone = blocks.find(b => minute >= b.start && minute <= b.end);
    if (zone && onOpenBlock) return onOpenBlock(zone.block.id);
    if (onAddAt && date >= today && (!isToday || minute >= now.minutes)) onAddAt(date, Math.round(minute / 15) * 15);
  };

  return (
    <section className="dd" aria-label="Your day">
      <div className="dd-head">
        <h2 className="tp-label dd-title">Your day · {dayTitle(date)}</h2>
        {isToday && weather?.weather && <span className="dd-weather">{weatherLine(weather.weather, weather.place)}</span>}
      </div>
      <div className="dd-wheels dd-wheels--three">
        <Wheel
          className="dd-weeks"
          rows={weeks.map(w => ({ key: w, label: weekLabel(w, today), content: <span className="dd-text">{weekLabel(w, today)}</span> }))}
          index={weekIndex}
          onIndex={i => pickDate(shiftDays(weeks[i], mondayIndex(date)))}
          onTap={i => pickDate(shiftDays(weeks[i], mondayIndex(date)))}
          onTouch={onTouch}
          label="Weeks. Roll to jump a week."
        />
        <Wheel
          className="dd-days"
          rows={dates.map(d => ({
            key: d,
            label: d === today ? `${shortDay(d)}, today` : shortDay(d),
            className: d === today ? "dd-row--now" : undefined,
            content: (
              <span className="dd-text dd-daytext">
                {shortDay(d)}
                {d === today && <span className="dd-sub">Today</span>}
              </span>
            ),
          }))}
          index={dayIndex}
          onIndex={i => pickDate(dates[i])}
          onTap={i => pickDate(dates[i])}
          onTouch={onTouch}
          label="Days. Roll to change day; it stays there until Back to today."
        />
        <Wheel
          className="dd-items"
          rows={shown.map(r => ({
            key: r.key,
            faded: r.faded,
            className: `dd-row--${r.kind}`,
            label: r.free ? `${r.time} ${r.title}. Tap again to add something then.` : [r.time, r.ticked ? "done" : "", r.title].filter(Boolean).join(" "),
            content: (
              <>
                <span className="dd-time">{r.time}</span>
                <span className="dd-text">
                  {r.ticked && <span aria-hidden="true">✓ </span>}
                  {r.title}
                </span>
                {r.free && onAddAt && <span className="dd-add">+ Add</span>}
              </>
            ),
          }))}
          index={at}
          onIndex={pickRow}
          onTap={tapRow}
          onTouch={onTouch}
          label={`${shortDay(date)}'s blocks, bookings and free time. Roll to look earlier or later; it returns after 4 seconds.`}
        />
      </div>
      <div className="dd-detail" aria-live="polite">
        {selected?.entry?.meta && <span>{selected.entry.meta}</span>}
        {selected?.entry?.chip && (
          <span className={`tp-chip${selected.entry.chip.red ? " tp-chip--red" : ""}`}>{selected.entry.chip.text}</span>
        )}
        {selected?.entry?.leave && <span className={selected.entry.leaveRed ? "dd-leave--red" : undefined}>{selected.entry.leave}</span>}
        {selected?.free && onAddAt && <span>Tap it again to add something then</span>}
      </div>

      <div className="segmented dd-views" role="group" aria-label="Day, Week or Month">
        {(["day", "week", "month"] as const).map(v => (
          <button key={v} type="button" className={view === v ? "on" : ""} aria-pressed={view === v} onClick={() => pickView(v)}>
            {v === "day" ? "Day" : v === "week" ? "Week" : "Month"}
          </button>
        ))}
      </div>

      {view === "day" && (
        <button type="button" className="dd-line-button" onClick={tapLine} aria-label={`${dayTitle(date)} timeline: tap a booking or block to open it, or a gap to add something there`}>
          <DayLine items={items} blocks={blocks} isToday={isToday} minute={now.minutes} from={from} to={to} label={dayTitle(date)} selected={selected} />
        </button>
      )}

      {view === "week" && (
        <ul className="dd-week" aria-label={`Week of ${dayTitle(mondayOf(date))}`}>
          {weekDates(date).map(d => {
            const its = itemsFor(d);
            return (
              <li key={d}>
                <button
                  type="button"
                  className={`dd-week-row${d === date ? " is-picked" : ""}${d === today ? " is-today" : ""}`}
                  aria-pressed={d === date}
                  disabled={!inRange(d)}
                  onClick={() => pickDate(d)}
                >
                  <span className="dd-week-day">{shortDay(d)}</span>
                  <MiniTrack items={its} isToday={d === today} minute={now.minutes} />
                  <span className="dd-week-total">{bookedText(bookedMinutes(its))}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {view === "month" && (
        <div className="dd-month" aria-label={monthTitle(date)}>
          <p className="dd-month-title">{monthTitle(date)}</p>
          <div className="dd-month-grid" aria-hidden="true">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(w => (
              <span key={w} className="dd-month-wd">{w}</span>
            ))}
          </div>
          <div className="dd-month-grid">
            {monthCells(date).map(d => {
              const booked = bookedMinutes(itemsFor(d));
              return (
                <button
                  key={d}
                  type="button"
                  className={`dd-month-cell${d === date ? " is-picked" : ""}${d === today ? " is-today" : ""}${sameMonth(d, date) ? "" : " is-other"}`}
                  aria-pressed={d === date}
                  aria-label={`${dayTitle(d)}${d === today ? ", today" : ""}: ${booked ? `${bookedText(booked)} booked` : "nothing booked"}`}
                  disabled={!inRange(d)}
                  onClick={() => pickDate(d)}
                >
                  <span>{Number(d.slice(8, 10))}</span>
                  <span className="dd-month-bar" style={{ width: booked ? `${Math.min(100, Math.max(15, (booked / 480) * 100))}%` : 0 }} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
