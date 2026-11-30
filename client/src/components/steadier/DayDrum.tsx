import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { drumEntries, nowIndex, type DrumEntry } from "../../domain/dayDrum";
import { adelaideClock, clockAmPm, minutesToTime } from "../../domain/time";
import { widgetSnapshot, type WidgetSnapshot, type WidgetWeather } from "../../domain/widget";
import type { Task, Workspace } from "../../domain/types";

/** Row height in px; five rows show, the middle one is the slot. */
const ROW = 44;
const VISIBLE = 5;
/** Rolls back to Now this long after the finger lets go. */
export const DRUM_SNAP_BACK_MS = 4000;

const clock = (m: number) => clockAmPm(minutesToTime(m));

function dayTitle(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(",", "");
}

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
// The day line

function DayLine({
  snap,
  day,
  minute,
  selected,
}: {
  snap: WidgetSnapshot;
  day: number;
  minute: number;
  selected: DrumEntry | null;
}) {
  const items = snap.days[day]?.items ?? [];
  let from = 7 * 60;
  let to = 21 * 60;
  if (day === 0) {
    from = snap.stripFrom;
    to = snap.stripTo;
  } else if (items.length) {
    from = Math.min(from, Math.floor(items[0].start / 60) * 60);
    to = Math.min(24 * 60, Math.max(to, Math.ceil(Math.max(...items.map(i => i.end)) / 60) * 60));
  }
  if (to <= from) to = from + 60;
  const pct = (m: number) => `${(Math.max(from, Math.min(to, m)) - from) / (to - from) * 100}%`;
  const step = to - from > 15 * 60 ? 180 : 120;
  const hours: number[] = [];
  for (let m = Math.ceil(from / 60) * 60; m <= to; m += 60) hours.push(m);
  const label = snap.days[day]?.label ?? "Today";
  return (
    <div className="dd-line" role="img" aria-label={`${label}: ${items.length} booked`}>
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
        {items.map(it => {
          const end = Math.max(it.likelyEnd, it.start + 5);
          return (
            <span
              key={`${it.taskId}-${it.start}`}
              className={`dd-block${it.done ? " dd-block--done" : ""}${it.slipped && !it.done ? " dd-block--slipped" : ""}${it.clash && !it.done ? " dd-block--clash" : ""}`}
              style={{ left: pct(it.start), width: `calc(${pct(end)} - ${pct(it.start)})` }}
            />
          );
        })}
        {day === 0 && minute > from && <span className="dd-past" style={{ width: pct(minute) }} />}
        {selected?.start != null && selected.end != null && selected.end > selected.start && (
          <span
            className="dd-outline"
            style={{ left: pct(selected.start), width: `calc(${pct(selected.end)} - ${pct(selected.start)})` }}
          />
        )}
        {day === 0 && minute >= from && minute <= to && <span className="dd-now" style={{ left: pct(minute) }} />}
      </div>
    </div>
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

  /** Tilt and fade each row by its distance from the slot. */
  const paint = useCallback(() => {
    const box = el.current;
    if (!box) return;
    const top = box.scrollTop;
    const items = box.querySelectorAll<HTMLElement>(".dd-row");
    items.forEach((row, i) => {
      const d = (i * ROW - top) / ROW;
      const a = Math.min(Math.abs(d), 3);
      row.style.transform = `rotateX(${Math.max(-60, Math.min(60, -d * 22))}deg)`;
      row.style.opacity = String(Math.max(0.12, 1 - a * 0.32) * (row.dataset.faded === "1" ? 0.55 : 1));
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
      <div className="dd-slot" aria-hidden="true" style={{ top: ROW * 2, height: ROW }} />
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
        <div style={{ height: ROW * 2 }} aria-hidden="true" />
        {rows.map((r, i) => (
          <button
            key={r.key}
            type="button"
            role="option"
            aria-selected={i === index}
            aria-label={r.label}
            className={`dd-row${r.className ? ` ${r.className}` : ""}${i === index ? " dd-row--centre" : ""}`}
            data-faded={r.faded ? "1" : "0"}
            style={{ height: ROW }}
            onClick={() => onTap(i)}
          >
            {r.content}
          </button>
        ))}
        <div style={{ height: ROW * 2 }} aria-hidden="true" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The roller: days on the left, that day's bookings on the right

/** The bookings for one day of the roller (no day headings: the left wheel names the day). */
export function dayRows(entries: DrumEntry[], day: number): DrumEntry[] {
  return entries.filter(e => e.day === day && e.kind !== "heading");
}

export default function DayDrum({
  workspace,
  tasks,
  onOpenTask,
  onCalendar,
}: {
  workspace: Workspace;
  tasks: Task[];
  onOpenTask: (taskId: string) => void;
  onCalendar: () => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(t => t + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const now = adelaideClock();
  const snap = useMemo(
    () => widgetSnapshot(workspace, tasks, now.date, now.minutes, new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspace, tasks, now.date, now.minutes]
  );
  const entries = useMemo(() => drumEntries(snap, now.minutes), [snap, now.minutes]);
  const todayHome = nowIndex(dayRows(entries, 0));
  const [day, setDay] = useState(0);
  const [centre, setCentre] = useState(todayHome);
  const rows = useMemo(() => dayRows(entries, day), [entries, day]);
  const timer = useRef<number | null>(null);
  const touching = useRef(false);
  const weather = useLocalWeather();

  const backToNow = useCallback(() => {
    setDay(0);
    setCentre(nowIndex(dayRows(entries, 0)));
  }, [entries]);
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
  useEffect(() => {
    if (timer.current === null && !touching.current && day === 0) setCentre(todayHome);
  }, [todayHome, day]);
  useEffect(() => () => void (timer.current !== null && window.clearTimeout(timer.current)), []);

  const pickDay = (i: number) => {
    setDay(i);
    setCentre(i === 0 ? todayHome : 0);
    armSnapBack();
  };
  const pickRow = (i: number) => {
    setCentre(i);
    if (!(day === 0 && i === todayHome)) armSnapBack();
  };
  const tapRow = (i: number) => {
    const e = rows[i];
    if (i === centre && e?.taskId) {
      onOpenTask(e.taskId);
      return;
    }
    pickRow(i);
  };

  const selected = rows[Math.min(centre, rows.length - 1)] ?? null;
  const dayLabel = snap.days[day]?.label ?? "Today";
  return (
    <section className="dd" aria-label="Your day">
      <div className="dd-head">
        <h2 className="tp-label dd-title">Your day · {dayTitle(snap.days[day]?.date ?? now.date)}</h2>
        {weather?.weather && <span className="dd-weather">{weatherLine(weather.weather, weather.place)}</span>}
      </div>
      <button type="button" className="dd-line-button" onClick={onCalendar} aria-label="Open Calendar">
        <DayLine snap={snap} day={day} minute={now.minutes} selected={selected} />
      </button>
      <div className="dd-wheels">
        <Wheel
          className="dd-days"
          rows={snap.days.map((d, i) => ({ key: d.date, label: d.label, content: <span className="dd-text">{d.label}</span>, className: i === 0 ? "dd-row--now" : undefined }))}
          index={day}
          onIndex={pickDay}
          onTap={pickDay}
          onTouch={onTouch}
          label="Days. Roll to change day; it returns to today after 4 seconds."
        />
        <Wheel
          className="dd-items"
          rows={(rows.length ? rows : [{ key: "none", kind: "item" as const, day, time: "", title: "Nothing booked", faded: true } as DrumEntry]).map(e => ({
            key: e.key,
            faded: e.faded,
            className: `dd-row--${e.kind}`,
            label: [e.time, e.ticked ? "done" : "", e.title].filter(Boolean).join(" "),
            content: (
              <>
                <span className="dd-time">{e.time}</span>
                <span className="dd-text">
                  {e.ticked && <span aria-hidden="true">✓ </span>}
                  {e.title}
                </span>
              </>
            ),
          }))}
          index={Math.min(centre, Math.max(0, rows.length - 1))}
          onIndex={pickRow}
          onTap={tapRow}
          onTouch={onTouch}
          label={`${dayLabel}'s bookings. Roll to look earlier or later; it returns to now after 4 seconds.`}
        />
      </div>
      <div className="dd-detail" aria-live="polite">
        {selected?.meta && <span>{selected.meta}</span>}
        {selected?.chip && (
          <span className={`tp-chip${selected.chip.red ? " tp-chip--red" : ""}`}>{selected.chip.text}</span>
        )}
        {selected?.leave && <span className={selected.leaveRed ? "dd-leave--red" : undefined}>{selected.leave}</span>}
      </div>
    </section>
  );
}
