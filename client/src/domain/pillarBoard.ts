/**
 * Pillars board (owner, 10 Dec 2026): replaces Pillars & Goals and the
 * Compass map. Pillar → Value Goal → Goal Outcome → project → next step, with
 * WBS-style codes (1, 1.1, 1.1.1, 1.1.1.1) worked out from the owner's stored
 * order, never stored and never ranked.
 *
 * One main home each: an item shows (and gets its code) under its main home;
 * any other home shows as "also under 2.1.1". The main home is the first link
 * not marked `also`. Moving a project (drag, or Move…) changes its main home;
 * "Also serves…" adds a second home marked `also`.
 *
 * Empty Pillars fold into "Undeveloped", except a Pillar an active Imperative
 * points to: that stays open, with the ◇ and any No-home project that serves
 * that Imperative suggested (the owner decides; nothing moves by itself).
 */
import { childrenOf, type Goal, type GoalLink } from "./goals";
import type { Project, Task, Workspace } from "./types";

export interface NextStep {
  task: Task;
  /** "waiting on Brendon", "waiting on another step", or null when it can be done. */
  waiting: string | null;
}
export interface BoardProject {
  project: Project;
  /** Main-home code ("2.1.1.1"), or "" when it has no home. */
  code: string;
  openSteps: number;
  next: NextStep | null;
  /** Codes of its other homes. */
  alsoUnder: string[];
  /** An active Imperative names this project. */
  imperatives: string[];
}
export interface BoardOutcome {
  goal: Goal;
  code: string;
  projects: BoardProject[];
  /** Projects homed elsewhere that also serve this Outcome. */
  alsoProjects: { project: Project; code: string }[];
  /** Codes of this Outcome's other Value Goals. */
  alsoUnder: string[];
}
export interface BoardValueGoal {
  goal: Goal;
  code: string;
  outcomes: BoardOutcome[];
  alsoOutcomes: { goal: Goal; code: string }[];
  alsoUnder: string[];
}
export interface BoardPillar {
  goal: Goal;
  code: string;
  valueGoals: BoardValueGoal[];
  alsoValueGoals: { goal: Goal; code: string }[];
  /** Active Imperatives linked to this Pillar or anything under it. */
  imperatives: { id: string; title: string }[];
  /** No Value Goal yet. */
  undeveloped: boolean;
  /** Undeveloped and no Imperative points here: shown folded. */
  folded: boolean;
  /** No-home projects that serve this Pillar's Imperatives. */
  suggestions: Project[];
  evidence: { done: Task[]; photos: number };
}
export interface PillarBoard {
  pillars: BoardPillar[];
  /** Active projects with no active Goal Outcome. */
  noHome: BoardProject[];
  /** Value Goals and Outcomes not under anything active yet. */
  loose: Goal[];
  retired: Goal[];
  /** Code of every coded goal or project id. */
  codes: Map<string, string>;
}

const isOpen = (t: Task) => t.state !== "done" && t.state !== "someday" && !t.droppedAt;

/** The main link of a list: the first not marked `also` (else the first). */
function mainLink<T extends GoalLink>(links: T[]): T | undefined {
  return links.find(l => !l.also) ?? links[0];
}

/** An item's main parent among active goals, or null. */
export function mainParentId(workspace: Workspace, goal: Goal): string | null {
  const active = new Set((workspace.goals ?? []).filter(g => g.status === "active").map(g => g.id));
  return mainLink(goal.parents.filter(l => active.has(l.id)))?.id ?? null;
}

/** The project's main Goal Outcome: the first active one whose link isn't marked `also`. */
export function mainOutcomeId(workspace: Workspace, projectId: string): string | null {
  const homes = (workspace.goals ?? [])
    .filter(g => g.level === "outcome" && g.status === "active")
    .map(g => ({ id: g.id, link: g.projects.find(l => l.id === projectId) }))
    .filter((h): h is { id: string; link: GoalLink } => !!h.link);
  return (homes.find(h => !h.link.also) ?? homes[0])?.id ?? null;
}

