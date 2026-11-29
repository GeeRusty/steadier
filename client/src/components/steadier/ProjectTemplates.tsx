/**
 * Project templates: Save as template (from a project), the Templates page
 * and editor, and Start from template with its confirm screen. Nothing is
 * created until "Create project and N tasks".
 */
import React, { useMemo, useState } from "react";
import { ChevronLeft, Info } from "lucide-react";
import { toast } from "sonner";
import {
  blankTemplateTask,
  dayText,
  removeTemplate,
  saveTemplate,
  startFromTemplate,
  startPreview,
  templateFromProject,
  templatesOf,
  templateSpan,
  type DayZero,
  type ProjectTemplate,
  type TemplateTask,
} from "../../domain/projectTemplates";
import { listsOf } from "../../domain/lists";
import { adelaideClock, clockAmPm, isTime } from "../../domain/time";
import type { Workspace } from "../../domain/types";
import { ImperativePicker } from "./CompassFields";

export type TemplateScreen =
  | { kind: "list" }
  | { kind: "save"; projectId: string }
  | { kind: "edit"; id: string }
  | { kind: "start"; id: string };

type Mutate = (change: (w: Workspace) => Workspace) => boolean | void;

const stamp = () => `${adelaideClock().date}T12:00:00`;

function friendly(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const thisYear = adelaideClock().date.slice(0, 4) === String(y);
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(thisYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(",", "");
}

function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function slotText(t: { time: string | null; minutes: number | null; fixed: boolean }): string {
  if (!t.time) return "any time";
  const [h, m] = t.time.split(":").map(Number);
  const start = clockAmPm(t.time);
  if (!t.minutes) return `${start}${t.fixed ? " · booked" : ""}`;
  const endM = h * 60 + m + t.minutes;
  const end = clockAmPm(`${String(Math.floor(endM / 60) % 24).padStart(2, "0")}:${String(endM % 60).padStart(2, "0")}`);
  return `${start}–${end} · ${lengthText(t.minutes)}${t.fixed ? " · booked" : ""}`;
}

function Head({ title, onBack, info }: { title: string; onBack: () => void; info: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="pj-page-head">
        <button type="button" className="tp-info-button" aria-label="Back" onClick={onBack}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <h2 className="tp-title pt-head">{title}</h2>
        <span className="pj-spacer" />
        <button type="button" className="tp-info-button" aria-label="What this page shows" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <p className="tp-info" role="note">
          {info}
        </p>
      )}
    </>
  );
}

