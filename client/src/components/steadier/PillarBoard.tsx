/**
 * Pillars & Goals board (owner, 10 Dec 2026). Replaces the Pillars & Goals
 * cards and the Compass map. Phone: one Pillar at a time, ‹ › and swipe.
 * Wide screens: a column per Pillar, then Undeveloped and No home yet.
 * Codes are small and faint; each "+ Add" sits on its own level's header
 * line; indents stop at two steps. Nothing is ranked; nothing moves by itself.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { adelaideTimestamp } from "../../../../shared/time";
import { addGoal, editGoal, newGoal, type Goal } from "../../domain/goals";
import { createProjectUnder } from "../../domain/mapPages";
import { linesToTitles } from "../../domain/pillarCards";
import {
  alsoServe,
  goalsBefore,
  moveProject,
  outcomeChoices,
  pillarBoard,
  removeAlso,
  restoreGoals,
  type BoardOutcome,
  type BoardPillar,
  type BoardProject,
  type PillarBoard as Board,
} from "../../domain/pillarBoard";
import { adelaideClock } from "../../domain/time";
import type { Project, Workspace } from "../../domain/types";
import { useSwipe } from "./AssetPhotos";

interface Props {
  workspace: Workspace;
  onOpenGoal: (id: string) => void;
  onOpenProject: (id: string) => void;
  onOpenTask?: (id: string) => void;
  onMutate: (change: (w: Workspace) => Workspace) => boolean | void;
  readOnly: boolean;
}

export const PILLARS_INFO =
  "Your Pillars in your own order, each down through its Value Goals and Goal Outcomes to the projects that move them and each project's next step. The small numbers show where each sits: 2.1.1 is the first Outcome of the first Value Goal of Pillar 2. A green edge means an active Imperative points there. ◇ marks something not filled in yet, with + Add beside it. Move a project to another Outcome by dragging it (on a phone, hold it), or with Move… in its ⋯; Undo is offered after every move. Also serves… gives a project a second home, shown as \"also under\". Pillars with nothing under them fold into Undeveloped, unless an Imperative points to them.";

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function useWide(): boolean {
  const query = "(min-width: 1000px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mql = window.matchMedia?.(query);
    if (!mql) return;
    const on = () => setWide(mql.matches);
    mql.addEventListener("change", on);
    on();
    return () => mql.removeEventListener("change", on);
  }, []);
  return wide;
}

/** "+ Add …": grey text on its level's line; opens a box that stays open for the next one. Paste several lines to add them all. */
export function AddLine({ label, placeholder, disabled, onAdd }: { label: string; placeholder: string; disabled: boolean; onAdd: (titles: string[]) => boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open)
    return (
      <button type="button" className="pg-add pb-add" disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  const submit = () => {
    const titles = linesToTitles(text);
    if (titles.length && onAdd(titles)) setText("");
  };
  const close = () => {
    setText("");
    setOpen(false);
  };
  return (
    <div className="pg-add-box pb-add-box">
      <textarea
        aria-label={label.replace(/^\+\s*/, "")}
        value={text}
        rows={Math.min(6, Math.max(1, text.split("\n").length))}
        placeholder={placeholder}
        autoFocus
        maxLength={6000}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") close();
        }}
      />
      <span className="pg-add-actions">
        <button type="button" className="tp-btn" disabled={!text.trim()} onClick={submit}>
          Add
        </button>
        <button type="button" className="pg-add" onClick={close}>
          Done
        </button>
      </span>
    </div>
  );
}