export function nextStep(workspace: Workspace, projectId: string): NextStep | null {
  const open = workspace.tasks.filter(t => t.projectId === projectId && isOpen(t));
  const byId = new Map(workspace.tasks.map(t => [t.id, t]));
  const waitingOf = (t: Task): string | null => {
    if (t.state === "waiting") return `waiting on ${t.waitingFor.trim() || "someone"}`;
    if (t.state === "blocked" || t.dependencies.some(id => byId.get(id) && byId.get(id)!.state !== "done")) return "waiting on another step";
    return null;
  };
  const free = open.find(t => !waitingOf(t));
  const task = free ?? open[0];
  return task ? { task, waiting: free ? null : waitingOf(task) } : null;
}

const monthOf = (stamp: string) => stamp.slice(0, 7);

export function pillarBoard(workspace: Workspace, today: string): PillarBoard {
  const goals = workspace.goals ?? [];
  const pillars = goals.filter(g => g.level === "pillar" && g.status === "active");
  const codes = new Map<string, string>();
  const activeImperatives = workspace.imperatives.filter(i => i.status === "active");
  const homeOf = new Map<string, string>();
  for (const p of workspace.projects) {
    const home = mainOutcomeId(workspace, p.id);
    if (home) homeOf.set(p.id, home);
  }

  // Codes first, so "also under" can name any home.
  const mainChildren = (parentId: string) => childrenOf(workspace, parentId).filter(g => mainParentId(workspace, g) === parentId);
  const homedProjects = (outcome: Goal) =>
    outcome.projects
      .map(l => workspace.projects.find(p => p.id === l.id))
      .filter((p): p is Project => !!p && p.status === "active" && homeOf.get(p.id) === outcome.id);
  pillars.forEach((pillar, i) => {
    const pc = String(i + 1);
    codes.set(pillar.id, pc);
    mainChildren(pillar.id).forEach((vg, j) => {
      const vc = `${pc}.${j + 1}`;
      codes.set(vg.id, vc);
      mainChildren(vg.id).forEach((o, k) => {
        const oc = `${vc}.${k + 1}`;
        codes.set(o.id, oc);
        homedProjects(o).forEach((p, m) => codes.set(p.id, `${oc}.${m + 1}`));
      });
    });
  });
  const codeOf = (id: string) => codes.get(id) ?? "";
  const otherCodes = (links: GoalLink[], main: string | null) =>
    links.filter(l => l.id !== main && codes.has(l.id)).map(l => codeOf(l.id));

  const boardProject = (project: Project): BoardProject => {
    const home = homeOf.get(project.id) ?? null;
    const others = goals
      .filter(g => g.level === "outcome" && g.status === "active" && g.id !== home && g.projects.some(l => l.id === project.id))
      .map(g => codeOf(g.id))
      .filter(Boolean);
    return {
      project,
      code: codeOf(project.id),
      openSteps: workspace.tasks.filter(t => t.projectId === project.id && isOpen(t)).length,
      next: nextStep(workspace, project.id),
      alsoUnder: others,
      imperatives: activeImperatives.filter(i => project.compass.imperativeIds.includes(i.id)).map(i => i.title),
    };
  };

  const noHome = workspace.projects.filter(p => p.status === "active" && !homeOf.has(p.id)).map(boardProject);
  const month = monthOf(today);

  const board: BoardPillar[] = pillars.map(pillar => {
    const valueGoals: BoardValueGoal[] = mainChildren(pillar.id).map(vg => {
      const outcomes: BoardOutcome[] = mainChildren(vg.id).map(o => ({
        goal: o,
        code: codeOf(o.id),
        projects: homedProjects(o).map(boardProject),
        alsoProjects: o.projects
          .map(l => workspace.projects.find(p => p.id === l.id))
          .filter((p): p is Project => !!p && p.status === "active" && homeOf.get(p.id) !== o.id)
          .map(p => ({ project: p, code: codeOf(p.id) })),
        alsoUnder: otherCodes(o.parents, vg.id),
      }));
      return {
        goal: vg,
        code: codeOf(vg.id),
        outcomes,
        alsoOutcomes: childrenOf(workspace, vg.id)
          .filter(g => mainParentId(workspace, g) !== vg.id)
          .map(g => ({ goal: g, code: codeOf(g.id) })),
        alsoUnder: otherCodes(vg.parents, pillar.id),
      };
    });

    // Everything under this Pillar (any home), for Imperatives and evidence.
    const under = new Set<string>([pillar.id]);
    for (const vg of childrenOf(workspace, pillar.id)) {
      under.add(vg.id);
      for (const o of childrenOf(workspace, vg.id)) under.add(o.id);
    }
    const imperatives = activeImperatives.filter(i => (i.mapLinks ?? []).some(id => under.has(id))).map(i => ({ id: i.id, title: i.title }));
    const projectIds = new Set(
      workspace.projects.filter(p => {
        const home = homeOf.get(p.id);
        return home && under.has(home) && codeOf(home).split(".")[0] === codeOf(pillar.id);
      }).map(p => p.id)
    );
    const done = workspace.tasks
      .filter(t => t.state === "done" && t.completedAt && monthOf(t.completedAt) === month && t.projectId && projectIds.has(t.projectId))
      .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
    const impIds = new Set(imperatives.map(i => i.id));
    const undeveloped = valueGoals.length === 0;
    return {
      goal: pillar,
      code: codeOf(pillar.id),
      valueGoals,
      alsoValueGoals: childrenOf(workspace, pillar.id)
        .filter(g => mainParentId(workspace, g) !== pillar.id)
        .map(g => ({ goal: g, code: codeOf(g.id) })),
      imperatives,
      undeveloped,
      folded: undeveloped && imperatives.length === 0,
      suggestions: noHome.map(n => n.project).filter(p => p.compass.imperativeIds.some(id => impIds.has(id))),
      evidence: { done, photos: done.reduce((n, t) => n + (t.photos?.length ?? 0), 0) },
    };
  });

  const loose = goals.filter(g => g.status === "active" && g.level !== "pillar" && !mainParentId(workspace, g));
  return {
    pillars: board,
    noHome,
    loose,
    retired: goals.filter(g => g.level === "pillar" && g.status !== "active"),
    codes,
  };
}

