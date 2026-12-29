/**
 * Work (owner-approved 2 Dec 2026): cleaning clients, each house's rooms,
 * and the service card for a visit. Rules live in domain/work.ts; the draft
 * is kept on the phone by lib/visitDrafts.ts and nothing reaches the
 * workspace until Save visit.
 */
import React, { useEffect, useMemo, useState } from "react";
import type { Asset, VisitStatus, Workspace } from "../../domain/types";
import {
  addAsset,
  areasOf,
  editWorkFields,
  findAsset,
  MAX_ASSET_NAME_LENGTH,
  MAX_ASSET_NOTES,
  MAX_INSTRUCTIONS,
  MAX_LOG_PHOTOS,
  newAsset,
  newAssetId,
  newAssetPlanId,
  shortDate,
} from "../../domain/assets";
import { jobsAt, minutesText, offers, placeNextText, type JobView } from "../../domain/areas";
import { createContact } from "../../domain/people";
import { nanoid } from "nanoid";
import {
  addRooms,
  addToCard,
  applySpread,
  draftPhotos,
  followUpClient,
  historyNote,
  leaveShortfall,
  markAllRooms,
  markExtra,
  markRoom,
  moveToExtras,
  newDraft,
  newVisitId,
  NOT_DONE_REASONS,
  OLD_DRAFT_DAYS,
  roomsOf,
  saveVisit,
  shortfalls,
  spreadFirstDates,
  STARTER_ROOMS,
  VISIT_STATUS_TEXT,
  visitsAt,
  visitSaved,
  visitSummary,
  visitTask,
  visitTime,
  waitingPhotos,
  workDays,
  workPlaces,
  WORK_INFO,
  type DraftMark,
  type DraftPhoto,
  type VisitDraft,
  type WorkDay,
} from "../../domain/work";
import { daysBetween } from "../../domain/assets";
import { dropDraft, keepDraft, loadDrafts, takeDraftPhoto, uploadWaiting, waitingPreview } from "../../lib/visitDrafts";
import { adelaideTimestamp } from "../../../../shared/time";
import { adelaideClock } from "../../domain/time";
import { OffersSection, PlaceAreas, type Change } from "./AreasParts";
import { PhotoThumb, SlotInputs } from "./PhotoPrompts";

interface Props {
  workspace: Workspace;
  readOnly: boolean;
  onMutate: (update: (w: Workspace) => Workspace) => boolean;
  onOpenTask: (taskId: string) => void;
  /** Book a To offer job: an editable task draft. */
  onBook: (job: JobView) => void;
  /** A job's date was skipped: say so, with Undo. */
  onSkipped?: (message: string) => void;
  /** A problem found on a visit, as a task draft. */
  onProblemTask: (title: string) => void;
  /** Edit the place's map place and client (Assets & Upkeep's place page). */
  onEditPlace: (siteId: string) => void;
  /** Open on this place's service card (from Today). */
  focus?: string | null;
  onFocusHandled?: () => void;
}

function useChange(onMutate: Props["onMutate"], readOnly: boolean): Change {
  return update => {
    if (readOnly) return false;
    let changed = false;
    const ok = onMutate(w => {
      const next = update(w, adelaideTimestamp());
      changed = next !== w;
      return next;
    });
    return ok && changed;
  };
}

function Problem({ text }: { text: string }) {
  return text ? (
    <p className="lv-meta av-problem" role="alert">
      {text}
    </p>
  ) : null;
}

type Screen = { kind: "list" } | { kind: "add" } | { kind: "place"; siteId: string; tab: "card" | "rooms" | "history" | "settings" };

export default function WorkView(props: Props) {
  const { workspace, readOnly } = props;
  const change = useChange(props.onMutate, readOnly);
  const today = adelaideClock().date;
  const [screen, setScreen] = useState<Screen>({ kind: "list" });
  const [drafts, setDrafts] = useState<VisitDraft[]>(() => loadDrafts());
  const refresh = () => setDrafts(loadDrafts());
  useEffect(() => {
    if (props.focus && findAsset(workspace, props.focus)) {
      setScreen({ kind: "place", siteId: props.focus, tab: "card" });
      props.onFocusHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus]);
  const site = screen.kind === "place" ? findAsset(workspace, screen.siteId) : null;

  if (screen.kind === "place" && site) {
    const tabs = [
      ["card", "Service card"],
      ["rooms", "Rooms"],
      ["history", "History"],
      ["settings", "Settings"],
    ] as const;
    return (
      <section className="lv wk" aria-labelledby="work-place-title">
        <button type="button" className="lv-link" onClick={() => { refresh(); setScreen({ kind: "list" }); }}>
          ‹ Work
        </button>
        <h1 id="work-place-title" className="lv-title wk-title">
          {site.name}
        </h1>
        <span className="lv-kind wk-tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={screen.tab === id} className={`lv-seg${screen.tab === id ? " on" : ""}`} onClick={() => setScreen({ ...screen, tab: id })}>
              {label}
            </button>
          ))}
        </span>
        {screen.tab === "card" && <ServiceCard key={site.id} {...props} site={site} today={today} change={change} onDraftsChanged={refresh} />}
        {screen.tab === "rooms" && <RoomsTab {...props} site={site} today={today} change={change} />}
        {screen.tab === "history" && <HistoryTab site={site} today={today} />}
        {screen.tab === "settings" && <SettingsTab {...props} site={site} change={change} />}
      </section>
    );
  }

  if (screen.kind === "add") return <AddClient workspace={workspace} change={change} onDone={id => setScreen(id ? { kind: "place", siteId: id, tab: "rooms" } : { kind: "list" })} />;

  const days = workDays(workspace, today);
  const todays = days.filter(d => d.day === today);
  const week = days.filter(d => d.day && d.day > today);
  const places = workPlaces(workspace);
  const note = historyNote(workspace);
  const open = (siteId: string, tab: "card" | "rooms" = "card") => setScreen({ kind: "place", siteId, tab });
  return (
    <section className="lv wk" aria-labelledby="work-title">
      <h1 id="work-title" className="sr-only">
        Work
      </h1>
      <p className="lv-meta">{WORK_INFO}</p>
      {drafts.map(d => {
        const s = findAsset(workspace, d.placeId);
        if (!s) return null;
        const waiting = waitingPhotos(d).length;
        return (
          <div key={d.visitId} className="lv-card ar-suggested">
            <span className="av-strong">{s.name} visit, unsaved draft</span>
            <span className="lv-meta">
              {(() => {
                const r = Object.values(d.rooms).filter(x => x.done).length;
                const x = Object.values(d.extras).filter(e => e.outcome === "done").length;
                return `${shortDate(d.date, today)} · started ${d.startedAt.slice(11, 16)} · ${r} room${r === 1 ? "" : "s"} and ${x} extra${x === 1 ? "" : "s"} done`;
              })()}
              {waiting ? ` · ${waiting} photo${waiting === 1 ? "" : "s"} waiting for signal` : ""}
            </span>
            <span className="lv-row-actions">
              <button type="button" className="tp-btn tp-btn-primary" onClick={() => open(d.placeId)}>
                Continue
              </button>
              <DiscardButton draft={d} onDone={refresh} />
            </span>
          </div>
        );
      })}
      {!places.length && <p className="lv-quiet">No clients yet. Add one: their house becomes a place with rooms, and its visit gets a service card.</p>}
      {todays.length > 0 && <h2 className="tp-label">Today</h2>}
      {todays.map(d => (
        <DayCard key={d.site.id} day={d} workspace={workspace} today={today} onOpen={() => open(d.site.id)} />
      ))}
      {week.length > 0 && <h2 className="tp-label">This week</h2>}
      {week.map(d => (
        <DayCard key={d.site.id} day={d} workspace={workspace} today={today} onOpen={() => open(d.site.id)} />
      ))}
      <OffersSection workspace={workspace} today={today} change={change} readOnly={readOnly} onBook={props.onBook} onOpenPlace={id => open(id, "rooms")} />
      {places.length > 0 && <h2 className="tp-label">All clients ({places.length})</h2>}
      {places.map(p => (
        <button key={p.id} type="button" className="lv-card wk-client" onClick={() => open(p.id, "rooms")}>
          <span className="av-strong">{p.name}</span>
          <span className="lv-meta">{placeNextText(workspace, p, today) ?? `${areasOf(workspace, p.id).filter(a => a.status === "active").length} rooms`}</span>
        </button>
      ))}
      {!readOnly && (
        <button type="button" className="tp-btn" onClick={() => setScreen({ kind: "add" })}>
          + Client
        </button>
      )}
      {note && <p className="lv-meta">{note}</p>}
    </section>
  );
}

