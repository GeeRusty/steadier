/**
 * Projects tab (owner, 1 Dec 2026): why → what in one place. Review, the
 * active Imperatives, then each Pillar down through its Value Goals and Goal
 * Outcomes to the projects that move them; projects not under an Outcome yet;
 * On hold & waiting; and Front of Mind and Movement. Nothing here changes data.
 * Order is always the owner's stored order, never ranked.
 */
import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { pillarCards } from "../../domain/pillarCards";
import { outcomeLastMovement } from "../../domain/goals";
import { imperativeViews } from "../../domain/compass";
import { goalRoutesThroughWork, routeText } from "../../domain/mapPages";
import { projectRowIsLinked } from "../../domain/linkCheck";
import { dayTitle } from "../../domain/dayBarrel";
import type { Project, Workspace } from "../../domain/types";
import { SectionLabel } from "./TodayPlanView";

export interface HubRow {
  key: string;
  label: string;
  sub?: string;
  value?: string;
  onOpen: () => void;
}

export const PROJECTS_HUB_INFO = {
  review: "What to look at again: the Weekly reset, Imperatives with no movement for a week, and anything not linked up.",
  imperatives: "Your active Imperatives and what each one reaches. A green bar means it's active.",
  pillars: "Each Pillar, then its Value Goals, Goal Outcomes and the projects that move them. A green bar means an active Imperative reaches it. Tap a Pillar to open or fold it.",
  unlinked: "Active projects not under a Goal Outcome yet. Open one to link it.",
  held: "Work you've paused, or that is waiting on a person, a delivery or another task.",
  more: "Front of Mind and Movement.",
} as const;