// ---------------------------------------------------------------------------
// Moves (pure; every one is undone by putting the touched goals back)
// ---------------------------------------------------------------------------

function touch(goal: Goal, stamp: string, text: string): Goal {
  return { ...goal, updatedAt: stamp, history: [...goal.history, { at: stamp, text }].slice(-500) };
}
function setGoals(workspace: Workspace, changed: Goal[]): Workspace {
  if (!changed.length) return workspace;
  const byId = new Map(changed.map(g => [g.id, g]));
  return { ...workspace, goals: (workspace.goals ?? []).map(g => byId.get(g.id) ?? g) };
}

/** The goals as they were, to put back on Undo. */
export function goalsBefore(workspace: Workspace, ids: string[]): Goal[] {
  return (workspace.goals ?? []).filter(g => ids.includes(g.id));
}
export function restoreGoals(workspace: Workspace, before: Goal[]): Workspace {
  return setGoals(workspace, before);
}

/**
 * Give a project a new main home. Any home it had there before stays as it
 * was; the old main home (`from`, or its current one) is left. Moving onto an
 * Outcome it already "also" serves just makes that its main home.
 */
export function moveProject(workspace: Workspace, projectId: string, toOutcomeId: string, stamp: string): { workspace: Workspace; touched: string[] } {
  const goals = workspace.goals ?? [];
  const project = workspace.projects.find(p => p.id === projectId);
  const to = goals.find(g => g.id === toOutcomeId && g.level === "outcome" && g.status === "active");
  const fromId = mainOutcomeId(workspace, projectId);
  if (!project || !to || fromId === to.id) return { workspace, touched: [] };
  const changed: Goal[] = [];
  const from = fromId ? goals.find(g => g.id === fromId) : undefined;
  if (from) changed.push(touch({ ...from, projects: from.projects.filter(l => l.id !== projectId) }, stamp, `Project “${project.title}” moved to “${to.title}”.`));
  const has = to.projects.find(l => l.id === projectId);
  const projects = has
    ? to.projects.map(l => (l.id === projectId ? { id: l.id, confirmed: true } : l))
    : [...to.projects, { id: projectId, confirmed: true }];
  changed.push(touch({ ...to, projects }, stamp, from ? `Project “${project.title}” moved here from “${from.title}”.` : `Project “${project.title}” given a home here.`));
  return { workspace: setGoals(workspace, changed), touched: changed.map(g => g.id) };
}

