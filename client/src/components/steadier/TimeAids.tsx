import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { adelaideTimestamp } from "../../../../shared/time";
import { headsUpNow, wrapToTray, wrapUps } from "../../domain/blockAids";
import { blocksOf } from "../../domain/blocks";
import { photosOf } from "../../domain/photos";
import { iconChoices, withIcon } from "../../domain/taskIcon";
import { DEFAULT_AIDS, FIVE_MS, fiveNow, isQuiet, type AidSettings } from "../../domain/timeAids";
import { adelaideClock } from "../../domain/time";
import type { Task, Workspace } from "../../domain/types";
import { phoneRings } from "../../hooks/useBlockSounds";
import { systemNotify } from "../../hooks/useReminders";
import { useWakeLock } from "../../hooks/useWakeLock";
import { photoUrl } from "../../lib/photoUpload";
import { playTone } from "../../lib/tones";

interface Aids {
  settings: AidSettings;
  /** The task a 5-minute timer or the focus timer is running on: no button there. */
  timing: ReadonlySet<string>;
  /** Absent = Just 5 min can't be started here. */
  onFive?: (taskId: string) => void;
  /** Photos live on the server, so only with sync on. */
  photos: boolean;
}
const AidsContext = createContext<Aids>({ settings: DEFAULT_AIDS, timing: new Set(), photos: false });
export const AidsProvider = AidsContext.Provider;
export const useAids = () => useContext(AidsContext);

/** A kitchen timer: the slice is the time left, and shrinks. */
export function PieTimer({ left, size = 56 }: { left: number; size?: number }) {
  const part = Math.max(0, Math.min(1, left));
  const angle = part * 2 * Math.PI;
  // The slice closes clockwise, back to the top.
  const x = 32 - 28 * Math.sin(angle);
  const y = 32 - 28 * Math.cos(angle);
  return (
    <svg className="ta-pie" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="30" className="ta-pie-face" />
      {part >= 0.999 ? <circle cx="32" cy="32" r="28" className="ta-pie-slice" /> : part > 0 && <path className="ta-pie-slice" d={`M32 32 L32 4 A28 28 0 ${part > 0.5 ? 1 : 0} 0 ${x.toFixed(2)} ${y.toFixed(2)} Z`} />}
    </svg>
  );
}

/** Just 5 min: a 5-minute timer on this task, nothing more. */
export function JustFive({ taskId, title, className = "ta-five", onStarted }: { taskId: string; title: string; className?: string; onStarted?: () => void }) {
  const { settings, timing, onFive } = useAids();
  if (!settings.five || !onFive || timing.has(taskId)) return null;
  return (
    <button
      type="button"
      className={className}
      aria-label={`Just 5 min on ${title}`}
      onClick={() => {
        onFive(taskId);
        onStarted?.();
      }}
    >
      Just 5 min
    </button>
  );
}

/** One photo of the job on today's cards: the newest on the task. Tap opens the task. */
export function JobPhoto({ task, onOpen }: { task: Task | undefined; onOpen: () => void }) {
  const { settings, photos } = useAids();
  const [gone, setGone] = useState(false);
  const photo = photosOf(task).at(-1);
  if (!task || !photo || !settings.jobPhoto || !photos || gone) return null;
  return (
    <button type="button" className="ta-photo" aria-label={`Photo for ${task.title}. Open the task`} onClick={onOpen}>
      <img src={photoUrl(photo.hash, true)} alt="" loading="lazy" onError={() => setGone(true)} />
    </button>
  );
}

