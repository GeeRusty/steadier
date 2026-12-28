import React from "react";
import { setUpReason } from "../../domain/taskCard";
import type { Task } from "../../domain/types";

/**
 * The quiet "Not set up: Why, First step" note (2026-12-28). It replaced the
 * three dots: it never blocks anything and never fades the task.
 */
export default function CardDotsMark({ task, tasks }: { task: Task; tasks: Task[]; showLabels?: boolean }) {
  return <span className="setup-note">{setUpReason(task, tasks)}</span>;
}
