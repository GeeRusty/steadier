/**
 * Areas & Upkeep screens (owner-approved 1 Dec 2026): places → areas → jobs,
 * the To offer list, Contact actions, the job and Done forms, and the Weekly
 * reset suggestions. Rules live in domain/areas.ts and domain/assets.ts.
 */
import React, { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import type { Asset, AssetLogEntry, AssetServicePlan, JobUnit, Workspace } from "../../domain/types";
import {
  addAsset,
  addDaysTo,
  addLogEntry,
  addMonthsTo,
  addPlan,
  editAsset,
  editPlan,
  editWorkFields,
  MAX_SPEC_TEXT,
  JOB_UNITS,
  markSlot,
  MAX_ASSET_NAME_LENGTH,
  MAX_ASSET_NOTES,
  MAX_ASSET_TEXT,
  newAsset,
  newAssetId,
  newAssetLogId,
  newAssetPlanId,
  pausePlan,
  removeAsset,
  removePlan,
  resumePlan,
  shortDate,
} from "../../domain/assets";
import {
  called,
  checkBack,
  DEFAULT_OFFER,
  jobsAt,
  minutesText,
  missedSuggestions,
  noAnswer,
  offerOf,
  offers,
  personOf,
  regularVisits,
  resumeSuggestions,
  upkeepMinutesPerDay,
  type JobView,
  type OfferItem,
} from "../../domain/areas";
import type { TaskPhoto } from "../../domain/photos";
import { uploadPhoto, PhotoOffline } from "../../lib/photoUpload";
import { PhotoThumb, SlotInputs } from "./PhotoPrompts";

export type Change = (update: (w: Workspace, at: string) => Workspace) => boolean;

const UNIT_LABEL: Record<JobUnit, string> = { days: "days", weeks: "weeks", months: "months" };

function Menu({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="lv-dots">
      <button type="button" className="lv-dots-button" aria-label={label} aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open && (
        <span className="lv-menu" role="group" aria-label={label}>
          {children(() => setOpen(false))}
        </span>
      )}
    </span>
  );
}

function Problem({ text }: { text: string }) {
  return text ? (
    <p className="lv-meta av-problem" role="alert">
      {text}
    </p>
  ) : null;
}

// ---------------------------------------------------------------------------
// Upkeep time a day