function DiscardButton({ draft, onDone }: { draft: VisitDraft; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="lv-link" onClick={() => setAsking(true)}>
        Discard
      </button>
    );
  return (
    <span className="lv-row-actions" role="alertdialog" aria-label="Discard this draft?">
      <span className="lv-meta">Discard this draft? Its ticks, notes and waiting photos go.</span>
      <button type="button" className="tp-btn lv-danger-btn" onClick={() => void dropDraft(draft).then(onDone)}>
        Discard
      </button>
      <button type="button" className="lv-link" onClick={() => setAsking(false)}>
        Keep
      </button>
    </span>
  );
}

function visitLine(workspace: Workspace, site: Asset): string {
  const task = visitTask(workspace, site);
  const time = visitTime(workspace, site);
  const map = site.mapPlaceId ? (workspace.places ?? []).find(p => p.id === site.mapPlaceId)?.name : null;
  return [task?.schedule.time ?? null, time.minutes ? minutesText(time.minutes) : null, map].filter(Boolean).join(" · ");
}

function DayCard({ day, workspace, today, onOpen }: { day: WorkDay; workspace: Workspace; today: string; onOpen: () => void }) {
  const plan = day.plan!;
  const extras = plan.chosen.length;
  return (
    <div className="lv-card">
      <span className="lv-row-top">
        <span className="av-strong">
          {day.site.name}
          {day.day !== today ? ` · ${shortDate(day.day!, today)}` : ""}
        </span>
        {extras > 0 && <span className="tp-chip">{`${extras} extra${extras === 1 ? "" : "s"} · ${minutesText(plan.used)}`}</span>}
      </span>
      <span className="lv-meta">{visitLine(workspace, day.site) || "Regular visit"}</span>
      {plan.didntFit.length > 0 && <span className="lv-meta">Also due: {plan.didntFit.map(p => `${p.job.area.name} · ${p.job.plan.name}`).join(", ")}</span>}
      {day.savedToday > 0 && day.day === today && <span className="lv-meta">Visit saved today</span>}
      <span className="lv-row-actions">
        <button type="button" className={`tp-btn${day.day === today ? " tp-btn-primary" : ""}`} onClick={onOpen}>
          Service card
        </button>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Photos in a draft

function DraftThumb({ p }: { p: DraftPhoto }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (p.photo) return;
    let gone = false;
    let made: string | null = null;
    void waitingPreview(p.id).then(u => {
      made = u;
      if (!gone) setUrl(u);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [p.id, p.photo]);
  if (p.photo) return <PhotoThumb photo={p.photo} />;
  return (
    <span className="ph-slot">
      {url && <img src={url} alt="" />}
      <span className="ph-lbl">Waiting for signal</span>
    </span>
  );
}

function PhotoPicker({ photos, onAdd, max = MAX_LOG_PHOTOS }: { photos: DraftPhoto[]; onAdd: (p: DraftPhoto) => void; max?: number }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const pick = async (file: File) => {
    setBusy(true);
    setProblem("");
    const got = await takeDraftPhoto(file);
    setBusy(false);
    if ("error" in got) setProblem(got.error);
    else onAdd(got.photo);
  };
  return (
    <>
      {photos.length > 0 && (
        <span className="ph-slots">
          {photos.map(p => (
            <DraftThumb key={p.id} p={p} />
          ))}
        </span>
      )}
      <SlotInputs onPick={file => void pick(file)}>
        {open => (
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" disabled={busy || photos.length >= max} onClick={open.camera}>
              {busy ? "Keeping photo…" : "Take photo"}
            </button>
            <button type="button" className="lv-link" disabled={busy || photos.length >= max} onClick={open.gallery}>
              Choose photos
            </button>
          </span>
        )}
      </SlotInputs>
      <Problem text={problem} />
    </>
  );
}

/** A reason (optional), a note and photos: Not today, a room not done, a problem. */
function MarkForm({
  title,
  initial,
  reasons = true,
  onSave,
  onCancel,
}: {
  title: string;
  initial?: DraftMark;
  reasons?: boolean;
  onSave: (mark: DraftMark) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [other, setOther] = useState(initial?.reason && !(NOT_DONE_REASONS as readonly string[]).includes(initial.reason) ? initial.reason : "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [photos, setPhotos] = useState<DraftPhoto[]>(initial?.photos ?? []);
  const id = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const chosen = reason === "other" ? other.trim() : reason;
  return (
    <form
      className="lv-form ar-inline"
      onSubmit={e => {
        e.preventDefault();
        onSave({ ...(chosen ? { reason: chosen.slice(0, 120) } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(photos.length ? { photos } : {}) });
      }}
    >
      <h3 className="lv-subheading">{title}</h3>
      {reasons && (
        <fieldset className="lv-kind">
          <legend>Why? (optional)</legend>
          {NOT_DONE_REASONS.map(r => (
            <button key={r} type="button" className={`lv-seg${reason === r ? " on" : ""}`} aria-pressed={reason === r} onClick={() => setReason(reason === r ? "" : r)}>
              {r}
            </button>
          ))}
          <button type="button" className={`lv-seg${reason === "other" ? " on" : ""}`} aria-pressed={reason === "other"} onClick={() => setReason(reason === "other" ? "" : "other")}>
            Other…
          </button>
        </fieldset>
      )}
      {reason === "other" && (
        <>
          <label className="lv-field" htmlFor={`wk-other-${id}`}>
            Reason
          </label>
          <input id={`wk-other-${id}`} value={other} maxLength={120} onChange={e => setOther(e.target.value)} />
        </>
      )}
      <label className="lv-field" htmlFor={`wk-note-${id}`}>
        Note (optional)
      </label>
      <textarea id={`wk-note-${id}`} rows={2} maxLength={MAX_ASSET_NOTES} value={note} onChange={e => setNote(e.target.value)} />
      <PhotoPicker photos={photos} onAdd={p => setPhotos(list => [...list, p])} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary">
          Save
        </button>
        <button type="button" className="lv-link" onClick={onCancel}>
          Back
        </button>
      </span>
    </form>
  );
}

// ---------------------------------------------------------------------------
// The service card

type CardForm =
  | null
  | { kind: "room"; areaId: string }
  | { kind: "extra"; planId: string; areaId: string }
  | { kind: "problem" }
  | { kind: "finish" }
  | { kind: "didnt-happen" };

export function ServiceCard({
  workspace,
  readOnly,
  site,
  today,
  change,
  onBook,
  onProblemTask,
  onDraftsChanged,
}: Props & { site: Asset; today: string; change: Change; onDraftsChanged: () => void }) {
  const [draft, setDraft] = useState<VisitDraft | null>(() => loadDrafts().find(d => d.placeId === site.id && d.date === today) ?? null);
  const [view, setView] = useState<"room" | "kind">("room");
  const [form, setForm] = useState<CardForm>(null);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<{ problems: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const update = (fn: (d: VisitDraft, at: string) => VisitDraft) =>
    setDraft(d => {
      if (!d) return d;
      const next = fn(d, adelaideTimestamp());
      if (!keepDraft(next)) setMessage("This phone wouldn't keep the draft. Finish and save soon.");
      return next;
    });
  const start = () => {
    const d = newDraft(workspace, site, today, newVisitId(), adelaideTimestamp());
    keepDraft(d);
    setDraft(d);
    setSaved(null);
    onDraftsChanged();
  };

  const rooms = areasOf(workspace, site.id).filter(a => a.status === "active");
  const groups = jobsAt(workspace, site, today);
  const jobs = new Map(groups.flatMap(g => g.jobs).map(j => [j.plan.id, j]));
  const savedToday = visitsAt(site).filter(v => v.entry.date === today);
  const instructions = site.instructions ? <p className="lv-meta wk-instructions">{site.instructions}</p> : null;
  const siteOffers = offers(workspace, today).filter(o => o.job.site.id === site.id);

  const save = async (status: VisitStatus) => {
    if (!draft) return;
    setBusy(true);
    setMessage("");
    let d = draft;
    if (waitingPhotos(d).length) {
      const up = await uploadWaiting(d);
      d = up.draft;
      keepDraft(d);
      setDraft(d);
      if (up.offline) {
        setBusy(false);
        return setMessage("No signal. Kept on this phone, nothing lost. Tap Save again when you have signal.");
      }
      if (up.lost) setMessage(`${up.lost} photo${up.lost === 1 ? "" : "s"} couldn't be read back from the phone and weren't sent.`);
    }
    if (visitSaved(workspace, d)) {
      await dropDraft(d);
      setBusy(false);
      setDraft(null);
      setForm(null);
      setSaved({ problems: [] });
      return onDraftsChanged();
    }
    const ok = !readOnly && change((w, at) => saveVisit(w, d, status, at));
    setBusy(false);
    if (!ok) return setMessage(readOnly ? "No connection to Steadier. Kept on this phone, nothing lost. Tap Save again when you're back online." : "Not saved. Kept on this phone. Check sync and try again.");
    await dropDraft(d);
    setDraft(null);
    setForm(null);
    setSaved({ problems: d.problems.map(p => p.text.trim()).filter(Boolean) });
    onDraftsChanged();
  };

  if (!draft) {
    return (
      <>
        {instructions}
        {saved && (
          <div className="lv-card">
            <span className="av-strong">Visit saved</span>
            {saved.problems.map(text => (
              <span key={text} className="lv-row-actions">
                <span className="lv-meta">{text}</span>
                <button type="button" className="tp-btn" onClick={() => onProblemTask(`${site.name}: ${text}`)}>
                  Make it a task
                </button>
              </span>
            ))}
          </div>
        )}
        {!saved && savedToday.length > 0 && <p className="lv-meta">Visit saved today ({savedToday.map(v => VISIT_STATUS_TEXT[v.record.status].toLowerCase()).join(", ")}).</p>}
        <CardPreview workspace={workspace} site={site} today={today} />
        <span className="lv-row-actions">
          <button type="button" className="tp-btn tp-btn-primary" onClick={start}>
            {savedToday.length || saved ? "Start another visit" : "Start visit"}
          </button>
        </span>
        <p className="lv-meta">The visit is kept on this phone as you go. Clocks and history change only when you tap Save visit.</p>
      </>
    );
  }

  const onCard = [...draft.chosen, ...draft.added].filter((id, i, all) => all.indexOf(id) === i && jobs.has(id));
  const didntFit = draft.didntFit.filter(id => !draft.added.includes(id) && jobs.has(id));
  const notOnCard = groups.flatMap(g => g.jobs).filter(j => !j.offered && !onCard.includes(j.plan.id) && !didntFit.includes(j.plan.id) && j.status.state !== "paused");
  const used = onCard.reduce((n, id) => n + (jobs.get(id)!.plan.minutes ?? 15), 0);
  const budget = visitTime(workspace, site).extraMinutes;
  const roomsDone = rooms.filter(r => draft.rooms[r.id]?.done).length;

  if (form?.kind === "finish") {
    const sum = visitSummary(workspace, draft);
    const waiting = waitingPhotos(draft).length;
    return (
      <div className="lv-card">
        <h3 className="lv-subheading">
          Finish visit · {site.name} · {shortDate(draft.date, today)}
        </h3>
        <span className="lv-meta">
          Regular: {sum.roomsDone.length} of {rooms.length} rooms
        </span>
        {sum.roomsNot.map(r => (
          <span key={r.name} className="lv-meta">
            {r.name} not done{r.reason ? `: ${r.reason.toLowerCase()}` : ""}
          </span>
        ))}
        {sum.extras.filter(x => x.outcome !== "didnt-fit").map(x => (
          <span key={`${x.room}-${x.what}`} className="lv-meta">
            {x.room} · {x.what}: {x.outcome === "done" ? "done" : x.outcome === "checked" ? "checked, fine" : `not today${x.reason ? ` (${x.reason.toLowerCase()})` : ""}`}
          </span>
        ))}
        {draft.problems.map(p => (
          <span key={p.id} className="lv-meta">
            Problem: {p.text}
          </span>
        ))}
        {draft.note.trim() && <span className="lv-meta">Note: {draft.note.trim()}</span>}
        {waiting > 0 && <span className="lv-meta">{waiting} photo{waiting === 1 ? "" : "s"} waiting for signal; they go up when you save.</span>}
        {visitTask(workspace, site)?.schedule.date === draft.date && <span className="lv-meta">Also ticks “{visitTask(workspace, site)!.title}” in Today.</span>}
        <Problem text={message} />
        <span className="lv-row-actions">
          <button type="button" className="tp-btn tp-btn-primary" disabled={busy} onClick={() => void save("done")}>
            {busy ? "Saving…" : "Save visit"}
          </button>
          <button type="button" className="lv-link" onClick={() => setForm(null)}>
            Back
          </button>
        </span>
        <span className="lv-meta">Nothing is saved until Save visit. Extras ticked Done restart their clocks; Checked and Not today don't.</span>
      </div>
    );
  }

  if (form?.kind === "didnt-happen") return <DidntHappen draft={draft} busy={busy} message={message} update={update} onSave={status => void save(status)} onBack={() => setForm(null)} />;

  const roomRow = (area: Asset) => {
    const r = draft.rooms[area.id];
    const last = visitsAt(site).find(v => v.record.status === "done");
    const missedLast = last?.record.rooms.find(x => x.areaId === area.id && !x.done);
    return (
      <div key={area.id} className="wk-room">
        <span className="lv-row-top">
          <label className="wk-tick">
            <input type="checkbox" checked={!!r?.done} onChange={e => update((d, at) => markRoom(d, area.id, e.target.checked, at))} />
            <span className="av-strong">{area.name}</span>
          </label>
          {!r?.done && (
            <button type="button" className="lv-link" onClick={() => setForm({ kind: "room", areaId: area.id })}>
              {r && !r.done && (r.reason || r.note || r.photos?.length) ? "Not done ✎" : "Not done…"}
            </button>
          )}
        </span>
        {area.spec && <span className="lv-meta">{area.spec}</span>}
        {missedLast && <span className="lv-meta">Missed last time{missedLast.reason ? `: ${missedLast.reason.toLowerCase()}` : ""}</span>}
        {r && !r.done && r.reason && <span className="lv-meta">Not done: {r.reason.toLowerCase()}</span>}
        {form?.kind === "room" && form.areaId === area.id && (
          <MarkForm
            title={`${area.name} not done`}
            initial={r}
            onSave={mark => {
              update((d, at) => markRoom(d, area.id, false, at, mark));
              setForm(null);
            }}
            onCancel={() => setForm(null)}
          />
        )}
      </div>
    );
  };

  const extraRow = (planId: string, faded = false) => {
    const job = jobs.get(planId)!;
    const mark = draft.extras[planId];
    const pickReason = job.chip ?? job.progressText ?? "";
    return (
      <div key={planId} className={`ar-job${faded ? " ar-faded" : ""}`}>
        <span className="lv-row-top">
          <span className="av-strong">
            {view === "kind" ? `${job.area.name} · ` : ""}
            {job.plan.name}
          </span>
          {mark ? <span className="tp-chip">{mark.outcome === "done" ? "done" : mark.outcome === "checked" ? "checked, fine" : "not today"}</span> : pickReason && <span className="tp-chip">{pickReason}</span>}
        </span>
        <span className="lv-meta">
          {[job.progressText, job.plan.minutes ? minutesText(job.plan.minutes) : null].filter(Boolean).join(" · ")}
        </span>
        {job.progress !== null && (
          <span className="ar-bar" role="img" aria-label={job.progressText ?? ""}>
            <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </span>
        )}
        {faded ? (
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" onClick={() => update((d, at) => addToCard(d, planId, at))}>
              Add to this visit
            </button>
          </span>
        ) : mark ? (
          <span className="lv-row-actions">
            {mark.reason && <span className="lv-meta">{mark.reason}</span>}
            <button type="button" className="lv-link" onClick={() => update((d, at) => markExtra(d, planId, job.area.id, null, at))}>
              Undo
            </button>
          </span>
        ) : (
          <span className="lv-row-actions">
            <button type="button" className="tp-btn tp-btn-primary" onClick={() => update((d, at) => markExtra(d, planId, job.area.id, "done", at))}>
              Done
            </button>
            <button type="button" className="tp-btn" onClick={() => update((d, at) => markExtra(d, planId, job.area.id, "checked", at))}>
              Checked, fine
            </button>
            <button type="button" className="tp-btn" onClick={() => setForm({ kind: "extra", planId, areaId: job.area.id })}>
              Not today…
            </button>
          </span>
        )}
        {form?.kind === "extra" && form.planId === planId && (
          <MarkForm
            title={`${job.plan.name}: not today`}
            onSave={m => {
              update((d, at) => markExtra(d, planId, job.area.id, "not-done", at, m));
              setForm(null);
            }}
            onCancel={() => setForm(null)}
          />
        )}
      </div>
    );
  };

  return (
    <>
      {instructions}
      <span className="lv-meta">Draft saved {draft.updatedAt.slice(11, 16)} on this phone</span>
      <span className="lv-kind" role="group" aria-label="Show the card">
        <button type="button" className={`lv-seg${view === "room" ? " on" : ""}`} aria-pressed={view === "room"} onClick={() => setView("room")}>
          By room
        </button>
        <button type="button" className={`lv-seg${view === "kind" ? " on" : ""}`} aria-pressed={view === "kind"} onClick={() => setView("kind")}>
          Regular / Extras
        </button>
      </span>
      {view === "room" ? (
        <>
          {rooms.map(area => {
            const here = onCard.filter(id => jobs.get(id)!.area.id === area.id);
            const left = didntFit.filter(id => jobs.get(id)!.area.id === area.id);
            const offerHere = siteOffers.filter(o => o.job.area.id === area.id);
            return (
              <div key={area.id} className="lv-card">
                {roomRow(area)}
                {here.map(id => extraRow(id))}
                {left.map(id => extraRow(id, true))}
                {offerHere.map(o => (
                  <span key={o.key} className="lv-meta wk-offer">
                    To offer · {o.job.plan.name} · not booked
                  </span>
                ))}
              </div>
            );
          })}
          <button type="button" className="tp-btn" onClick={() => update((d, at) => markAllRooms(d, rooms.map(r => r.id), at))}>
            All rooms done
          </button>
        </>
      ) : (
        <>
          <h2 className="tp-label">
            Regular · {roomsDone} of {rooms.length} rooms
          </h2>
          <div className="lv-card">
            {rooms.map(roomRow)}
            <button type="button" className="tp-btn tp-btn-primary" onClick={() => update((d, at) => markAllRooms(d, rooms.map(r => r.id), at))}>
              All rooms done
            </button>
          </div>
          <h2 className="tp-label">
            Included extras · {used} of {budget} min
          </h2>
          <div className="lv-card">{onCard.length ? onCard.map(id => extraRow(id)) : <span className="lv-meta">None due before the next visit.</span>}</div>
          {didntFit.length > 0 && (
            <>
              <h2 className="tp-label">Didn't fit ({didntFit.length})</h2>
              <div className="lv-card">
                {didntFit.map(id => extraRow(id, true))}
                <span className="lv-meta">Do one anyway: add it. It's your call.</span>
              </div>
            </>
          )}
          {siteOffers.length > 0 && (
            <>
              <h2 className="tp-label">To offer ({siteOffers.length})</h2>
              {siteOffers.map(o => (
                <span key={o.key} className="lv-meta wk-offer">
                  {o.job.area.name} · {o.job.plan.name}
                  {o.job.chip ? ` · ${o.job.chip}` : ""}
                </span>
              ))}
            </>
          )}
        </>
      )}
      {notOnCard.length > 0 && (
        <button type="button" className="lv-link" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
          Show all jobs here ({notOnCard.length}) {showAll ? "⌄" : "›"}
        </button>
      )}
      {showAll &&
        notOnCard.map(j => (
          <div key={j.key} className="ar-job">
            <span className="lv-row-top">
              <span className="av-strong">
                {j.area.name} · {j.plan.name}
              </span>
              {j.chip && <span className="tp-chip">{j.chip}</span>}
            </span>
            <span className="lv-meta">{[j.lastText, j.progressText].filter(Boolean).join(" · ")}</span>
            <span className="lv-row-actions">
              <button type="button" className="tp-btn" onClick={() => update((d, at) => addToCard(d, j.plan.id, at))}>
                Do early
              </button>
            </span>
          </div>
        ))}
      <h2 className="tp-label">Notes</h2>
      <div className="lv-form wk-notes">
      <label className="lv-field" htmlFor="wk-visit-note">
        Visit note (optional)
      </label>
      <textarea id="wk-visit-note" rows={2} maxLength={MAX_ASSET_NOTES} value={draft.note} onChange={e => update((d, at) => ({ ...d, note: e.target.value, updatedAt: at }))} />
      <PhotoPicker photos={draft.photos} max={MAX_LOG_PHOTOS - draftPhotos(draft).length + draft.photos.length} onAdd={p => update((d, at) => ({ ...d, photos: [...d.photos, p], updatedAt: at }))} />
      </div>
      {draft.problems.map(p => (
        <span key={p.id} className="lv-meta">
          Problem: {p.text}
          {p.photos.length ? ` · ${p.photos.length} photo${p.photos.length === 1 ? "" : "s"}` : ""}
        </span>
      ))}
      {form?.kind === "problem" ? (
        <ProblemForm
          onSave={(text, photos) => {
            update((d, at) => ({ ...d, problems: [...d.problems, { id: `problem-${Date.now().toString(36)}`, text, photos }], updatedAt: at }));
            setForm(null);
          }}
          onCancel={() => setForm(null)}
        />
      ) : (
        <button type="button" className="tp-btn" onClick={() => setForm({ kind: "problem" })}>
          Found a problem
        </button>
      )}
      <Problem text={message} />
      <span className="lv-row-actions">
        <button type="button" className="tp-btn tp-btn-primary" onClick={() => setForm({ kind: "finish" })}>
          Finish visit
        </button>
        <button type="button" className="tp-btn" onClick={() => setForm({ kind: "didnt-happen" })}>
          Visit didn't happen
        </button>
      </span>
    </>
  );
}

/** Before Start visit: what's on today's card. */
function CardPreview({ workspace, site, today }: { workspace: Workspace; site: Asset; today: string }) {
  const day = workDays(workspace, today).find(d => d.site.id === site.id);
  const preview = newDraft(workspace, site, today, "preview", adelaideTimestamp());
  const jobs = new Map(jobsAt(workspace, site, today).flatMap(g => g.jobs).map(j => [j.plan.id, j]));
  const rooms = areasOf(workspace, site.id).filter(a => a.status === "active");
  return (
    <div className="lv-card">
      <span className="lv-meta">
        {rooms.length} room{rooms.length === 1 ? "" : "s"}
        {visitLine(workspace, site) ? ` · ${visitLine(workspace, site)}` : ""}
        {day?.day && day.day !== today ? ` · next visit ${shortDate(day.day, today)}` : ""}
      </span>
      {preview.chosen.map(id => (
        <span key={id} className="lv-meta">
          Extra: {jobs.get(id)!.area.name} · {jobs.get(id)!.plan.name}
        </span>
      ))}
      {preview.didntFit.length > 0 && <span className="lv-meta">Also due: {preview.didntFit.map(id => jobs.get(id)!.plan.name).join(", ")}</span>}
    </div>
  );
}

function ProblemForm({ onSave, onCancel }: { onSave: (text: string, photos: DraftPhoto[]) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  return (
    <form
      className="lv-form ar-inline"
      onSubmit={e => {
        e.preventDefault();
        if (text.trim()) onSave(text.trim(), photos);
      }}
    >
      <h3 className="lv-subheading">Found a problem</h3>
      <label className="lv-field" htmlFor="wk-problem">
        What's wrong
      </label>
      <textarea id="wk-problem" rows={2} maxLength={MAX_ASSET_NOTES} value={text} autoFocus onChange={e => setText(e.target.value)} placeholder="For example, Shower grout going dark" />
      <PhotoPicker photos={photos} onAdd={p => setPhotos(list => [...list, p])} />
      <span className="lv-meta">After Save visit you can make it a task. Nothing is sent to the client.</span>
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!text.trim()}>
          Add
        </button>
        <button type="button" className="lv-link" onClick={onCancel}>
          Back
        </button>
      </span>
    </form>
  );
}

function DidntHappen({
  draft,
  busy,
  message,
  update,
  onSave,
  onBack,
}: {
  draft: VisitDraft;
  busy: boolean;
  message: string;
  update: (fn: (d: VisitDraft, at: string) => VisitDraft) => void;
  onSave: (status: VisitStatus) => void;
  onBack: () => void;
}) {
  const [status, setStatus] = useState<VisitStatus | null>(null);
  const options: VisitStatus[] = ["cancelled-client", "couldnt-go", "no-access"];
  return (
    <form
      className="lv-card lv-form"
      onSubmit={e => {
        e.preventDefault();
        if (status) onSave(status);
      }}
    >
      <h3 className="lv-subheading">Visit didn't happen · {draft.date}</h3>
      <fieldset className="lv-kind">
        <legend>What happened</legend>
        {options.map(o => (
          <button key={o} type="button" className={`lv-seg${status === o ? " on" : ""}`} aria-pressed={status === o} onClick={() => setStatus(o)}>
            {o === "cancelled-client" ? "Client cancelled" : VISIT_STATUS_TEXT[o]}
          </button>
        ))}
      </fieldset>
      <label className="lv-field" htmlFor="wk-cancel-note">
        Note (optional)
      </label>
      <textarea id="wk-cancel-note" rows={2} maxLength={MAX_ASSET_NOTES} value={draft.note} onChange={e => update((d, at) => ({ ...d, note: e.target.value, updatedAt: at }))} />
      <PhotoPicker photos={draft.photos} onAdd={p => update((d, at) => ({ ...d, photos: [...d.photos, p], updatedAt: at }))} />
      <span className="lv-meta">Recorded in history. Nothing is marked done, every job stays due, and the weekly visit skips this day.</span>
      <Problem text={message} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!status || busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="lv-link" onClick={onBack}>
          Back
        </button>
      </span>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Rooms, history, settings

function RoomsTab({ workspace, readOnly, site, today, change, onBook, onOpenTask, onSkipped }: Props & { site: Asset; today: string; change: Change }) {
  const rooms = areasOf(workspace, site.id).filter(a => a.status === "active");
  const spread = spreadFirstDates(workspace, site, today);
  const [hideSpread, setHideSpread] = useState(false);
  return (
    <>
      {rooms.length === 0 && !readOnly && <SetupRooms workspace={workspace} site={site} change={change} />}
      {spread.length > 1 && !hideSpread && !readOnly && (
        <div className="lv-card ar-suggested">
          <span className="av-strong">Spread first dates over the coming visits?</span>
          <span className="lv-meta">
            {spread.length} jobs not done here yet, over {new Set(spread.map(s => s.visit)).size} visits from {shortDate(spread[0].visit, today)}, within about {visitTime(workspace, site).extraMinutes} min of extras each where they fit. Each job counts from that date. No Done is recorded.
          </span>
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" onClick={() => change((w, at) => applySpread(w, spread, at))}>
              Spread them
            </button>
            <button type="button" className="tp-btn" onClick={() => setHideSpread(true)}>
              I'll set dates
            </button>
          </span>
        </div>
      )}
      <PlaceAreas workspace={workspace} site={site} today={today} change={change} readOnly={readOnly} onBook={onBook} onOpenTask={onOpenTask} onSkipped={onSkipped} rooms />
    </>
  );
}

function SetupRooms({ workspace, site, change }: { workspace: Workspace; site: Asset; change: Change }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(STARTER_ROOMS.map(r => r.name)));
  const others = workPlaces(workspace).filter(p => p.id !== site.id && areasOf(workspace, p.id).some(a => a.status === "active"));
  const ids = (kind: "area" | "plan") => (kind === "area" ? newAssetId() : newAssetPlanId());
  return (
    <div className="lv-card">
      <span className="av-strong">Set up the rooms</span>
      <fieldset className="lv-kind">
        <legend>Starter rooms (copied in; change anything after)</legend>
        {STARTER_ROOMS.map(r => (
          <button
            key={r.name}
            type="button"
            className={`lv-seg${picked.has(r.name) ? " on" : ""}`}
            aria-pressed={picked.has(r.name)}
            onClick={() => setPicked(s => {
              const next = new Set(s);
              if (next.has(r.name)) next.delete(r.name);
              else next.add(r.name);
              return next;
            })}
          >
            {r.name}
          </button>
        ))}
      </fieldset>
      <span className="lv-meta">Each room comes with three extras (monthly, quarterly, yearly), not done here yet.</span>
      <span className="lv-row-actions">
        <button type="button" className="tp-btn tp-btn-primary" disabled={!picked.size} onClick={() => change((w, at) => addRooms(w, site.id, STARTER_ROOMS.filter(r => picked.has(r.name)), at, ids))}>
          Add {picked.size} room{picked.size === 1 ? "" : "s"}
        </button>
        {others.map(o => (
          <button key={o.id} type="button" className="tp-btn" onClick={() => change((w, at) => addRooms(w, site.id, roomsOf(w, o.id), at, ids))}>
            Copy from {o.name}
          </button>
        ))}
      </span>
      <span className="lv-meta">Or start empty with + Room below.</span>
    </div>
  );
}

function HistoryTab({ site, today }: { site: Asset; today: string }) {
  const visits = visitsAt(site);
  if (!visits.length) return <p className="lv-quiet">No visits saved yet. Each job's own history is on it in Rooms.</p>;
  return (
    <>
      {visits.map(({ entry, record }) => {
        const done = record.rooms.filter(r => r.done).length;
        const extrasDone = record.extras.filter(x => x.outcome === "done").length;
        return (
          <details key={entry.id} className="lv-card wk-visit">
            <summary>
              <span className="av-strong">{shortDate(entry.date, today)}</span>{" "}
              <span className="lv-meta">
                {record.status === "done"
                  ? `${done} of ${record.rooms.length} rooms · ${extrasDone} extra${extrasDone === 1 ? "" : "s"} done`
                  : VISIT_STATUS_TEXT[record.status]}
              </span>
            </summary>
            {record.rooms.filter(r => !r.done).map(r => (
              <span key={r.areaId} className="lv-meta">
                {r.name} not done{r.reason ? `: ${r.reason.toLowerCase()}` : ""}
              </span>
            ))}
            {record.extras.map(x => (
              <span key={x.planId} className="lv-meta">
                {x.what} ({x.every}): {x.outcome === "done" ? "done" : x.outcome === "checked" ? "checked, fine" : x.outcome === "didnt-fit" ? "didn't fit" : `not done${x.reason ? `, ${x.reason.toLowerCase()}` : ""}`}
              </span>
            ))}
            {(record.problems ?? []).map(p => (
              <span key={p} className="lv-meta">
                Problem: {p}
              </span>
            ))}
            {entry.notes && <span className="lv-meta wk-note">{entry.notes}</span>}
            {entry.photos && entry.photos.length > 0 && (
              <span className="ph-slots ph-history">
                {entry.photos.map(p => (
                  <PhotoThumb key={p.id} photo={p} />
                ))}
              </span>
            )}
          </details>
        );
      })}
    </>
  );
}

function SettingsTab({ workspace, readOnly, site, change, onEditPlace, onOpenTask }: Props & { site: Asset; change: Change }) {
  const time = visitTime(workspace, site);
  const task = visitTask(workspace, site);
  const [minutes, setMinutes] = useState(site.visit?.minutes ? String(site.visit.minutes) : "");
  const [extra, setExtra] = useState(String(time.extraMinutes));
  const [instructions, setInstructions] = useState(site.instructions ?? "");
  const [problem, setProblem] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const whole = (t: string, min: number) => {
    const v = Number(t.trim());
    return Number.isInteger(v) && v >= min && v <= 1440 ? v : null;
  };
  const visitMinutes = minutes.trim() ? whole(minutes, 1) : undefined;
  const extraMinutes = whole(extra, 0);
  const regular = (visitMinutes ?? task?.schedule.minutes ?? null) !== null && extraMinutes !== null ? (visitMinutes ?? task!.schedule.minutes!) - extraMinutes : null;
  return (
    <form
      className="lv-card lv-form"
      onSubmit={e => {
        e.preventDefault();
        setSavedNote("");
        if (visitMinutes === null || extraMinutes === null) return setProblem("Use whole minutes.");
        if (regular !== null && regular < 0) return setProblem("Extras can't be longer than the whole visit.");
        const ok = change((w, at) =>
          editWorkFields(w, site.id, { visit: { ...(visitMinutes !== undefined ? { minutes: visitMinutes } : {}), extraMinutes, ...(site.visit?.leftOn ? { leftOn: site.visit.leftOn } : {}) }, instructions }, at)
        );
        if (ok) {
          setProblem("");
          setSavedNote("Saved.");
        } else setProblem("Nothing changed, or not saved. Check sync and try again.");
      }}
    >
      {task ? (
        <button type="button" className="av-inline-link lv-meta" onClick={() => onOpenTask(task.id)}>
          Regular visit: {task.title} ›
        </button>
      ) : (
        <span className="lv-meta">No regular visit yet: add a repeating task at this client's map place and the card will know the next visit.</span>
      )}
      <label className="lv-field" htmlFor="wk-visit-min">
        Visit length (minutes{task?.schedule.minutes ? `, else ${task.schedule.minutes} from the visit task` : ""})
      </label>
      <input id="wk-visit-min" inputMode="numeric" value={minutes} disabled={readOnly} onChange={e => setMinutes(e.target.value)} />
      <label className="lv-field" htmlFor="wk-extra-min">
        Extra time per visit (minutes)
      </label>
      <input id="wk-extra-min" inputMode="numeric" value={extra} disabled={readOnly} onChange={e => setExtra(e.target.value)} />
      {regular !== null && <span className="lv-meta">Leaves {minutesText(Math.max(0, regular))} for regular cleaning.</span>}
      <label className="lv-field" htmlFor="wk-instructions">
        House instructions (key, alarm, products to avoid)
      </label>
      <textarea id="wk-instructions" rows={3} maxLength={MAX_INSTRUCTIONS} value={instructions} disabled={readOnly} onChange={e => setInstructions(e.target.value)} />
      <span className="lv-meta">Shown at the top of the service card. Never shared with Claude, Grok or Manus. Keep alarm codes somewhere safer if you can.</span>
      <Problem text={problem} />
      {savedNote && <span className="lv-meta">{savedNote}</span>}
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={readOnly}>
          Save
        </button>
        <button type="button" className="lv-link" onClick={() => onEditPlace(site.id)}>
          Map place and client ›
        </button>
      </span>
    </form>
  );
}

function AddClient({ workspace, change, onDone }: { workspace: Workspace; change: Change; onDone: (id: string | null) => void }) {
  const [name, setName] = useState("");
  const [personId, setPersonId] = useState("new");
  const [personName, setPersonName] = useState("");
  const [mapPlaceId, setMapPlaceId] = useState("");
  const [problem, setProblem] = useState("");
  const people = (workspace.people ?? []).filter(p => p.status === "active");
  const places = workspace.places ?? [];
  return (
    <form
      className="lv lv-card lv-form"
      onSubmit={e => {
        e.preventDefault();
        const id = newAssetId();
        const ok = change((w, at) => {
          let next = w;
          let person = personId;
          if (personId === "new") {
            // The client becomes a person in People & Follow-ups, only on this Save.
            person = nanoid();
            next = createContact(w, { name: personName.trim() || name.trim().replace(/[’']s$/i, ""), relationship: "Client", context: `Client place: ${name.trim()}`, lastContactDate: null, nextContactDate: null }, person, at);
            if (next === w) return w;
          }
          return addAsset(next, newAsset(id, name, "place", at, { meter: null, personId: person, ...(mapPlaceId ? { mapPlaceId } : {}) }));
        });
        if (ok) onDone(id);
        else setProblem("Not saved. Check the names and sync, then try again.");
      }}
    >
      <h2 className="lv-subheading">New client</h2>
      <label className="lv-field" htmlFor="wk-new-name">
        House name
      </label>
      <input id="wk-new-name" value={name} autoFocus maxLength={MAX_ASSET_NAME_LENGTH} onChange={e => setName(e.target.value)} placeholder="For example, Di's" />
      <label className="lv-field" htmlFor="wk-new-person">
        {"Client (People & Follow-ups)"}
      </label>
      <select id="wk-new-person" value={personId} onChange={e => setPersonId(e.target.value)}>
        <option value="new">New person…</option>
        {people.map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {personId === "new" && (
        <>
          <label className="lv-field" htmlFor="wk-new-person-name">
            Their name
          </label>
          <input id="wk-new-person-name" value={personName} maxLength={120} onChange={e => setPersonName(e.target.value)} placeholder="For example, Di" />
        </>
      )}
      <label className="lv-field" htmlFor="wk-new-map">
        Map place (for the visit and arriving there)
      </label>
      <select id="wk-new-map" value={mapPlaceId} onChange={e => setMapPlaceId(e.target.value)}>
        <option value="">None yet</option>
        {places.map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <Problem text={problem} />
      <span className="lv-row-actions">
        <button type="submit" className="tp-btn tp-btn-primary" disabled={!name.trim()}>
          Add client
        </button>
        <button type="button" className="lv-link" onClick={() => onDone(null)}>
          Cancel
        </button>
      </span>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Weekly reset: Work suggestions (dashed; nothing written without a tap)

export function WorkSuggestions({ workspace, today, change, readOnly, onOpenWork }: { workspace: Workspace; today: string; change: Change; readOnly: boolean; onOpenWork: () => void }) {
  const list = shortfalls(workspace, today);
  const old = loadDrafts().filter(d => daysBetween(d.date, today) > OLD_DRAFT_DAYS);
  const [, bump] = useState(0);
  if (!list.length && !old.length) return null;
  return (
    <ul className="uk-list ar-suggestions" aria-label="Work suggestions">
      {list.map(s => (
        <li key={s.key} className="uk-item ar-suggested">
          {s.kind === "extras" ? (
            <>
              <span>
                {s.site.name}: extras short, regular fine. Extras didn't fit {s.count} of the last {s.of} visits (about {s.shortMinutes} min each). All rooms were done every time.
                {s.time.minutes !== null
                  ? ` Move ${s.shortMinutes} min to extras? Regular would get ${s.time.minutes - s.time.extraMinutes - s.shortMinutes} of ${s.time.minutes} min (now ${s.time.minutes - s.time.extraMinutes}).`
                  : ` Raise extra time from ${s.time.extraMinutes} to ${s.time.extraMinutes + s.shortMinutes} min? That comes out of regular cleaning time.`}
              </span>
              {!readOnly && (
                <span className="lv-row-actions">
                  <button type="button" className="tp-btn" onClick={() => change((w, at) => moveToExtras(w, s.site.id, s.shortMinutes, today, at))}>
                    Move {s.shortMinutes} min
                  </button>
                  <button type="button" className="tp-btn" onClick={() => change((w, at) => leaveShortfall(w, s.site.id, today, at))}>
                    Leave it
                  </button>
                </span>
              )}
            </>
          ) : (
            <>
              <span>
                {s.site.name}: {s.time.minutes ? `${minutesText(s.time.minutes)} isn't` : "the visit isn't"} covering it. {s.shortMinutes ? `Extras didn't fit ${s.count} of the last ${s.of} visits, and moving time would leave too little for regular cleaning.` : `Rooms were left "out of time" at ${s.count} of the last ${s.of} visits.`} Moving time won't fix this.
              </span>
              {!readOnly && (
                <span className="lv-row-actions">
                  {s.personName && (
                    <button type="button" className="tp-btn" onClick={() => change((w, at) => followUpClient(w, s.site.id, today, at))}>
                      Follow up with {s.personName}
                    </button>
                  )}
                  <button type="button" className="tp-btn" onClick={() => change((w, at) => leaveShortfall(w, s.site.id, today, at))}>
                    Leave it
                  </button>
                </span>
              )}
            </>
          )}
        </li>
      ))}
      {old.map(d => (
        <li key={d.visitId} className="uk-item ar-suggested">
          <span>
            {findAsset(workspace, d.placeId)?.name ?? "A client"}: a visit draft from {shortDate(d.date, today)} was never saved.
          </span>
          <span className="lv-row-actions">
            <button type="button" className="tp-btn" onClick={onOpenWork}>
              Open Work
            </button>
            <DiscardButton draft={d} onDone={() => bump(n => n + 1)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function hasWorkSuggestions(workspace: Workspace, today: string): boolean {
  return shortfalls(workspace, today).length > 0 || loadDrafts().some(d => daysBetween(d.date, today) > OLD_DRAFT_DAYS);
}
