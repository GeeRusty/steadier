import React, { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Info } from "lucide-react";
import { projectRowIsLinked } from "../../domain/linkCheck";
import { createStatusMarkData, statusMarkColorForProject } from "../../domain/statusMarkColor";
import type { Project, Task, Workspace } from "../../domain/types";
import TimingShapeMark from "./TimingShapeMark";
import DayDrum from "./DayDrum";

/** One row of Needs attention. Today's count is the sum of these. */
export interface AttentionItem {
  key: string;
  label: string;
  count: number;
  onOpen: () => void;
  /** When present, the row opens in place to show this (Upkeep due). */
  detail?: ReactNode;
}

export interface CountRow {
  key: string;
  label: string;
  value: string;
  onOpen: () => void;
}

interface Props {
  workspace: Workspace;
  tasks: Task[];
  attention: AttentionItem[];
  /** The existing Next thing card with its Pool (kept whole: Not now, Still on, Drop). */
  nextThing: ReactNode;
  /** Claude requests waiting for a decision; renders nothing when there are none. */
  claudeRequests: ReactNode;
  held: CountRow[];
  why: CountRow[];
  onCalendar: () => void;
  /** Tapping the booking in the drum's slot opens it. */
  onOpenTask: (taskId: string) => void;
  onOpenProject: (id: string) => void;
  onAllProjects: () => void;
}

export const OVERVIEW_INFO =
  "Overview is for seeing. Needs attention lists what waits for a decision; the number matches Today's. Your day sits at the top: roll the bookings with a finger and it returns to now after 4 seconds; tap the one in the slot to open it. Moving shows active projects. Why links to your Compass.";

function Rows({ rows }: { rows: { key: string; label: string; value: string; onOpen: () => void }[] }) {
  return (
    <div className="ov-rows">
      {rows.map(row => (
        <button key={row.key} type="button" className="ov-row" onClick={row.onOpen}>
          <span className="ov-row-label">{row.label}</span>
          <span className="ov-row-value">{row.value}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export default function OverviewView(p: Props) {
  const [info, setInfo] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const total = p.attention.reduce((sum, item) => sum + item.count, 0);

  const markData = useMemo(() => createStatusMarkData(p.workspace), [p.workspace]);
  const active = p.workspace.projects.filter(project => project.status === "active");
  const moving = active.slice(0, 3);
  // Same rule as the Projects list: green when linked to an active Imperative.
  const projectGreen = (project: Project) => projectRowIsLinked(project, p.workspace);

  return (
    <div className="ov">
      <DayDrum workspace={p.workspace} tasks={p.tasks} onOpenTask={p.onOpenTask} onCalendar={p.onCalendar} />
      <div className="tp-head">
        <h2 className="tp-label">Needs attention ({total})</h2>
        <button
          type="button"
          className="tp-info-button"
          aria-label="What Overview shows"
          aria-expanded={info}
          onClick={() => setInfo(v => !v)}
        >
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      {info && (
        <p className="tp-info" role="note">
          {OVERVIEW_INFO}
        </p>
      )}
      {total > 0 ? (
        <div className="ov-rows">
          {p.attention
            .filter(item => item.count > 0)
            .map(item =>
              item.detail ? (
                <React.Fragment key={item.key}>
                  <button
                    type="button"
                    className="ov-row"
                    aria-expanded={openRow === item.key}
                    onClick={() => setOpenRow(openRow === item.key ? null : item.key)}
                  >
                    <span className="ov-row-label">{item.label}</span>
                    <span className="ov-row-value">{item.count}</span>
                    <ChevronRight size={16} aria-hidden="true" className={openRow === item.key ? "ov-row-open" : undefined} />
                  </button>
                  {openRow === item.key && <div className="ov-row-detail">{item.detail}</div>}
                </React.Fragment>
              ) : (
                <button key={item.key} type="button" className="ov-row" onClick={item.onOpen}>
                  <span className="ov-row-label">{item.label}</span>
                  <span className="ov-row-value">{item.count}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              )
            )}
        </div>
      ) : (
        <p className="tp-meta ov-quiet">Nothing needs attention.</p>
      )}
      {p.claudeRequests}

      {p.nextThing}

      {active.length > 0 && (
        <>
          <h2 className="tp-label">Moving</h2>
          <div className="tp-list">
            {moving.map(project => (
              <button
                key={project.id}
                type="button"
                className={`tp-row ov-project${projectGreen(project) ? " tp-green" : ""}`}
                onClick={() => p.onOpenProject(project.id)}
              >
                <span className="tp-title">{project.title}</span>
                <TimingShapeMark project={project} noGreen />
              </button>
            ))}
            <button type="button" className="tp-link ov-all" onClick={p.onAllProjects}>
              All projects ({active.length})
            </button>
          </div>
        </>
      )}

      <h2 className="tp-label">Held and waiting</h2>
      <Rows rows={p.held} />

      <h2 className="tp-label">Why</h2>
      <Rows rows={p.why} />
    </div>
  );
}