export function UpkeepTimeSetting({ workspace, change, readOnly }: { workspace: Workspace; change: Change; readOnly: boolean }) {
  const minutes = upkeepMinutesPerDay(workspace);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(minutes));
  const [problem, setProblem] = useState("");
  if (!editing)
    return (
      <p className="lv-meta ar-setting">
        Upkeep time a day: <b>{minutesText(minutes)}</b>
        {!readOnly && (
          <button type="button" className="av-inline-link" onClick={() => { setValue(String(minutes)); setEditing(true); }}>
            Change
          </button>
        )}
      </p>
    );
  return (
    <form
      className="lv-card lv-form"
      onSubmit={e => {
        e.preventDefault();
        const n = Number(value.trim());
        if (!Number.isInteger(n) || n < 5 || n > 600) return setProblem("Use whole minutes from 5 to 600.");
        if (n === minutes || change(w => ({ ...w, planning: { ...(w.planning ?? { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 10 }), upkeepMinutesPerDay: n } }))) setEditing(false);
        else setProblem("Not saved. Check sync and try again.");
      }}
    >
      <label className="lv-field" htmlFor="ar-upkeep-minutes">
        Upkeep time a day (minutes)
      </label>
      <input id="ar-upkeep-minutes" inputMode="numeric" value={value} autoFocus onChange={e => setValue(e.target.value)} />
      <span className="lv-meta">Today offers due jobs in date order until this is used. The rest wait here.</span>
      <Problem text={problem} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary">Save</button>
        <button type="button" className="lv-link" onClick={() => setEditing(false)}>Cancel</button>
      </span>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Contact actions (To offer, the place page and Today)

/**
 * Called · book it / No answer / Check back… Each is the owner's tap; nothing
 * is sent from Steadier. Called records the contact and offers Book.
 */
export function ContactActions({
  personId,
  personName,
  jobs,
  today,
  change,
  readOnly,
  onBook,
}: {
  personId: string;
  personName: string;
  jobs: JobView[];
  today: string;
  change: Change;
  readOnly: boolean;
  onBook: (job: JobView) => void;
}) {
  const [mode, setMode] = useState<null | "book" | "later">(null);
  const [later, setLater] = useState(addMonthsTo(today, 1));
  if (readOnly) return null;
  if (mode === "book")
    return (
      <span className="lv-row-actions">
        {jobs.map(job => (
          <button key={job.key} type="button" className="tp-btn tp-btn-primary" onClick={() => onBook(job)}>
            Book {job.plan.name}
          </button>
        ))}
        <button type="button" className="lv-link" onClick={() => setMode(null)}>Not now</button>
      </span>
    );
  if (mode === "later")
    return (
      <form
        className="lv-inline-form"
        onSubmit={e => {
          e.preventDefault();
          if (later > today && change((w, at) => checkBack(w, personId, later, at))) setMode(null);
        }}
      >
        <label className="lv-field" htmlFor={`ar-later-${personId}`}>
          Check back with {personName} on
        </label>
        <input id={`ar-later-${personId}`} type="date" value={later} min={addDaysTo(today, 1)} onChange={e => setLater(e.target.value)} />
        <span className="lv-row-actions">
          <button type="submit" className="tp-btn" disabled={!later || later <= today}>Save</button>
          <button type="button" className="lv-link" onClick={() => setMode(null)}>Cancel</button>
        </span>
      </form>
    );
  return (
    <span className="lv-row-actions">
      <button type="button" className="tp-btn" onClick={() => { if (change((w, at) => called(w, personId, today, at))) setMode("book"); }}>
        Called · book it
      </button>
      <button type="button" className="tp-btn" onClick={() => change((w, at) => noAnswer(w, personId, today, at))}>
        No answer
      </button>
      <button type="button" className="tp-btn" onClick={() => setMode("later")}>
        Check back…
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// To offer

export function OffersSection({
  workspace,
  today,
  change,
  readOnly,
  onBook,
  onOpenPlace,
}: {
  workspace: Workspace;
  today: string;
  change: Change;
  readOnly: boolean;
  onBook: (job: JobView) => void;
  onOpenPlace?: (placeId: string) => void;
}) {
  const list = offers(workspace, today);
  if (!list.length) return null;
  return (
    <>
      <h2 className="tp-label">To offer ({list.length})</h2>
      {list.map(o => (
        <OfferCard key={o.key} offer={o} today={today} change={change} readOnly={readOnly} onBook={onBook} onOpenPlace={onOpenPlace} />
      ))}
    </>
  );
}

function OfferCard({
  offer,
  today,
  change,
  readOnly,
  onBook,
  onOpenPlace,
}: {
  offer: OfferItem;
  today: string;
  change: Change;
  readOnly: boolean;
  onBook: (job: JobView) => void;
  onOpenPlace?: (placeId: string) => void;
}) {
  const { job, person } = offer;
  const sub = offer.ready
    ? `Ready to contact · ${job.lastText ?? "not done here yet"}`
    : offer.checkBack
      ? `Check back ${shortDate(offer.checkBack, today)} · ${job.lastText ?? "not done here yet"}`
      : `Contact from ${shortDate(job.offerFrom!, today)} · ${job.plan.countsFrom === "set-dates" ? "set date" : "due"} ${shortDate(job.status.nextDate!, today)}`;
  return (
    <div className={`lv-card av-plan${offer.ready ? "" : " ar-faded"}`}>
      <span className="lv-row-top">
        {onOpenPlace ? (
          <button type="button" className="av-inline-link av-strong" onClick={() => onOpenPlace(job.site.id)}>
            {job.site.name} · {job.area.name}
          </button>
        ) : (
          <span className="av-strong">
            {job.site.name} · {job.area.name}
          </span>
        )}
        {job.chip && <span className="tp-chip">{job.chip}</span>}
      </span>
      <span className="lv-meta">{sub}</span>
      {offer.ready && (
        <ContactActions personId={person.id} personName={person.name} jobs={[job]} today={today} change={change} readOnly={readOnly} onBook={onBook} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A place: areas and their jobs

type JobForm =
  | { kind: "add-area" }
  | { kind: "edit-area"; areaId: string }
  | { kind: "add-job"; areaId: string }
  | { kind: "edit-job"; areaId: string; planId: string }
  | { kind: "done"; areaId: string; planId: string }
  | { kind: "pause"; areaId: string; planId: string }
  | { kind: "contact"; areaId: string; planId: string }
  | { kind: "delete-area"; areaId: string };

export function PlaceAreas({
  workspace,
  site,
  today,
  change,
  readOnly,
  onBook,
  onOpenTask,
  focus,
  rooms = false,
}: {
  workspace: Workspace;
  site: Asset;
  today: string;
  change: Change;
  readOnly: boolean;
  onBook: (job: JobView) => void;
  onOpenTask: (taskId: string) => void;
  /** Opened from Today or Upkeep due: this job's Done form. */
  focus?: { areaId: string; planId: string } | null;
  /** Work: say "room", show each room's every-visit specification, and leave out the header lines. */
  rooms?: boolean;
}) {
  const [form, setForm] = useState<JobForm | null>(focus ? { kind: "done", ...focus } : null);
  const close = () => setForm(null);
  const groups = jobsAt(workspace, site, today);
  const person = personOf(workspace, site);
  const visits = regularVisits(workspace, site);
  const mapPlace = site.mapPlaceId ? (workspace.places ?? []).find(p => p.id === site.mapPlaceId) : null;
  const is = (kind: JobForm["kind"], areaId: string, planId?: string) =>
    form?.kind === kind && "areaId" in form && form.areaId === areaId && (!planId || ("planId" in form && form.planId === planId));

  const word = rooms ? ["Room", "Rooms", "room"] : ["Area", "Areas", "area"];
  return (
    <>
      {!rooms && (
        <span className="lv-meta">
          {[person ? `Client: ${person.name} (People & Follow-ups)` : "Mine", mapPlace ? mapPlace.name : "No map place"].join(" · ")}
        </span>
      )}
      {!rooms && visits.map(t => (
        <button key={t.id} type="button" className="av-inline-link lv-meta" onClick={() => onOpenTask(t.id)}>
          Regular visit: {t.title} ({repeatText(t.schedule.repeat)}) ›
        </button>
      ))}
      <h2 className="tp-label">{word[1]} ({groups.length})</h2>
      {!groups.length && form?.kind !== "add-area" && <p className="lv-quiet">No {word[2]}s yet. Add one, for example {rooms ? "Kitchen" : "Carpets or Kitchen"}.</p>}
      {groups.map(({ area, jobs }) => (
        <div key={area.id} className="lv-card ar-area">
          <span className="lv-row-top">
            <span className="ar-area-name">{area.name}</span>
            {!readOnly && (
              <Menu label={`Options for ${area.name}`}>
                {closeMenu => (
                  <>
                    <button type="button" onClick={() => { setForm({ kind: "edit-area", areaId: area.id }); closeMenu(); }}>{rooms ? "Edit room" : "Rename area"}</button>
                    <button type="button" className="lv-danger" onClick={() => { setForm({ kind: "delete-area", areaId: area.id }); closeMenu(); }}>{area.logs.length ? `Retire ${rooms ? "room" : "area"}` : `Delete ${rooms ? "room" : "area"}`}</button>
                  </>
                )}
              </Menu>
            )}
          </span>
          {rooms && area.spec && !is("edit-area", area.id) && <span className="lv-meta">Every visit: {area.spec}</span>}
          {is("edit-area", area.id) && <AreaForm site={site} area={area} change={change} onDone={close} rooms={rooms} />}
          {is("delete-area", area.id) && (
            <div className="lv-confirm" role="alertdialog" aria-label="Delete this area?">
              <span>
                {area.logs.length
                  ? `Remove ${area.name}? It has history, so it's retired instead: its jobs stop and its history stays.`
                  : `Delete ${area.name} and its ${area.plans.length} job${area.plans.length === 1 ? "" : "s"}? This can't be undone here.`}
              </span>
              <span className="lv-row-actions">
                <button type="button" className="tp-btn lv-danger-btn" onClick={() => change((w, at) => removeAsset(w, area.id, at))}>{area.logs.length ? "Retire" : "Delete"}</button>
                <button type="button" className="lv-link" onClick={close}>Cancel</button>
              </span>
            </div>
          )}
          {jobs.map(job =>
            is("edit-job", area.id, job.plan.id) ? (
              <JobEditor key={job.key} area={area} client={job.client} plan={job.plan} today={today} change={change} onDone={close} />
            ) : (
              <JobRow
                key={job.key}
                job={job}
                today={today}
                readOnly={readOnly}
                change={change}
                personName={person?.name ?? null}
                open={form && "planId" in form && form.areaId === area.id && form.planId === job.plan.id ? form.kind : null}
                onForm={kind => setForm(kind ? ({ kind, areaId: area.id, planId: job.plan.id } as JobForm) : null)}
                onBook={onBook}
                onOpenTask={onOpenTask}
              />
            )
          )}
          {!jobs.length && !is("add-job", area.id) && <p className="lv-quiet">No jobs yet.</p>}
          {is("add-job", area.id) ? (
            <JobEditor area={area} client={!!person} today={today} change={change} onDone={close} />
          ) : (
            !readOnly && (
              <button type="button" className="lv-link" onClick={() => setForm({ kind: "add-job", areaId: area.id })}>
                + Job
              </button>
            )
          )}
        </div>
      ))}
      {form?.kind === "add-area" ? (
        <AreaForm site={site} change={change} onDone={close} rooms={rooms} />
      ) : (
        !readOnly && (
          <button type="button" className="lv-link" onClick={() => setForm({ kind: "add-area" })}>
            + {word[0]}
          </button>
        )
      )}
    </>
  );
}

function repeatText(rule: { freq: string; interval: number } | null): string {
  if (!rule) return "repeats";
  const word: Record<string, [string, string]> = { daily: ["daily", "days"], weekly: ["weekly", "weeks"], monthly: ["monthly", "months"], yearly: ["yearly", "years"], after: ["after done", "days after done"] };
  const [one, many] = word[rule.freq] ?? ["repeats", "times"];
  return rule.interval === 1 ? one : `every ${rule.interval} ${many}`;
}

function JobRow({
  job,
  today,
  readOnly,
  change,
  personName,
  open,
  onForm,
  onBook,
  onOpenTask,
}: {
  job: JobView;
  today: string;
  readOnly: boolean;
  change: Change;
  personName: string | null;
  open: JobForm["kind"] | null;
  onForm: (kind: "done" | "pause" | "contact" | "edit-job" | null) => void;
  onBook: (job: JobView) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const { plan, area, status } = job;
  const paused = status.state === "paused";
  const stageText =
    job.stage === "follow-up"
      ? "Follow-up"
      : job.stage === "upcoming" && job.offerFrom
        ? `Upcoming, contact from ${shortDate(job.offerFrom, today)}`
        : job.stage === "booked" && job.task?.schedule.date
          ? `Booked ${shortDate(job.task.schedule.date, today)}${job.task.schedule.time ? ` ${job.task.schedule.time}` : ""}`
          : job.stage === "booked"
            ? "Booked"
            : null;
  const line = paused
    ? [`Paused since ${shortDate(plan.pausedOn!, today)}`, job.lastText?.replace(/^Last done/, "last done"), plan.resumeOn ? `resume ${shortDate(plan.resumeOn, today)}` : ""]
    : [job.lastText, job.progressText, !job.offered && status.nextDate ? `${plan.countsFrom === "set-dates" ? "next" : "due"} ${shortDate(status.nextDate, today)}` : "", stageText];
  const lastSkip = [...area.logs].filter(l => l.planId === plan.id && l.outcome).sort((a, b) => b.date.localeCompare(a.date))[0];
  return (
    <div className={`ar-job${paused ? " ar-faded" : ""}`}>
      <span className="lv-row-top">
        <span className="av-strong">{plan.name}</span>
        {job.chip && <span className="tp-chip">{job.chip}</span>}
        {!readOnly && (
          <Menu label={`Options for ${plan.name}`}>
            {closeMenu => (
              <>
                <button type="button" onClick={() => { onForm("edit-job"); closeMenu(); }}>Edit job</button>
                {!paused && <button type="button" onClick={() => { onForm("pause"); closeMenu(); }}>Pause (seasonal)</button>}
                {!paused && status.nextDate && (
                  <button
                    type="button"
                    onClick={() => {
                      change((w, at) => markSlot(w, area.id, plan.id, "skipped", status.nextDate!, today, newAssetLogId(), at));
                      closeMenu();
                    }}
                  >
                    Skip this one ({shortDate(status.nextDate, today)})
                  </button>
                )}
                <button type="button" className="lv-danger" onClick={() => { change((w, at) => removePlan(w, area.id, plan.id, at)); closeMenu(); }}>
                  Remove job (keeps history)
                </button>
              </>
            )}
          </Menu>
        )}
      </span>
      <span className="lv-meta">{job.every}</span>
      {job.progress !== null && !paused && (
        <span className="ar-bar" role="img" aria-label={job.progressText ?? ""}>
          <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
        </span>
      )}
      <span className="lv-meta">{line.filter(Boolean).join(" · ") || "Log the last time it was done to start the count."}</span>
      {lastSkip && <span className="lv-meta">{lastSkip.outcome === "missed" ? "Missed" : "Skipped"} {shortDate(lastSkip.slot ?? lastSkip.date, today)}</span>}
      {!readOnly && open !== "done" && open !== "pause" && open !== "contact" && (
        <span className="lv-row-actions">
          {paused ? (
            <button type="button" className="tp-btn" onClick={() => change((w, at) => resumePlan(w, area.id, plan.id, today, at))}>
              Resume
            </button>
          ) : (
            <>
              {job.stage === "follow-up" && personName && (
                <button type="button" className="tp-btn" onClick={() => onForm("contact")}>
                  Contact {personName}
                </button>
              )}
              {job.offered && job.stage !== "booked" && (
                <button type="button" className="tp-btn" onClick={() => onBook(job)}>
                  Book
                </button>
              )}
              {job.task && (
                <button type="button" className="tp-btn" onClick={() => onOpenTask(job.task!.id)}>
                  Booking ›
                </button>
              )}
              <button type="button" className="tp-btn" onClick={() => onForm("done")}>
                Done
              </button>
            </>
          )}
        </span>
      )}
      {open === "contact" && job.site.personId && personName && (
        <ContactActions personId={job.site.personId} personName={personName} jobs={[job]} today={today} change={change} readOnly={readOnly} onBook={j => { onForm(null); onBook(j); }} />
      )}
      {open === "done" && <DoneForm job={job} today={today} change={change} onDone={() => onForm(null)} />}
      {open === "pause" && <PauseForm job={job} today={today} change={change} onDone={() => onForm(null)} />}
    </div>
  );
}

function AreaForm({ site, area, change, onDone, rooms = false }: { site: Asset; area?: Asset; change: Change; onDone: () => void; rooms?: boolean }) {
  const [name, setName] = useState(area?.name ?? "");
  const [spec, setSpec] = useState(area?.spec ?? "");
  const [problem, setProblem] = useState("");
  return (
    <form
      className="lv-form ar-inline"
      onSubmit={e => {
        e.preventDefault();
        const ok = change((w, at) => {
          if (area) {
            const renamed = name.trim() === area.name ? w : editAsset(w, area.id, { name }, at);
            if (renamed === w && name.trim() !== area.name) return w;
            return rooms && spec !== (area.spec ?? "") ? editWorkFields(renamed, area.id, { spec }, at) : renamed;
          }
          return addAsset(w, newAsset(newAssetId(), name, "area", at, { placeId: site.id, meter: null, ...(rooms && spec.trim() ? { spec: spec.trim() } : {}) }));
        });
        if (ok) onDone();
        else setProblem("Not saved. Check the name and sync, then try again.");
      }}
    >
      <label className="lv-field" htmlFor={`ar-area-${area?.id ?? "new"}`}>
        {rooms ? "Room name" : "Area name"}
      </label>
      <input id={`ar-area-${area?.id ?? "new"}`} value={name} autoFocus maxLength={MAX_ASSET_NAME_LENGTH} onChange={e => setName(e.target.value)} placeholder={rooms ? "For example, Kitchen" : "For example, Carpets"} />
      {rooms && (
        <>
          <label className="lv-field" htmlFor={`ar-spec-${area?.id ?? "new"}`}>
            Every visit (optional)
          </label>
          <textarea id={`ar-spec-${area?.id ?? "new"}`} rows={2} maxLength={MAX_SPEC_TEXT} value={spec} onChange={e => setSpec(e.target.value)} placeholder="For example, Benches, sink, floor" />
        </>
      )}
      <Problem text={problem} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!name.trim()}>{area ? "Save" : rooms ? "Add room" : "Add area"}</button>
        <button type="button" className="lv-link" onClick={onDone}>Cancel</button>
      </span>
    </form>
  );
}

function JobEditor({
  area,
  plan,
  client,
  today,
  change,
  onDone,
}: {
  area: Asset;
  plan?: AssetServicePlan;
  client: boolean;
  today: string;
  change: Change;
  onDone: () => void;
}) {
  const every = plan?.every ?? (plan?.everyMonths ? { n: plan.everyMonths, unit: "months" as const } : null);
  const id = plan?.id ?? "new";
  const [name, setName] = useState(plan?.name ?? "");
  const [n, setN] = useState(every ? String(every.n) : "");
  const [unit, setUnit] = useState<JobUnit>(every?.unit ?? "weeks");
  const [setDates, setSetDates] = useState(plan?.countsFrom === "set-dates");
  const [start, setStart] = useState(plan?.startDate ?? "");
  const [minutes, setMinutes] = useState(plan?.minutes ? String(plan.minutes) : "");
  const offer = plan ? offerOf(plan) : DEFAULT_OFFER;
  const [leadWeeks, setLeadWeeks] = useState(String(Math.round(offer.leadDays / 7)));
  const [call, setCall] = useState(String(offer.callMinutes));
  // Client places: included in the visit (default) or charged separately and offered.
  const [offered, setOffered] = useState(plan?.offered === true);
  const [problem, setProblem] = useState("");
  const whole = (t: string, max: number) => {
    const v = Number(t.trim());
    return Number.isInteger(v) && v > 0 && v <= max ? v : null;
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const count = whole(n, 1000);
    if (!count) return setProblem("Say how often, as a whole number.");
    if (setDates && !start) return setProblem("Set dates need the first date.");
    const mins = minutes.trim() ? whole(minutes, 24 * 60) : undefined;
    if (mins === null) return setProblem("Give the time as whole minutes, or leave it empty.");
    let offerValue: AssetServicePlan["offer"];
    if (client && offered) {
      const weeks = Number(leadWeeks.trim());
      const callMins = whole(call, 240);
      if (!Number.isInteger(weeks) || weeks < 0 || weeks > 52 || !callMins) return setProblem("Offer ahead takes whole weeks (0–52) and the call whole minutes.");
      offerValue = { leadDays: weeks * 7, callMinutes: callMins };
      if (offerValue.leadDays === DEFAULT_OFFER.leadDays && offerValue.callMinutes === DEFAULT_OFFER.callMinutes && !plan?.offer) offerValue = undefined;
    }
    const fields = {
      name,
      every: { n: count, unit },
      everyMonths: null,
      countsFrom: setDates ? ("set-dates" as const) : undefined,
      startDate: start || null,
      minutes: mins,
      offer: offerValue,
      offered: client && offered ? (true as const) : undefined,
    };
    const ok = change((w, at) =>
      plan
        ? editPlan(w, area.id, plan.id, fields, at)
        : addPlan(w, area.id, { id: newAssetPlanId(), ...fields, everyMeter: null, startReading: null, listTemplateId: null, taskId: null, createdAt: at, updatedAt: at })
    );
    if (ok) onDone();
    else setProblem("Not saved. Check the job and sync, then try again.");
  };
  return (
    <form className="lv-form ar-inline" onSubmit={submit}>
      <h3 className="lv-subheading">{plan ? `Edit ${plan.name}` : `New job in ${area.name}`}</h3>
      <label className="lv-field" htmlFor={`ar-job-name-${id}`}>Job</label>
      <input id={`ar-job-name-${id}`} value={name} autoFocus maxLength={MAX_ASSET_TEXT} onChange={e => setName(e.target.value)} placeholder="For example, Steam clean carpets" />
      <span className="lv-inline-form">
        <label className="lv-field" htmlFor={`ar-job-n-${id}`}>Every</label>
        <input id={`ar-job-n-${id}`} className="ar-num" inputMode="numeric" value={n} onChange={e => setN(e.target.value)} />
        <fieldset className="lv-kind">
          <legend className="sr-only">Unit</legend>
          {JOB_UNITS.map(u => (
            <button key={u} type="button" className={`lv-seg${unit === u ? " on" : ""}`} aria-pressed={unit === u} onClick={() => setUnit(u)}>
              {UNIT_LABEL[u]}
            </button>
          ))}
        </fieldset>
      </span>
      <fieldset className="lv-kind">
        <legend>Counts from</legend>
        <button type="button" className={`lv-seg${!setDates ? " on" : ""}`} aria-pressed={!setDates} onClick={() => setSetDates(false)}>
          When it's done
        </button>
        <button type="button" className={`lv-seg${setDates ? " on" : ""}`} aria-pressed={setDates} onClick={() => setSetDates(true)}>
          Set dates
        </button>
      </fieldset>
      <label className="lv-field" htmlFor={`ar-job-start-${id}`}>{setDates ? "First set date (the rest follow from it)" : "Last done (if not logged here)"}</label>
      <input id={`ar-job-start-${id}`} type="date" value={start} max={setDates ? undefined : today} onChange={e => setStart(e.target.value)} />
      <label className="lv-field" htmlFor={`ar-job-min-${id}`}>Takes about (minutes, optional)</label>
      <input id={`ar-job-min-${id}`} className="ar-num" inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value)} />
      {client && (
        <fieldset className="lv-kind">
          <legend>At this client's</legend>
          <button type="button" className={`lv-seg${!offered ? " on" : ""}`} aria-pressed={!offered} onClick={() => setOffered(false)}>
            Included in the visit
          </button>
          <button type="button" className={`lv-seg${offered ? " on" : ""}`} aria-pressed={offered} onClick={() => setOffered(true)}>
            Charged separately (To offer)
          </button>
        </fieldset>
      )}
      {client && offered && (
        <span className="lv-inline-form">
          <span>
            <label className="lv-field" htmlFor={`ar-job-lead-${id}`}>Offer ahead (weeks)</label>
            <input id={`ar-job-lead-${id}`} className="ar-num" inputMode="numeric" value={leadWeeks} onChange={e => setLeadWeeks(e.target.value)} />
          </span>
          <span>
            <label className="lv-field" htmlFor={`ar-job-call-${id}`}>Call takes (minutes)</label>
            <input id={`ar-job-call-${id}`} className="ar-num" inputMode="numeric" value={call} onChange={e => setCall(e.target.value)} />
          </span>
        </span>
      )}
      <Problem text={problem} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!name.trim() || !n.trim()}>{plan ? "Save" : "Add job"}</button>
        <button type="button" className="lv-link" onClick={onDone}>Cancel</button>
      </span>
    </form>
  );
}

/** Done: one tap logs it today; the note and photo are optional. */
function DoneForm({ job, today, change, onDone }: { job: JobView; today: string; change: Change; onDone: () => void }) {
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<TaskPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const every = job.plan.every ?? (job.plan.everyMonths ? { n: job.plan.everyMonths, unit: "months" as const } : null);
  const next =
    every && job.plan.countsFrom !== "set-dates"
      ? every.unit === "months"
        ? addMonthsTo(date, every.n)
        : addDaysTo(date, every.n * (every.unit === "weeks" ? 7 : 1))
      : null;
  const pick = async (file: File) => {
    setBusy(true);
    setProblem("");
    try {
      const up = await uploadPhoto(file, false);
      setPhotos(list => [
        ...list,
        { id: `photo-${up.hash.slice(0, 12)}-${list.length}`, hash: up.hash, addedAt: new Date().toISOString(), label: null, width: up.width, height: up.height, bytes: up.bytes, markup: [] },
      ]);
    } catch (error) {
      setProblem(error instanceof PhotoOffline ? "The photo needs a connection. Log it without the photo, or try again." : "The photo couldn't be saved.");
    } finally {
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = change((w, at) => {
      const entry: AssetLogEntry = {
        id: newAssetLogId(),
        kind: "service",
        date,
        reading: null,
        cost: null,
        by: "",
        notes: notes.trim(),
        conditionAfter: null,
        planId: job.plan.id,
        taskId: job.task?.id ?? null,
        createdAt: at,
        updatedAt: at,
        ...(photos.length ? { photos } : {}),
      };
      return addLogEntry(w, job.area.id, entry);
    });
    if (ok) onDone();
    else setProblem("Not saved. Check sync and try again.");
  };
  return (
    <form className="lv-form ar-inline" onSubmit={save}>
      <h3 className="lv-subheading">
        Done {date === today ? "today" : shortDate(date, today)}?
      </h3>
      {next && <span className="lv-meta">Next due becomes {shortDate(next, today)}.</span>}
      {job.plan.countsFrom === "set-dates" && job.status.nextDate && <span className="lv-meta">Counts for the set date {shortDate(job.status.nextDate, today)}.</span>}
      <label className="lv-field" htmlFor={`ar-done-date-${job.key}`}>Day</label>
      <input id={`ar-done-date-${job.key}`} type="date" value={date} max={today} onChange={e => setDate(e.target.value)} />
      <label className="lv-field" htmlFor={`ar-done-note-${job.key}`}>Note (optional)</label>
      <textarea id={`ar-done-note-${job.key}`} rows={2} maxLength={MAX_ASSET_NOTES} value={notes} onChange={e => setNotes(e.target.value)} />
      {photos.length > 0 && (
        <span className="ph-slots">
          {photos.map(p => (
            <PhotoThumb key={p.id} photo={p} label="Photo" />
          ))}
        </span>
      )}
      <SlotInputs onPick={file => void pick(file)}>
        {open => (
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" disabled={busy || photos.length >= 10} onClick={open.camera}>
              {busy ? "Saving photo…" : "+ Photo"}
            </button>
            <button type="button" className="lv-link" disabled={busy || photos.length >= 10} onClick={open.gallery}>
              From gallery
            </button>
          </span>
        )}
      </SlotInputs>
      <Problem text={problem} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!date || busy}>Done</button>
        <button type="button" className="lv-link" onClick={onDone}>Cancel</button>
      </span>
    </form>
  );
}

function PauseForm({ job, today, change, onDone }: { job: JobView; today: string; change: Change; onDone: () => void }) {
  const [resume, setResume] = useState("");
  return (
    <form
      className="lv-form ar-inline"
      onSubmit={e => {
        e.preventDefault();
        if (change((w, at) => pausePlan(w, job.area.id, job.plan.id, today, resume || null, at))) onDone();
      }}
    >
      <h3 className="lv-subheading">Pause {job.plan.name}</h3>
      <span className="lv-meta">No chips, no Today and no offers while paused. The Weekly reset asks on the resume date; it never resumes on its own.</span>
      <label className="lv-field" htmlFor={`ar-resume-${job.key}`}>Ask me to resume on (optional)</label>
      <input id={`ar-resume-${job.key}`} type="date" value={resume} min={addDaysTo(today, 1)} onChange={e => setResume(e.target.value)} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary">Pause</button>
        <button type="button" className="lv-link" onClick={onDone}>Cancel</button>
      </span>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Place settings (in the place's Edit form)

export function PlaceLinkFields({
  workspace,
  site,
  mapPlaceId,
  personId,
  newPerson,
  onMapPlace,
  onPerson,
  onNewPerson,
}: {
  workspace: Workspace;
  site: Asset;
  mapPlaceId: string;
  personId: string;
  newPerson: string;
  onMapPlace: (id: string) => void;
  onPerson: (id: string) => void;
  onNewPerson: (name: string) => void;
}) {
  const places = workspace.places ?? [];
  const people = (workspace.people ?? []).filter(p => p.status === "active" || p.id === site.personId);
  return (
    <>
      <label className="lv-field" htmlFor="ar-map-place">
        Map place (for "You're at" and bookings there)
      </label>
      <select id="ar-map-place" value={mapPlaceId} onChange={e => onMapPlace(e.target.value)}>
        <option value="">None</option>
        {places.map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <label className="lv-field" htmlFor="ar-client">
        {"Client (People & Follow-ups)"}
      </label>
      <select id="ar-client" value={personId} onChange={e => onPerson(e.target.value)}>
        <option value="">Mine (not a client)</option>
        {people.map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value="new">New person…</option>
      </select>
      {personId === "new" && (
        <>
          <label className="lv-field" htmlFor="ar-client-name">
            Their name
          </label>
          <input id="ar-client-name" value={newPerson} maxLength={120} onChange={e => onNewPerson(e.target.value)} placeholder="For example, Di" />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Weekly reset: dashed suggestions, nothing written without a tap

export function AreaSuggestions({
  workspace,
  today,
  change,
  readOnly,
  onDoNow,
}: {
  workspace: Workspace;
  today: string;
  change: Change;
  readOnly: boolean;
  onDoNow: (job: JobView) => void;
}) {
  const missed = missedSuggestions(workspace, today);
  const resume = resumeSuggestions(workspace, today);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shownMissed = missed.filter(m => !hidden.has(m.key));
  const shownResume = resume.filter(j => !hidden.has(`resume:${j.key}`));
  if (!shownMissed.length && !shownResume.length) return null;
  const hide = (key: string) => setHidden(s => new Set([...s, key]));
  return (
    <ul className="uk-list ar-suggestions" aria-label="Areas suggestions">
      {shownMissed.map(m => (
        <li key={m.key} className="uk-item ar-suggested">
          <span>
            {m.job.site.name} · {m.job.plan.name}: Missed {shortDate(m.slot, today)}
          </span>
          {!readOnly && (
            <span className="lv-row-actions">
              <button type="button" className="tp-btn" onClick={() => change((w, at) => markSlot(w, m.job.area.id, m.job.plan.id, "missed", m.slot, today, newAssetLogId(), at))}>
                Mark missed
              </button>
              <button type="button" className="tp-btn" onClick={() => onDoNow(m.job)}>
                Do now
              </button>
              <button type="button" className="tp-btn" onClick={() => change((w, at) => markSlot(w, m.job.area.id, m.job.plan.id, "skipped", m.slot, today, newAssetLogId(), at))}>
                Skip
              </button>
            </span>
          )}
        </li>
      ))}
      {shownResume.map(j => (
        <li key={j.key} className="uk-item ar-suggested">
          <span>
            {j.site.name} · {j.plan.name}: resume? (paused since {shortDate(j.plan.pausedOn!, today)})
          </span>
          {!readOnly && (
            <span className="lv-row-actions">
              <button type="button" className="tp-btn" onClick={() => change((w, at) => resumePlan(w, j.area.id, j.plan.id, today, at))}>
                Resume
              </button>
              <button type="button" className="tp-btn" onClick={() => hide(`resume:${j.key}`)}>
                Not yet
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Do the client places have anything to show in the Weekly reset? */
export function hasAreaWork(workspace: Workspace, today: string): boolean {
  return offers(workspace, today).length > 0 || missedSuggestions(workspace, today).length > 0 || resumeSuggestions(workspace, today).length > 0;
}