function DayInput({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [was, setWas] = useState(value);
  if (was !== value) {
    setWas(value);
    if ((text.trim() === "" ? null : Number(text.replace("−", "-"))) !== value) setText(value === null ? "" : String(value));
  }
  return (
    <input
      type="text"
      className="pt-day"
      inputMode="text"
      aria-label={label}
      placeholder="no date"
      value={text}
      onChange={e => {
        const raw = e.target.value.replace(/[^0-9+\-−]/g, "").slice(0, 6);
        setText(raw);
        const clean = raw.replace("−", "-").replace("+", "");
        if (clean === "") return onChange(null);
        if (/^-?\d+$/.test(clean)) onChange(Math.max(-3660, Math.min(3660, Number(clean))));
      }}
    />
  );
}

const listTitle = (w: Workspace, id: string) => listsOf(w).templates.find(t => t.id === id)?.title ?? null;

// ---------------------------------------------------------------------------

export default function ProjectTemplates({
  screen,
  onScreen,
  workspace,
  readOnly,
  onMutate,
  onClose,
  onCreated,
}: {
  screen: TemplateScreen;
  onScreen: (s: TemplateScreen) => void;
  workspace: Workspace;
  readOnly: boolean;
  onMutate: Mutate;
  onClose: () => void;
  onCreated: (projectId: string) => void;
}) {
  if (screen.kind === "save")
    return <SaveScreen key={screen.projectId} projectId={screen.projectId} workspace={workspace} readOnly={readOnly} onMutate={onMutate} onBack={onClose} onSaved={id => onScreen({ kind: "edit", id })} />;
  const template = "id" in screen ? templatesOf(workspace).find(t => t.id === screen.id) ?? null : null;
  if (screen.kind === "edit" && template)
    return <EditScreen template={template} workspace={workspace} readOnly={readOnly} onMutate={onMutate} onBack={() => onScreen({ kind: "list" })} onStart={() => onScreen({ kind: "start", id: template.id })} />;
  if (screen.kind === "start" && template)
    return <StartScreen key={template.id} template={template} workspace={workspace} readOnly={readOnly} onMutate={onMutate} onBack={() => onScreen({ kind: "edit", id: template.id })} onCreated={onCreated} />;
  return <ListScreen workspace={workspace} onBack={onClose} onOpen={id => onScreen({ kind: "edit", id })} />;
}

// ---------------------------------------------------------------------------
// The Templates page

function ListScreen({ workspace, onBack, onOpen }: { workspace: Workspace; onBack: () => void; onOpen: (id: string) => void }) {
  const list = templatesOf(workspace);
  return (
    <div className="pj pt">
      <Head
        title="Templates"
        onBack={onBack}
        info="A template is the shape of a project you repeat: its outcome, tasks with day numbers, lists and links. Start a fresh project from one; nothing is made until you confirm. Changing a template never changes projects already started from it."
      />
      {list.length === 0 && <p className="tp-meta">No templates yet.</p>}
      <div className="tp-list">
        {list.map(t => (
          <button key={t.id} type="button" className="tp-row pj-row" onClick={() => onOpen(t.id)}>
            <span className="tp-title">{t.title.trim() || "Untitled template"}</span>
            <span className="tp-meta">{templateSpan(t)}</span>
          </button>
        ))}
      </div>
      <p className="tp-meta">New templates are made from a project: open it, then ⋮ › Save as template.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Save as template

function SaveScreen({
  projectId,
  workspace,
  readOnly,
  onMutate,
  onBack,
  onSaved,
}: {
  projectId: string;
  workspace: Workspace;
  readOnly: boolean;
  onMutate: Mutate;
  onBack: () => void;
  onSaved: (id: string) => void;
}) {
  const project = workspace.projects.find(p => p.id === projectId);
  const [draft, setDraft] = useState<ProjectTemplate | null>(() => templateFromProject(workspace, projectId, stamp()));
  if (!project || !draft)
    return (
      <div className="pj pt">
        <Head title="Save as template" onBack={onBack} info="" />
        <p className="tp-meta">This project is no longer here.</p>
      </div>
    );
  const setTask = (id: string, patch: Partial<TemplateTask>) =>
    setDraft(d => (d ? { ...d, tasks: d.tasks.map(t => (t.id === id ? { ...t, ...patch } : t)) } : d));
  const lists = [...new Set([...draft.lists, ...draft.tasks.flatMap(t => t.lists)].map(l => l.templateId))]
    .map(id => listTitle(workspace, id))
    .filter(Boolean);
  const imps = draft.imperativeIds.map(id => workspace.imperatives.find(i => i.id === id)?.title).filter(Boolean);
  const save = () => {
    if (readOnly) return;
    if (onMutate(w => saveTemplate(w, draft)) === false) return;
    toast("Template saved. The project wasn't changed.");
    onSaved(draft.id);
  };
  return (
    <div className="pj pt">
      <Head
        title="Save as template"
        onBack={onBack}
        info="Day 0 is the project's earliest planned day. Change any day number; days can be before day 0. Done marks, history, time logs, photos, progress notes, decisions, Notion links, links to bills and anything Claude suggested are left out."
      />
      <p className="tp-meta">
        From the project <b>{project.title}</b>. The project itself is not changed.
      </p>
      <label className="pt-field">
        Template name
        <input type="text" value={draft.title} maxLength={300} onChange={e => setDraft({ ...draft, title: e.target.value })} />
      </label>
      <div className="pt-card">
        <span className="pt-tag">Goes in</span>
        {draft.outcome && <span>Outcome: {draft.outcome}</span>}
        <span className="tp-meta">
          {[imps.length ? `Imperative: ${imps.join(", ")}` : "", draft.milestones.length ? `${draft.milestones.length} milestone${draft.milestones.length === 1 ? "" : "s"}` : ""]
            .filter(Boolean)
            .join(" · ") || "No Imperative or milestones"}
        </span>
        {lists.length > 0 && <span className="tp-meta">Lists: {lists.join(" · ")}</span>}
      </div>
      <h3 className="tp-label">Tasks, by day</h3>
      {draft.tasks.length === 0 && <p className="tp-meta">This project has no tasks yet.</p>}
      <div className="pt-rows">
        {draft.tasks.map(t => (
          <div key={t.id} className={`pt-row${t.day === null ? " pt-row--nodate" : ""}`}>
            <DayInput value={t.day} label={`Day for ${t.title}`} onChange={day => setTask(t.id, { day })} />
            <span className="pt-row-text">
              {t.title}
              {(t.time || t.lists.length > 0) && (
                <span className="tp-meta">
                  {[t.time ? slotText(t) : "", t.lists.length ? "list" : ""].filter(Boolean).join(" · ")}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      <p className="tp-meta">Type a day number, or leave it blank for no date.</p>
      <div className="tp-actions">
        <button type="button" className="tp-big" disabled={readOnly || !draft.title.trim()} onClick={save}>
          Save template
        </button>
        <button type="button" className="tp-big tp-big--second" onClick={onBack}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Editing a template (saves as you go)

function EditScreen({
  template,
  workspace,
  readOnly,
  onMutate,
  onBack,
  onStart,
}: {
  template: ProjectTemplate;
  workspace: Workspace;
  readOnly: boolean;
  onMutate: Mutate;
  onBack: () => void;
  onStart: () => void;
}) {
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [newTask, setNewTask] = useState("");
  const [impOpen, setImpOpen] = useState(false);
  const allLists = listsOf(workspace).templates;
  const put = (patch: Partial<ProjectTemplate>) => {
    if (readOnly) return;
    onMutate(w => {
      const current = templatesOf(w).find(t => t.id === template.id);
      return current ? saveTemplate(w, { ...current, ...patch, updatedAt: stamp() }) : w;
    });
  };
  const setTask = (id: string, patch: Partial<TemplateTask>) =>
    put({ tasks: template.tasks.map(t => (t.id === id ? { ...t, ...patch } : t)) });
  const imps = template.imperativeIds.map(id => workspace.imperatives.find(i => i.id === id)).filter(Boolean);
  const attachable = allLists.filter(l => !template.lists.some(x => x.templateId === l.id));
  return (
    <div className="pj pt">
      <Head
        title="Template"
        onBack={onBack}
        info="Changes save as you go. They never touch projects already started from this template. Day numbers count from day 0; they can be before it."
      />
      <label className="pt-field">
        Name
        <input type="text" value={template.title} maxLength={300} disabled={readOnly} onChange={e => put({ title: e.target.value })} />
      </label>
      <label className="pt-field">
        Outcome
        <input type="text" value={template.outcome} maxLength={2000} disabled={readOnly} onChange={e => put({ outcome: e.target.value })} />
      </label>
      <div className="pt-links">
        <span className="tp-meta">
          Imperative: {imps.length ? imps.map(i => `${i!.title}${i!.status === "retired" ? " (retired)" : ""}`).join(", ") : "none"} ·{" "}
          <button type="button" className="tp-link pt-inline" disabled={readOnly} onClick={() => setImpOpen(v => !v)}>
            {impOpen ? "Done" : "Change"}
          </button>
        </span>
        {impOpen && <ImperativePicker selected={template.imperativeIds} imperatives={workspace.imperatives} onChange={imperativeIds => put({ imperativeIds })} />}
        <span className="tp-meta">
          Project lists:{" "}
          {template.lists.length
            ? template.lists.map(l => listTitle(workspace, l.templateId) ?? "a list that's gone").join(" · ")
            : "none"}
        </span>
        {attachable.length > 0 && (
          <select
            aria-label="Attach a list to the project"
            value=""
            disabled={readOnly}
            onChange={e => e.target.value && put({ lists: [...template.lists, { templateId: e.target.value, mode: "attached" }] })}
          >
            <option value="">+ Attach list</option>
            {attachable.map(l => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        )}
      </div>

      <h3 className="tp-label">Tasks, by day</h3>
      <div className="pt-rows pt-rows--edit">
        {template.tasks.map(t => {
          const open = openTask === t.id;
          const taskLists = t.lists.map(l => listTitle(workspace, l.templateId)).filter(Boolean);
          return (
            <div key={t.id} className={`pt-edit${open ? " is-open" : ""}`}>
              <button type="button" className="pt-edit-row" aria-expanded={open} onClick={() => setOpenTask(open ? null : t.id)}>
                <span className="pt-daychip">{dayText(t.day)}</span>
                <span className="pt-row-text">
                  {t.title}
                  {(t.time || taskLists.length > 0) && (
                    <span className="tp-meta">
                      {[t.time ? slotText(t) : "", taskLists.length ? `List: ${taskLists.join(", ")}` : ""].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
              </button>
              {open && (
                <div className="pt-edit-body">
                  <label className="pt-field">
                    Title
                    <input type="text" value={t.title} maxLength={300} disabled={readOnly} onChange={e => setTask(t.id, { title: e.target.value })} />
                  </label>
                  <div className="pt-grid">
                    <label className="pt-field">
                      Day
                      <DayInput value={t.day} label="Day" onChange={day => setTask(t.id, { day, ...(day === null ? { fixed: false } : {}) })} />
                    </label>
                    <label className="pt-field">
                      Start
                      <input
                        type="time"
                        value={t.time ?? ""}
                        disabled={readOnly || t.day === null}
                        onChange={e => {
                          const v = e.target.value;
                          setTask(t.id, isTime(v) ? { time: v } : { time: null, fixed: false });
                        }}
                      />
                    </label>
                    <label className="pt-field">
                      Length (min)
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        step={5}
                        value={t.minutes ?? ""}
                        placeholder={String(t.estimate)}
                        disabled={readOnly}
                        onChange={e => {
                          const n = Math.round(Number(e.target.value));
                          setTask(t.id, { minutes: e.target.value && n > 0 ? Math.min(1440, n) : null });
                        }}
                      />
                    </label>
                  </div>
                  <label className="pt-check">
                    <input
                      type="checkbox"
                      checked={t.fixed}
                      disabled={readOnly || !t.time || t.day === null}
                      onChange={e => setTask(t.id, { fixed: e.target.checked })}
                    />
                    Booked on the calendar
                  </label>
                  {t.reminders.length > 0 && (
                    <span className="tp-meta">
                      {t.reminders.map(r => (r.minutesBefore === 0 ? "Reminder at the time" : `Reminder ${lengthText(r.minutesBefore)} before`)).join(" · ")}
                    </span>
                  )}
                  <div className="tp-actions">
                    <button
                      type="button"
                      className="tp-btn"
                      disabled={readOnly}
                      onClick={() => {
                        setOpenTask(null);
                        put({ tasks: template.tasks.filter(x => x.id !== t.id).map(x => (x.parentId === t.id ? { ...x, parentId: null } : x)) });
                      }}
                    >
                      Remove from template
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <form
        className="pt-add"
        onSubmit={e => {
          e.preventDefault();
          const title = newTask.trim();
          if (!title || readOnly) return;
          put({ tasks: [...template.tasks, blankTemplateTask(title, 0)] });
          setNewTask("");
        }}
      >
        <input type="text" value={newTask} maxLength={300} placeholder="+ Add task (day 0)" aria-label="Add task" disabled={readOnly} onChange={e => setNewTask(e.target.value)} />
      </form>
      <p className="tp-meta">Saved. Changes here never touch projects already started from it.</p>
      <div className="tp-actions">
        <button type="button" className="tp-big" disabled={readOnly || template.tasks.length === 0} onClick={onStart}>
          Start a project from this
        </button>
      </div>
      <details className="pj-fold">
        <summary>Delete template</summary>
        <p className="tp-meta">Projects already started from it stay as they are.</p>
        <button
          type="button"
          className="tp-btn"
          disabled={readOnly}
          onClick={() => {
            if (onMutate(w => removeTemplate(w, template.id)) === false) return;
            toast("Template deleted.");
            onBack();
          }}
        >
          Delete “{template.title}”
        </button>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Start from template, then confirm

function StartScreen({
  template,
  workspace,
  readOnly,
  onMutate,
  onBack,
  onCreated,
}: {
  template: ProjectTemplate;
  workspace: Workspace;
  readOnly: boolean;
  onMutate: Mutate;
  onBack: () => void;
  onCreated: (projectId: string) => void;
}) {
  const today = adelaideClock().date;
  const [title, setTitle] = useState(template.title);
  const [mode, setMode] = useState<DayZero>("start");
  const [date, setDate] = useState(today);
  const [leaveOut, setLeaveOut] = useState<string[]>([]);
  const preview = useMemo(() => startPreview(workspace, template, date, mode, today), [workspace, template, date, mode, today]);
  const count = preview.rows.length - leaveOut.length;
  const create = () => {
    if (readOnly || count <= 0) return;
    let made: { projectId: string; taskCount: number } | null = null;
    const ok = onMutate(w => {
      const current = templatesOf(w).find(t => t.id === template.id) ?? template;
      const r = startFromTemplate(w, current, { title, date, mode, leaveOut, stamp: stamp() });
      made = r;
      return r.workspace;
    });
    if (ok === false || !made) return;
    const m = made as { projectId: string; taskCount: number };
    toast(`Project made with ${m.taskCount} task${m.taskCount === 1 ? "" : "s"}.`);
    onCreated(m.projectId);
  };
  const linked = preview.imperatives.filter(i => i.linked).map(i => i.title);
  const notLinked = preview.imperatives.filter(i => !i.linked).map(i => i.title);
  return (
    <div className="pj pt">
      <Head
        title="Start from template"
        onBack={onBack}
        info="Check the dates, untick anything you don't need this time, then Create. Nothing is moved for you: grey chips show days before today and bookings that overlap."
      />
      <span className="tp-meta">
        Template: <b>{template.title}</b>
      </span>
      <label className="pt-field">
        Project name
        <input type="text" value={title} maxLength={300} onChange={e => setTitle(e.target.value)} />
      </label>
      <div className="pt-field" role="group" aria-label="Day 0 is">
        Day 0 is
        <div className="segmented pt-seg">
          <button type="button" className={mode === "start" ? "on" : ""} aria-pressed={mode === "start"} onClick={() => setMode("start")}>
            The start date
          </button>
          <button type="button" className={mode === "bigday" ? "on" : ""} aria-pressed={mode === "bigday"} onClick={() => setMode("bigday")}>
            The big day
          </button>
        </div>
      </div>
      <label className="pt-field">
        {mode === "start" ? "Start date (the first task's day)" : "The big day (day 0)"}
        <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
      </label>

      <h3 className="tp-label">This will create</h3>
      <div className={`pt-card${linked.length ? " pt-card--green" : ""}`}>
        <span className="pt-strong">Project: {title.trim() || template.title}</span>
        {template.outcome && <span className="tp-meta">Outcome: {template.outcome}</span>}
        {(linked.length > 0 || preview.milestones.length > 0) && (
          <span className="tp-meta">
            {[
              linked.length ? `Imperative: ${linked.join(", ")}` : "",
              ...preview.milestones.map(m => `milestone ${m.title}${m.date ? ` by ${friendly(m.date)}` : ""}`),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {notLinked.length > 0 && <span className="tp-meta">Won't link: {notLinked.join(", ")} (retired)</span>}
        {preview.outcomes.length > 0 && <span className="tp-meta">Serves: {preview.outcomes.join(", ")}</span>}
        {preview.projectLists.length > 0 && <span className="tp-meta">Lists: {preview.projectLists.join(" · ")}</span>}
      </div>
      <div className="pt-rows pt-rows--start">
        {preview.rows.map(r => {
          const on = !leaveOut.includes(r.taskId);
          return (
            <label key={r.taskId} className={`pt-start${on ? "" : " is-off"}`}>
              <input type="checkbox" checked={on} onChange={() => setLeaveOut(l => (on ? [...l, r.taskId] : l.filter(x => x !== r.taskId)))} />
              <span className="pt-row-text">
                {r.title}
                <span className="tp-meta">
                  {[
                    r.date ? `${friendly(r.date)} · ${slotText(r)}` : "no date",
                    r.deadline ? `finish by ${friendly(r.deadline)}` : "",
                    r.listTitles.length ? `list: ${r.listTitles.join(", ")}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {r.chips.length > 0 && (
                  <span className="pt-chips">
                    {r.chips.map(c => (
                      <span key={c} className="tp-chip">
                        {c}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <p className="tp-meta">Nothing is moved for you. Untick a task to leave it out this time. Nothing is made until you tap Create.</p>
      <div className="tp-actions">
        <button type="button" className="tp-big" disabled={readOnly || count <= 0} onClick={create}>
          Create project and {count} task{count === 1 ? "" : "s"}
        </button>
        <button type="button" className="tp-big tp-big--second" onClick={onBack}>
          Cancel
        </button>
      </div>
    </div>
  );
}