/** "Also serves…": a second home, shown as "also under 2.1.1". */
export function alsoServe(workspace: Workspace, projectId: string, outcomeId: string, stamp: string): { workspace: Workspace; touched: string[] } {
  const project = workspace.projects.find(p => p.id === projectId);
  const outcome = (workspace.goals ?? []).find(g => g.id === outcomeId && g.level === "outcome" && g.status === "active");
  if (!project || !outcome || outcome.projects.some(l => l.id === projectId)) return { workspace, touched: [] };
  if (!mainOutcomeId(workspace, projectId)) return moveProject(workspace, projectId, outcomeId, stamp);
  const next = touch({ ...outcome, projects: [...outcome.projects, { id: projectId, confirmed: true, also: true }] }, stamp, `Project “${project.title}” also serves this.`);
  return { workspace: setGoals(workspace, [next]), touched: [outcomeId] };
}

/** Take away a second home (never the main one: that's a move). */
export function removeAlso(workspace: Workspace, projectId: string, outcomeId: string, stamp: string): { workspace: Workspace; touched: string[] } {
  const project = workspace.projects.find(p => p.id === projectId);
  const outcome = (workspace.goals ?? []).find(g => g.id === outcomeId);
  if (!project || !outcome || mainOutcomeId(workspace, projectId) === outcomeId || !outcome.projects.some(l => l.id === projectId)) return { workspace, touched: [] };
  const next = touch({ ...outcome, projects: outcome.projects.filter(l => l.id !== projectId) }, stamp, `Project “${project.title}” no longer also serves this.`);
  return { workspace: setGoals(workspace, [next]), touched: [outcomeId] };
}

/** Outcomes a project could move to, in board order with their codes. */
export function outcomeChoices(board: PillarBoard): { id: string; code: string; title: string; pillar: string }[] {
  return board.pillars.flatMap(p => p.valueGoals.flatMap(vg => vg.outcomes.map(o => ({ id: o.goal.id, code: o.code, title: o.goal.title, pillar: p.goal.title }))));
}

/** For reading aloud. */
export function spokenBoard(board: PillarBoard): string {
  const parts = board.pillars
    .filter(p => !p.folded)
    .map(p => {
      const lines = [`Pillar ${p.code}, ${p.goal.title}.`];
      if (p.undeveloped) lines.push("No Value Goal yet.");
      for (const vg of p.valueGoals) {
        lines.push(`${vg.code}, ${vg.goal.title}.`);
        for (const o of vg.outcomes) {
          lines.push(`${o.code}, ${o.goal.title}${o.projects.length ? "" : ", no project yet"}.`);
          for (const pr of o.projects) lines.push(`${pr.project.title}: ${pr.next ? `next, ${pr.next.task.title}` : "no next step"}.`);
        }
      }
      return lines.join(" ");
    });
  const folded = board.pillars.filter(p => p.folded).map(p => p.goal.title);
  if (folded.length) parts.push(`Undeveloped: ${folded.join(", ")}.`);
  if (board.noHome.length) parts.push(`${board.noHome.length} project${board.noHome.length === 1 ? "" : "s"} with no home yet.`);
  return parts.join(" ");
}

/**
 * Only for rolling back to a version before the board (RUNBOOK): older
 * versions refuse the `also` mark, so it is dropped. The second home stays as
 * an ordinary link; only which home is the main one can change.
 */