function Definition({ pillar, disabled, onSave }: { pillar: Goal; disabled: boolean; onSave: (text: string) => boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(pillar.description);
  const definition = pillar.description.trim();
  if (!editing)
    return definition ? (
      <button type="button" className="pb-definition" disabled={disabled} onClick={() => { setText(pillar.description); setEditing(true); }} aria-label={`What it means: ${definition}. Tap to edit.`}>
        {definition}
      </button>
    ) : (
      <span className="pb-gap">
        <span aria-hidden="true">◇</span> What it means: not written yet ·{" "}
        <button type="button" className="pb-inline" disabled={disabled} onClick={() => { setText(""); setEditing(true); }}>
          + Add
        </button>
      </span>
    );
  const save = () => {
    if (onSave(text.trim())) setEditing(false);
  };
  return (
    <div className="pg-add-box pb-add-box">
      <input
        aria-label={`What ${pillar.title} means`}
        value={text}
        autoFocus
        maxLength={2000}
        placeholder="What this Pillar means to you, in a line"
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); save(); }
          if (e.key === "Escape") setEditing(false);
        }}
      />
      <span className="pg-add-actions">
        <button type="button" className="tp-btn" onClick={save}>Save</button>
        <button type="button" className="pg-add" onClick={() => setEditing(false)}>Cancel</button>
      </span>
    </div>
  );
}

type Moving = { project: Project; kind: "move" | "also" } | null;

