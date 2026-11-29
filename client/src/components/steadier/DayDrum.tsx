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
// The drum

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
  const home = nowIndex(entries);
  const homeRef = useRef(home);
  homeRef.current = home;
  const [centre, setCentre] = useState(home);
  const drum = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const touching = useRef(false);
  const frame = useRef<number | null>(null);
  const weather = useLocalWeather();

  /** Tilt and fade each row by its distance from the slot. */
  const paint = useCallback(() => {
    const el = drum.current;
    if (!el) return;
    const top = el.scrollTop;
    const rows = el.querySelectorAll<HTMLElement>(".dd-row");
    rows.forEach((row, i) => {
      const d = (i * ROW - top) / ROW;
      const a = Math.min(Math.abs(d), 3);
      row.style.transform = `rotateX(${Math.max(-60, Math.min(60, -d * 22))}deg)`;
      row.style.opacity = String(Math.max(0.12, 1 - a * 0.32) * (row.dataset.faded === "1" ? 0.55 : 1));
    });
    const index = Math.max(0, Math.min(rows.length - 1, Math.round(top / ROW)));
    setCentre(c => (c === index ? c : index));
  }, []);

  const backToNow = useCallback((smooth: boolean) => {
    const el = drum.current;
    if (!el) return;
    el.scrollTo({ top: homeRef.current * ROW, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const armSnapBack = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (!touching.current) backToNow(true);
    }, DRUM_SNAP_BACK_MS);
  }, [backToNow]);

  // Start on Now; stay on Now as the day moves on, unless a finger is rolling it.
  useLayoutEffect(() => {
    if (timer.current === null && !touching.current) backToNow(false);
    paint();
  }, [home, entries.length, backToNow, paint]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    []
  );

  const onScroll = () => {
    if (frame.current === null)
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        paint();
      });
    const el = drum.current;
    // Resting on Now needs no snap back.
    if (el && Math.round(el.scrollTop / ROW) === homeRef.current && timer.current === null) return;
    armSnapBack();
  };

  const tap = (i: number, e: DrumEntry) => {
    if (i === centre && e.taskId) {
      onOpenTask(e.taskId);
      return;
    }
    drum.current?.scrollTo({ top: i * ROW, behavior: "smooth" });
    armSnapBack();
  };

  const selected = entries[centre] ?? null;
  return (
    <section className="dd" aria-label="Your day">
      <div className="dd-head">
        <h2 className="tp-label dd-title">Today · {dayTitle(now.date)}</h2>
        {weather?.weather && <span className="dd-weather">{weatherLine(weather.weather, weather.place)}</span>}
      </div>
      <button type="button" className="dd-line-button" onClick={onCalendar} aria-label="Open Calendar">
        <DayLine snap={snap} day={selected?.day ?? 0} minute={now.minutes} selected={selected} />
      </button>
      <div className="dd-drum-wrap" style={{ height: ROW * VISIBLE }}>
        <div className="dd-slot" aria-hidden="true" style={{ top: ROW * 2, height: ROW }} />
        <div
          ref={drum}
          className="dd-drum"
          style={{ height: ROW * VISIBLE }}
          onScroll={onScroll}
          onPointerDown={() => {
            touching.current = true;
            if (timer.current !== null) window.clearTimeout(timer.current);
          }}
          onPointerUp={() => {
            touching.current = false;
            armSnapBack();
          }}
          onPointerCancel={() => {
            touching.current = false;
            armSnapBack();
          }}
          role="listbox"
          aria-label="Bookings. Roll to look earlier or later; it returns to now after 4 seconds."
        >
          <div style={{ height: ROW * 2 }} aria-hidden="true" />
          {entries.map((e, i) => (
            <button
              key={e.key}
              type="button"
              role="option"
              aria-selected={i === centre}
              className={`dd-row dd-row--${e.kind}${i === centre ? " dd-row--centre" : ""}`}
              data-faded={e.faded ? "1" : "0"}
              style={{ height: ROW }}
              onClick={() => tap(i, e)}
            >
              <span className="dd-time">{e.time}</span>
              <span className="dd-text">
                {e.ticked && <span aria-label="done">✓ </span>}
                {e.title}
              </span>
            </button>
          ))}
          <div style={{ height: ROW * 2 }} aria-hidden="true" />
        </div>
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
