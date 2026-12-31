import { iconTitle, withIcon } from "../../domain/taskIcon";
import type { Task } from "../../domain/types";
import { TRAY_REASONS, type TrayReason } from "../../domain/blocks";
import { TRAY_REASON_WORDS, type ZoneBand } from "../../domain/zones";
import { formatCompactDuration, formatTime, slotMinutes } from "../../domain/time";

/**
 * The zone tray (Day view, phone first): folded at the bottom of the day.
 * Open, it lists the zone's tasks not placed yet (tap Place: first free spot)
 * and those placed in it today (Back to tray, then an optional reason).
 */
export default function ZoneTray({
  band,
  toPlace,
  placed,
  open,
  readOnly,
  lastBack,
  onToggle,
  onPlace,
  onBack,
  onReason,
  onUndoBack,
  onOpenTask,
}: {
  band: ZoneBand;
  toPlace: Task[];
  placed: Task[];
  open: boolean;
  readOnly: boolean;
  lastBack: { eventId: string; title: string; reason: TrayReason | null } | null;
  onToggle: () => void;
  onPlace: (task: Task) => void;
  onBack: (task: Task) => void;
  onReason: (reason: TrayReason) => void;
  onUndoBack: () => void;
  onOpenTask: (task: Task) => void;
}) {
  const name = band.block.block.name;
  return (
    <section className={`zone-tray bk-c-${band.block.block.colour}${open ? " open" : ""}`} aria-label={`${name} tray`}>
      <button type="button" className="zone-tray-bar" aria-expanded={open} onClick={onToggle}>
        <span className="zone-tray-grip" aria-hidden="true" />
        <span className="zone-tray-title">
          {withIcon(band.block.block.icon, name)} tray{toPlace.length ? ` · ${toPlace.length}` : ""}
        </span>
        <span className="zone-tray-free">{formatCompactDuration(band.freeMinutes)} free</span>
      </button>
      {lastBack && (
        <div className="zone-tray-why" role="group" aria-label="Why it went back (optional)">
          <span>
            {lastBack.title} is back in the tray. Why? <span className="muted">(optional)</span>
          </span>
          <div className="zone-tray-chips">
            {TRAY_REASONS.map(r => (
              <button key={r} type="button" className={`tp-chip${lastBack.reason === r ? " on" : ""}`} aria-pressed={lastBack.reason === r} onClick={() => onReason(r)}>
                {TRAY_REASON_WORDS[r]}
              </button>
            ))}
            <button type="button" className="tp-btn" onClick={onUndoBack}>
              Undo
            </button>
          </div>
        </div>
      )}
      {open && (
        <div className="zone-tray-body">
          {toPlace.length === 0 && placed.length === 0 && (
            <p className="muted small">
              Nothing for {name} yet. Give a task this zone in its sheet (Zone) and it waits here.
            </p>
          )}
          {toPlace.length > 0 && (
            <ul className="zone-tray-list" aria-label="To place">
              {toPlace.map(t => (
                <li key={t.id}>
                  <button type="button" className="zone-tray-task" onClick={() => onOpenTask(t)}>
                    {iconTitle(t)}
                    <span className="muted"> · {formatCompactDuration(slotMinutes(t))}</span>
                  </button>
                  {!readOnly && (
                    <button type="button" className="tp-btn" onClick={() => onPlace(t)}>
                      Place
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {placed.length > 0 && (
            <>
              <p className="zone-tray-head">In {name} today</p>
              <ul className="zone-tray-list" aria-label={`In ${name} today`}>
                {placed.map(t => (
                  <li key={t.id}>
                    <button type="button" className="zone-tray-task" onClick={() => onOpenTask(t)}>
                      <span className="muted">{formatTime(t.schedule.time!)} · </span>
                      {iconTitle(t)}
                    </button>
                    {!readOnly && (
                      <button type="button" className="tp-btn" onClick={() => onBack(t)}>
                        Back to tray
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