const clockLeft = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The running 5 minutes on every page; at the end, only Continue or Stop. */
export function FiveBar({ workspace, readOnly, onContinue, onStop }: { workspace: Workspace; readOnly: boolean; onContinue: (task: Task) => void; onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const five = workspace.aids?.five;
  useEffect(() => {
    if (!five) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [five?.endsAt]);
  const shown = five ? fiveNow(workspace, now) : null;
  useWakeLock(shown !== null && !shown.ended);

  // Rings once, when it ends in front of you: not when an ended one is loaded.
  const running = useRef<number | null>(null);
  useEffect(() => {
    if (!shown) {
      running.current = null;
      return;
    }
    if (!shown.ended) {
      running.current = shown.endsAt;
      return;
    }
    if (running.current !== shown.endsAt) return;
    running.current = null;
    if (phoneRings(workspace) && blocksOf(workspace).phone?.chimes) return;
    if (workspace.aids?.settings?.fiveChime !== false && !isQuiet(workspace, new Date())) playTone("five");
    if (document.visibilityState !== "visible") void systemNotify("5 minutes done", shown.task.title);
  }, [shown?.endsAt, shown?.ended]);

  if (!shown) return null;
  return (
    <section className="ta-fivebar" aria-label="Just 5 min">
      <PieTimer left={(shown.endsAt - now) / FIVE_MS} size={40} />
      <span className="ta-fivebar-text" role={shown.ended ? "status" : undefined}>
        <strong>{withIcon(shown.task.icon, shown.task.title)}</strong>
        <span>{shown.ended ? "5 minutes done" : `${clockLeft(shown.endsAt - now)} left`}</span>
      </span>
      {shown.ended && (
        <button type="button" className="tp-btn ta-go" disabled={readOnly} onClick={() => onContinue(shown.task)}>
          Continue
        </button>
      )}
      <button type="button" className="tp-btn" disabled={readOnly} onClick={onStop}>
        Stop
      </button>
    </section>
  );
}

function useMinute() {
  const [clock, setClock] = useState(() => adelaideClock());
  useEffect(() => {
    const id = window.setInterval(() => setClock(adelaideClock()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return clock;
}

const DISMISSED_KEY = "steadier.headsUp.dismissed.v1";
function readDismissed(): string {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) ?? "";
  } catch {
    return "";
  }
}

/** "Planning ends in 10 min · next: Comwireit 6pm". One tap and it's gone. */
export function HeadsUpBanner({ workspace, tasks }: { workspace: Workspace; tasks: Task[] }) {
  const clock = useMinute();
  const [dismissed, setDismissed] = useState(readDismissed);
  const up = headsUpNow(workspace, tasks, clock.date, clock.minutes);
  if (!up || up.key === dismissed) return null;
  return (
    <button
      type="button"
      className="ta-headsup"
      aria-label={`${up.text}. Tap to dismiss`}
      onClick={() => {
        setDismissed(up.key);
        try {
          window.localStorage.setItem(DISMISSED_KEY, up.key);
        } catch {
          // It just comes back after a reload.
        }
      }}
    >
      <span role="status">{up.text}</span>
      <span aria-hidden="true">×</span>
    </button>
  );
}

/** A block has ended: its tasks still open, one tap each. Gone after the last one. */
export function WrapUpCards({
  workspace,
  tasks,
  day,
  minute,
  leaveOut = null,
  readOnly,
  onDone,
  onMove,
  onOpen,
  onMutate,
  onUndoToast,
}: {
  workspace: Workspace;
  tasks: Task[];
  day: string;
  minute: number;
  leaveOut?: string | null;
  readOnly: boolean;
  onDone: (taskId: string) => void;
  onMove: (task: Task) => void;
  onOpen: (task: Task) => void;
  onMutate: (change: (w: Workspace) => Workspace) => boolean | void;
  onUndoToast?: (message: string) => void;
}) {
  const list = wrapUps(workspace, tasks, day, minute, leaveOut);
  const byId = new Map(tasks.map(t => [t.id, t]));
  return (
    <>
      {list.map(({ block, tasks: open }) => (
        <section key={block.block.id} className={`bk-card ta-wrap bk-c-${block.block.colour}`} aria-label={`${block.block.name} has ended`}>
          <p className="ta-wrap-head">
            <strong>{withIcon(block.block.icon, block.block.name)} has ended.</strong> Still open:
          </p>
          <ul className="bk-card-tasks">
            {open.map(t => {
              const task = byId.get(t.taskId)!;
              return (
                <li key={t.taskId} className="ta-wrap-task">
                  <button type="button" className="bk-card-open" onClick={() => onOpen(task)}>
                    <span className="bk-card-title">{t.title}</span>
                  </button>
                  <div className="ta-wrap-actions">
                    <button type="button" className="tp-btn" disabled={readOnly} aria-label={`Done: ${task.title}`} onClick={() => onDone(task.id)}>
                      Done
                    </button>
                    <button type="button" className="tp-btn" disabled={readOnly} aria-label={`Move: ${task.title}`} onClick={() => onMove(task)}>
                      Move
                    </button>
                    {t.tray && (
                      <button
                        type="button"
                        className="tp-btn"
                        disabled={readOnly}
                        aria-label={`Back to tray: ${task.title}`}
                        onClick={() => {
                          const at = adelaideTimestamp();
                          const ok = onMutate(w => wrapToTray(w, task.id, block.block.id, day, at, `tray-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`));
                          if (ok !== false) onUndoToast?.(`${task.title} is back in the tray.`);
                        }}
                      >
                        Back to tray
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Icons to pick from, the ones already in use first. */
export function IconPicker({ workspace, value, disabled, onPick }: { workspace: Workspace; value: string | null; disabled: boolean; onPick: (icon: string | null) => void }) {
  return (
    <div className="bk-chips" role="group" aria-label="Icon">
      <button type="button" className={`bk-icon${value === null ? " bk-on" : ""}`} aria-pressed={value === null} onClick={() => onPick(null)} disabled={disabled}>
        None
      </button>
      {iconChoices(workspace).map(i => (
        <button key={i} type="button" aria-pressed={value === i} aria-label={`Icon ${i}`} className={`bk-icon${value === i ? " bk-on" : ""}`} onClick={() => onPick(i)} disabled={disabled}>
          {i}
        </button>
      ))}
    </div>
  );
}

const SOUNDS: [keyof AidSettings, string][] = [
  ["startChime", "Chime when a block starts"],
  ["endChime", "Chime when a block ends"],
  ["fiveChime", "Sound when Just 5 min ends"],
  ["spokenHeadsUp", "Say the block heads-up out loud"],
];
const SCREEN: [keyof AidSettings, string][] = [
  ["pie", "Pie timer on the Now card"],
  ["five", "Just 5 min button"],
  ["headsUp", "Heads-up before a block ends"],
  ["wrapUp", "Wrap-up when a block ends"],
  ["jobPhoto", "Job photo on today's tasks"],
];

/** Every switch, in the Notifications & sounds sheet. */
export function AidSwitches({ settings, readOnly, onSet, group }: { settings: AidSettings; readOnly: boolean; onSet: (key: keyof AidSettings, on: boolean) => void; group: "sounds" | "screen" }): ReactNode {
  return (group === "sounds" ? SOUNDS : SCREEN).map(([key, label]) => (
    <label key={key} className="nt-row">
      <span>{label}</span>
      <input type="checkbox" checked={settings[key]} disabled={readOnly} onChange={e => onSet(key, e.target.checked)} />
    </label>
  ));
}
