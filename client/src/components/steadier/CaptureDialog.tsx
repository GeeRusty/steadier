import type { ItemLink } from "../../domain/links";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Mic, Square, ArrowRight, Camera, Bell, Repeat } from "lucide-react";
import { PhotoPicker } from "./TaskPhotos";
import { captureHistoryLine, parseCaptureCommand } from "../../domain/captureTo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { installCaptureDraftFlush, parseCapture } from "../../domain/capture";

const IDEA_PREFIX = /^\s*(?:an?\s+)?idea\s*[:,.\-–—]?\s+/i;
import { addDays, createTask } from "../../domain/engine";
import { CATCH_ALL_LABEL, type CatchAll, type Imperative } from "../../domain/compass";
import { settleCardState } from "../../domain/taskCard";
import {
  CAPTURE_REPEATS,
  CHIP_ORDER,
  LENGTH_CHOICES,
  REMIND_CHOICES,
  applyWhen,
  applyWhy,
  cutExtras,
  nextChip,
  protect,
  sameWhy,
  suggestWhy,
  toggleAt,
  understoodSpans,
  unparsedSpans,
  whenText,
  whyLabel,
  type CaptureChip,
  type WhenPick,
  type WhyChoice,
  type WhyHomes,
} from "../../domain/captureChips";
import {
  adelaideClock,
  describeRepeat,
  presetOf,
  type TaskSchedule,
} from "../../domain/time";
import { friendlyDate, parseQuickAdd, scheduleFromQuickParse } from "../../domain/quickParse";
import AddTabs from "./AddTabs";
import type { AddCarry, AddKind } from "../../domain/calendarAdd";
import PasteSplitPanel from "./PasteSplitPanel";
import { looksLikeSeveralThings } from "../../domain/pasteSplit";
import {
  hasNativeVoiceDraftHandoff,
  isNativeVoiceDraftEvent,
} from "../../domain/nativeVoice";
import {
  TASK_AUTOSAVE_IDLE_MS,
  autosaveSyncAdvanced,
  hasMeaningfulParsedTaskTitle,
  isServerConfirmedAutosave,
  taskEditFingerprint,
  type PendingTaskAutosave,
  type TaskAutosaveCloudState,
  type TaskAutosaveSaveResult,
} from "../../domain/taskAutosave";
import type {
  Workspace,
  Task,
  Place,
  Project,
  LifeRole,
  LifePattern,
} from "../../domain/types";
import type { useVoice } from "../../hooks/useVoice";