export default function PillarBoard({ workspace, onOpenGoal, onOpenProject, onOpenTask, onMutate, readOnly }: Props) {
  const today = adelaideClock().date;
  const board: Board = useMemo(() => pillarBoard(workspace, today), [workspace, today]);
  const wide = useWide();
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const [notNow, setNotNow] = useState<Set<string>>(() => new Set());
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [moving, setMoving] = useState<Moving>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const dragId = useRef<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);

  const open = board.pillars.filter(p => !p.folded || unfolded.has(p.goal.id));
  const folded = board.pillars.filter(p => p.folded && !unfolded.has(p.goal.id));
  const index = Math.max(0, open.findIndex(p => p.goal.id === currentId));
  const current = open[index];
  const go = (step: number) => {
    if (!open.length) return;
    setCurrentId(open[(index + step + open.length) % open.length].goal.id);
    setMenu(null);
  };
  const swipe = useSwipe(() => go(-1), () => go(1));
  const month = MONTH[Number(today.slice(5, 7)) - 1];

  const apply = (change: (w: Workspace) => Workspace, done: string, undo?: (w: Workspace) => Workspace): boolean => {
    if (readOnly) return false;
    if (onMutate(change) === false) {
      toast.error("That wasn't saved. Check sync and try again.");
      return false;
    }
    if (undo) toast(done, { action: { label: "Undo", onClick: () => { if (onMutate(undo) === false) toast.error("Undo wasn't saved. Check sync."); } } });
    else toast(done);
    return true;
  };
  const addGoals = (level: Goal["level"], parentId: string | null, titles: string[]) => {
    const stamp = adelaideTimestamp();
    const label = level === "pillar" ? "Pillar" : level === "value-goal" ? "Value Goal" : "Goal Outcome";
    return apply(
      w => titles.reduce((acc, title) => addGoal(acc, newGoal(level, title, stamp, parentId ? { parents: [{ id: parentId, confirmed: true }] } : {})), w),
      titles.length === 1 ? `${label} added.` : `${titles.length} ${label}s added.`
    );
  };
  const addProjects = (outcomeId: string, titles: string[]) => {
    const stamp = adelaideTimestamp();
    return apply(
      w => titles.reduce((acc, title) => createProjectUnder(acc, outcomeId, title, stamp).workspace, w),
      titles.length === 1 ? "Project added. Open it to add its first step." : `${titles.length} projects added.`
    );
  };
  const setDefinition = (pillar: Goal, text: string) =>
    text === pillar.description.trim() ? true : apply(w => editGoal(w, pillar.id, { description: text }, adelaideTimestamp()), text ? "Saved." : "Cleared.");

  /** Move or Also serves, with Undo that puts the touched goals back as they were. */
  const place = (project: Project, outcomeId: string, kind: "move" | "also") => {
    const stamp = adelaideTimestamp();
    const result = (kind === "move" ? moveProject : alsoServe)(workspace, project.id, outcomeId, stamp);
    setMoving(null);
    if (!result.touched.length) return;
    const before = goalsBefore(workspace, result.touched);
    const to = board.codes.get(outcomeId) ?? "";
    navigator.vibrate?.(20);
    apply(
      w => (kind === "move" ? moveProject : alsoServe)(w, project.id, outcomeId, stamp).workspace,
      kind === "move" ? `“${project.title}” moved to ${to}.` : `“${project.title}” also under ${to}.`,
      w => restoreGoals(w, before)
    );
  };
  const takeAway = (project: Project, outcomeId: string) => {
    const stamp = adelaideTimestamp();
    const before = goalsBefore(workspace, [outcomeId]);
    apply(w => removeAlso(w, project.id, outcomeId, stamp).workspace, `“${project.title}” no longer also under ${board.codes.get(outcomeId) ?? ""}.`, w => restoreGoals(w, before));
  };

  const startMove = (project: Project, kind: "move" | "also") => {
    if (readOnly) return;
    navigator.vibrate?.(25);
    setMenu(null);
    setMoving({ project, kind });
  };

  // ---- Pieces ----

  const holdTimer = useRef<number | null>(null);
  const holdProps = (project: Project) => ({
    draggable: !readOnly,
    onDragStart: (e: React.DragEvent) => {
      dragId.current = project.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", project.id);
    },
    onDragEnd: () => {
      dragId.current = null;
      setDropOn(null);
    },
    onTouchStart: () => {
      if (readOnly) return;
      holdTimer.current = window.setTimeout(() => startMove(project, "move"), 550);
    },
    onTouchMove: () => {
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
    },
    onTouchEnd: () => {
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
    },
  });

  const projectCard = (bp: BoardProject) => {
    const menuKey = `p-${bp.project.id}`;
    return (
      <div key={bp.project.id} className={`pb-project${bp.imperatives.length ? " pb-green" : ""}`} {...holdProps(bp.project)}>
        <span className="pb-code">
          {[bp.code, "Project", bp.openSteps ? plural(bp.openSteps, "open step") : ""].filter(Boolean).join(" · ")}
        </span>
        <span className="pb-line">
          <button type="button" className="pb-title pb-title--project" onClick={() => onOpenProject(bp.project.id)}>
            {bp.project.title}
          </button>
          {!readOnly && (
            <button type="button" className="pb-more" aria-label={`More for ${bp.project.title}`} aria-expanded={menu === menuKey} onClick={() => setMenu(m => (m === menuKey ? null : menuKey))}>
              ⋯
            </button>
          )}
        </span>
        {menu === menuKey && (
          <span className="pb-menu">
            <button type="button" className="pb-inline" onClick={() => startMove(bp.project, "move")}>Move…</button>
            <button type="button" className="pb-inline" onClick={() => startMove(bp.project, "also")}>Also serves…</button>
            <button type="button" className="pb-inline" onClick={() => onOpenProject(bp.project.id)}>Open project</button>
          </span>
        )}
        {bp.next ? (
          <>
            <button type="button" className="pb-next" disabled={!onOpenTask} onClick={() => onOpenTask?.(bp.next!.task.id)}>
              Next ▸ {bp.next.task.title}
            </button>
            {(bp.next.waiting || bp.next.task.nextAction.trim()) && <span className="pb-quiet">{bp.next.waiting ?? bp.next.task.nextAction.trim()}</span>}
          </>
        ) : (
          <span className="pb-gap">
            <span aria-hidden="true">◇</span> No next step ·{" "}
            <button type="button" className="pb-inline" onClick={() => onOpenProject(bp.project.id)}>+ Add</button>
          </span>
        )}
        {bp.alsoUnder.length > 0 && <span className="pb-quiet">also under {bp.alsoUnder.join(", ")}</span>}
        {!bp.code && bp.imperatives.length > 0 && <span className="pb-quiet">Serves {bp.imperatives.join(", ")}</span>}
      </div>
    );
  };

  const outcomeBlock = (o: BoardOutcome) => {
    const target = moving && (moving.kind === "also" ? !o.alsoProjects.some(a => a.project.id === moving.project.id) && !o.projects.some(p => p.project.id === moving.project.id) : !o.projects.some(p => p.project.id === moving.project.id));
    return (
      <div
        key={o.goal.id}
        className={`pb-outcome${dropOn === o.goal.id ? " is-drop" : ""}`}
        onDragOver={e => {
          if (!dragId.current) return;
          e.preventDefault();
          setDropOn(o.goal.id);
        }}
        onDragLeave={() => setDropOn(d => (d === o.goal.id ? null : d))}
        onDrop={e => {
          e.preventDefault();
          const id = dragId.current ?? e.dataTransfer.getData("text/plain");
          dragId.current = null;
          setDropOn(null);
          const project = workspace.projects.find(p => p.id === id);
          if (project) place(project, o.goal.id, "move");
        }}
      >
        <span className="pb-code">{[o.code, "Goal Outcome", o.alsoUnder.length ? `also under ${o.alsoUnder.join(", ")}` : ""].filter(Boolean).join(" · ")}</span>
        <span className="pb-line">
          <button type="button" className="pb-title" onClick={() => onOpenGoal(o.goal.id)}>{o.goal.title}</button>
          {!moving && <AddLine label="+ Project" placeholder="A project that moves this Outcome (or paste several lines)" disabled={readOnly} onAdd={t => addProjects(o.goal.id, t)} />}
        </span>
        {o.goal.description.trim() && <span className="pb-quiet">How you'll know: {o.goal.description.trim()}</span>}
        {target && (
          <button type="button" className="tp-btn pb-put" onClick={() => place(moving!.project, o.goal.id, moving!.kind)}>
            {moving!.kind === "move" ? `Put “${moving!.project.title}” here` : `Also serves this`}
          </button>
        )}
        <div className="pb-projects">
          {o.projects.map(projectCard)}
          {o.projects.length === 0 && (
            <span className="pb-gap"><span aria-hidden="true">◇</span> No project yet</span>
          )}
          {o.alsoProjects.map(a => (
            <span key={a.project.id} className="pb-quiet pb-also">
              also: <button type="button" className="pb-inline" onClick={() => onOpenProject(a.project.id)}>{a.project.title}</button>
              {a.code && ` (${a.code})`}
              {!readOnly && (
                <>
                  {" · "}
                  <button type="button" className="pb-inline" onClick={() => takeAway(a.project, o.goal.id)}>Remove</button>
                </>
              )}
            </span>
          ))}
        </div>
      </div>
    );
  };

  const pillarCard = (p: BoardPillar) => {
    const suggestions = p.suggestions.filter(s => !notNow.has(`${p.goal.id}:${s.id}`));
    const hasOutcome = p.valueGoals.some(vg => vg.outcomes.length > 0);
    const done = p.evidence.done;
    return (
      <section key={p.goal.id} className={`pb-pillar${p.imperatives.length ? " pb-green" : ""}`} aria-label={`Pillar ${p.code} ${p.goal.title}`}>
        <span className="pb-line pb-pillar-head">
          <span className="pb-code">{p.code}</span>
          <button type="button" className="pb-title pb-title--pillar" onClick={() => onOpenGoal(p.goal.id)}>{p.goal.title}</button>
          {!moving && <AddLine label="+ Value Goal" placeholder="A Value Goal for this Pillar (or paste several lines)" disabled={readOnly} onAdd={t => addGoals("value-goal", p.goal.id, t)} />}
        </span>
        <Definition pillar={p.goal} disabled={readOnly} onSave={text => setDefinition(p.goal, text)} />
        {p.imperatives.length > 0 && <span className="pb-imperative">Imperative: {p.imperatives.map(i => i.title).join(", ")}</span>}

        <div className={`pb-tree${p.undeveloped ? " pb-tree--empty" : ""}`}>
          {p.undeveloped && (
            <span className="pb-gap"><span aria-hidden="true">◇</span> No Value Goal yet</span>
          )}
          {p.valueGoals.map(vg => (
            <div key={vg.goal.id} className="pb-vg">
              <span className="pb-code">{[vg.code, "Value Goal", vg.alsoUnder.length ? `also under ${vg.alsoUnder.join(", ")}` : ""].filter(Boolean).join(" · ")}</span>
              <span className="pb-line">
                <button type="button" className="pb-title pb-title--vg" onClick={() => onOpenGoal(vg.goal.id)}>{vg.goal.title}</button>
                {!moving && <AddLine label="+ Outcome" placeholder="A Goal Outcome for this Value Goal (or paste several lines)" disabled={readOnly} onAdd={t => addGoals("outcome", vg.goal.id, t)} />}
              </span>
              <div className="pb-outcomes">
                {vg.outcomes.map(outcomeBlock)}
                {vg.outcomes.length === 0 && <span className="pb-gap"><span aria-hidden="true">◇</span> No Goal Outcome yet</span>}
                {vg.alsoOutcomes.map(a => (
                  <button key={a.goal.id} type="button" className="pb-inline pb-quiet" onClick={() => onOpenGoal(a.goal.id)}>also: {a.goal.title}{a.code && ` (${a.code})`}</button>
                ))}
              </div>
            </div>
          ))}
          {p.alsoValueGoals.map(a => (
            <button key={a.goal.id} type="button" className="pb-inline pb-quiet" onClick={() => onOpenGoal(a.goal.id)}>also: {a.goal.title}{a.code && ` (${a.code})`}</button>
          ))}
          {suggestions.map(s => (
            <div key={s.id} className="pb-suggest">
              <span className="pb-code">Suggested · from No home yet</span>
              <span>“{s.title}” serves this Pillar's Imperative.</span>
              {!hasOutcome && <span className="pb-quiet">Add a Value Goal and a Goal Outcome here first, then give it a home.</span>}
              <span className="pb-menu">
                {hasOutcome && !readOnly && (
                  <button type="button" className="pb-inline" onClick={() => { setCurrentId(p.goal.id); startMove(s, "move"); }}>Give it a home here</button>
                )}
                <button type="button" className="pb-inline" onClick={() => setNotNow(n => new Set(n).add(`${p.goal.id}:${s.id}`))}>Not now</button>
              </span>
            </div>
          ))}
        </div>

        {!p.undeveloped && (
          <div className="pb-evidence">
            <span className="pb-code">Evidence · {month}</span>
            <span className="pb-quiet">
              {done.length
                ? `${plural(done.length, "step")} done: ${done.slice(0, 3).map(t => t.title).join(" · ")}${done.length > 3 ? " …" : ""}`
                : "Nothing done yet"}
              {done.length > 0 && ` · ${p.evidence.photos ? plural(p.evidence.photos, "photo") : "no photos"}`}
            </span>
          </div>
        )}
      </section>
    );
  };

  const undevelopedList = folded.length > 0 && (
    <section className="pb-side" aria-label="Undeveloped Pillars">
      <span className="pb-code">Undeveloped · folded</span>
      {folded.map(p => (
        <button
          key={p.goal.id}
          type="button"
          className="pb-inline pb-folded"
          onClick={() => {
            setUnfolded(u => new Set(u).add(p.goal.id));
            setCurrentId(p.goal.id);
          }}
        >
          {p.code} {p.goal.title} <span aria-hidden="true">◇</span>
        </button>
      ))}
    </section>
  );

  const noHomeList = board.noHome.length > 0 && (
    <section className="pb-side pb-nohome" aria-label="No home yet">
      <span className="pb-side-title">No home yet · {board.noHome.length}</span>
      <span className="pb-quiet">Projects under no Goal Outcome. {wide ? "Drag one onto an Outcome" : "Hold one, then tap an Outcome"}, or use ⋯ › Move….</span>
      {board.noHome.map(projectCard)}
    </section>
  );

  const looseList = board.loose.length > 0 && (
    <section className="pb-side" aria-label="Not under anything yet">
      <span className="pb-code">Not under anything yet</span>
      {board.loose.map(g => (
        <button key={g.id} type="button" className="pb-inline pb-folded" onClick={() => onOpenGoal(g.id)}>
          {g.title} <span className="pb-quiet">· {g.level === "value-goal" ? "Value Goal" : "Goal Outcome"}</span>
        </button>
      ))}
    </section>
  );

  const choices = outcomeChoices(board);

  return (
    <div className={`pb${wide ? " pb--wide" : ""}`} aria-label="Pillars and Goals board">
      <div className="pb-top">
        <AddLine label="+ Pillar" placeholder="A Pillar of your life, e.g. Family (or paste several lines)" disabled={readOnly} onAdd={t => addGoals("pillar", null, t)} />
      </div>

      {moving && (
        <div className="pb-moving" role="status">
          <span>
            {moving.kind === "move" ? "Moving" : "Also serves"}: “{moving.project.title}”. {wide ? "Pick an Outcome below" : "Tap Put here on an Outcome, or pick one"}.
          </span>
          <select
            aria-label="Goal Outcome"
            className="pb-select"
            value=""
            onChange={e => e.target.value && place(moving.project, e.target.value, moving.kind)}
          >
            <option value="">Choose a Goal Outcome…</option>
            {choices.map(c => (
              <option key={c.id} value={c.id}>{`${c.code} ${c.title} (${c.pillar})`}</option>
            ))}
          </select>
          <button type="button" className="pg-add" onClick={() => setMoving(null)}>Cancel</button>
        </div>
      )}

      {open.length === 0 && board.pillars.length === 0 && <p className="tp-meta">No Pillars yet. Add one with + Pillar.</p>}

      {wide ? (
        <div className="pb-columns">
          {open.map(pillarCard)}
          {(folded.length > 0 || board.loose.length > 0) && (
            <div className="pb-column">
              {undevelopedList}
              {looseList}
            </div>
          )}
          {noHomeList && <div className="pb-column">{noHomeList}</div>}
        </div>
      ) : (
        <>
          {current && (
            <>
              <nav className="pb-nav" aria-label="Pillars">
                <button type="button" className="pb-inline" disabled={open.length < 2} onClick={() => go(-1)}>
                  ‹ {open[(index - 1 + open.length) % open.length].code} {open[(index - 1 + open.length) % open.length].goal.title}
                </button>
                <span className="pb-quiet">{index + 1} of {open.length}</span>
                <button type="button" className="pb-inline" disabled={open.length < 2} onClick={() => go(1)}>
                  {open[(index + 1) % open.length].code} {open[(index + 1) % open.length].goal.title} ›
                </button>
              </nav>
              <div {...swipe}>{pillarCard(current)}</div>
            </>
          )}
          {undevelopedList}
          {noHomeList}
          {looseList}
        </>
      )}

      {board.retired.length > 0 && (
        <div className="pb-side">
          <button type="button" className="pg-add" aria-expanded={showRetired} onClick={() => setShowRetired(v => !v)}>
            Retired ({board.retired.length}) {showRetired ? "⌄" : "›"}
          </button>
          {showRetired && board.retired.map(p => (
            <button key={p.id} type="button" className="pb-inline pb-folded" onClick={() => onOpenGoal(p.id)}>{p.title}</button>
          ))}
        </div>
      )}
    </div>
  );
}
