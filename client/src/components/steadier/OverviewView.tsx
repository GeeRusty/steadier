import React, { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Info } from "lucide-react";
import { projectRowIsLinked } from "../../domain/linkCheck";
import type { Project, Task, Workspace } from "../../domain/types";
import { actNowItems, type ActItem, type Here } from "../../domain/todayTop";
import { todayPlan } from "../../domain/todayPlan";
import { adelaideClock } from "../../domain/time";
import TimingShapeMark from "./TimingShapeMark";
import DayDrum from "./DayDrum";
import { SECTION_INFO, SectionLabel } from "./TodayPlanView";

/** One Tidy-up row: a plain name, a one-line subtitle, its count. */
export interface AttentionItem {
  key: string;
  label: string;
  /** One line under the name saying what it is. */
  sub: string;
  count: number;
  onOpen: () => void;
}

export interface CountRow {
  key: string;
  label: string;
  /** One line under the name, when it needs one. */
  sub?: string;
  value: string;
  onOpen: () => void;
}

interface Props {
  workspace: Workspace;
  tasks: Task[];
  /** Where the phone is, for "You're at …" (same as Today). */
  here?: Here | null;
  /** Tidy-up rows (the part of Needs attention that can wait). */
  attention: AttentionItem[];
  /** Tapping a Today item: a task opens; an upkeep item opens Assets & Upkeep. */
  onOpenAct: (item: ActItem) => void;
  /** The existing Next thing card with its Pool (kept whole: Not now, Still on, Drop). */
  nextThing: ReactNode;
  /** Requests from Claude or Grok waiting for your OK; renders nothing when there are none. */
  claudeRequests: ReactNode;
  held: CountRow[];
  why: CountRow[];
  onCalendar: () => void;
  /** Tapping the booking in the roller's slot opens it. */
  onOpenTask: (taskId: string) => void;
  onOpenProject: (id: string) => void;
  onAllProjects: () => void;
}

export const OVERVIEW_INFO =
  "Overview is for seeing. Your day sits at the top: roll the days on the left and that day's bookings on the right; it returns to now after 4 seconds, and tapping the booking in the slot opens it. Needs attention is split like Today: what you can act on today, then Tidy-up for what can wait.";

/** One line behind each Overview section's i. */
export const OVERVIEW_SECTION_INFO = {
  act: SECTION_INFO.act,
  tidy: "Housekeeping that can wait. Each row says what it is; tap one to deal with it.",
  projects: "Your active projects. A green bar means the project is linked to an Imperative.",
  waiting: "Work you've paused, or that is waiting on a person, a delivery or another task.",
  compass: "Why you do what you do: your Imperatives, Pillars, Front of Mind and Movement.",
} as const;

function Rows({ rows, className }: { rows: CountRow[]; className?: string }) {
  return (
    <div className={`ov-rows${className ? ` ${className}` : ""}`}>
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

export default function OverviewView(p: Props) {
  const [info, setInfo] = useState(false);
  const clock = adelaideClock();
  const actItems = useMemo(
    () => actNowItems(p.workspace, p.tasks, todayPlan(p.workspace, p.tasks, clock.date, clock.minutes), clock.date, p.here ?? null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.workspace, p.tasks, clock.date, clock.minutes, p.here]
  );
  const tidy = p.attention.filter(item => item.count > 0);
  const tidyTotal = tidy.reduce((sum, item) => sum + item.count, 0);

  const active = p.workspace.projects.filter(project => project.status === "active");
  const moving = active.slice(0, 3);
  // Same rule as the Projects list: green when linked to an active Imperative.
  const projectGreen = (project: Project) => projectRowIsLinked(project, p.workspace);

  return (
    <div className="ov">
      <DayDrum workspace={p.workspace} tasks={p.tasks} onOpenTask={p.onOpenTask} onCalendar={p.onCalendar} />
      <div className="tp-head">
        <h2 className="tp-label ov-attention-title">Needs attention</h2>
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

      {actItems.length > 0 ? (
        <section className="ov-section" aria-label="Today · things to act on now">
          <SectionLabel title="Today · things to act on now" info={OVERVIEW_SECTION_INFO.act} count={actItems.length} />
          <ul className="tp-act-list">
            {actItems.map(item => (
              <li key={item.key}>
                <button type="button" className="tp-act-item" onClick={() => p.onOpenAct(item)}>
                  <span className="tp-act-text">
                    <span className="tp-act-title">{item.title}</span>
                    <span className="tp-meta">{item.reason}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="tp-quiet-line">Today · nothing to act on</p>
      )}

      {tidy.length > 0 ? (
        <section className="ov-section" aria-label="Tidy-up">
          <SectionLabel title={`Tidy-up · ${tidyTotal} when you have a moment`} info={OVERVIEW_SECTION_INFO.tidy} />
          <Rows className="ov-tidy" rows={tidy.map(item => ({ ...item, value: String(item.count) }))} />
        </section>
      ) : (
        <p className="tp-quiet-line">Tidy-up · nothing waiting</p>
      )}
      {p.claudeRequests}

      {p.nextThing}

      {active.length > 0 && (
        <section className="ov-section" aria-label="Active projects">
          <SectionLabel title="Active projects" sub="Projects you're working on now" info={OVERVIEW_SECTION_INFO.projects} />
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
        </section>
      )}

      <section className="ov-section" aria-label="On hold & waiting">
        <SectionLabel title="On hold & waiting" sub="Waiting on someone or something" info={OVERVIEW_SECTION_INFO.waiting} />
        <Rows rows={p.held} />
      </section>

      <section className="ov-section" aria-label="Your Compass">
        <SectionLabel title="Your Compass" sub="What it's all for: Pillars, Imperatives, Front of Mind" info={OVERVIEW_SECTION_INFO.compass} />
        <Rows rows={p.why} />
      </section>
    </div>
  );
}