type Voice = ReturnType<typeof useVoice>;
interface Props {
  voice: Voice;
  focused: Task | undefined;
  initialText?: string;
  initialNotes?: string;
  /** A web link carried from an idea or a note being made into a task. */
  initialLink?: ItemLink | null;
  manualReviewOnly?: boolean;
  sourceAlreadyShared?: boolean;
  projects?: Project[];
  tasks: Task[];
  autosaveCloud: TaskAutosaveCloudState;
  initialProjectId?: string;
  /** Saved places, for Where and "at <place>". */
  places?: Place[];
  /** Imperatives, for Why. */
  imperatives?: Imperative[];
  /** Blocks to file the task under (More). */
  zones?: { id: string; name: string }[];
  /** Opened from empty time on the Calendar: When filled in. */
  initialWhen?: WhenPick;
  /** Opened inside a Block band: that Block filled in. */
  initialZoneId?: string;
  onAdd: (
    task: Task,
    baseline: Task | null
  ) => boolean | void | TaskAutosaveSaveResult;
  onAutoSave: (
    task: Task,
    baseline: Task | null
  ) => TaskAutosaveSaveResult;
  onClose: () => void;
  onCommand: (command: "complete" | "defer" | "read") => boolean | void;
  /** Save several split items at once ("Paste anything"). */
  onApplyMany?: (change: (w: Workspace) => Workspace) => boolean | void;
  /** "Idea" saves to Front of Mind; replacesTaskId is a task this draft autosaved before switching. */
  onAddFrontOfMind?: (text: string, notes: string, replacesTaskId: string | null) => boolean;
  /**
   * Photo from +: always starts a new captured task (never the Now task),
   * titled from the words typed or said here. If this capture already
   * autosaved its task, the photo goes on that new task instead.
   */
  onPhoto?: (file: File, words: string, capturedTaskId: string | null, projectId: string | null) => void;
  /** Capture to a project: the session now on, if any. */
  captureSession?: { projectId: string; title: string } | null;
  onStartCaptureSession?: (projectId: string) => boolean;
  onEndCaptureSession?: () => boolean;
  /** The + button: show Task · Event · Block. autosavedId is the task this draft already saved, to be taken back. */
  onSwitchKind?: (kind: Exclude<AddKind, "task">, carry: AddCarry, autosavedId: string | null) => void;
}
export default function CaptureDialog({
  voice,
  focused,
  initialText = "",
  initialNotes = "",
  initialLink = null,
  manualReviewOnly = false,
  sourceAlreadyShared = false,
  projects = [],
  tasks,
  autosaveCloud,
  initialProjectId = "",
  places = [],
  imperatives = [],
  zones = [],
  initialWhen,
  initialZoneId,
  onAdd,
  onAutoSave,
  onClose,
  onCommand,
  onApplyMany,
  onAddFrontOfMind,
  onPhoto,
  captureSession = null,
  onStartCaptureSession,
  onEndCaptureSession,
  onSwitchKind,
}: Props) {
  const [text, setText] = useState(initialText);
  const [notes, setNotes] = useState(initialNotes);
  const captureTextRef = useRef<HTMLTextAreaElement>(null);
  const [textSource, setTextSource] = useState<"typed" | "voice">("typed");
  const [voiceOriginated, setVoiceOriginated] = useState(false);
  const [nextAction, setNextAction] = useState("");
  const [waitingFor, setWaitingFor] = useState("");
  const [error, setError] = useState("");
  const [autoSaveState, setAutoSaveState] = useState<
    "idle" | "saving" | "saved" | "not-saved"
  >("idle");
  const [autoSaveDetail, setAutoSaveDetail] = useState("");
  const autoSaveRef = useRef(onAutoSave);
  autoSaveRef.current = onAutoSave;
  const savedDraftRef = useRef<string | null>(null);
  const acceptedTaskRef = useRef<Task | null>(null);
  const pendingServerAutosaveRef = useRef<PendingTaskAutosave | null>(null);
  const [identity] = useState(() => {
    const task = createTask({ title: "Capture draft" });
    return { id: task.id, createdAt: task.createdAt, history: task.history };
  });
  // Time phrases first (dates, times, length, repeat, reminders), then the
  // existing capture rules on what remains.
  // "Idea: …" (typed or spoken) switches to Idea; the word itself is dropped.
  // Capture to a project: "capture to Kingston: …" (one task), "capture to
  // Kingston" (start a session), "end capture". Never autosaved as a task.
  const captureCmd = useMemo(() => parseCaptureCommand(text, projects), [text, projects]);
  const [chosenCaptureId, setChosenCaptureId] = useState("");
  const captureChoices =
    captureCmd?.kind === "ambiguous"
      ? captureCmd.matches
      : captureCmd?.kind === "nomatch"
        ? projects.filter(p => p.status === "active")
        : [];
  const chosenCapture = captureChoices.find(p => p.id === chosenCaptureId) ?? null;
  const captureRest = captureCmd && captureCmd.kind !== "end" && captureCmd.kind !== "start" ? captureCmd.rest : "";
  const captureOne =
    captureCmd?.kind === "one" ? captureCmd.project : chosenCapture && captureRest ? chosenCapture : null;
  const captureStart =
    captureCmd?.kind === "start" ? captureCmd.project : chosenCapture && !captureRest ? chosenCapture : null;
  const captureEnd = captureCmd?.kind === "end";
  const capturePartial =
    /^\s*captur(?:e|ing)?(?:\s+(?:to|into))?\s*$/i.test(text) && text.trim().length >= 7 ||
    /^\s*(?:end|stop|finish)\s+captu\w*\s*$/i.test(text);
  /** Text that is a capture command, not a task: never saved as one. */
  const captureBlocked = capturePartial || (Boolean(captureCmd) && !captureOne);
  const taskText = captureOne ? captureRest : text;
  const startsAsIdea = IDEA_PREFIX.test(taskText);
  const homes = useMemo<WhyHomes>(() => ({ projects, imperatives }), [projects, imperatives]);
  // Words tapped back to plain words stay out of the reading below.
  const [unparsed, setUnparsed] = useState<string[]>([]);
  const reading = useMemo(() => {
    const clock = adelaideClock();
    const kept = protect(taskText.replace(IDEA_PREFIX, ""), unparsed);
    const extras = cutExtras(kept.text, places, homes);
    const q = parseQuickAdd(extras.text, clock.date, clock.minutes);
    return { quick: q, restore: kept.restore, extras };
  }, [taskText, unparsed, places, homes]);
  const quick = reading.quick;
  const parsed = useMemo(() => {
    const base = parseCapture(quick.title);
    return {
      ...base,
      title: reading.restore(base.title),
      nextAction: base.nextAction ? reading.restore(base.nextAction) : base.nextAction,
      deadline: quick.deadline ?? base.deadline,
      estimate: quick.minutes ?? base.estimate,
    };
  }, [quick, reading]);
  // When: what was typed or said, with any picker changes laid over it.
  const [whenPick, setWhenPick] = useState<WhenPick>({});
  const schedule = useMemo<TaskSchedule>(() => {
    const clock = adelaideClock();
    // A time tapped on the Calendar is the fallback; anything typed or said wins.
    const typedWhen = Boolean(quick.date || quick.time || quick.flexibleWindow);
    const base = scheduleFromQuickParse(quick, typedWhen ? {} : { fallbackDate: initialWhen?.date ?? null, fallbackTime: initialWhen?.time ?? null });
    if (!typedWhen && base.minutes === null && initialWhen?.minutes) base.minutes = initialWhen.minutes;
    return applyWhen(base, whenPick, clock.date, clock.minutes);
  }, [quick, whenPick, initialWhen?.date, initialWhen?.time, initialWhen?.minutes]);
  const understood = useMemo(() => understoodSpans(text, `${parsed.title} ${unparsed.join(" ")}`), [text, parsed.title, unparsed]);
  const keptSpans = useMemo(() => unparsedSpans(text, unparsed), [text, unparsed]);
  // Why: during a session it starts as the session's project (this task only if changed).
  const startProject = initialProjectId || captureSession?.projectId || "";
  const [whyPick, setWhyPick] = useState<WhyChoice | null | undefined>(
    startProject ? { kind: "project", id: startProject } : undefined
  );
  const [placePick, setPlacePick] = useState<string | null | undefined>(undefined);
  const [zoneId, setZoneId] = useState(initialZoneId ?? "");
  const [deadlinePick, setDeadlinePick] = useState<string | null | undefined>(undefined);
  const [openChip, setOpenChip] = useState<CaptureChip | null>(null);
  // Capture asks one thing after the title: Idea or Task (Task by default), under More.
  const [kind, setKind] = useState<"task" | "idea">("task");
  useEffect(() => {
    if (startsAsIdea) setKind("idea");
  }, [startsAsIdea]);
  const [role] = useState<LifeRole | "">("");
  const [pattern] = useState<LifePattern | "">("");
  const why: WhyChoice | null = captureOne
    ? { kind: "project", id: captureOne.id }
    : whyPick !== undefined
      ? whyPick
      : reading.extras.why;
  const whySuggestion = useMemo(
    () => (why || !parsed.title.trim() ? null : suggestWhy(parsed.title, tasks, homes)),
    [why, parsed.title, tasks, homes]
  );
  const placeId = placePick !== undefined ? placePick : reading.extras.placeId;
  const project = why?.kind === "project" ? projects.find(p => p.id === why.id) : undefined;
  const captureLine = captureOne
    ? captureHistoryLine(captureOne, false)
    : captureSession && project && project.id === captureSession.projectId
      ? captureHistoryLine(project, true)
      : null;
  const draftTask = useMemo(() => {
    const capturedNextAction = nextAction.trim() || parsed.nextAction || "";
    const capturedWaitingFor = waitingFor.trim() || parsed.waitingFor || "";
    const requestedState =
      capturedWaitingFor ? "waiting" : parsed.state === "waiting" ? "inbox" : parsed.state || (capturedNextAction ? "ready" : "inbox");
    const task = createTask({
      ...parsed,
      deadline: deadlinePick !== undefined ? deadlinePick : parsed.deadline,
      estimate: schedule.minutes ?? parsed.estimate,
      notes,
      schedule,
      projectId: null,
      purpose: "",
      role: role || parsed.role || project?.role,
      pattern: pattern || parsed.pattern || project?.pattern,
      labelSource:
        (role && pattern) || parsed.labelSource === "confirmed"
          ? "confirmed"
          : project
            ? "suggested"
            : undefined,
      waitingFor: capturedWaitingFor,
      nextAction: capturedNextAction,
      state: requestedState,
    });
    if (kind === "idea") {
      // An idea: on the shelf, no review date, no placement, no timers.
      return {
        ...task,
        state: "someday" as const,
        reviewDate: null,
        actionConfirmed: false,
        id: identity.id,
        createdAt: identity.createdAt,
        history: identity.history,
      };
    }
    const placed = applyWhy({ ...task, createdAt: identity.createdAt }, why, homes);
    const where = placeId && places.some(pl => pl.id === placeId) ? { placeId } : {};
    const zone = zoneId ? { zoneId } : {};
    return settleCardState({
      ...placed,
      ...where,
      ...zone,
      ...(initialLink ? { link: { ...initialLink } } : {}),
      // Anything captured as a task is an action (the Action mark is gone).
      actionConfirmed: true,
      id: identity.id,
      createdAt: identity.createdAt,
      history: captureLine
        ? [...identity.history, { at: identity.createdAt, text: captureLine }]
        : identity.history,
    });
  }, [
    captureLine,
    initialLink,
    deadlinePick,
    kind,
    identity,
    nextAction,
    notes,
    parsed,
    pattern,
    project,
    role,
    schedule,
    waitingFor,
    why,
    homes,
    placeId,
    places,
    zoneId,
  ]);
  useEffect(() => {
    if (voice.transcript) {
      setText(voice.transcript);
      setTextSource("voice");
      setVoiceOriginated(true);
      setAutoSaveState("not-saved");
      setAutoSaveDetail(
        "Voice text is an editable draft. Review it and tap Create task; it will not autosave."
      );
    }
  }, [voice.transcript]);
  const phrase = text.toLowerCase().replace(/[.!]/g, "").trim();
  const commandPhrase: "complete" | "defer" | "read" | null =
    /^(done|complete|mark (it |this )?(done|complete))$/.test(phrase)
      ? "complete"
      : /^(later|defer|defer (it |this )?(until )?tomorrow|snooze)$/.test(
            phrase
          )
        ? "defer"
        : /^(read|read (the )?(next (action|step)|task))$/.test(phrase)
          ? "read"
          : null;
  const voiceTranscriptPending =
    textSource === "voice" &&
    (Boolean(voice.interimTranscript.trim()) ||
      !voice.finalTranscript.trim() ||
      voice.finalTranscript.trim() !== text.trim());
  const voiceTextFinal = textSource !== "voice" || !voiceTranscriptPending;
  const command =
    focused && textSource === "voice" && voiceTextFinal ? commandPhrase : null;
  const unsupportedVoiceCommand =
    !focused &&
    textSource === "voice" &&
    voiceTextFinal &&
    commandPhrase !== null;
  // Pasted text that looks like several things waits for Split or Create task.
  const severalThings = !!onApplyMany && looksLikeSeveralThings(text);
  const persistDraft = useCallback(() => {
    if (manualReviewOnly || voiceOriginated) return true;
    // An idea goes to Front of Mind only when Create is tapped; never autosaved as a task.
    if (kind === "idea" && onAddFrontOfMind) return true;
    if (severalThings && !acceptedTaskRef.current) return true;
    if (!text.trim() || command || unsupportedVoiceCommand || captureBlocked) return true;
    if (!hasMeaningfulParsedTaskTitle(draftTask.title)) {
      if (acceptedTaskRef.current) {
        setAutoSaveState("not-saved");
        setAutoSaveDetail(
          "Enter a meaningful task title. The last accepted version remains unchanged."
        );
        return false;
      }
      return true;
    }
    const serialized = taskEditFingerprint(draftTask);
    if (savedDraftRef.current === serialized) {
      // Only a save the server hasn't confirmed yet is still waiting. The
      // "saving" label alone can be left over from a refresh that changed
      // nothing (26 Nov: Save then said "not confirmed" and wouldn't close).
      if (pendingServerAutosaveRef.current) {
        setError("Still waiting for Steadier to confirm this save. Keep this draft open for now.");
        return false;
      }
      if (autoSaveState === "not-saved") return false;
      if (autoSaveState === "saving") {
        setAutoSaveState("saved");
        setAutoSaveDetail(
          autosaveCloud.active ? "Saved to Steadier." : "Saved on this device; no shared server is connected."
        );
      }
      return true;
    }
    if (voice.listening || voiceTranscriptPending) {
      setAutoSaveState("not-saved");
      setAutoSaveDetail("Speech is still an editable draft and was not autosaved.");
      return false;
    }
    const result = autoSaveRef.current(draftTask, acceptedTaskRef.current);
    if (!result.accepted) {
      setAutoSaveState("not-saved");
      setAutoSaveDetail(result.message);
      return false;
    }
    acceptedTaskRef.current = result.task;
    savedDraftRef.current = taskEditFingerprint(result.task);
    pendingServerAutosaveRef.current = result.ticket;
    setAutoSaveState(result.serverPending ? "saving" : "saved");
    setAutoSaveDetail(
      result.serverPending
        ? "Waiting for the server to confirm this draft."
        : autosaveCloud.active &&
            autosaveCloud.status === "synced" &&
            !autosaveCloud.pending
          ? "Saved to Steadier."
          : "Saved on this device; no shared server is connected."
    );
    setError("");
    if (result.serverPending) {
      setError("Still waiting for Steadier to confirm this save. Keep the draft open for now.");
      return false;
    }
    return true;
  }, [
    autoSaveState,
    autosaveCloud.active,
    command,
    draftTask,
    manualReviewOnly,
    voiceOriginated,
    text,
    unsupportedVoiceCommand,
    voice.interimTranscript,
    voice.finalTranscript,
    voice.listening,
    voiceTranscriptPending,
    kind,
    onAddFrontOfMind,
  ]);
  const persistDraftRef = useRef(persistDraft);
  useLayoutEffect(() => {
    persistDraftRef.current = persistDraft;
  }, [persistDraft]);
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined")
      return;
    return installCaptureDraftFlush(document, window, () =>
      persistDraftRef.current()
    );
  }, []);
  useEffect(() => {
    if (manualReviewOnly || voiceOriginated) {
      if (!acceptedTaskRef.current) {
        setAutoSaveState("not-saved");
        setAutoSaveDetail(
          "This editable draft requires the explicit Create task action; it is not autosaved."
        );
      }
      return;
    }
    if (!text.trim() || command || unsupportedVoiceCommand) {
      setAutoSaveState("idle");
      setAutoSaveDetail("");
      return;
    }
    if (kind === "idea" && onAddFrontOfMind) {
      // Calm: nothing is wrong, it just saves when you tap Save.
      setAutoSaveState("idle");
      setAutoSaveDetail("");
      return;
    }
    if (severalThings && !acceptedTaskRef.current) {
      setAutoSaveState("not-saved");
      setAutoSaveDetail("Split it into items, or save it as one task.");
      return;
    }
    if (captureBlocked) {
      setAutoSaveState("idle");
      setAutoSaveDetail("");
      return;
    }
    if (!hasMeaningfulParsedTaskTitle(draftTask.title)) {
      setAutoSaveState("not-saved");
      setAutoSaveDetail(
        "Enter a meaningful task title. Timing-only text will not create a task."
      );
      return;
    }
    if (voice.listening || voiceTranscriptPending) {
      setAutoSaveState("not-saved");
      setAutoSaveDetail("Speech is still an editable draft and was not autosaved.");
      return;
    }
    // Nothing new since the last save (e.g. a server refresh rebuilt the draft): keep its state.
    if (savedDraftRef.current === taskEditFingerprint(draftTask)) return;
    setAutoSaveState("saving");
    setAutoSaveDetail("Waiting for a short pause before saving.");
    const timeout = window.setTimeout(
      () => persistDraftRef.current(),
      TASK_AUTOSAVE_IDLE_MS
    );
    return () => window.clearTimeout(timeout);
  }, [
    captureBlocked,
    command,
    draftTask,
    manualReviewOnly,
    voiceOriginated,
    text,
    unsupportedVoiceCommand,
    voice.listening,
    voiceTranscriptPending,
    kind,
    onAddFrontOfMind,
  ]);
  useEffect(() => {
    const ticket = pendingServerAutosaveRef.current;
    if (!ticket) return;
    if (autosaveCloud.status === "conflict") {
      setAutoSaveState("not-saved");
      setAutoSaveDetail(
        "Sync conflict. This capture draft is preserved; resolve the conflict before retrying."
      );
      return;
    }
    if (autosaveCloud.status === "offline" || autosaveCloud.status === "error") {
      setAutoSaveState("not-saved");
      setAutoSaveDetail(
        "Not saved to the server yet. Keep this draft open, check sync, and retry."
      );
      return;
    }
    const currentTask = tasks.find(item => item.id === ticket.task.id);
    if (isServerConfirmedAutosave(ticket, autosaveCloud, currentTask)) {
      pendingServerAutosaveRef.current = null;
      setAutoSaveState("saved");
      setAutoSaveDetail("Saved to Steadier.");
      setError("");
      return;
    }
    if (autosaveSyncAdvanced(ticket, autosaveCloud)) {
      pendingServerAutosaveRef.current = null;
      setAutoSaveState("not-saved");
      setAutoSaveDetail(
        "The server has a different task version. Your capture draft is preserved and was not overwritten."
      );
    }
  }, [
    autosaveCloud.active,
    autosaveCloud.lastSyncedAt,
    autosaveCloud.pending,
    autosaveCloud.revision,
    autosaveCloud.status,
    tasks,
  ]);
  /**
   * Idea chosen, then the dialog closed without Create (owner-approved
   * 2026-11-16): save it to Front of Mind and remove the task this draft may
   * already have autosaved, so an idea never stays behind as a task.
   * Voice drafts and review-only drafts still need Create.
   */
  const ideaSavedRef = useRef(false);
  const saveIdeaOnClose = (): boolean => {
    if (ideaSavedRef.current || kind !== "idea" || !onAddFrontOfMind) return true;
    if (manualReviewOnly || voiceOriginated || captureBlocked) return true;
    const wording = text.replace(IDEA_PREFIX, "").trim();
    if (!wording) return true;
    if (!onAddFrontOfMind(wording, notes.trim(), acceptedTaskRef.current?.id ?? null)) {
      setError("This was not saved to Front of Mind. Keep it here and check sync before retrying.");
      return false;
    }
    ideaSavedRef.current = true;
    return true;
  };
  const close = () => {
    if (!saveIdeaOnClose()) return;
    if (
      !persistDraft() &&
      !window.confirm(
        "This capture is not confirmed as saved. Close and discard the editable draft? Any locally queued task remains subject to sync."
      )
    )
      return;
    voice.abort();
    voice.clear();
    onClose();
  };
  const startVoice = () => {
    if (!voiceTranscriptPending && !unsupportedVoiceCommand && !command)
      setTextSource("typed");
    voice.start();
  };
  const takePhoto = (file: File) => {
    if (!onPhoto) return;
    const words = captureBlocked && !captureOne ? "" : taskText.replace(IDEA_PREFIX, "").trim();
    const captured = acceptedTaskRef.current?.id ?? null;
    voice.abort();
    voice.clear();
    onClose();
    onPhoto(file, words, captured, project?.id ?? null);
  };
  const runCaptureCommand = () => {
    if (captureEnd) {
      if (!captureSession) {
        setError("No capture is on.");
        return;
      }
      if (onEndCaptureSession?.() === false) {
        setError("That didn't save. Check sync and try again.");
        return;
      }
    } else if (captureStart) {
      if (onStartCaptureSession?.(captureStart.id) === false) {
        setError("That didn't save. Check sync and try again.");
        return;
      }
    } else {
      setError(captureChoices.length ? "Choose the project first." : "Type the project's name after “capture to”.");
      return;
    }
    voice.abort();
    voice.clear();
    onClose();
  };
  const nativeVoiceFallback = !voice.supported && hasNativeVoiceDraftHandoff();
  const focusNativeVoiceField = () => {
    setVoiceOriginated(true);
    setTextSource("typed");
    setError("");
    const field = captureTextRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  };
  const mirrorRef = useRef<HTMLDivElement>(null);
  // The box grows with the words (one line to start).
  useLayoutEffect(() => {
    const el = captureTextRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  const boxSegments = useMemo(() => {
    const marks = [
      ...understood.map(sp => ({ ...sp, kind: "hl" as const })),
      ...keptSpans.map(sp => ({ ...sp, kind: "kept" as const })),
    ].sort((a, b) => a.start - b.start);
    const out: { kind: "plain" | "hl" | "kept"; text: string }[] = [];
    let at = 0;
    for (const m of marks) {
      if (m.start < at) continue;
      if (m.start > at) out.push({ kind: "plain", text: text.slice(at, m.start) });
      out.push({ kind: m.kind, text: text.slice(m.start, m.end) });
      at = m.end;
    }
    if (at < text.length) out.push({ kind: "plain", text: text.slice(at) });
    return out;
  }, [text, understood, keptSpans]);
  const today = adelaideClock().date;
  const tomorrow = addDays(today, 1);
  const CHIP_NAME: Record<CaptureChip, string> = { when: "When", where: "Where", why: "Why", more: "More" };
  const chipLabel = (chip: CaptureChip): { text: string; set: boolean; suggested?: boolean } => {
    if (chip === "when") {
      const words = whenText(schedule, (deadlinePick !== undefined ? deadlinePick : parsed.deadline) ?? null, today, friendlyDate);
      return words ? { text: words, set: true } : { text: "When", set: false };
    }
    if (chip === "where") {
      const name = placeId ? places.find(pl => pl.id === placeId)?.name : null;
      return name ? { text: name, set: true } : { text: "Where", set: false };
    }
    if (chip === "why") {
      const label = whyLabel(why, homes);
      if (label) return { text: label, set: true };
      const hint = whyLabel(whySuggestion, homes);
      return hint ? { text: `${hint}?`, set: false, suggested: true } : { text: "Why", set: false };
    }
    return kind === "idea" ? { text: "Idea", set: true } : { text: "More", set: Boolean(nextAction.trim() || notes.trim() || waitingFor.trim() || zoneId) };
  };
  const whyChoices = useMemo(() => {
    const list: { key: string; label: string; why: WhyChoice }[] = [];
    for (const p of projects.filter(p => p.status === "active"))
      list.push({ key: `p:${p.id}`, label: p.title, why: { kind: "project", id: p.id } });
    for (const i of imperatives.filter(i => i.status === "active"))
      list.push({ key: `i:${i.id}`, label: i.title, why: { kind: "imperative", id: i.id } });
    for (const c of ["life-admin", "erosion-guard"] as CatchAll[])
      list.push({ key: `c:${c}`, label: CATCH_ALL_LABEL[c], why: { kind: "catch-all", catchAll: c } });
    return list;
  }, [projects, imperatives]);
  // Only what needs saying: listening, unfinished speech, a save that didn't happen.
  const statusLine = voice.listening
    ? "Listening…"
    : voiceTranscriptPending
      ? "Still hearing you. Edit the words or speak again."
      : unsupportedVoiceCommand
        ? "No task is focused, so that command wasn't used."
        : error
          ? error
          : autoSaveState === "not-saved" && autoSaveDetail && !voiceOriginated && !manualReviewOnly
            ? autoSaveDetail
            : "";
  return (
    <Dialog open onOpenChange={open => !open && close()}>
      <DialogContent className="capture-dialog cap-dialog">
        <DialogTitle className="sr-only">Capture</DialogTitle>
        <DialogDescription className="sr-only">
          Type or say it. When, Where, Why and More are optional.
        </DialogDescription>
        {onSwitchKind && (
          <AddTabs
            kind="task"
            onPick={to => {
              if (to === "task") return;
              voice.abort();
              voice.clear();
              onSwitchKind(
                to,
                { title: text.trim() ? draftTask.title : "", date: schedule.date, time: schedule.time, minutes: schedule.minutes },
                acceptedTaskRef.current?.id ?? null
              );
            }}
          />
        )}
        {captureSession && (
          <p className="capture-session-line small muted">Capturing to {captureSession.title}</p>
        )}
        <form
          onInputCapture={event => {
            if (!isNativeVoiceDraftEvent(event.nativeEvent)) return;
            setVoiceOriginated(true);
            setTextSource("typed");
            setError("");
            setAutoSaveState("not-saved");
            setAutoSaveDetail(
              "Native voice text is an editable draft. Review it and tap Create task; nothing is saved automatically."
            );
          }}
          onSubmit={e => {
            e.preventDefault();
            if (!text.trim() || voice.listening) return;
            if (captureBlocked) {
              runCaptureCommand();
              return;
            }
            if (voiceTranscriptPending) {
              setError(
                "Speech has not produced a final transcript. Edit the text or speak again before saving."
              );
              return;
            }
            if (unsupportedVoiceCommand) {
              setError(
                "No task is focused, so this spoken command was not saved as a new responsibility."
              );
              return;
            }
            if (command) {
              if (onCommand(command) === false) {
                setError(
                  "The action was not saved. Check sync or take focus explicitly first."
                );
                return;
              }
              close();
            } else if (kind === "idea" && onAddFrontOfMind) {
              const wording = text.replace(IDEA_PREFIX, "").trim();
              if (!wording) return;
              if (!onAddFrontOfMind(wording, notes.trim(), acceptedTaskRef.current?.id ?? null)) {
                setError("This was not saved to Front of Mind. Keep it here and check sync before retrying.");
                return;
              }
              ideaSavedRef.current = true;
              close();
            } else {
              if (!hasMeaningfulParsedTaskTitle(draftTask.title)) {
                const detail =
                  "Enter a meaningful task title. Timing-only text will not create a task.";
                setError(detail);
                setAutoSaveState("not-saved");
                setAutoSaveDetail(detail);
                return;
              }
              if (
                savedDraftRef.current === taskEditFingerprint(draftTask) &&
                autoSaveState === "saved" &&
                !pendingServerAutosaveRef.current
              ) {
                close();
                return;
              }
              const addResult = onAdd(draftTask, acceptedTaskRef.current);
              if (addResult === false || (typeof addResult === "object" && !addResult.accepted)) {
                setError(
                  typeof addResult === "object"
                    ? addResult.message
                    : "This draft was not saved. Keep it here and check sync/storage before retrying."
                );
                setAutoSaveState("not-saved");
                setAutoSaveDetail(
                  typeof addResult === "object"
                    ? addResult.message
                    : "The explicit create action was not accepted; your editable draft remains here."
                );
                return;
              }
              if (typeof addResult === "object") {
                acceptedTaskRef.current = addResult.task;
                savedDraftRef.current = taskEditFingerprint(addResult.task);
                pendingServerAutosaveRef.current = addResult.ticket;
                setAutoSaveState(addResult.serverPending ? "saving" : "saved");
                setAutoSaveDetail(
                  addResult.serverPending
                    ? "The task was added locally. Keep this draft open until Steadier confirms it."
                    : autosaveCloud.active &&
                        autosaveCloud.status === "synced" &&
                        !autosaveCloud.pending
                      ? "Saved to Steadier."
                      : "Saved on this device; no shared server is connected."
                );
                setError("");
                if (addResult.serverPending) return;
              } else {
                savedDraftRef.current = taskEditFingerprint(draftTask);
              }
              close();
            }
          }}
        >
          <div className="cap-box">
            <div className="cap-mirror" aria-hidden="true" ref={mirrorRef}>
              {boxSegments.map((seg, i) =>
                seg.kind === "hl" ? (
                  <mark key={i} className="cap-hl">{seg.text}</mark>
                ) : seg.kind === "kept" ? (
                  <span key={i} className="cap-kept">{seg.text}</span>
                ) : (
                  <span key={i}>{seg.text}</span>
                )
              )}
              {"​"}
            </div>
            <textarea
              ref={captureTextRef}
              className="cap-input"
              aria-label="Task"
              autoFocus
              value={text}
              onChange={e => {
                setText(e.target.value);
                setTextSource("typed");
              }}
              onClick={e => {
                const el = e.currentTarget;
                if (el.selectionStart !== el.selectionEnd) return;
                const next = toggleAt(text, el.selectionStart, understood, unparsed);
                if (next) setUnparsed(next);
              }}
              onScroll={e => {
                if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !severalThings) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={1}
              maxLength={8000}
              placeholder="Call Sam tomorrow 3pm"
            />
            {voice.supported ? (
              <button
                type="button"
                className={`cap-mic${voice.listening ? " is-listening" : ""}`}
                aria-label={voice.listening ? "Stop listening" : "Say it"}
                onClick={voice.listening ? voice.stop : startVoice}
              >
                {voice.listening ? <Square size={20} /> : <Mic size={20} />}
              </button>
            ) : nativeVoiceFallback ? (
              <button type="button" className="cap-mic" aria-label="Use the app's voice" onClick={focusNativeVoiceField}>
                <Mic size={20} />
              </button>
            ) : null}
          </div>
          {statusLine && (
            <p className={`cap-status${autoSaveState === "not-saved" || error ? " is-problem" : ""}`} role="status" aria-live="polite">
              {statusLine}
            </p>
          )}
          {voice.error && (
            <p className="error" role="alert">
              {voice.error}
            </p>
          )}
          {(captureCmd || capturePartial) && (
            <div className="capture-to" role="status" aria-live="polite">
              {captureEnd ? (
                captureSession ? (
                  <button type="button" className="tp-btn tp-btn-primary" onClick={runCaptureCommand}>
                    End capturing to {captureSession.title}
                  </button>
                ) : (
                  <span className="small muted">No capture is on.</span>
                )
              ) : captureStart ? (
                <>
                  <span className="small muted">
                    {captureSession?.projectId === captureStart.id
                      ? `Already capturing to ${captureStart.title}.`
                      : `Every task and photo will go into ${captureStart.title} until you end it.`}
                  </span>
                  {captureSession?.projectId !== captureStart.id && (
                    <button type="button" className="tp-btn tp-btn-primary" onClick={runCaptureCommand}>
                      {captureSession ? `Switch to ${captureStart.title}` : `Start capturing to ${captureStart.title}`}
                    </button>
                  )}
                </>
              ) : captureOne ? (
                <span className="small muted">Why: {captureOne.title} · this task only</span>
              ) : captureCmd?.kind === "ambiguous" ? (
                <>
                  <span className="small muted">Which project?</span>
                  <span className="capture-to-choices">
                    {captureCmd.matches.map(p => (
                      <button key={p.id} type="button" className="tp-btn" onClick={() => setChosenCaptureId(p.id)}>
                        {p.title}
                      </button>
                    ))}
                  </span>
                </>
              ) : captureCmd?.kind === "nomatch" ? (
                <label className="field">
                  No project called “{captureCmd.name}”. Choose one:
                  <select value={chosenCaptureId} onChange={e => setChosenCaptureId(e.target.value)}>
                    <option value="">Choose…</option>
                    {captureChoices.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="small muted">Type the project's name after “capture to”.</span>
              )}
            </div>
          )}
          {onApplyMany && !command && looksLikeSeveralThings(text) && (
            <PasteSplitPanel text={text} tasks={tasks} onApply={onApplyMany} onSaved={onClose} />
          )}
          {command ? (
            <p className="cap-status">
              {command === "complete" ? "Complete" : command === "defer" ? "Set aside until tomorrow" : "Read the next action for"}: {focused?.title}
            </p>
          ) : !unsupportedVoiceCommand && !captureBlocked ? (
            <>
              <div className="cap-chips" role="group" aria-label="When, Where, Why, More">
                {CHIP_ORDER.map(chip => {
                  const label = chipLabel(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      className={`cap-chip${label.set ? " is-set" : ""}${label.suggested ? " is-suggested" : ""}${openChip === chip ? " is-open" : ""}`}
                      aria-expanded={openChip === chip}
                      onClick={() => setOpenChip(openChip === chip ? null : chip)}
                    >
                      {label.text}
                      {chip === "when" && schedule.repeat && <Repeat size={13} aria-label="Repeats" />}
                      {chip === "when" && schedule.reminders.length > 0 && <Bell size={13} aria-label="Reminder" />}
                    </button>
                  );
                })}
              </div>
              {openChip && (
                <div className="cap-pane" aria-label={CHIP_NAME[openChip]}>
                  {openChip === "when" && (
                    <>
                      <div className="cap-options">
                        {[
                          { label: "Today", date: today },
                          { label: "Tomorrow", date: tomorrow },
                        ].map(o => (
                          <button key={o.label} type="button" className={`ts-chip${schedule.date === o.date ? " on" : ""}`} onClick={() => setWhenPick(w => ({ ...w, date: o.date }))}>
                            {o.label}
                          </button>
                        ))}
                        <label className={`ts-chip cap-day${schedule.date && schedule.date !== today && schedule.date !== tomorrow ? " on" : ""}`}>
                          {schedule.date && schedule.date !== today && schedule.date !== tomorrow ? friendlyDate(schedule.date, today) : "Pick day…"}
                          <input type="date" aria-label="Pick day" value={schedule.date ?? ""} onChange={e => setWhenPick(w => ({ ...w, date: e.target.value || null }))} />
                        </label>
                        <button type="button" className={`ts-chip${!schedule.date && !schedule.flexibleWindow ? " on" : ""}`} onClick={() => setWhenPick(w => ({ ...w, date: null, time: null }))}>
                          Anytime
                        </button>
                      </div>
                      <div className="cap-fields">
                        <label>
                          Time
                          <input type="time" value={schedule.time ?? ""} onChange={e => setWhenPick(w => ({ ...w, time: e.target.value || null }))} />
                        </label>
                        <label>
                          Length
                          <select value={schedule.minutes ?? ""} onChange={e => setWhenPick(w => ({ ...w, minutes: e.target.value ? Number(e.target.value) : null }))}>
                            <option value="">–</option>
                            {[...new Set([...LENGTH_CHOICES, ...(schedule.minutes ? [schedule.minutes] : [])])].sort((a, b) => a - b).map(m => (
                              <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Repeat
                          <select value={schedule.repeat ? presetOf(schedule.repeat) : "none"} onChange={e => setWhenPick(w => ({ ...w, repeat: e.target.value as WhenPick["repeat"] }))}>
                            <option value="none">Never</option>
                            {CAPTURE_REPEATS.map(r => (
                              <option key={r.id} value={r.id}>{r.label}</option>
                            ))}
                            {schedule.repeat && !CAPTURE_REPEATS.some(r => r.id === presetOf(schedule.repeat!)) && (
                              <option value={presetOf(schedule.repeat)}>{describeRepeat(schedule.repeat)}</option>
                            )}
                          </select>
                        </label>
                        <label>
                          Remind
                          <select
                            value={schedule.reminders.find(r => r.anchor === "slot")?.minutesBefore ?? ""}
                            disabled={!schedule.time}
                            onChange={e => setWhenPick(w => ({ ...w, remind: e.target.value === "" ? null : Number(e.target.value) }))}
                          >
                            <option value="">None</option>
                            {[...new Set([...REMIND_CHOICES, ...schedule.reminders.filter(r => r.anchor === "slot").map(r => r.minutesBefore)])].sort((a, b) => a - b).map(m => (
                              <option key={m} value={m}>{m === 0 ? "At the time" : `${m} min before`}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </>
                  )}
                  {openChip === "where" && (
                    <div className="cap-options">
                      {places.map(pl => (
                        <button key={pl.id} type="button" className={`ts-chip${placeId === pl.id ? " on" : ""}`} onClick={() => setPlacePick(placeId === pl.id ? null : pl.id)}>
                          {pl.name}
                        </button>
                      ))}
                      {places.length === 0 && <span className="small muted">No saved places yet.</span>}
                      {placeId && (
                        <button type="button" className="ts-chip" onClick={() => setPlacePick(null)}>
                          Nowhere
                        </button>
                      )}
                    </div>
                  )}
                  {openChip === "why" && (
                    <div className="cap-options">
                      {whySuggestion && (
                        <button type="button" className="ts-chip cap-suggested" onClick={() => setWhyPick(whySuggestion)}>
                          {whyLabel(whySuggestion, homes)}?
                        </button>
                      )}
                      {whyChoices.map(choice => (
                        <button
                          key={choice.key}
                          type="button"
                          className={`ts-chip${sameWhy(why, choice.why) ? " on" : ""}`}
                          onClick={() => setWhyPick(sameWhy(why, choice.why) ? null : choice.why)}
                        >
                          {choice.label}
                        </button>
                      ))}
                      {why && !captureOne && (
                        <button type="button" className="ts-chip" onClick={() => setWhyPick(null)}>
                          No Why yet
                        </button>
                      )}
                    </div>
                  )}
                  {openChip === "more" && (
                    <div className="cap-more">
                      <div className="cap-options" role="radiogroup" aria-label="Task or idea">
                        {(["task", "idea"] as const).map(k => (
                          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`ts-chip${kind === k ? " on" : ""}`} onClick={() => setKind(k)}>
                            {k === "task" ? "Task" : "Idea"}
                          </button>
                        ))}
                      </div>
                      {kind === "task" && (
                        <>
                          <label className="field">
                            First step
                            <input value={nextAction} onChange={e => setNextAction(e.target.value)} maxLength={1000} placeholder={parsed.nextAction || "One small physical action"} />
                          </label>
                          <button type="button" className="text-button" disabled={!parsed.title.trim()} onClick={() => setNextAction(parsed.title)}>
                            Title is the step
                          </button>
                          <label className="field">
                            Waiting for
                            <input value={waitingFor} onChange={e => setWaitingFor(e.target.value)} maxLength={500} placeholder={parsed.waitingFor || "Someone or something, if any"} />
                          </label>
                          <label className="field">
                            Deadline
                            <input type="date" value={(deadlinePick !== undefined ? deadlinePick : parsed.deadline) ?? ""} onChange={e => setDeadlinePick(e.target.value || null)} />
                          </label>
                          {zones.length > 0 && (
                            <label className="field">
                              Block
                              <select value={zoneId} onChange={e => setZoneId(e.target.value)}>
                                <option value="">None</option>
                                {zones.map(z => (
                                  <option key={z.id} value={z.id}>{z.name}</option>
                                ))}
                              </select>
                            </label>
                          )}
                        </>
                      )}
                      <label className="field">
                        Notes
                        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={manualReviewOnly ? 5 : 2} maxLength={10_000} />
                      </label>
                      {onPhoto && (
                        <PhotoPicker
                          disabled={voice.listening}
                          onPick={takePhoto}
                          className="ts-chip"
                          label={
                            <>
                              <Camera size={16} aria-hidden="true" /> Photo
                            </>
                          }
                        />
                      )}
                      <p className="privacy-note">
                        Voice starts only when you ask; your browser may send speech to its recognition service. Spoken words wait for Save.
                      </p>
                    </div>
                  )}
                  <div className="cap-pane-actions">
                    <button type="button" className="text-button" onClick={() => setOpenChip(null)}>
                      Done
                    </button>
                    {nextChip(openChip) && (
                      <button type="button" className="ts-chip" onClick={() => setOpenChip(nextChip(openChip))}>
                        Next <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null}
          <div className="cap-actions">
            {!openChip && !command && !captureBlocked && (
              <button type="button" className="text-button cap-next" onClick={() => setOpenChip("when")}>
                Next <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="submit"
              className="button primary cap-save"
              disabled={
                !text.trim() ||
                (!command && !captureBlocked && kind !== "idea" && !hasMeaningfulParsedTaskTitle(draftTask.title)) ||
                voice.listening ||
                voiceTranscriptPending ||
                unsupportedVoiceCommand ||
                (autoSaveState === "saving" &&
                  savedDraftRef.current === taskEditFingerprint(draftTask))
              }
            >
              {command ? "Confirm" : captureBlocked ? "OK" : kind === "idea" ? "Save idea" : "Save"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