export function dropAlsoMarks(workspace: Workspace): { workspace: Workspace; changed: number } {
  let changed = 0;
  const strip = (links: GoalLink[]) =>
    links.some(l => l.also)
      ? links.map(l => {
          if (!l.also) return l;
          changed++;
          return { id: l.id, confirmed: l.confirmed };
        })
      : links;
  const goals = (workspace.goals ?? []).map(g => {
    const parents = strip(g.parents);
    const projects = strip(g.projects);
    return parents === g.parents && projects === g.projects ? g : { ...g, parents, projects };
  });
  return changed ? { workspace: { ...workspace, goals }, changed } : { workspace, changed: 0 };
}

// ---------------------------------------------------------------------------
// Trace (task sheet): this step → project → Goal Outcome → Value Goal → Pillar
// ---------------------------------------------------------------------------

export type TraceLevel = "Project" | "Goal Outcome" | "Value Goal" | "Pillar";
export interface TraceRung {
  level: TraceLevel;
  id: string;
  title: string;
  /** Board code, or "" when it isn't on the board yet. */
  code: string;
}
/** Where the trace stops short of a Pillar. */
export type TraceStop =
  | { kind: "no-project"; inside: string | null }
  | { kind: "no-outcome" }
  | { kind: "no-value-goal" }
  | { kind: "no-pillar" };
export interface Trace {
  rungs: TraceRung[];
  stop: TraceStop | null;
  /** Active Imperatives this step serves: named on it, on its project, or linked to anything in the chain. */
  imperatives: string[];
}

/**
 * The task's trace up its main homes, the same chain the board shows. Read
 * only; it never moves anything.
 */
export function traceOf(workspace: Workspace, task: Task, board: PillarBoard, catchAllLabel: string | null = null): Trace {
  const goals = new Map((workspace.goals ?? []).filter(g => g.status === "active").map(g => [g.id, g]));
  const rungs: TraceRung[] = [];
  const codeOf = (id: string) => board.codes.get(id) ?? "";
  let stop: TraceStop | null = null;

  const project = task.projectId && !task.compass.projectSuggested ? workspace.projects.find(p => p.id === task.projectId) : undefined;
  if (!project) {
    stop = { kind: "no-project", inside: catchAllLabel };
  } else {
    rungs.push({ level: "Project", id: project.id, title: project.title, code: codeOf(project.id) });
    const outcomeId = mainOutcomeId(workspace, project.id);
    const outcome = outcomeId ? goals.get(outcomeId) : undefined;
    if (!outcome) {
      stop = { kind: "no-outcome" };
    } else {
      rungs.push({ level: "Goal Outcome", id: outcome.id, title: outcome.title, code: codeOf(outcome.id) });
      const vgId = mainParentId(workspace, outcome);
      const vg = vgId ? goals.get(vgId) : undefined;
      if (!vg || vg.level !== "value-goal") {
        stop = { kind: "no-value-goal" };
      } else {
        rungs.push({ level: "Value Goal", id: vg.id, title: vg.title, code: codeOf(vg.id) });
        const pillarId = mainParentId(workspace, vg);
        const pillar = pillarId ? goals.get(pillarId) : undefined;
        if (!pillar || pillar.level !== "pillar") stop = { kind: "no-pillar" };
        else rungs.push({ level: "Pillar", id: pillar.id, title: pillar.title, code: codeOf(pillar.id) });
      }
    }
  }

  const chain = new Set(rungs.map(r => r.id));
  const named = new Set([
    ...(task.compass.imperativesSuggested ? [] : task.compass.imperativeIds),
    ...(project?.compass.imperativeIds ?? []),
  ]);
  const imperatives = workspace.imperatives
    .filter(i => i.status === "active" && (named.has(i.id) || (i.mapLinks ?? []).some(id => chain.has(id))))
    .map(i => i.title);
  return { rungs, stop, imperatives };
}

export function traceStopText(stop: TraceStop): string {
  switch (stop.kind) {
    case "no-project":
      return stop.inside ? `In ${stop.inside}, not a project: the trace stops here` : "No home yet: the trace stops here";
    case "no-outcome":
      return "The project has no Goal Outcome yet: the trace stops here";
    case "no-value-goal":
      return "The Goal Outcome isn't under a Value Goal yet: the trace stops here";
    case "no-pillar":
      return "The Value Goal isn't under a Pillar yet: the trace stops here";
  }
}