function Rows({ rows }: { rows: HubRow[] }) {
  return (
    <div className="ov-rows">
      {rows.map(row => (
        <button key={row.key} type="button" className="ov-row" onClick={row.onOpen}>
          <span className="ov-row-text">
            <span className="ov-row-label">{row.label}</span>
            {row.sub && <span className="ov-row-sub">{row.sub}</span>}
          </span>
          {row.value && <span className="ov-row-value">{row.value}</span>}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function ProjectsHub(p: {
  workspace: Workspace;
  today: string;
  review: HubRow[];
  held: HubRow[];
  more: HubRow[];
  onOpenProject: (id: string) => void;
  onOpenGoal: (id: string) => void;
  onOpenImperative: (id: string) => void;
  /** "+ Pillar, Value Goal or Outcome": opens Pillars & Goals. */
  onAddMap: () => void;
}) {
  const { workspace, today } = p;
  const cards = useMemo(() => pillarCards(workspace, today), [workspace, today]);
  const views = useMemo(() => imperativeViews(workspace, today).filter(v => v.imperative.status === "active"), [workspace, today]);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const goals = workspace.goals ?? [];

  const openSteps = (projectId: string) =>
    workspace.tasks.filter(t => t.projectId === projectId && t.state !== "done" && !t.droppedAt).length;
  const imperativeNames = (project: Project) =>
    workspace.imperatives
      .filter(i => i.status === "active" && project.compass.imperativeIds.includes(i.id))
      .map(i => i.title);

  const onMap = new Set(goals.filter(g => g.level === "outcome" && g.status === "active").flatMap(g => g.projects.map(l => l.id)));
  const unlinked = workspace.projects.filter(project => project.status === "active" && !onMap.has(project.id));
  const review = p.review.filter(row => row.value !== "0");

  const projectRow = (project: Project) => {
    const n = openSteps(project.id);
    const via = imperativeNames(project);
    return (
      <button
        key={project.id}
        type="button"
        className={`tp-row pj-hub-project${projectRowIsLinked(project, workspace) ? " tp-green" : ""}`}
        onClick={() => p.onOpenProject(project.id)}
      >
        <span className="tp-title">{project.title}</span>
        <span className="tp-meta">{[n ? plural(n, "open step") : "no open steps", ...via].join(" · ")}</span>
      </button>
    );
  };

  return (
    <div className="pj-hub">
      {review.length > 0 && (
        <section className="ov-section" aria-label="Review">
          <SectionLabel title="Review" info={PROJECTS_HUB_INFO.review} />
          <Rows rows={review} />
        </section>
      )}

      {views.length > 0 && (
        <section className="ov-section" aria-label="Imperatives">
          <SectionLabel title={`Imperatives · ${views.length} active`} info={PROJECTS_HUB_INFO.imperatives} />
          <div className="tp-list">
            {views.map(v => {
              const pillars = (v.imperative.mapLinks ?? [])
                .map(id => goals.find(g => g.id === id))
                .filter(g => !!g)
                .map(g => g!.title);
              const routes = goalRoutesThroughWork(workspace, v.imperative);
              const reach = pillars.length ? pillars.join(", ") : routes.length ? routeText(routes.flatMap(r => r.projects)) : v.projects.length ? routeText(v.projects) : "";
              return (
                <button key={v.imperative.id} type="button" className="tp-row tp-green pj-hub-imp" onClick={() => p.onOpenImperative(v.imperative.id)}>
                  <span className="pj-hub-imp-top">
                    <span className="tp-title">{v.imperative.title}</span>
                    {v.quiet && v.quietDays !== null && <span className="tp-chip">quiet {v.quietDays}d</span>}
                  </span>
                  <span className="tp-meta">{[v.imperative.reason, reach, v.openTasks ? plural(v.openTasks, "step") : ""].filter(Boolean).join(" · ")}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="ov-section" aria-label="Pillars">
        <SectionLabel title={`Pillars · ${cards.active.length}`} sub="Down to the projects that move them" info={PROJECTS_HUB_INFO.pillars} />
        {cards.active.length === 0 && <p className="tp-quiet-line">No Pillars yet.</p>}
        {cards.active.map(card => {
          const hasWork = card.valueGoals.length > 0;
          const open = folded[card.pillar.id] === undefined ? hasWork : !folded[card.pillar.id];
          return (
            <div key={card.pillar.id} className={`pj-pillar${card.green ? " tp-green" : ""}`}>
              <button
                type="button"
                className="pj-pillar-head"
                aria-expanded={open}
                onClick={() => setFolded(f => ({ ...f, [card.pillar.id]: open }))}
              >
                <span className="pj-pillar-text">
                  <span className="pj-level">Pillar</span>
                  <span className="tp-title">{card.pillar.title}</span>
                  <span className="tp-meta">
                    {[card.summary, card.linkedImperatives.length ? `Imperative: ${card.linkedImperatives.join(", ")}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {card.chips.map(chip => (
                  <span key={chip} className="tp-chip">{chip}</span>
                ))}
                <ChevronDown size={18} aria-hidden="true" className={open ? "pj-chev is-open" : "pj-chev"} />
              </button>
              {open && (
                <div className="pj-pillar-body">
                  <button type="button" className="pj-goal-link" onClick={() => p.onOpenGoal(card.pillar.id)}>
                    Open this Pillar
                  </button>
                  {card.valueGoals.map(vg => (
                    <div key={vg.valueGoal.id} className="pj-vg">
                      <button type="button" className="pj-goal" onClick={() => p.onOpenGoal(vg.valueGoal.id)}>
                        <span className="pj-level">Value Goal</span>
                        <span>{vg.valueGoal.title}</span>
                      </button>
                      <div className="pj-outcomes">
                        {vg.outcomes.length === 0 && <p className="tp-meta">No Goal Outcome under it yet.</p>}
                        {vg.outcomes.map(o => {
                          const moved = outcomeLastMovement(workspace, o.outcome);
                          return (
                            <div key={o.outcome.id} className="pj-outcome">
                              <button type="button" className="pj-goal" onClick={() => p.onOpenGoal(o.outcome.id)}>
                                <span className="pj-level">Goal Outcome</span>
                                <span>{o.outcome.title}</span>
                                {moved && <span className="tp-meta">{moved === today ? "moved today" : `last moved ${dayTitle(moved)}`}</span>}
                              </button>
                              <div className="tp-list">
                                {o.projects.length ? o.projects.map(projectRow) : <p className="tp-meta">No project under it yet.</p>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <button type="button" className="tp-btn pj-add-map" onClick={p.onAddMap}>
          + Pillar, Value Goal or Outcome
        </button>
      </section>

      {unlinked.length > 0 && (
        <section className="ov-section" aria-label="Not under a Goal Outcome yet">
          <SectionLabel title={`Not under a Goal Outcome yet · ${unlinked.length}`} info={PROJECTS_HUB_INFO.unlinked} />
          <div className="tp-list">{unlinked.map(projectRow)}</div>
        </section>
      )}

      <section className="ov-section" aria-label="On hold & waiting">
        <SectionLabel title="On hold & waiting" sub="Waiting on someone or something" info={PROJECTS_HUB_INFO.held} />
        <Rows rows={p.held} />
      </section>

      <section className="ov-section" aria-label="Also here">
        <SectionLabel title="Also here" info={PROJECTS_HUB_INFO.more} />
        <Rows rows={p.more} />
      </section>
    </div>
  );
}
