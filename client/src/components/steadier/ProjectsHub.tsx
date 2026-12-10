/**
 * Projects tab (owner, 1 Dec 2026): why → what in one place. Review, the
 * active Imperatives, a link to the Pillars & Goals board (10 Dec 2026: the
 * tree lives there now); projects not under an Outcome yet;
 * On hold & waiting; and Front of Mind and Movement. Nothing here changes data.
 * Order is always the owner's stored order, never ranked.
 */
import React, { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { pillarBoard } from "../../domain/pillarBoard";
import { imperativeViews } from "../../domain/compass";
import { goalRoutesThroughWork, routeText } from "../../domain/mapPages";
import { projectRowIsLinked } from "../../domain/linkCheck";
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
  pillars: "Your Pillars down to the projects that move them and each project's next step, on one board.",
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
  /** Opens the Pillars & Goals board (the tree lives there, 10 Dec 2026). */
  onOpenBoard: () => void;
}) {
  const { workspace, today } = p;
  const board = useMemo(() => pillarBoard(workspace, today), [workspace, today]);
  const developed = board.pillars.filter(x => !x.undeveloped).length;
  const views = useMemo(() => imperativeViews(workspace, today).filter(v => v.imperative.status === "active"), [workspace, today]);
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
        <SectionLabel title="Pillars & Goals" info={PROJECTS_HUB_INFO.pillars} />
        <Rows
          rows={[
            {
              key: "board",
              label: "Pillars & Goals",
              sub: board.pillars.length
                ? [plural(board.pillars.length, "Pillar"), developed ? `${developed} with Value Goals` : "", board.noHome.length ? `${board.noHome.length} project${board.noHome.length === 1 ? "" : "s"} with no home yet` : ""].filter(Boolean).join(" · ")
                : "No Pillars yet",
              onOpen: p.onOpenBoard,
            },
          ]}
        />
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
