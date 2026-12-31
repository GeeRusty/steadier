import { placeRemindersOn } from "../domain/notifications";
import { clearStartupPreference } from "../domain/startupPreference";
import { startLogin } from "../const";
import { applyBooking, type BookChoice } from "../domain/bookTime";
import { friendlyDate } from "../domain/quickParse";
import type { ReactNode } from "react";
import LinkCheckView, { LINK_CHECK_INFO, linkCheckSpeech } from "../components/steadier/LinkCheckView";
import { attentionCounts } from "../domain/attentionCount";
import { blocksOf, dayBlocks } from "../domain/blocks";
import { zoneChoices } from "../domain/zones";
import TodayPlanView from "../components/steadier/TodayPlanView";
import DayDrum from "../components/steadier/DayDrum";
import type { TidyRow } from "../components/steadier/TodayPlanView";
import { kindCounts } from "../domain/todayStates";
import { activeImperatives, imperativeViews } from "../domain/compass";
import CaptureHoldButton from "../components/steadier/CaptureHoldButton";
import { privateOwnerJSON } from "../lib/cloudApi";
import ClaudeConsent from "../components/steadier/ClaudeConsent";
import {
  OrphanBanner,
  OrphanPill,
  OrphanSheet,
} from "../components/steadier/OrphanUI";
import ClaudeChangesPanel from "../components/steadier/ClaudeChangesPanel";
import { useFocusTones } from "../hooks/useFocusTones";
import type { DailyLogEntry } from "../domain/types";
import { useCalendarFocusAutostart } from "../hooks/useCalendarFocusAutostart";
import { useReminders } from "../hooks/useReminders";
import { useFocusTimeLog } from "../hooks/useFocusTimeLog";
import CalendarView from "../components/steadier/CalendarView";
import CalendarAdd from "../components/steadier/CalendarAdd";
import type { AddCarry, AddKind } from "../domain/calendarAdd";
import TodayVisualTimeline from "../components/steadier/TodayVisualTimeline";
import TaskSheet from "../components/steadier/TaskSheet";
import { reorderChildren, skipThisOne } from "../domain/taskSheet";
import { upkeepDayText } from "../domain/calendarWeeks";
import TodayNextThing from "../components/steadier/TodayNextThing";
import V2FoldableCard from "../components/steadier/V2FoldableCard";
import TodayCalendarMenuSheet, {
  CALENDAR_GUIDE,
  TODAY_GUIDE,
} from "../components/steadier/TodayCalendarMenuSheet";
import PagePurposeNote from "../components/steadier/PagePurposeNote";
import { AidsProvider, FiveBar, HeadsUpBanner } from "../components/steadier/TimeAids";
import { nudgePhone } from "../components/steadier/BlocksView";
import { aidSettings, fiveNow, startFive, stopFive } from "../domain/timeAids";
import { useBlockSounds } from "../hooks/useBlockSounds";
import NotificationsSheet from "../components/steadier/NotificationsSheet";
import MyLifeNavigationButton from "../components/steadier/MyLifeNavigationButton";
import ImperativesView, { IMPERATIVES_INFO, spokenImperatives } from "../components/steadier/ImperativesView";
import CompassStatusView from "../components/steadier/CompassStatusView";
import WeeklyReviewFlow from "../components/steadier/WeeklyReviewFlow";
import MapItemPage from "../components/steadier/MapItemPage";
import PillarBoard, { PILLARS_INFO } from "../components/steadier/PillarBoard";
import { pillarBoard, spokenBoard } from "../domain/pillarBoard";
import {
  TaskListContext,
  PlacesContext,
} from "../components/steadier/OrphanUI";
import {
  addSubtask,
  childrenOf,
  completeTaskTree,
  confirmTaskParent,
  openSubtasks,
  parentOf,
  rejectTaskParent,
  removeTaskAndReleaseChildren,
} from "../domain/subtasks";
import { clearNextThingForTask } from "../domain/nextThing";
import {
  applyTaskAutosaveToWorkspace,
  applyTaskDraftToWorkspace,
  autosaveSyncAdvanced,
  isServerConfirmedAutosave,
  taskDraftChanged,
  taskMatchesExpectedSnapshot,
  type PendingTaskAutosave,
  type TaskAutosaveCloudState,
  type TaskAutosaveSaveResult,
} from "../domain/taskAutosave";
import { ASSETS_INFO_MORE, linkUpkeepTask, upkeepDraftTitle, upkeepForTask, type UpkeepItem } from "../domain/assets";
import { setRoutineChecklistItem } from "../domain/routineRunner";
import {
  appendEvidenceEntry,
  createEvidenceId,
  removeEvidenceEntry,
  type EvidenceInput,
} from "../domain/evidence";
import {
  saveSiteCard as saveSiteCardRecord,
  setSiteCardStatus as setSiteCardStatusRecord,
  type SiteCardInput,
} from "../domain/siteCards";
import { chainsForProject, describeWhy, mapGaps } from "../domain/goals";
import { createStatusMarkData } from "../domain/statusMarkColor";
import { applyAppearance, persistAppearance, readAppearance, type Appearance } from "../domain/appearance";
import { MOBILE_TABS } from "../domain/mobileQuickNavigation";
import { PILLAR_SLOTS, pillarStrip } from "../domain/pillarStrip";
import { buildCalendar } from "../domain/calendarModel";
import { latestWeeklyReviewDate, reviewStatus } from "../domain/review";
import {
  adelaideClock,
  flexibleCompletionNote,
  focusPlanForTask,
  formatCompactDuration,
  formatDuration,
  formatTime,
  minutesToTime,
  slotMinutes,
  timeToMinutes,
} from "../domain/time";
import {
  CompassStrip,
  ReviewDueBanner,
  UnplacedPanel,
  reviewCardText,
  unplacedSpokenText,
  UNPLACED_INTRO,
} from "../components/steadier/CompassPanels";
import TimeReview from "../components/steadier/TimeReview";
import { describeRepeat } from "../domain/time";
import RemindersPanel from "../components/steadier/RemindersPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  CircleDot,
  ListTodo,
  Lightbulb,
  Timer,
  Link2,
  Shuffle,
  RefreshCw,
  Clock3,
  CalendarDays,
  FileText,
  Cloud,
  CloudSun,
  Layers3,
  CheckCheck,
  FlaskConical,
  Plus,
  Mic,
  Search,
  Volume2,
  Square,
  ArrowRight,
  Undo2,
  ShieldCheck,
  MoreVertical,
  X,
  Table2,
  MapPin,
  BookOpen,
  History,
  Activity,
  Globe,
  Package,
  Briefcase,
  Users,
  Sun,
  ListChecks,
  FolderKanban,
  ChevronDown,
} from "lucide-react";
import NearMeView from "../components/steadier/NearMeView";
import { useLocationReminders } from "../hooks/useLocationReminders";
import { addPlace, DEFAULT_RADIUS, placesOf, setTaskPlace } from "../domain/places";
import type { NewPlaceOutcome } from "../components/steadier/TaskEditor";
type PlaceSaveResult = Extract<NewPlaceOutcome, { error: null }>;
import { toast } from "sonner";
import { useSharedWorkspace } from "../hooks/useSharedWorkspace";
import { useVoice } from "../hooks/useVoice";
import {
  attention,
  completeTask,
  reopenTaskOccurrence,
  updateTask,
  derivedState,
  today,
  addDays,
  repeatRuleOf,
  createTask,
} from "../domain/engine";
import type { Context, Task, View, Workspace } from "../domain/types";
import AttentionView from "../components/steadier/AttentionView";
import WorkViews, { REVIEW_ACK_LINE, REVIEW_LIST_INFO, REVIEW_LIST_INFO_TAIL } from "../components/steadier/WorkViews";
import TaskEditor from "../components/steadier/TaskEditor";
import CaptureDialog from "../components/steadier/CaptureDialog";
import ShareSheet from "../components/steadier/ShareSheet";
import type { ItemLink } from "../domain/links";
import { parsePendingShare, saveShare, SHARE_QUERY_KEYS, SHARE_STORE_KEY, shareFromQuery, type PendingShare } from "../domain/shareIn";
import { clearSharedPhoto, takeSharedPhoto } from "../lib/shareInbox";
import FocusDialog from "../components/steadier/FocusDialog";
import SettingsView from "../components/steadier/SettingsView";
import LifeView from "../components/steadier/LifeView";
import TodayFrame from "../components/steadier/TodayFrame";
import TodayNow from "../components/steadier/TodayNow";
import { TaskKindContext } from "../components/steadier/TaskStates";
import AppearanceToggle from "../components/steadier/AppearanceToggle";
import {
  IntentionBar,
  IntentionDialog,
  ReanchorDialog,
  RiskBanner,
  StatusMarker,
  TodayInfo,
  systemRisk,
} from "../components/steadier/TodayHeader";
import { PillarStrip } from "../components/steadier/PillarStrip";
import { kindContext } from "../domain/todayStates";
import { confirmPlacement } from "../domain/compass";
import { orphanReport } from "../domain/orphans";
import {
  hasTaskTimingCommitment,
  taskTimingChanged,
} from "../domain/timingShape";
import { adelaideTimestamp } from "../../../shared/time";
import {
  estimateAnchorFinish,
  setWorkspaceNextThing,
  poolTasks,
  recordNotNow,
  markStillOn,
  markDropped,
  reconsiderDropped,
} from "../domain/anchorPlanning";
import BackupPanel from "../components/steadier/BackupPanel";
import SharedDataPanel from "../components/steadier/SharedDataPanel";
import SheetView from "../components/steadier/SheetView";
import SharedStartupGate from "../components/steadier/SharedStartupGate";
import ObligationsView from "../components/steadier/ObligationsView";
import DailyLogView from "../components/steadier/DailyLogView";
import DecisionLogView from "../components/steadier/DecisionLogView";
import EvidenceFeedView from "../components/steadier/EvidenceFeedView";
import SiteCardsView from "../components/steadier/SiteCardsView";
import ListsView from "../components/steadier/ListsView";
import ParentLists from "../components/steadier/ParentLists";
import { addLink, LIST_WORDING_GUIDE, linksFor, newListLinkId } from "../domain/lists";
import AssetsView, { downloadAssetCosts, type AssetFocus } from "../components/steadier/AssetsView";
import WorkView, { hasWorkSuggestions, WorkSuggestions } from "../components/steadier/WorkView";
import { visitPlan, workDays } from "../domain/work";
import UpkeepDueList, { type UpkeepAction } from "../components/steadier/UpkeepDueList";
import { AreaSuggestions, hasAreaWork, OffersSection } from "../components/steadier/AreasParts";
import { jobItem } from "../domain/areas";
import UpkeepLogPrompt from "../components/steadier/UpkeepLogPrompt";
import TaskPhotos from "../components/steadier/TaskPhotos";
import { PhotoInputsProvider } from "../components/steadier/PhotoInputs";
import PhotoMarkup from "../components/steadier/PhotoMarkup";
import { AfterPhotoPrompt, PhotoBanner } from "../components/steadier/PhotoPrompts";
import { usePhotoActions } from "../hooks/usePhotoActions";
import CaptureSessionBanner from "../components/steadier/CaptureSessionBanner";
import {
  captureSessionProject,
  endCaptureSession,
  endSpeech,
  sessionTaskCount,
  startCaptureSession,
} from "../domain/captureTo";
import { keepsPhotoLocation, markAfterPromptAsked, photosOf, setPhotoMarkup, wantsAfterPhoto } from "../domain/photos";
import WorkPipelineView from "../components/steadier/WorkPipelineView";
import RoutineRunnerView from "../components/steadier/RoutineRunnerView";
import YearWheelView from "../components/steadier/YearWheelView";
import MoveEnergyView, {
  MoveFloorTodayCard,
} from "../components/steadier/MoveEnergyView";
import WeatherView from "../components/steadier/WeatherView";
import PeopleView from "../components/steadier/PeopleView";
import CredentialRenewalsView from "../components/steadier/CredentialRenewalsView";
import InvoicesView from "../components/steadier/InvoicesView";
import TodayCheckIn from "../components/steadier/TodayCheckIn";
import PageNavigation from "../components/steadier/PageNavigation";
import TaskCard, { type CardChange } from "../components/steadier/TaskCard";
import { DatedTodayCard, SortView } from "../components/steadier/SetupViews";
import FrontOfMindView from "../components/steadier/FrontOfMindView";
import BlocksView from "../components/steadier/BlocksView";
import { addFrontOfMind, FRONT_OF_MIND_INFO_MORE, FRONT_OF_MIND_PROMISE, markBecameTask, newFrontOfMindId } from "../domain/frontOfMind";
import type { FrontOfMindItem } from "../domain/types";
import {
  isIdea,
  settleCardState,
} from "../domain/taskCard";
/** Ids accepted from ?open=note&id= and ?open=near&place= links. */
const DEEP_LINK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const nav: { id: View; title: string; Icon: typeof CircleDot }[] = [
  { id: "attention", title: "My life today", Icon: CircleDot },
  { id: "all", title: "All work", Icon: ListTodo },
  { id: "sort", title: "Not set up", Icon: Shuffle },
  { id: "ideas", title: "Front of Mind", Icon: Lightbulb },
  { id: "blocks", title: "Blocks", Icon: Timer },
  { id: "calendar", title: "Calendar", Icon: CalendarDays },
  { id: "review", title: "Still right? · No Why yet", Icon: RefreshCw },
  { id: "near", title: "Near me", Icon: MapPin },
  { id: "imperatives", title: "Imperatives", Icon: Compass },
  { id: "linkcheck", title: "Not linked up", Icon: Link2 },
  { id: "compass-view", title: "Compass view", Icon: Compass },
  { id: "waiting", title: "Waiting & blocked", Icon: Clock3 },
  { id: "projects", title: "Project Outcomes", Icon: Layers3 },
  { id: "weekly", title: "Weekly reset", Icon: RefreshCw },
  { id: "progress", title: "Completed steps", Icon: CheckCheck },
  { id: "matrix", title: "My life matrix", Icon: CircleDot },
  { id: "compass-directory", title: "Pillars & Goals", Icon: Layers3 },
  { id: "time", title: "Time / plans", Icon: Clock3 },
  { id: "settings", title: "Backups & trial", Icon: ShieldCheck },
  { id: "cloud", title: "Server & Compass", Icon: Cloud },
  { id: "sheet", title: "Server sheet", Icon: Table2 },
  { id: "obligations", title: "Obligations", Icon: FileText },
  { id: "journal", title: "Notes / Daily Log", Icon: BookOpen },
  { id: "decisions", title: "Decision Log", Icon: History },
  { id: "evidence", title: "Evidence Feed", Icon: Activity },
  { id: "sites", title: "Site Cards", Icon: Globe },
  { id: "shopping", title: "Lists", Icon: ListChecks },
  { id: "assets", title: "Assets & Upkeep", Icon: Package },
  { id: "work", title: "Work", Icon: Briefcase },
  { id: "pipeline", title: "Work Pipeline", Icon: Layers3 },
  { id: "routine", title: "Routine Runner", Icon: RefreshCw },
  { id: "yearWheel", title: "Year Wheel", Icon: CalendarDays },
  { id: "moveEnergy", title: "Move & Energy", Icon: Activity },
  { id: "weather", title: "Weather / Forecast", Icon: CloudSun },
  { id: "people", title: "People & Follow-ups", Icon: Users },
  {
    id: "credentialRenewals",
    title: "Credential renewal dates",
    Icon: CalendarDays,
  },
  { id: "invoices", title: "Invoices", Icon: FileText },
];
const TAB_ICONS = {
  today: Sun,
  calendar: CalendarDays,
  projects: FolderKanban,
} as const;
interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}
export default function Home() {
  const store = useSharedWorkspace();
  const storeRef = useRef(store);
  storeRef.current = store;
  const pendingAutosavesRef = useRef(new Map<string, PendingTaskAutosave>());
  const autosaveSequenceRef = useRef(0);
  const autosaveWashTimerRef = useRef<number | null>(null);
  // The task the check-in is asking about, left out of Today's list meanwhile.
  const [checkInTaskId, setCheckInTaskId] = useState<string | null>(null);
  const [autosaveWashId, setAutosaveWashId] = useState(0);
  const autosaveCloud: TaskAutosaveCloudState = {
    active: store.cloud.active,
    status: store.cloud.status,
    pending: store.cloud.pending,
    revision: store.cloud.revision,
    lastSyncedAt: store.cloud.lastSyncedAt,
  };
  const taskAutosaveResult = (
    task: Task,
    cloudAtWrite: TaskAutosaveCloudState,
    triggerWash = true
  ): TaskAutosaveSaveResult => {
    if (!cloudAtWrite.active)
      return { accepted: true, task, serverPending: false, ticket: null };
    const ticket: PendingTaskAutosave = {
      token: ++autosaveSequenceRef.current,
      task,
      baseRevision: cloudAtWrite.revision,
      baseLastSyncedAt: cloudAtWrite.lastSyncedAt,
    };
    if (triggerWash) pendingAutosavesRef.current.set(task.id, ticket);
    return { accepted: true, task, serverPending: true, ticket };
  };
  useEffect(() => {
    if (
      !store.cloud.active ||
      store.cloud.status !== "synced" ||
      store.cloud.pending
    )
      return;
    const cloud: TaskAutosaveCloudState = {
      active: store.cloud.active,
      status: store.cloud.status,
      pending: store.cloud.pending,
      revision: store.cloud.revision,
      lastSyncedAt: store.cloud.lastSyncedAt,
    };
    let confirmed = false;
    for (const [taskId, ticket] of pendingAutosavesRef.current) {
      const currentTask = store.workspace.tasks.find(task => task.id === taskId);
      if (isServerConfirmedAutosave(ticket, cloud, currentTask)) {
        pendingAutosavesRef.current.delete(taskId);
        confirmed = true;
      } else if (autosaveSyncAdvanced(ticket, cloud)) {
        // A newer or server-selected version won; do not celebrate a stale draft.
        pendingAutosavesRef.current.delete(taskId);
      }
    }
    if (!confirmed) return;
    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;
    setAutosaveWashId(current => {
      const next = current + 1;
      if (autosaveWashTimerRef.current !== null)
        window.clearTimeout(autosaveWashTimerRef.current);
      autosaveWashTimerRef.current = window.setTimeout(() => {
        setAutosaveWashId(value => (value === next ? 0 : value));
        autosaveWashTimerRef.current = null;
      }, 480);
      return next;
    });
  }, [
    store.cloud.active,
    store.cloud.lastSyncedAt,
    store.cloud.pending,
    store.cloud.revision,
    store.cloud.status,
    store.workspace,
  ]);
  useEffect(
    () => () => {
      if (autosaveWashTimerRef.current !== null)
        window.clearTimeout(autosaveWashTimerRef.current);
    },
    []
  );
  const commandCentreRefreshWaitersRef = useRef<Array<{
    revision: number;
    lastSyncedAt: string | null;
    status: string;
    resolve: () => void;
  }>>([]);
  useEffect(() => {
    const remaining: typeof commandCentreRefreshWaitersRef.current = [];
    for (const waiter of commandCentreRefreshWaitersRef.current) {
      if (
        store.cloud.revision !== waiter.revision ||
        store.cloud.lastSyncedAt !== waiter.lastSyncedAt ||
        store.cloud.status !== waiter.status
      ) {
        waiter.resolve();
      } else {
        remaining.push(waiter);
      }
    }
    commandCentreRefreshWaitersRef.current = remaining;
  }, [store.cloud.revision, store.cloud.lastSyncedAt, store.cloud.status]);
  const voice = useVoice();
  const consentTicket = new URLSearchParams(window.location.search).get(
    "compass_oauth"
  );
  const isConsent =
    !!consentTicket && /^[A-Za-z0-9_-]{32,128}$/.test(consentTicket);
  // The home screen widget opens /?open=board: Calendar on the Board view.
  const [openBoard] = useState(() => new URLSearchParams(window.location.search).get("open") === "board");
  // Tapping a task on the widget opens /?open=task&id=…: that task's card, on Today.
  const [widgetTaskId, setWidgetTaskId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("open") === "task" ? params.get("id") : null;
    return id && /^[A-Za-z0-9:_-]{1,128}$/.test(id) ? id : null;
  });
  // Place reminders (Android v9 and the open page) open /?open=note&id=… (that
  // note in Notes) and /?open=near&place=… (Near me, at that place).
  const [linkNoteId, setLinkNoteId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("open") === "note" ? params.get("id") : null;
    return id && DEEP_LINK_ID.test(id) ? id : null;
  });
  const [linkNearPlace] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("open") !== "near") return null;
    const id = params.get("place");
    return id && DEEP_LINK_ID.test(id) ? id : "";
  });
  // Shared from another app (Android share sheet): kept through sign-in, used once.
  const [shareLost] = useState(() => new URLSearchParams(window.location.search).get("shared") === "lost");
  const [pendingShare, setPendingShare] = useState<PendingShare | null>(() => {
    const fresh = shareFromQuery(window.location.search);
    try {
      if (fresh) {
        window.localStorage.setItem(SHARE_STORE_KEY, JSON.stringify(fresh));
        return fresh;
      }
      return parsePendingShare(window.localStorage.getItem(SHARE_STORE_KEY));
    } catch {
      return fresh;
    }
  });
  const [sharePhoto, setSharePhoto] = useState<File | null>(null);
  const [shareScanFile, setShareScanFile] = useState<File | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!SHARE_QUERY_KEYS.some(k => url.searchParams.has(k))) return;
    for (const k of SHARE_QUERY_KEYS) url.searchParams.delete(k);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // Only on first load: a share is used once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (shareLost && !pendingShare) toast("That share didn't come through. Share it again.");
    if (!pendingShare?.photo) return;
    let alive = true;
    void takeSharedPhoto().then(file => {
      if (!alive) return;
      if (file) setSharePhoto(file);
      else {
        toast("The photo didn't come through. Share it again.");
        try {
          window.localStorage.removeItem(SHARE_STORE_KEY);
        } catch {
          // Nothing kept.
        }
        setPendingShare(null);
      }
    });
    return () => {
      alive = false;
    };
    // Once per share.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingShare?.at]);
  const closeShare = () => {
    try {
      window.localStorage.removeItem(SHARE_STORE_KEY);
    } catch {
      // Nothing kept.
    }
    void clearSharedPhoto();
    setSharePhoto(null);
    setPendingShare(null);
  };
  // Block cues and the "Blocks" shortcut open /?open=blocks.
  const [openBlocks] = useState(() => new URLSearchParams(window.location.search).get("open") === "blocks");
  const [view, setView] = useState<View>(
    openBoard ? "calendar" : openBlocks ? "blocks" : linkNoteId ? "journal" : linkNearPlace !== null ? "near" : "attention"
  );
  useEffect(() => {
    const open = new URLSearchParams(window.location.search).get("open");
    if (!openBoard && !openBlocks && open !== "five" && !widgetTaskId && open !== "note" && open !== "near") return;
    const url = new URL(window.location.href);
    url.searchParams.delete("open");
    url.searchParams.delete("id");
    url.searchParams.delete("place");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // Only on first load: the link is used once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [appearance, setAppearance] = useState<Appearance>(() => readAppearance());
  const [context, setContext] = useState<Context>("anywhere");
  const [minutes, setMinutes] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Task | null>(null);
  const [taskPanelMode, setTaskPanelMode] = useState<"view" | "edit">("view");
  const [orphanOpen, setOrphanOpen] = useState(false);
  // Today redesign (v2.8): Today / Overview switch, intention editor, re-anchor.
  // All work lives folded at the bottom of Today (owner, 1 Dec 2026).
  const [allWorkOpen, setAllWorkOpen] = useState(false);
  const [pendingDeleteCount, setPendingDeleteCount] = useState(0);
  // Claude delete requests waiting for the owner count in Needs attention.
  const pendingOwner = store.cloud.user?.id ?? 0;
  useEffect(() => {
    if (!store.cloud.active || !pendingOwner) {
      setPendingDeleteCount(0);
      return;
    }
    let live = true;
    privateOwnerJSON<{ pending: unknown[] }>(pendingOwner, "/api/steadier/pending-deletes")
      .then(r => live && setPendingDeleteCount(Array.isArray(r.pending) ? r.pending.length : 0))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store.cloud.active, pendingOwner, store.cloud.revision]);
  const [intentionOpen, setIntentionOpen] = useState<false | "type" | "listen">(
    false
  );
  const [reanchorOpen, setReanchorOpen] = useState(false);
  const [capture, setCapture] = useState(false);
  const [captureProjectId, setCaptureProjectId] = useState("");
  const [captureInitialText, setCaptureInitialText] = useState("");
  // Opened from empty time on the Calendar or the day drum: When (and Block) filled in.
  /** The + button: Task · Event · Block on top of capture, and the Event or Block form when picked. */
  const [captureTabs, setCaptureTabs] = useState(false);
  const [calendarAdd, setCalendarAdd] = useState<{ kind: "event" | "block"; carry: AddCarry } | null>(null);
  const [captureAt, setCaptureAt] = useState<{ date: string; time: string | null; minutes?: number | null; zoneId: string | null } | null>(null);
  const [captureInitialNotes, setCaptureInitialNotes] = useState("");
  const [captureLink, setCaptureLink] = useState<ItemLink | null>(null);
  const [captureManualReviewOnly, setCaptureManualReviewOnly] = useState(false);
  const [captureAssetSource, setCaptureAssetSource] = useState<{
    assetId: string;
    kind: "service" | "revisit";
    refId: string;
    templateId: string | null;
  } | null>(null);
  const assetsReadRef = useRef<(() => string) | null>(null);
  const fomReadRef = useRef<(() => string) | null>(null);
  const blocksReadRef = useRef<(() => string) | null>(null);
  /** The Front of Mind item a task draft came from; it leaves the list once the task is saved. */
  const [captureFomSource, setCaptureFomSource] = useState<string | null>(null);
  const [assetFocus, setAssetFocus] = useState<AssetFocus | null>(null);
  const [workFocus, setWorkFocus] = useState<string | null>(null);
  /** A task created from Upkeep due was ticked: ask to log it (owner choice B, 14 Nov). */
  const [upkeepLogTaskId, setUpkeepLogTaskId] = useState<string | null>(null);
  /** A ticked task with a Before and no After: "Add an after photo?" (asked once). */
  const [afterPhotoTaskId, setAfterPhotoTaskId] = useState<string | null>(null);
  const [bannerMarkup, setBannerMarkup] = useState<{ taskId: string; photoId: string } | null>(null);
  const [focusOpen, setFocusOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [screenMenu, setScreenMenu] = useState<"app" | "page" | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const calendarReadRef = useRef<(() => void) | null>(null);
  const weeklyReadRef = useRef<(() => void) | null>(null);
  const listsReadRef = useRef<(() => string) | null>(null);
  /** A list to open on the Lists page (from a "Packing 4/9" chip or a task sheet). */
  const [listFocus, setListFocus] = useState<string | null>(null);
  const lastScreenVoiceError = useRef("");
  // Compass map pages have their own address (#map/<id>) so the phone back
  // button moves between them and an item can be referred to by link.
  const [mapItem, setMapItem] = useState<string | null>(null);
  const [focusProjectId, setFocusProjectId] = useState<string | null>(null);
  const [focusImperativeId, setFocusImperativeId] = useState<string | null>(
    null
  );
  const [focusObligationId, setFocusObligationId] = useState<string | null>(
    null
  );
  const viewBeforeMap = useRef<View>("attention");
  const viewRef = useRef<View>(view);
  viewRef.current = view;
  const tasks = store.workspace.tasks;
  const selectedTask = editing
    ? tasks.find(task => task.id === editing.id) ?? editing
    : null;
  const [sheetWhen, setSheetWhen] = useState(false);
  const openTaskView = (task: Task) => {
    setEditing(task);
    setSheetWhen(false);
    setTaskPanelMode("view");
  };
  /** Today's "Move it": the same sheet, with the When choices open. */
  const openTaskWhen = (task: Task) => {
    setEditing(task);
    setSheetWhen(true);
    setTaskPanelMode("view");
  };
  useEffect(() => {
    if (!widgetTaskId) return;
    const task = tasks.find(t => t.id === widgetTaskId);
    // Wait for the saved workspace to arrive; if the task has gone, just show Today.
    if (task) {
      openTaskView(task);
      setWidgetTaskId(null);
    } else if (store.cloud.status === "synced") {
      setWidgetTaskId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetTaskId, tasks, store.cloud.status]);
  useEffect(() => {
    if (!linkNoteId || store.cloud.status !== "synced") return;
    if (!(store.workspace.dailyLog ?? []).some(n => n.id === linkNoteId)) setLinkNoteId(null);
  }, [linkNoteId, store.workspace.dailyLog, store.cloud.status]);
  const openTaskEditor = (task: Task) => {
    setEditing(task);
    setSheetWhen(false);
    setTaskPanelMode("edit");
  };
  const closeTaskPanel = () => {
    setEditing(null);
    setTaskPanelMode("view");
  };
  const v2Screen = view === "calendar" || view === "attention" || view === "all" || view === "projects" || view === "review" || view === "weekly" || view === "shopping" || view === "assets" || view === "work" || view === "ideas" || view === "imperatives" || view === "linkcheck" || view === "compass-directory" || view === "blocks";
  const v2Page = view === "calendar" ? "calendar" : view === "all" || view === "projects" ? "all" : view === "review" || view === "weekly" || view === "shopping" || view === "assets" || view === "work" || view === "ideas" || view === "imperatives" || view === "linkcheck" || view === "compass-directory" || view === "blocks" ? "plain" : "today";
  const changeAppearance = (next: Appearance) => {
    setAppearance(next);
    persistAppearance(next);
    applyAppearance(document.documentElement, next);
  };
  const focused = tasks.find(t => t.id === store.workspace.focus?.taskId);
  useEffect(() => {
    if (!v2Screen || !voice.error || lastScreenVoiceError.current === voice.error) return;
    lastScreenVoiceError.current = voice.error;
    toast.error(voice.error, { duration: 3200 });
  }, [v2Screen, voice.error]);
  useEffect(() => {
    if (!mobileMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenu(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileMenu]);
  const navigate = (target: View) => {
    // All work is a folded section at the bottom of Today now: open it there.
    // The Compass map is the Pillars & Goals board now (10 Dec 2026).
    const v: View = target === "all" ? "attention" : target === "map" ? "compass-directory" : target;
    if (target === "all") {
      setAllWorkOpen(true);
      window.setTimeout(() => document.getElementById("all-work")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
    if (window.location.hash.startsWith("#map")) {
      // Leave the map with a new history entry so Back returns to the page.
      window.history.pushState(
        null,
        "",
        window.location.pathname + window.location.search
      );
      setMapItem(null);
    }
    if (v !== "obligations") setFocusObligationId(null);
    setView(v);
    setSearch("");
    setFilter("");
    setMobileMenu(false);
    setScreenMenu(null);
  };
  const openGoal = (id: string) => {
    if (viewRef.current !== "map") viewBeforeMap.current = viewRef.current;
    if (window.location.hash !== `#map/${id}`)
      window.location.hash = `map/${id}`;
    setView("map");
    setMapItem(id);
    setMobileMenu(false);
  };
  const openProjectById = (id: string) => {
    setFocusProjectId(id);
    navigate("projects");
  };
  const openImperativeById = (id: string) => {
    setFocusImperativeId(id);
    navigate("imperatives");
  };
  const openObligationById = (id: string) => {
    navigate("obligations");
    setFocusObligationId(id);
  };
  useEffect(() => {
    const sync = () => {
      const m = /^#map(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(
        window.location.hash
      );
      if (m && !m[1]) {
        // An old #map link: the board.
        setMapItem(null);
        setView("compass-directory");
        setMobileMenu(false);
      } else if (m) {
        if (viewRef.current !== "map") viewBeforeMap.current = viewRef.current;
        setView("map");
        setMapItem(m[1]);
        setMobileMenu(false);
      } else if (viewRef.current === "map") {
        setMapItem(null);
        setView(
          viewBeforeMap.current === "map" ? "attention" : viewBeforeMap.current
        );
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  const openAll = (f = "") => {
    navigate("all");
    setFilter(f);
  };
  useEffect(() => {
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    const onNetwork = () => setOnline(navigator.onLine);
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
    };
  }, []);
  // Derived dates should refresh if the app remains open across local midnight.
  const [, setClock] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setClock(n => n + 1), 60000);
    return () => clearInterval(i);
  }, []);
  const now = today();
  const todayCalendar = useMemo(
    () => buildCalendar(tasks, store.workspace.projects, [now], now)[0],
    [tasks, store.workspace.projects, now]
  );
  const todayPillarCount = pillarStrip(store.workspace, now).slots.filter(
    slot => slot.kind === "pillar"
  ).length;
  const topbarDate = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Adelaide",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date()).replace(/,/g, "");
  const lastSyncedLabel = store.cloud.lastSyncedAt
    ? new Intl.DateTimeFormat("en-AU", {
        timeZone: "Australia/Adelaide",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(store.cloud.lastSyncedAt))
    : "";
  const topbarConnectionText = store.cloud.previewing
    ? "Updating…"
    : !online || store.cloud.status === "offline"
    ? `Offline${lastSyncedLabel ? ` · synced ${lastSyncedLabel}` : ""}`
    : !store.cloud.active
      ? "Local only"
      : store.cloud.status === "synced"
        ? `Connected · synced ${lastSyncedLabel || "just now"}`
        : store.cloud.status === "saving"
          ? `Saving${lastSyncedLabel ? ` · synced ${lastSyncedLabel}` : ""}`
          : store.cloud.status === "loading"
            ? "Connecting"
              : store.cloud.status === "conflict"
                ? "Needs review"
                : "Connection issue";
  const topbarSyncText = store.cloud.previewing
    ? "updating…"
    : !online || store.cloud.status === "offline"
    ? `Offline · ${lastSyncedLabel ? `synced ${lastSyncedLabel}` : "not synced yet"}`
    : !store.cloud.active
      ? "Local only"
      : store.cloud.status === "synced"
        ? `synced ${lastSyncedLabel || "just now"}`
        : store.cloud.status === "saving"
          ? `saving${lastSyncedLabel ? ` · synced ${lastSyncedLabel}` : ""}`
          : store.cloud.status === "loading"
            ? "connecting"
            : store.cloud.status === "conflict"
              ? "needs review"
              : "connection issue";
  const topbarConnectionTone = !online || store.cloud.status === "offline"
    ? "offline"
    : store.cloud.active && store.cloud.status === "synced"
      ? "connected"
      : store.cloud.status === "saving"
        ? "saving"
        : "offline";
  const liveResult = useMemo(
    () =>
      attention(tasks, {
        context,
        minutes,
        now,
        matrixWeights: store.workspace.matrixWeights,
      }),
    [tasks, context, minutes, now, store.workspace.matrixWeights]
  );
  // One of four states per open task, shared by every screen (display only).
  const kinds = useMemo(
    () => kindContext(store.workspace, liveResult, now),
    [store.workspace, liveResult, now]
  );
  const statusMarkData = useMemo(
    () => ({
      ...createStatusMarkData({
        projects: store.workspace.projects,
        goals: store.workspace.goals,
        imperatives: store.workspace.imperatives,
      }),
      lastWeeklyReviewDate: latestWeeklyReviewDate({
        reviews: store.workspace.reviews,
        trial: store.workspace.trial,
      }),
    }),
    [
      store.workspace.projects,
      store.workspace.goals,
      store.workspace.imperatives,
      store.workspace.reviews,
      store.workspace.trial.lastReviewAt,
    ]
  );
  const kindValue = useMemo(
    () => ({ ctx: kinds, tasks, statusMarkData, appearance }),
    [kinds, tasks, statusMarkData, appearance]
  );
  // Reopening with work in progress: land on the Now card.
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || store.readOnly || !focused) return;
    landed.current = true;
    if (viewRef.current !== "attention") return;
    window.setTimeout(
      () =>
        document
          .getElementById("today-now")
          ?.scrollIntoView({ block: "start" }),
      120
    );
  }, [focused, store.readOnly]);
  useFocusTones(
    store.workspace.focus,
    focused ?? null,
    !!store.canTickFocus && !store.cloud.remoteFocus,
    voice
  );
  useFocusTimeLog(
    store.workspace.focus,
    !!store.canTickFocus && !store.cloud.remoteFocus,
    !!focused && focused.state !== "done",
    store.mutate
  );
  useBlockSounds(store.workspace, voice);
  useReminders(tasks, voice, taskId => {
    const task = store.workspace.tasks.find(t => t.id === taskId);
    if (task) openTaskView(task);
  });
  // Location reminders while open (v2.7); off until switched on in Near me.
  const location = useLocationReminders(
    placeRemindersOn(store.workspace) ? placesOf(store.workspace) : [],
    tasks,
    store.workspace.dailyLog ?? [],
    voice,
    target => {
      if (target.kind === "task") {
        const task = store.workspace.tasks.find(t => t.id === target.id);
        if (task) openTaskView(task);
        return;
      }
      if (target.kind === "note") {
        setLinkNoteId(target.id);
        navigate("journal");
        return;
      }
      // Several things at a place: Near me, at that place.
      setManualPlaceId(target.id);
      navigate("near");
    }
  );
  // The Android app's location set-up returns /?background=on|off|denied|nokey.
  const [backgroundReply] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("background");
    return value && /^(on|off|denied|nokey|noplay)$/.test(value) ? value : null;
  });
  useEffect(() => {
    if (!backgroundReply) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("background");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setView("near");
    if (backgroundReply === "on") {
      location.setBackground("on");
      toast("Place reminders now work with Steadier closed.");
    } else {
      location.setBackground("off");
      toast(
        backgroundReply === "off"
          ? "Place reminders with Steadier closed are off."
          : backgroundReply === "nokey"
            ? "Connect the home screen widget first (Backups & trial), then try again."
            : backgroundReply === "noplay"
              ? "This phone can't watch places in the background (Google Play services is missing)."
              : "Location wasn't allowed all the time, so reminders work only while Steadier is open."
      );
    }
    // Only on first load: the reply is used once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [manualPlaceId, setManualPlaceId] = useState<string | null>(linkNearPlace || null);
  useEffect(() => {
    const focus = store.workspace.focus;
    const generation = store.generation;
    if (isConsent || !focus?.running || !focused || !store.canTickFocus) return;
    const tick = () => {
      const elapsed = Math.floor((Date.now() - focus.updatedAt) / 1000);
      if (elapsed < 1) return;
      const remaining = Math.max(0, focus.remaining - elapsed);
      store.saveFocus(
        {
          ...focus,
          remaining,
          running: remaining > 0,
          updatedAt: Date.now(),
        },
        generation
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [
    store.workspace.focus,
    focused,
    store.saveFocus,
    store.generation,
    store.canTickFocus,
    isConsent,
  ]);
  const allowed = () => {
    if (store.readOnly) {
      toast.error(
        store.cloud.active
          ? "Shared data is loading or needs recovery. Open Server & Compass before changing it."
          : "This saved workspace could not be read. It is protected from overwrite."
      );
      return false;
    }
    return true;
  };
  const allowedRef = useRef(allowed);
  allowedRef.current = allowed;
  const photoGetWorkspace = useCallback(() => storeRef.current.workspace, []);
  const photoMutate = useCallback(
    (change: (w: Workspace) => Workspace) => Boolean(storeRef.current.mutate(change)),
    []
  );
  const photoAllowed = useCallback(() => allowedRef.current(), []);
  const photoDescribeState = useCallback(() => {
    const current = storeRef.current;
    return [current.cloud.status, current.readOnly ? "read-only" : "", current.cloud.error].filter(Boolean).join(" · ").slice(0, 150);
  }, []);
  const photoActions = usePhotoActions({
    getWorkspace: photoGetWorkspace,
    mutate: photoMutate,
    allowed: photoAllowed,
    describeState: photoDescribeState,
  });
  // Capture to a project: start, switch and end a session (kept with the workspace).
  const sessionProject = captureSessionProject(store.workspace);
  const startSession = (projectId: string): boolean => {
    if (!allowed()) return false;
    const target = store.workspace.projects.find(p => p.id === projectId);
    if (!target) return false;
    const switching = Boolean(store.workspace.captureSession);
    const ok = Boolean(store.mutate(w => startCaptureSession(w, projectId, adelaideTimestamp())));
    if (ok) toast.success(switching ? `Now capturing to ${target.title}.` : `Capturing to ${target.title}.`);
    return ok;
  };
  const endSession = (): boolean => {
    if (!allowed()) return false;
    const project = captureSessionProject(store.workspace);
    const count = sessionTaskCount(store.workspace);
    const ok = Boolean(store.mutate(endCaptureSession));
    if (ok && project) toast.success(endSpeech(project.title, count));
    return ok;
  };
  // Task card: apply one change to a saved task, settled against its dots.
  const applyCard = (taskId: string, change: CardChange): boolean => {
    if (!allowed()) return false;
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(t => (t.id === taskId ? settleCardState(change(t, w.tasks), w.tasks) : t)),
    }));
    if (!accepted) toast.error("That was not saved. Check sync and try again.");
    return Boolean(accepted);
  };
  /** Capture's "Idea" saves to Front of Mind (replaces any task this draft had autosaved). */
  const addToFrontOfMind = (text: string, notes: string, replacesTaskId: string | null): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    const id = newFrontOfMindId();
    let added = false;
    const accepted = store.mutate(w => {
      const base = replacesTaskId ? { ...w, tasks: w.tasks.filter(t => t.id !== replacesTaskId) } : w;
      const next = addFrontOfMind(base, id, text, stamp, { notes });
      added = next !== base;
      return added ? next : w;
    });
    if (!accepted || !added) {
      toast.error("That was not saved to Front of Mind. Check sync and try again.");
      return false;
    }
    toast.success("Saved to Front of Mind.");
    return true;
  };
  /** Make it a task: the usual unsaved draft with the wording filled in. */
  const openFrontOfMindTask = (item: FrontOfMindItem) => {
    const projectId = item.projectId && store.workspace.projects.some(p => p.id === item.projectId) ? item.projectId : "";
    openCapture(false, projectId, item.text, [item.notes, `From Front of Mind (added ${item.createdAt.slice(0, 10)}).`].filter(Boolean).join("\n\n"), true, null);
    setCaptureFomSource(item.id);
    setCaptureLink(item.link ?? null);
  };
  const saveEvidence = (input: EvidenceInput): boolean => {
    if (!allowed()) return false;
    const id = createEvidenceId();
    const accepted = store.mutate(w =>
      appendEvidenceEntry(w, input, adelaideTimestamp(), id)
    );
    if (!accepted) {
      toast.error("Evidence was not saved. Check sync and try again.");
      return false;
    }
    toast.success("Evidence saved to this workspace.");
    return true;
  };
  const clearLinkNote = useCallback(() => setLinkNoteId(null), []);
  const saveDailyLog = useCallback(
    (entries: DailyLogEntry[]) => store.mutate(w => ({ ...w, dailyLog: entries })),
    [store.mutate]
  );
  const deleteEvidence = (id: string): boolean => {
    if (!allowed()) return false;
    const accepted = store.mutate(w => removeEvidenceEntry(w, id));
    if (!accepted) {
      toast.error("Evidence was not deleted. Check sync and try again.");
      return false;
    }
    return true;
  };
  const saveSiteCard = (input: SiteCardInput, id: string | null): boolean => {
    if (!allowed()) return false;
    const accepted = store.mutate(w =>
      saveSiteCardRecord(w, input, id, adelaideTimestamp())
    );
    if (!accepted) {
      toast.error("Site card was not saved. Check sync and try again.");
      return false;
    }
    toast.success(id ? "Site card updated." : "Site card saved.");
    return true;
  };
  const changeSiteCardStatus = (
    id: string,
    status: "active" | "archived"
  ): boolean => {
    if (!allowed()) return false;
    const accepted = store.mutate(w =>
      setSiteCardStatusRecord(w, id, status, adelaideTimestamp())
    );
    if (!accepted) {
      toast.error("Site card status was not saved. Check sync and try again.");
      return false;
    }
    return true;
  };
  const toggleRoutineChecklist = (
    taskId: string,
    itemId: string,
    checked: boolean
  ): boolean => {
    if (!allowed()) return false;
    let changed = false;
    const accepted = store.mutate(w => {
      const nextTasks = setRoutineChecklistItem(
        w.tasks,
        taskId,
        itemId,
        checked
      );
      if (nextTasks === w.tasks) return w;
      changed = true;
      return { ...w, tasks: nextTasks };
    });
    if (!accepted || !changed) {
      toast.error("Routine step was not saved. Check sync and try again.");
      return false;
    }
    return true;
  };
  const updateSuggestedSubtask = (
    id: string,
    expectedParentId: string,
    action: "confirm" | "dismiss"
  ): boolean => {
    if (!allowed()) return false;
    let changed = false;
    const accepted = store.mutate(w => {
      const child = w.tasks.find(task => task.id === id);
      if (
        !child?.parent?.suggested ||
        child.parent.id !== expectedParentId ||
        !w.tasks.some(task => task.id === expectedParentId)
      )
        return w;
      const nextTasks = action === "confirm"
        ? confirmTaskParent(w.tasks, id)
        : rejectTaskParent(w.tasks, id);
      if (nextTasks === w.tasks) return w;
      changed = true;
      return { ...w, tasks: nextTasks };
    });
    if (!accepted || !changed) {
      toast.error("This suggestion changed or was not saved. Reopen the task view and check sync.");
      return false;
    }
    toast.success(
      action === "confirm"
        ? "Suggested subtask confirmed."
        : "Suggestion dismissed; the task remains in All work."
    );
    return true;
  };
  const confirmAllSuggestedSubtasks = (parentId: string): boolean => {
    if (!allowed()) return false;
    let confirmed = 0;
    const accepted = store.mutate(w => {
      if (!w.tasks.some(task => task.id === parentId)) return w;
      const pending = childrenOf(w.tasks, parentId).filter(
        child => child.parent?.suggested
      );
      if (!pending.length) return w;
      const nextTasks = pending.reduce(
        (current, child) => confirmTaskParent(current, child.id),
        w.tasks
      );
      if (nextTasks === w.tasks) return w;
      confirmed = pending.length;
      return { ...w, tasks: nextTasks };
    });
    if (!accepted || !confirmed) {
      toast.error("No pending subtask suggestions were confirmed. Reopen the task view and check sync.");
      return false;
    }
    toast.success(`Confirmed ${confirmed} suggested subtask${confirmed === 1 ? "" : "s"}.`);
    return true;
  };
  const requestFocusHere = () => store.cloud.takeFocusHere();
  const reopenDoneTask = (id: string) => {
    if (!allowed()) return false;
    const current = storeRef.current.workspace.tasks.find(task => task.id === id);
    if (!current || current.state !== "done") {
      toast.error("This task is no longer marked done. Refresh the task view and check sync.");
      return false;
    }
    let reopened = false;
    const accepted = store.mutate(workspace => {
      const nextTasks = reopenTaskOccurrence(workspace.tasks, id);
      if (nextTasks === workspace.tasks) return workspace;
      reopened = true;
      return { ...workspace, tasks: nextTasks };
    });
    if (!accepted || !reopened) {
      toast.error("The task was not reopened. It remains done; check sync and try again.");
      return false;
    }
    toast.success(
      repeatRuleOf(current)
        ? "This occurrence is open again. Its next occurrence remains scheduled."
        : "Task reopened."
    );
    return true;
  };
  const done = (
    id: string,
    updated?: Task,
    stayOpen = false,
    completeOnly = false
  ) => {
    if (!allowed()) return false;
    const task = updated || tasks.find(t => t.id === id);
    if (!task || task.state === "done") return false;
    const openBelow = openSubtasks(store.workspace.tasks, id);
    let finishSubtasks = false;
    if (openBelow.length && !completeOnly) {
      const prompt = `“${task.title}” has ${openBelow.length} open subtask${openBelow.length === 1 ? "" : "s"}.\n\nOK: finish ${openBelow.length === 1 ? "it" : "them"} too.\nCancel: finish only this task and keep the subtasks open.`;
      voice.read(
        `${task.title} has ${openBelow.length} open subtask${openBelow.length === 1 ? "" : "s"}. Finish them too?`
      );
      finishSubtasks = window.confirm(prompt);
    }
    if (updated && editing?.id === id) {
      const current = store.workspace.tasks.find(t => t.id === id);
      if (JSON.stringify(current) !== JSON.stringify(editing)) {
        toast.error(
          "This responsibility changed while its draft was open. Keep or copy your draft, then reopen the updated version."
        );
        return false;
      }
    }
    const completedAt = adelaideTimestamp();
    const windowNote = flexibleCompletionNote(
      task.schedule,
      completedAt.slice(0, 10)
    );
    const accepted = store.mutate(w => {
      const nextTasks = completeTaskTree(
        updated
          ? w.tasks.map(t =>
              t.id === id
                ? updateTask(t, updated, "Saved completion evidence")
                : t
            )
          : w.tasks,
        id,
        finishSubtasks
      );
      const focusedAfter = w.focus
        ? nextTasks.find(t => t.id === w.focus?.taskId)
        : undefined;
      const selectedNext = w.nextThing?.taskId
        ? nextTasks.find(t => t.id === w.nextThing?.taskId)
        : undefined;
      const keepTimer = Boolean(
        w.focus?.continueAfterDone && focusedAfter?.state === "done"
      );
      return {
        ...w,
        tasks: nextTasks,
        nextThing:
          w.nextThing?.taskId === id || selectedNext?.state === "done"
            ? null
            : w.nextThing ?? null,
        projects: w.projects.map(p =>
          p.id === task.projectId
            ? {
                ...p,
                updatedAt: completedAt,
                progress: [
                  ...p.progress,
                  {
                    at: completedAt,
                    text:
                      (task.progressEvidence ||
                        `Completed step: ${task.title}`) +
                      (windowNote?.status === "late"
                        ? " (completed late, after its window closed)"
                        : ""),
                  },
                ],
              }
            : p
        ),
        focus:
          focusedAfter?.state === "done" && !keepTimer
            ? null
            : w.focus ?? null,
      };
    });
    if (!accepted) {
      toast.error(
        "This change was not saved. Check sync or take focus explicitly on this device first."
      );
      return false;
    }
    if (store.workspace.focus?.taskId === id) {
      setFocusOpen(!!store.workspace.focus.continueAfterDone);
    }
    if (upkeepForTask(store.workspace, id)) {
      // The task sheet is modal; close it so the question can be answered.
      // One sheet: it also holds the optional After photo.
      closeTaskPanel();
      setTimeout(() => setUpkeepLogTaskId(id), 0);
    } else if (wantsAfterPhoto(storeRef.current.workspace.tasks.find(t => t.id === id))) {
      closeTaskPanel();
      storeRef.current.mutate(w => markAfterPromptAsked(w, id, adelaideTimestamp()));
      setTimeout(() => setAfterPhotoTaskId(id), 0);
    }
    if (!stayOpen) setEditing(null);
    // Finished the last open subtask: gently offer to finish the parent.
    const parent = parentOf(store.workspace.tasks, task);
    if (
      parent &&
      parent.state !== "done" &&
      openSubtasks(store.workspace.tasks, parent.id).length === 0
    ) {
      voice.read(`Every subtask of ${parent.title} is done. Finish it too?`);
      toast.success(`Every subtask of “${parent.title}” is done.`, {
        action: { label: "Finish it", onClick: () => done(parent.id) },
        duration: 10000,
      });
      return true;
    }
    if (windowNote) {
      toast.success(
        windowNote.status === "late"
          ? `Marked done (completed late). ${repeatRuleOf(task) ? "Next one created." : ""}`.trim()
          : `Marked done for this window. ${repeatRuleOf(task) ? "Next one created." : ""}`.trim(),
        {
          action: {
            label: "Undo",
            onClick: () => {
              if (!store.canUndo) return;
              store.undo();
              toast("Last change undone.");
            },
          },
          duration: 10000,
        }
      );
      return true;
    }
    toast.success(
      task && repeatRuleOf(task)
        ? `Completed. Next one: ${describeRepeat(repeatRuleOf(task)).toLowerCase()}.`
        : finishSubtasks
          ? `Completed with ${openBelow.length} subtask${openBelow.length === 1 ? "" : "s"}.`
          : "One responsibility moved forward."
    );
    return true;
  };
  const commandCentreWorkspaceFor = async (
    kind: "task" | "project" | "imperative",
    id: string,
    expectedUpdatedAt: string,
    expectedRevision: number,
    writeRequired = false
  ): Promise<Workspace | null> => {
    let current = storeRef.current;
    if (writeRequired && current.readOnly) {
      allowed();
      return null;
    }
    if (current.cloud.active) {
      const previousRevision = current.cloud.revision;
      const previousLastSyncedAt = current.cloud.lastSyncedAt;
      const previousStatus = current.cloud.status;
      const refreshed = await current.cloud.retry();
      if (!refreshed) {
        toast.error(
          "I couldn't refresh Steadier, so this check-in wasn't changed. Check sync and try again."
        );
        return null;
      }
      // Wait for the hook's post-refresh render before checking the question's
      // revision and updatedAt; do not rely on a guessed timeout.
      current = storeRef.current;
      if (
        current.cloud.revision === previousRevision &&
        current.cloud.lastSyncedAt === previousLastSyncedAt &&
        current.cloud.status === previousStatus
      ) {
        await new Promise<void>(resolve => {
          commandCentreRefreshWaitersRef.current.push({
            revision: previousRevision,
            lastSyncedAt: previousLastSyncedAt,
            status: previousStatus,
            resolve,
          });
        });
        current = storeRef.current;
      }
    }
    if (current.cloud.revision !== expectedRevision) {
      toast.message(
        "Steadier changed since this question was shown. The workspace is refreshed; review the current item before answering."
      );
      return null;
    }
    if (writeRequired && current.cloud.pending) {
      toast.message(
        "A Steadier change is still syncing. Nothing was changed here; wait for sync and tap again."
      );
      return null;
    }
    const record =
      kind === "task"
        ? current.workspace.tasks.find(item => item.id === id)
        : kind === "project"
          ? current.workspace.projects.find(item => item.id === id)
          : current.workspace.imperatives.find(item => item.id === id);
    if (!record || record.updatedAt !== expectedUpdatedAt) {
      toast.message(
        "This item changed after the check-in was built. Steadier has refreshed; review the latest version before answering."
      );
      if (current.cloud.active) void current.cloud.retry();
      return null;
    }
    return current.workspace;
  };
  const commandCentreOpenTask = async (
    id: string,
    expectedUpdatedAt: string,
    expectedRevision: number
  ): Promise<boolean> => {
    const workspace = await commandCentreWorkspaceFor(
      "task",
      id,
      expectedUpdatedAt,
      expectedRevision
    );
    const task = workspace?.tasks.find(item => item.id === id);
    if (!task) return false;
    openTaskView(task);
    return true;
  };
  const commandCentreCompleteTask = async (
    id: string,
    expectedUpdatedAt: string,
    expectedRevision: number
  ): Promise<boolean> => {
    const workspace = await commandCentreWorkspaceFor(
      "task",
      id,
      expectedUpdatedAt,
      expectedRevision,
      true
    );
    const task = workspace?.tasks.find(item => item.id === id);
    if (!task || task.state === "done") return false;
    return done(task.id);
  };
  const commandCentreOpenProject = async (
    id: string,
    expectedUpdatedAt: string,
    expectedRevision: number
  ): Promise<boolean> => {
    const workspace = await commandCentreWorkspaceFor(
      "project",
      id,
      expectedUpdatedAt,
      expectedRevision
    );
    if (!workspace?.projects.some(item => item.id === id)) return false;
    openProjectById(id);
    return true;
  };
  const commandCentreOpenImperative = async (
    id: string,
    expectedUpdatedAt: string,
    expectedRevision: number
  ): Promise<boolean> => {
    const workspace = await commandCentreWorkspaceFor(
      "imperative",
      id,
      expectedUpdatedAt,
      expectedRevision
    );
    if (!workspace?.imperatives.some(item => item.id === id)) return false;
    openImperativeById(id);
    return true;
  };
  // Finished early: the block is shortened to end now, then completed.
  // Repeating tasks keep their usual length for the next occurrence.
  const finishEarly = (task: Task) => {
    if (!allowed()) return false;
    const clock = adelaideClock();
    const s = task.schedule;
    if (s.time && s.date === clock.date && !repeatRuleOf(task)) {
      const startAt = timeToMinutes(s.time);
      const used = Math.max(5, clock.minutes - startAt);
      if (used < slotMinutes(task)) {
        const ok = store.mutate(w => ({
          ...w,
          tasks: w.tasks.map(t =>
            t.id === task.id
              ? updateTask(
                  t,
                  { schedule: { ...t.schedule, minutes: used } },
                  `Finished early: block shortened to end at ${formatTime(minutesToTime(startAt + used))}`
                )
              : t
          ),
        }));
        if (ok === false) {
          toast.error("That was not saved. Check sync and try again.");
          return false;
        }
      }
    }
    return done(task.id);
  };
  // The owner confirms a suggested home (from Steadier, Claude or ChatGPT).
  const confirmHome = (task: Task) => {
    if (!allowed()) return;
    const stamp = adelaideTimestamp();
    const ok = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(t =>
        t.id === task.id
          ? {
              ...confirmPlacement(t),
              updatedAt: stamp,
              history: [
                ...t.history,
                { at: stamp, text: "Confirmed the suggested placement." },
              ],
            }
          : t
      ),
    }));
    if (ok === false)
      toast.error("That was not saved. Check sync and try again.");
    else toast.success(`Confirmed: ${task.title}.`);
  };
  // Book a time / Just the day from the Pool or a Next thing suggestion (10 Dec).
  const bookTask = (taskId: string, choice: BookChoice): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    let title = "";
    const accepted = store.mutate(w => {
      const task = w.tasks.find(item => item.id === taskId);
      if (!task) return w;
      title = task.title;
      return { ...w, tasks: w.tasks.map(item => (item.id === taskId ? applyBooking(item, choice, stamp) : item)) };
    });
    if (!accepted || !title) return false;
    const day = choice.date === today() ? "Today" : friendlyDate(choice.date, today());
    toast.success(
      choice.time ? `Booked: ${title} · ${day} ${formatTime(choice.time)}` : `${title} · ${day}, any time`,
      {
        action: {
          label: "Undo",
          onClick: () => {
            if (!store.canUndo) return;
            store.undo();
            toast("Last change undone.");
          },
        },
        duration: 10000,
      }
    );
    return true;
  };
  /** Says what just happened, with Undo. */
  const undoToast = (message: string) =>
    toast.success(message, {
      action: {
        label: "Undo",
        onClick: () => {
          // The latest store: this one was made before the change was saved.
          if (storeRef.current.undo()) toast("Last change undone.");
          else toast.error("That could not be undone.");
        },
      },
      duration: 10000,
    });
  /** Not this week / Not this time: this occurrence goes, the series stays. */
  const skipThis = (taskId: string): boolean => {
    if (!allowed()) return false;
    let message = "";
    const accepted = store.mutate(w => {
      const task = w.tasks.find(t => t.id === taskId);
      const skipped = task ? skipThisOne(task, today()) : null;
      if (!skipped) return w;
      message = skipped.message;
      return { ...w, tasks: w.tasks.map(t => (t.id === taskId ? skipped.task : t)) };
    });
    if (!accepted || !message) {
      toast.error("That was not saved. Check sync and try again.");
      return false;
    }
    undoToast(message);
    return true;
  };
  const chooseNextThing = (
    taskId: string,
    when: string,
    doAction: string
  ): boolean => {
    if (!allowed()) return false;
    const cleanWhen = when.trim();
    const cleanDo = doAction.trim();
    if (!cleanWhen || cleanWhen.length > 300 || !cleanDo || cleanDo.length > 500) {
      toast.error("Add a short WHEN trigger and one small physical DO action.");
      return false;
    }
    const stamp = adelaideTimestamp();
    let error = "";
    const accepted = store.mutate(w => {
      const task = w.tasks.find(item => item.id === taskId);
      if (
        !task ||
        !poolTasks(w.tasks, today(), adelaideClock().minutes).some(item => item.id === taskId)
      ) {
        error = "That task is no longer available in the pool.";
        return w;
      }
      const needsTaskUpdate =
        task.nextAction.trim() !== cleanDo || task.state === "inbox";
      const nextTasks = !needsTaskUpdate
        ? w.tasks
        : w.tasks.map(item =>
            item.id === taskId
              ? updateTask(
                  item,
                  {
                    nextAction: cleanDo,
                    ...(item.state === "inbox" ? { state: "ready" as const } : {}),
                  },
                  "Set the small DO action for today's Next thing"
                )
              : item
          );
      const next = setWorkspaceNextThing(
        { ...w, tasks: nextTasks },
        taskId,
        cleanWhen,
        today(),
        stamp
      );
      if (next === w) error = "That task could not be selected as today's Next thing.";
      return next;
    });
    if (!accepted || error) {
      toast.error(error || "That choice was not saved. Check sync and try again.");
      return false;
    }
    toast.success("Next thing saved. The task remains untimed.");
    return true;
  };
  const notNow = (taskId: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(task => task.id === taskId ? recordNotNow(task, stamp) : task),
      nextThing: w.nextThing?.taskId === taskId ? null : w.nextThing,
      focus: w.focus?.taskId === taskId ? null : w.focus,
    }));
    if (!accepted) {
      toast.error("That task was not returned to the pool. Check sync and try again.");
      return false;
    }
    setFocusOpen(false);
    toast("Returned to the untimed pool. No penalty.");
    return true;
  };
  const stillOn = (taskId: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(task => task.id === taskId ? markStillOn(task, stamp) : task),
    }));
    if (!accepted) {
      toast.error("That decision was not saved. Check sync and try again.");
      return false;
    }
    toast.success("Still on. Pass-over count reset.");
    return true;
  };
  const dropFromPool = (taskId: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(task => task.id === taskId ? markDropped(task, stamp) : task),
      nextThing: w.nextThing?.taskId === taskId ? null : w.nextThing,
      focus: w.focus?.taskId === taskId ? null : w.focus,
    }));
    if (!accepted) {
      toast.error("The Dropped decision was not saved. Check sync and try again.");
      return false;
    }
    setFocusOpen(false);
    toast.success("Dropped — kept in All Work, not deleted.");
    return true;
  };
  const reopenDropped = (taskId: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(task => task.id === taskId ? reconsiderDropped(task, stamp) : task),
    }));
    if (!accepted) {
      toast.error("That decision was not reopened. Check sync and try again.");
      return false;
    }
    toast.success("Task returned to the untimed pool.");
    return true;
  };
  const newSubtask = (parentId: string, title: string): string | null => {
    if (!allowed()) return "Not saved.";
    let error: string | null = null;
    const accepted = store.mutate(w => {
      const r = addSubtask(w.tasks, parentId, title);
      error = r.error;
      return r.error ? w : { ...w, tasks: r.tasks };
    });
    if (error) return error;
    if (!accepted)
      return "That subtask was not saved. Check sync and try again.";
    toast.success(`Subtask added: ${title.trim()}.`);
    return null;
  };
  const deleteSubtask = (id: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    let removedTitle: string | null = null;
    let removedWasFocused = false;
    const accepted = store.mutate(w => {
      const result = removeTaskAndReleaseChildren(w.tasks, id, stamp);
      if (!result.removed || result.removed.parent?.id !== editing?.id) return w;
      removedTitle = result.removed.title;
      removedWasFocused = w.focus?.taskId === id;
      return clearNextThingForTask({
        ...w,
        tasks: result.tasks,
        focus: removedWasFocused ? null : w.focus,
        intention:
          w.intention?.taskId === id
            ? { ...w.intention, taskId: null }
            : w.intention,
      }, id);
    });
    if (!accepted) {
      toast.error("The subtask was not deleted. Check sync and try again.");
      return false;
    }
    if (!removedTitle) {
      toast.error("That subtask is no longer in this task's Subtasks list.");
      return false;
    }
    if (removedWasFocused) setFocusOpen(false);
    toast.success(`Deleted subtask: ${removedTitle}.`);
    return true;
  };
  /** ⋮ › Delete… on the task sheet (after its confirm). Subtasks stay, as tasks of their own. */
  const deleteTask = (id: string): boolean => {
    if (!allowed()) return false;
    const stamp = adelaideTimestamp();
    let removedTitle: string | null = null;
    let removedWasFocused = false;
    const accepted = store.mutate(w => {
      const result = removeTaskAndReleaseChildren(w.tasks, id, stamp);
      if (!result.removed) return w;
      removedTitle = result.removed.title;
      removedWasFocused = w.focus?.taskId === id;
      return clearNextThingForTask({
        ...w,
        tasks: result.tasks,
        focus: removedWasFocused ? null : w.focus,
        intention: w.intention?.taskId === id ? { ...w.intention, taskId: null } : w.intention,
      }, id);
    });
    if (!accepted || !removedTitle) {
      toast.error("That task was not deleted. Check sync and try again.");
      return false;
    }
    if (removedWasFocused) setFocusOpen(false);
    toast.success(`Deleted: ${removedTitle}. Undo is in the ⋮ menu or the top bar.`);
    return true;
  };
  const reorderSubtasks = (parentId: string, orderedIds: string[]): boolean => {
    if (!allowed()) return false;
    const accepted = store.mutate(w => ({ ...w, tasks: reorderChildren(w.tasks, parentId, orderedIds) }));
    if (!accepted) toast.error("The new order was not saved. Check sync and try again.");
    return Boolean(accepted);
  };
  const defer = (id: string) => {
    if (!allowed()) return false;
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(t =>
        t.id === id
          ? updateTask(
              t,
              { deferredUntil: addDays(today(), 1) },
              "Set aside until tomorrow"
            )
          : t
      ),
      focus: w.focus?.taskId === id ? null : w.focus,
    }));
    if (!accepted) {
      toast.error(
        "This change was not saved. Check sync or take focus explicitly on this device first."
      );
      return false;
    }
    setFocusOpen(false);
    toast("Set aside until tomorrow. Still visible in All work.");
    return true;
  };
  const start = (
    task: Task,
    silent = false,
    bookedDurationMinutes?: number,
    automaticBookedStart = false
  ): boolean => {
    if (!allowed()) return false;
    if (store.cloud.remoteFocus) {
      if (!silent) {
        toast(
          "Focus is running on another device. Take it here explicitly before changing the focused task."
        );
        setFocusOpen(true);
      }
      return false;
    }
    if (derivedState(task, tasks) !== "ready") {
      if (!silent) openTaskView(task);
      return false;
    }
    const existingFocus = store.workspace.focus;
    if (
      existingFocus?.taskId !== task.id ||
      (automaticBookedStart &&
        (!existingFocus.running || existingFocus.remaining <= 0))
    ) {
      const plan = focusPlanForTask(task);
      const duration = (bookedDurationMinutes ?? plan.durationMinutes) * 60;
      const accepted = store.saveFocus({
        taskId: task.id,
        remaining: duration,
        duration,
        running: true,
        updatedAt: Date.now(),
        step: task.nextAction,
        continueAfterDone:
          bookedDurationMinutes !== undefined || plan.continueAfterDone,
      });
      if (!accepted) {
        if (!silent) {
          toast.error(
            "Focus was not started. Check sync or take focus explicitly first."
          );
        }
        return false;
      }
    }
    setFocusOpen(true);
    return true;
  };
  /** Just 5 min: its own small timer. The focus timer starts only on Continue. */
  const setFive = (change: (w: Workspace) => Workspace): boolean => {
    if (!allowed()) return false;
    let next: Workspace | null = null;
    if (!store.mutate(w => (next = change(w)))) {
      toast.error("That was not saved. Check sync and try again.");
      return false;
    }
    if (next) nudgePhone(next);
    return true;
  };
  const continueFive = (task: Task) => {
    const focus = store.workspace.focus;
    if (!store.cloud.remoteFocus && focus?.taskId === task.id && focus.remaining > 0) {
      // Its focus timer is paused part way: carry on from there.
      if (!focus.running && !store.saveFocus({ ...focus, running: true, updatedAt: Date.now() })) return;
      setFocusOpen(true);
    } else if (!start(task, false, undefined, true)) {
      if (derivedState(task, tasks) !== "ready") toast("That task is waiting on something, so the focus timer didn't start.");
      return;
    }
    setFive(stopFive);
  };
  // Continue on the phone's own notice opens /?open=five.
  const [openFive, setOpenFive] = useState(() => new URLSearchParams(window.location.search).get("open") === "five");
  useEffect(() => {
    if (!openFive || store.readOnly || !store.canTickFocus || (store.cloud.active && store.cloud.status !== "synced")) return;
    setOpenFive(false);
    const five = fiveNow(store.workspace, Date.now());
    if (five?.ended) continueFive(five.task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFive, store.readOnly, store.canTickFocus, store.cloud.active, store.cloud.status]);
  const timing = [store.workspace.aids?.five?.taskId, store.workspace.focus?.running ? store.workspace.focus.taskId : null].filter((id): id is string => !!id).join("|");
  useCalendarFocusAutostart({
    tasks,
    projects: store.workspace.projects ?? [],
    focus: store.workspace.focus,
    enabled: !isConsent && !store.readOnly,
    canStart: !!store.canTickFocus,
    remoteFocus: !!store.cloud.remoteFocus,
    onStart: (task, durationMinutes) =>
      start(task, true, durationMinutes, true),
  });
  const openCapture = (
    listen = false,
    projectId = "",
    initialText = "",
    initialNotes = "",
    manualReviewOnly = false,
    assetSource: typeof captureAssetSource = null
  ) => {
    setCaptureProjectId(projectId);
    setCaptureInitialText(initialText);
    setCaptureAt(null);
    setCaptureTabs(false);
    setCaptureInitialNotes(initialNotes);
    setCaptureManualReviewOnly(manualReviewOnly);
    setCaptureAssetSource(assetSource);
    setCaptureFomSource(null);
    setCaptureLink(null);
    voice.clear();
    setCapture(true);
    setFocusOpen(false);
    if (listen) voice.start();
  };
  /** Capture at a time: When filled in, and the Block that time sits in, if any. */
  const openCaptureAt = (date: string, minute: number) => {
    openCapture();
    const band = dayBlocks(blocksOf(store.workspace), date).find(b => minute >= b.start && minute < b.end);
    const m = Math.max(0, Math.min(23 * 60 + 45, minute));
    setCaptureAt({ date, time: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, zoneId: band ? band.block.id : null });
  };
  /** The + button, empty Calendar time and day gaps: the same capture, with Task · Event · Block on top. */
  const openAdd = (date?: string, minute?: number) => {
    if (date !== undefined && minute !== undefined) openCaptureAt(date, minute);
    else openCapture();
    setCaptureTabs(true);
  };
  const switchAdd = (kind: AddKind, carry: AddCarry, autosavedId: string | null = null) => {
    // Changed your mind after a pause: the task it had already saved goes, so it isn't added twice.
    if (autosavedId && !storeRef.current.mutate(w => ({ ...w, tasks: w.tasks.filter(t => t.id !== autosavedId) }))) {
      toast.error("That was not saved. Check sync and try again.");
      return;
    }
    if (kind !== "task") {
      setCapture(false);
      setCalendarAdd({ kind, carry });
      return;
    }
    setCalendarAdd(null);
    openCapture(false, "", carry.title);
    if (carry.date) setCaptureAt({ date: carry.date, time: carry.time, minutes: carry.minutes, zoneId: null });
    setCaptureTabs(true);
  };
  const openNoteAsTask = (sourceNote: string, link?: ItemLink) => {
    const firstLine = sourceNote.trim().split(/\r?\n/)[0]?.trim() || "";
    const suggestion =
      firstLine.length > 160
        ? `${firstLine.slice(0, 157).trimEnd()}…`
        : firstLine;
    openCapture(false, "", suggestion || "Task from note", sourceNote, true);
    setCaptureLink(link ?? null);
  };
  /** Upkeep due → an editable task draft linked to the asset; nothing saved until confirmed. */
  const openUpkeepTask = (item: UpkeepItem, onDay?: string) => {
    if (item.kind === "reading" || !item.refId) return;
    const asset = store.workspace.assets?.find(a => a.id === item.assetId);
    if (!asset) {
      toast.error("That asset changed. Refresh the view before proposing a task.");
      return;
    }
    const linked = item.taskId ? store.workspace.tasks.find(t => t.id === item.taskId) : undefined;
    if (linked) {
      openTaskView(linked);
      return;
    }
    // A job at a place is booked, not given a deadline: the draft starts with the
    // place and job, and you add the day and time ("thu 9am") before saving.
    const site = asset.type === "area" ? store.workspace.assets?.find(a => a.id === asset.placeId) : undefined;
    const owner = site ?? asset;
    const projectId =
      owner.projectId && store.workspace.projects.some(p => p.id === owner.projectId) ? owner.projectId : "";
    if (onDay) {
      // Calendar › Weeks: carried from the tray to a day. A draft for that day, saved only by you.
      openCapture(
        false,
        projectId,
        `${site ? site.name : asset.name}: ${item.what} ${upkeepDayText(onDay, adelaideClock().date)} `,
        site ? `Booking for ${asset.name}${item.dueDate ? `, due ${item.dueDate}` : ""}. Add a time if it needs one.` : `Upkeep due: ${item.detail}.`,
        true,
        { assetId: asset.id, kind: item.kind, refId: item.refId, templateId: item.listTemplateId }
      );
      return;
    }
    openCapture(
      false,
      projectId,
      site
        ? `${site.name}: ${item.what} `
        : // "by 25 Nov 2026" becomes the draft's deadline; overdue items get today. Editable before saving.
          upkeepDraftTitle(asset.name, item, adelaideClock().date),
      site ? `Booking for ${asset.name}${item.dueDate ? `, due ${item.dueDate}` : ""}. Add the day and time, for example "thu 9am".` : `Upkeep due: ${item.detail}.`,
      true,
      { assetId: asset.id, kind: item.kind, refId: item.refId, templateId: item.listTemplateId }
    );
  };
  /** Open an asset on Assets & Upkeep, optionally with a form ready. */
  const openAsset = (item: UpkeepItem, action?: UpkeepAction) => {
    closeTaskPanel();
    setAssetFocus({ assetId: item.assetId, action, refId: item.refId });
    navigate("assets");
  };
  const saveTaskDraft = (
    draft: Task,
    baseline: Task,
    autosave: boolean
  ): TaskAutosaveSaveResult => {
    const currentStore = storeRef.current;
    if (currentStore.readOnly)
      return {
        accepted: false,
        reason: "blocked",
        message: "Not saved. This workspace is read-only or still recovering.",
      };
    const cloudAtWrite: TaskAutosaveCloudState = {
      active: currentStore.cloud.active,
      status: currentStore.cloud.status,
      pending: currentStore.cloud.pending,
      revision: currentStore.cloud.revision,
      lastSyncedAt: currentStore.cloud.lastSyncedAt,
    };
    let failure: Extract<TaskAutosaveSaveResult, { accepted: false }> | null =
      null;
    const acceptedWorkspaceRef: { current: Workspace | null } = {
      current: null,
    };
    const accepted = currentStore.mutate(
      workspace => {
        const current = workspace.tasks.find(task => task.id === baseline.id);
        const notes = [
          current ? parentChangeNote(workspace.tasks, current, draft) : null,
          current &&
          hasTaskTimingCommitment(current) &&
          taskTimingChanged(current, draft)
            ? "Rescheduled task timing."
            : null,
        ].filter((note): note is string => Boolean(note));
        const applied = applyTaskDraftToWorkspace(
          workspace,
          baseline,
          draft,
          notes.join(" ") ||
            (autosave
              ? "Autosaved task details."
              : "Updated responsibility and next step.")
        );
        if (!applied.accepted) {
          failure = {
            accepted: false,
            reason: applied.reason,
            message: applied.message,
          };
          return workspace;
        }
        return applied.workspace;
      },
      workspace => {
        acceptedWorkspaceRef.current = workspace;
      }
    );
    if (failure) return failure;
    const acceptedWorkspace = acceptedWorkspaceRef.current;
    if (!accepted || !acceptedWorkspace) {
      return {
        accepted: false,
        reason: "blocked",
        message:
          currentStore.cloud.status === "conflict"
            ? "Not saved. Resolve the shared-workspace conflict before trying again; your draft is preserved."
            : currentStore.cloud.error ||
              "Not saved. Check sync/storage and try again; your draft remains open.",
      };
    }
    const savedTask = acceptedWorkspace.tasks.find(
      task => task.id === baseline.id
    );
    if (!savedTask)
      return {
        accepted: false,
        reason: "blocked",
        message: "Not saved. The accepted task snapshot could not be confirmed.",
      };
    setEditing(savedTask);
    if (autosave) return taskAutosaveResult(savedTask, cloudAtWrite);
    return {
      accepted: true,
      task: savedTask,
      serverPending: false,
      ticket: null,
    };
  };
  const saveCapturedTask = (
    task: Task,
    announce = false,
    autosave = false,
    baseline: Task | null = null,
    returnServerResult = false
  ): TaskAutosaveSaveResult | boolean => {
    if (storeRef.current.readOnly) {
      if (!autosave) allowed();
      return autosave
        ? {
            accepted: false as const,
            reason: "blocked" as const,
            message: "Not saved. This workspace is read-only or still recovering.",
          }
        : false;
    }
    const cloudAtWrite: TaskAutosaveCloudState = {
      active: storeRef.current.cloud.active,
      status: storeRef.current.cloud.status,
      pending: storeRef.current.cloud.pending,
      revision: storeRef.current.cloud.revision,
      lastSyncedAt: storeRef.current.cloud.lastSyncedAt,
    };
    const currentWorkspace = storeRef.current.workspace;
    const currentTask = currentWorkspace.tasks.find(item => item.id === task.id);
    if (
      baseline &&
      taskMatchesExpectedSnapshot(currentTask, baseline) &&
      !taskDraftChanged(task, baseline) &&
      !captureAssetSource &&
      !captureFomSource
    ) {
      if (autosave || returnServerResult) {
        const ticket = pendingAutosavesRef.current.get(task.id) ?? null;
        if (
          !ticket &&
          cloudAtWrite.active &&
          (cloudAtWrite.status !== "synced" || cloudAtWrite.pending)
        )
          return {
            accepted: false,
            reason: "blocked",
            message:
              "Not saved. The shared workspace has not confirmed the current task yet; keep this draft open and check sync.",
          };
        return {
          accepted: true,
          task: baseline,
          serverPending: Boolean(ticket),
          ticket,
        };
      }
      return true;
    }
    const acceptedWorkspaceRef: { current: Workspace | null } = {
      current: null,
    };
    const failureRef: {
      current: Extract<TaskAutosaveSaveResult, { accepted: false }> | null;
    } = { current: null };
    let assetLinkFailure = false;
    const accepted = storeRef.current.mutate(w => {
      const applied = applyTaskAutosaveToWorkspace(
        w,
        baseline,
        task,
        autosave ? "Autosaved captured task details." : "Saved captured task."
      );
      if (!applied.accepted) {
        failureRef.current = {
          accepted: false,
          reason: applied.reason,
          message: applied.message,
        };
        return w;
      }
      let next = applied.workspace;
      if (captureFomSource) {
        const marked = markBecameTask(next, captureFomSource, task.id, adelaideTimestamp());
        // Already a task, or let go meanwhile: save the task, leave the item as it is.
        if (marked !== next) next = marked;
      }
      if (captureAssetSource) {
        const source = captureAssetSource;
        const asset = w.assets?.find(a => a.id === source.assetId);
        const ref =
          source.kind === "service"
            ? asset?.plans.find(p => p.id === source.refId)
            : asset?.revisits.find(r => r.id === source.refId);
        if (!ref || (ref.taskId && ref.taskId !== task.id && w.tasks.some(t => t.id === ref.taskId))) {
          assetLinkFailure = true;
          failureRef.current = {
            accepted: false,
            reason: "stale",
            message:
              "The asset changed while the draft was open. No task was saved; check Upkeep due and try again.",
          };
          return w;
        }
        next = linkUpkeepTask(next, source.assetId, source.kind, source.refId, task.id, adelaideTimestamp());
        // A job at a place: the booking is at that place (its map place), unless one was chosen.
        const site = asset && asset.type === "area" ? w.assets?.find(a => a.id === asset.placeId) : undefined;
        if (site?.mapPlaceId) {
          const mapPlaceId = site.mapPlaceId;
          next = {
            ...next,
            tasks: next.tasks.map(t => (t.id === task.id && !t.placeId ? setTaskPlace(t, mapPlaceId, placesOf(next), adelaideTimestamp()) : t)),
          };
        }
        // The plan's list is attached to the task, so starting it offers a run.
        if (
          source.templateId &&
          next.lists?.templates.some(t => t.id === source.templateId) &&
          !linksFor(next, "task", task.id).some(l => l.templateId === source.templateId)
        ) {
          next = addLink(next, newListLinkId(), source.templateId, { kind: "task", id: task.id }, "attached", adelaideTimestamp());
        }
      }
      return next;
    }, workspace => {
      acceptedWorkspaceRef.current = workspace;
    });
    if (!accepted || assetLinkFailure) {
      const failure = failureRef.current;
      const message = failure?.message ?? (assetLinkFailure
        ? "The asset changed while the draft was open. No task was saved; check Upkeep due and try again."
        : storeRef.current.cloud.status === "conflict"
          ? "Not saved. Resolve the shared-workspace conflict before trying again; your draft is preserved."
          : storeRef.current.cloud.error ||
            "Capture was not saved. Keep the draft open and check sync/storage.");
      if (announce)
        toast.error(
          message
        );
      return autosave
        ? {
            accepted: false as const,
            reason: failure?.reason ?? (assetLinkFailure ? ("stale" as const) : ("blocked" as const)),
            message,
          }
        : returnServerResult
          ? {
              accepted: false as const,
              reason: failure?.reason ?? (assetLinkFailure ? ("stale" as const) : ("blocked" as const)),
              message,
            }
          : false;
    }
    if (captureAssetSource) setCaptureAssetSource(null);
    if (captureFomSource) setCaptureFomSource(null);
    if (announce)
      toast.success(
        task.nextAction
          ? "Captured with a clear next step."
          : "Captured. It can be clarified in Review."
      );
    if (autosave || returnServerResult) {
      const savedTask =
        acceptedWorkspaceRef.current?.tasks.find(item => item.id === task.id) ??
        storeRef.current.workspace.tasks.find(item => item.id === task.id);
      if (!savedTask)
        return {
          accepted: false as const,
          reason: "blocked" as const,
          message: "Not saved. The accepted capture snapshot could not be confirmed.",
        };
      return taskAutosaveResult(savedTask, cloudAtWrite, autosave);
    }
    return true;
  };
  // A plain explanation shown beside "Save today's intention" when saving is
  // paused, so a refused save is never silent.
  const intentionBlockedReason = store.cloud.active
    ? store.cloud.status === "loading"
      ? "Your shared space is still connecting. Wait a moment, then tap save again."
      : store.cloud.status === "conflict"
        ? "Another device changed your shared space. Choose which version to keep under Server & Compass, then save."
        : store.cloud.status === "error"
          ? `Your shared space needs reconnecting${store.cloud.error ? `: ${store.cloud.error}` : "."} Tap Retry connection, or sign in again under Server & Compass.`
          : store.cloud.remoteFocus
            ? "Another device owns the running focus session. Take focus here first, then save."
            : "The shared space did not accept this change. Tap Retry connection, then save again."
    : store.readOnly
      ? "This saved space could not be read, so it is protected from changes. Open Backups & trial to recover it."
      : "This browser could not store the change, often because private browsing or storage is blocked. Download a backup under Backups & trial before closing.";
  const todaySummaryText = () => {
    const count = liveResult.commitments.length;
    const intention =
      store.workspace.intention?.date === today()
        ? `Your chosen intention: ${store.workspace.intention.text}. `
        : "";
    return `${intention}${liveResult.outstandingCount} responsibilities are held here. ${count ? `${count} approaching or passed commitments. ` : "Nothing time critical. "}${liveResult.items.length} suggestions. ${liveResult.items.map(i => `${i.task.title}. ${i.reason}. Next step: ${i.task.nextAction || "Choose one small next step."}`).join(" ")} The rest remains in your collection.`;
  };
  const v2TodaySummaryText = () => {
    const clock = adelaideClock();
    const eligible = poolTasks(tasks, now, clock.minutes);
    const selected = store.workspace.nextThing?.date === now
      ? eligible.find(task => task.id === store.workspace.nextThing?.taskId)
      : undefined;
    const parent = selected ? parentOf(tasks, selected) : undefined;
    const anchors = todayCalendar.timed
      .filter(item => item.fixed && item.kind !== "deadline")
      .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
    const anchorText = anchors.length
      ? anchors.map(item => `${item.title} at ${formatTime(minutesToTime(item.start ?? 0))} for ${formatCompactDuration(item.minutes ?? 0)}`).join("; ")
      : "no timed booked anchors";
    const selectedText = selected
      ? `Next thing: when ${store.workspace.nextThing?.when || "no trigger set"}; do ${selected.nextAction || "no action set"}; for ${parent?.title || selected.title}.`
      : "No Next thing is selected.";
    const last = anchors[anchors.length - 1];
    const allDay = todayCalendar.allDay.some(item => item.fixed);
    const lastTask = last?.taskId ? tasks.find(task => task.id === last.taskId) : undefined;
    const estimate = lastTask ? estimateAnchorFinish(lastTask, tasks) : null;
    const plannedEnd = last ? (last.start ?? 0) + (last.minutes ?? 0) : timeToMinutes(store.workspace.planning?.dayStart ?? "07:00");
    const finish = allDay ? timeToMinutes(store.workspace.planning?.dayEnd ?? "18:00") : Math.max(plannedEnd, estimate?.likelyEnd ?? plannedEnd);
    const freeAfter = Math.max(0, timeToMinutes(store.workspace.planning?.dayEnd ?? "18:00") - finish);
    const freeText = allDay ? "No clock capacity remains after an all-day booked anchor." : `Free after ${last?.title ?? "now"}: ${formatCompactDuration(freeAfter)}.`;
    return `${TODAY_GUIDE} Booked anchors: ${anchorText}. ${selectedText} Pool: ${eligible.filter(task => task.id !== selected?.id).length} untimed tasks. ${freeText} Pillars: ${todayPillarCount} of ${PILLAR_SLOTS} set.`;
  };
  const readOutLoud = (text: string) => {
    if (voice.speaking) {
      voice.stopSpeaking();
      return;
    }
    if (!voice.speechSupported) {
      toast.error("Read-aloud is not available in this browser.", { duration: 3200 });
      return;
    }
    voice.read(text);
  };
  const summary = () => {
    if (voice.speaking) voice.stopSpeaking();
    else voice.read(todaySummaryText());
  };
  /** Open one list on the Lists page (from a task sheet, project page or note). */
  const openList = (templateId: string) => {
    closeTaskPanel();
    setListFocus(templateId);
    navigate("shopping");
  };
  const listMutate = (update: (w: Workspace) => Workspace) => {
    if (!allowed()) return false;
    const accepted = store.mutate(update);
    if (!accepted) toast.error("List change was not saved. Check sync and try again.");
    return accepted;
  };
  const readCurrentScreen = () => {
    if (v2Page === "calendar") {
      if (voice.speaking) voice.stopSpeaking();
      else if (!voice.speechSupported) {
        toast.error("Read-aloud is not available in this browser.", { duration: 3200 });
      } else if (calendarReadRef.current) calendarReadRef.current();
      else readOutLoud(CALENDAR_GUIDE);
      return;
    }
    if (view === "review") {
      readOutLoud(
        `${reviewCardText(store.workspace, adelaideClock().date)} ${unplacedSpokenText(orphanReport(tasks))}`
      );
      return;
    }
    if (view === "weekly") {
      if (voice.speaking) voice.stopSpeaking();
      else weeklyReadRef.current?.();
      return;
    }
    if (view === "blocks") {
      const text = blocksReadRef.current?.();
      if (text) readOutLoud(text);
      return;
    }
    if (view === "ideas") {
      const text = fomReadRef.current?.();
      if (text) readOutLoud(text);
      return;
    }
    if (view === "linkcheck") {
      readOutLoud(linkCheckSpeech(store.workspace));
      return;
    }
    if (view === "compass-directory") {
      readOutLoud(spokenBoard(pillarBoard(store.workspace, adelaideClock().date)));
      return;
    }
    if (view === "imperatives") {
      readOutLoud(spokenImperatives(imperativeViews(store.workspace, adelaideClock().date)));
      return;
    }
    if (view === "assets") {
      const text = assetsReadRef.current?.();
      if (text) readOutLoud(text);
      return;
    }
    if (view === "shopping") {
      const text = listsReadRef.current?.();
      if (text) readOutLoud(text);
      return;
    }
    readOutLoud(v2TodaySummaryText());
  };
  const review = (id: string) => {
    if (!allowed()) return;
    const accepted = store.mutate(w => ({
      ...w,
      tasks: w.tasks.map(t =>
        t.id === id
          ? updateTask(
              t,
              { reviewDate: addDays(today(), 7) },
              "Reviewed; next check-in in seven days"
            )
          : t
      ),
    }));
    if (!accepted) {
      toast.error(
        "This change was not saved. Check sync or take focus explicitly on this device first."
      );
      return false;
    }
    toast("Reviewed, not completed. Next check-in in seven days.");
  };
  const changeWorkspace = (kind: "demo" | "personal") => {
    voice.abort();
    voice.stopSpeaking();
    closeTaskPanel();
    setCapture(false);
    setFocusOpen(false);
    store.switchKind(kind);
    navigate("attention");
  };
  if (isConsent && consentTicket) {
    return (
      <ClaudeConsent
        ticket={consentTicket}
        onRead={voice.read}
        onStopReading={voice.stopSpeaking}
      />
    );
  }
  if (store.cloud.startupBlocked) {
    return (
      <SharedStartupGate
        store={store}
        onRead={voice.read}
        onStopReading={voice.stopSpeaking}
      />
    );
  }
  const risk = systemRisk({
    personal: store.kind === "personal",
    hasData: tasks.length > 0 || store.workspace.projects.length > 0,
    lastExportAt: store.workspace.trial.lastExportAt,
    cloudActive: store.cloud.active,
    status: store.cloud.status,
    storageError: store.storageError,
    signedOut:
      store.kind === "personal" &&
      !store.cloud.active &&
      !store.cloud.checking &&
      !store.cloud.startupBlocked &&
      !store.cloud.previewing,
  });
  // What the Now card shows: a block in progress, focus, chosen, suggested.
  const nowClock = adelaideClock();
  const nowBlock = tasks.find(
    t =>
      t.state !== "done" &&
      t.schedule.date === nowClock.date &&
      t.schedule.time &&
      timeToMinutes(t.schedule.time) <= nowClock.minutes &&
      timeToMinutes(t.schedule.time) + slotMinutes(t) > nowClock.minutes
  );
  const intentionTask =
    store.workspace.intention?.date === now
      ? tasks.find(
          t => t.id === store.workspace.intention?.taskId && t.state !== "done"
        )
      : undefined;
  const nowTask =
    nowBlock ?? focused ?? intentionTask ?? liveResult.items[0]?.task;
  const nowIds = nowTask ? [nowTask.id] : [];
  // Today › Tidy-up: the part of Needs attention that can wait, by plain names (owner, 30 Nov 2026).
  // Past due and Upkeep due are listed one by one under Today · things to act on now.
  const attentionItems: TidyRow[] = (() => {
    if (view !== "attention") return [];
    const clock = adelaideClock();
    // Shared with the home screen widget, so both show the same numbers.
    const counts = attentionCounts(store.workspace, tasks, clock.date, clock.minutes, pendingDeleteCount);
    const weekly = reviewStatus(store.workspace, clock.date);
    return [
      { key: "review", label: "Still right?", sub: "Tasks to check are still right", count: counts.review, onOpen: () => navigate("review") },
      { key: "linkcheck", label: "Not linked up", sub: "Work not connected to an Imperative or Pillar", count: counts.linkcheck, onOpen: () => navigate("linkcheck") },
      {
        key: "weekly",
        label: "Weekly reset",
        sub: weekly.daysSince === null ? "Due now · not done yet" : `Due now · last done ${weekly.daysSince} day${weekly.daysSince === 1 ? "" : "s"} ago`,
        count: counts.weekly,
        onOpen: () => navigate("weekly"),
      },
      { key: "sort", label: "Not set up", sub: "Tasks missing an action, a home or a first step", count: counts.sort, onOpen: () => navigate("sort") },
      { key: "unplaced", label: "No Why yet", sub: "Tasks without a project, Imperative, Life Admin or Erosion Guard", count: counts.unplaced, onOpen: () => setOrphanOpen(true) },
      {
        key: "claude",
        label: "Waiting for your OK",
        sub: "Deletes Claude or Grok asked for",
        count: counts.claude,
        onOpen: () => document.getElementById("overview-claude")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      },
    ];
  })();
  // Projects tab: Review, On hold & waiting and Also here around the Pillars (owner, 1 Dec 2026).
  const projectsHub = (() => {
    if (view !== "projects") return undefined;
    const clock = adelaideClock();
    const counts = attentionCounts(store.workspace, tasks, clock.date, clock.minutes, pendingDeleteCount);
    const weekly = reviewStatus(store.workspace, clock.date);
    const activeIds = new Set(activeImperatives(store.workspace).map(i => i.id));
    const quiet = weekly.quiet.filter(q => activeIds.has(q.id));
    return {
      today: clock.date,
      review: [
        {
          key: "weekly",
          label: "Weekly reset",
          sub: weekly.due
            ? weekly.daysSince === null ? "Due now · not done yet" : `Due now · last done ${weekly.daysSince} day${weekly.daysSince === 1 ? "" : "s"} ago`
            : weekly.daysSince === null ? "Not done yet" : `Last done ${weekly.daysSince} day${weekly.daysSince === 1 ? "" : "s"} ago`,
          value: weekly.due ? "Start" : "",
          onOpen: () => navigate("weekly"),
        },
        ...(quiet.length
          ? [{
              key: "quiet",
              label: "Imperatives gone quiet",
              sub: quiet.map(q => `${q.title} ${q.days} days`).join(" · "),
              value: String(quiet.length),
              onOpen: () => navigate("imperatives"),
            }]
          : []),
        ...(counts.linkcheck
          ? [{ key: "linkcheck", label: "Not linked up", sub: "Work not connected to an Imperative or Pillar", value: String(counts.linkcheck), onOpen: () => navigate("linkcheck") }]
          : []),
      ],
      held: [
        { key: "held", label: "On hold", sub: "Paused by you for now", value: String(kindValue ? kindCounts(tasks, kindValue.ctx).held : 0), onOpen: () => openAll("held") },
        {
          key: "waiting",
          label: "Waiting and blocked",
          sub: "Waiting on a person, a delivery or another task",
          value: String(liveResult.waitingCount + liveResult.blockedCount),
          onOpen: () => navigate("waiting"),
        },
      ],
      more: [
        { key: "ideas", label: "Front of Mind", sub: "What you're holding in your head", onOpen: () => navigate("ideas") },
        { key: "movement", label: "Movement", sub: "Move & Energy", onOpen: () => navigate("moveEnergy") },
      ],
      onOpenImperative: openImperativeById,
      onOpenBoard: () => navigate("compass-directory"),
    };
  })();
  return (
    <TaskListContext.Provider value={tasks}>
      <PhotoInputsProvider>
      <TaskKindContext.Provider value={kindValue}>
        <PlacesContext.Provider value={placesOf(store.workspace)}>
        <AidsProvider value={{ settings: aidSettings(store.workspace), timing: new Set(timing ? timing.split("|") : []), onFive: store.readOnly ? undefined : id => { setFive(w => startFive(w, id, Date.now())); }, photos: store.cloud.active }}>
          <div className={`app-shell${v2Screen ? " v2-shell" : ""}`}>
            {autosaveWashId > 0 && (
              <div
                key={autosaveWashId}
                className="autosave-confirmation-wash"
                aria-hidden="true"
              />
            )}
            <a className="skip-link" href="#main-content">
              Skip to attention
            </a>
            {mobileMenu && (
              <button
                type="button"
                className="mobile-nav-scrim"
                aria-label="Close My Life navigation"
                onClick={() => setMobileMenu(false)}
              />
            )}
            <aside
              id="my-life-navigation"
              className={`sidebar ${mobileMenu ? "mobile-open" : ""}`}
              aria-label="My Life navigation"
              role={mobileMenu ? "dialog" : undefined}
              aria-modal={mobileMenu ? true : undefined}
            >
              <div className="sidebar-mobile-header">
                <strong>My Life · All pages</strong>
                <button
                  type="button"
                  className="sidebar-mobile-close"
                  aria-label="Close My Life navigation"
                  onClick={() => setMobileMenu(false)}
                >
                  <X size={19} aria-hidden="true" />
                </button>
              </div>
              <a className="wordmark" href="/" aria-label="Steadier home">
                <img src="/icon.svg" alt="" />
                <span>
                  steadier<span className="wordmark-period">.</span>
                </span>
              </a>
              <div className="sidebar-tagline">
                A little less noise.
                <br />A little more direction.
              </div>
              <PageNavigation
                items={nav}
                active={view}
                outstandingCount={liveResult.outstandingCount}
                reviewCount={liveResult.reviewDue.length}
                onNavigate={nextView => {
                  navigate(nextView);
                  setMobileMenu(false);
                }}
                onSpeakTask={() => {
                  setMobileMenu(false);
                  openCapture(true);
                }}
              />
              <div className="sidebar-bottom">
                {v2Screen && (
                  <button
                    type="button"
                    className="nav-item sidebar-app-options"
                    onClick={() => {
                      setMobileMenu(false);
                      setScreenMenu("app");
                    }}
                  >
                    <MoreVertical size={18} aria-hidden="true" />
                    <span>App options</span>
                  </button>
                )}
                <div className="sidebar-appearance"><AppearanceToggle appearance={appearance} onChange={changeAppearance} /></div>
                <div className="sidebar-philosophy">
                  <span className="tiny-orbit" />
                  <p>
                    You don't need to do everything.
                    <br />
                    <strong>Just the next right thing.</strong>
                  </p>
                </div>
                <button
                  className="workspace-switch"
                  onClick={() =>
                    changeWorkspace(store.kind === "demo" ? "personal" : "demo")
                  }
                >
                  <span className="workspace-avatar">
                    {store.kind === "demo" ? "S" : "P"}
                  </span>
                  <span>
                    <strong>
                      {store.kind === "demo"
                        ? "Sample workspace"
                        : "My personal space"}
                    </strong>
                    <span>
                      {store.kind === "demo"
                        ? "Explore safely"
                        : store.cloud.active
                          ? `Server · ${store.cloud.status}`
                          : "Saved on this browser"}
                    </span>
                  </span>
                  <RefreshCw size={14} />
                </button>
              </div>
            </aside>
            <div className="main-shell">
              <header className={`topbar${v2Screen ? " v2-topbar" : ""}`}>
                {v2Screen ? (
                  <>
                    <MyLifeNavigationButton
                      expanded={mobileMenu}
                      onToggle={() => setMobileMenu(value => !value)}
                    />
                    <div className="v2-topbar-center" aria-live="polite">
                      <strong className="v2-page-title">
                        {view === "calendar" ? "Calendar" : view === "all" ? "All work" : view === "projects" ? "Projects" : view === "review" ? "Still right? · No Why yet" : view === "weekly" ? "Weekly reset" : view === "shopping" ? "Lists" : view === "assets" ? "Assets & Upkeep" : view === "work" ? "Work" : view === "ideas" ? "Front of Mind" : view === "imperatives" ? "Imperatives" : view === "linkcheck" ? "Not linked up" : view === "compass-directory" ? "Pillars & Goals" : view === "blocks" ? "Blocks" : "Today"}
                      </strong>
                      <span className={`v2-sync-status ${topbarConnectionTone}`}>
                        <span>{topbarDate}</span><span aria-hidden="true"> · </span><i aria-hidden="true" />
                        <span>{topbarSyncText}</span>
                      </span>
                    </div>
                    <div className="v2-topbar-actions">
                      <button
                        className="icon-button v2-page-menu-button"
                        aria-label="Open This page menu"
                        onClick={() => setScreenMenu("page")}
                      >
                        <MoreVertical size={21} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <MyLifeNavigationButton
                      expanded={mobileMenu}
                      onToggle={() => setMobileMenu(value => !value)}
                    />
                    <div className="breadcrumb">
                      My life<span>/</span>
                      <strong>{nav.find(n => n.id === view)?.title}</strong>
                    </div>
                    <div className="topbar-actions">
                      <div className="topbar-appearance"><AppearanceToggle appearance={appearance} onChange={changeAppearance} /></div>
                      <OrphanPill
                        workspace={store.workspace}
                        onOpen={() => setOrphanOpen(true)}
                        compact
                      />
                      {!risk && (
                        <StatusMarker
                          demo={store.kind === "demo"}
                          cloudActive={store.cloud.active}
                          status={store.cloud.status}
                          pending={!!store.cloud.pending}
                          onOpen={() => navigate("cloud")}
                        />
                      )}
                      <button
                        className="icon-button search-button"
                        aria-label="Search all work"
                        onClick={() => {
                          navigate("all");
                          setTimeout(
                            () => document.querySelector<HTMLInputElement>("#all-work .library-search input")?.focus(),
                            120
                          );
                        }}
                      >
                        <Search size={19} />
                      </button>
                      <CaptureHoldButton
                        className="button primary capture-top"
                        label={<><Plus size={17} /><span>Capture</span></>}
                        onTap={() => openAdd()}
                        onHold={() => window.location.assign("/voice?listen=1")}
                      />
                    </div>
                  </>
                )}
              </header>
              <main
                id="main-content"
                tabIndex={-1}
                className={`main-content${v2Screen ? " v2-main-content" : ""}`}
              >
                {sessionProject && (
                  <CaptureSessionBanner
                    project={sessionProject}
                    projects={store.workspace.projects}
                    onEnd={endSession}
                    onSwitch={startSession}
                  />
                )}
                <FiveBar workspace={store.workspace} readOnly={store.readOnly} onContinue={continueFive} onStop={() => setFive(stopFive)} />
                {(view === "attention" || view === "blocks" || view === "calendar") && <HeadsUpBanner workspace={store.workspace} tasks={tasks} />}
                {risk && (
                  <RiskBanner
                    risk={risk}
                    onAct={() => {
                      if (risk.kind === "signedout") {
                        if (store.cloud.user) {
                          void store.cloud.connect();
                        } else {
                          // Forget a "this browser only" choice so the return
                          // from sign-in opens the account's shared space.
                          clearStartupPreference();
                          startLogin();
                        }
                        return;
                      }
                      navigate(risk.kind === "sync" ? "cloud" : "settings");
                    }}
                  />
                )}
                {!online && !v2Screen && (
                  <div className="notice small">
                    You are offline. Browser edits may remain pending; they are
                    not visible to the server or Compass until sync is
                    confirmed. Voice recognition may need a connection.
                  </div>
                )}
                {focused && store.workspace.focus && !(v2Screen && (view === "calendar" || view === "attention")) && (
                  <div className="resume-strip">
                    <span className="tiny-orbit" />
                    <div>
                      <strong>
                        {focused.state === "done"
                          ? `Complete: ${focused.title}`
                          : `Your place is saved: ${focused.title}`}
                      </strong>
                      <span>
                        {focused.state === "done"
                          ? store.workspace.focus.running
                            ? "The scheduled timer continues; remaining time is not logged as task work."
                            : store.workspace.focus.remaining === 0
                              ? "The timebox has ended."
                              : "The timer is paused; the task stays complete."
                          : store.workspace.focus.step}
                      </span>
                    </div>
                    {store.cloud.active &&
                      store.workspace.focus.running &&
                      !store.canTickFocus && (
                        <button
                          className="button secondary small-button"
                          onClick={() => {
                            requestFocusHere();
                            setFocusOpen(true);
                          }}
                        >
                          Take focus on this device
                        </button>
                      )}
                    <button
                      className="text-button"
                      onClick={() => setFocusOpen(true)}
                    >
                      Return to focus
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}
                {view === "attention" && !v2Screen && (
                  <IntentionBar
                    workspace={store.workspace}
                    day={now}
                    readOnly={store.readOnly}
                    onEdit={listen =>
                      setIntentionOpen(listen ? "listen" : "type")
                    }
                    onReanchor={() => setReanchorOpen(true)}
                  />
                )}
                {!v2Screen && <div className="page-utility">
                  <span className="utility-date">
                    {new Date().toLocaleDateString("en-AU", {
                      timeZone: "Australia/Adelaide",
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                  </span>
                  <div>
                    {voice.speaking ? (
                      <button
                        className="text-button"
                        onClick={voice.stopSpeaking}
                      >
                        <Square size={15} />
                        Stop reading
                      </button>
                    ) : (
                      <button className="text-button" onClick={summary}>
                        <Volume2 size={16} />
                        <span className="utility-label">Read aloud</span>
                      </button>
                    )}
                    {store.canUndo && (
                      <button
                        className="text-button"
                        onClick={() => {
                          store.undo();
                          toast("Last change undone.");
                        }}
                      >
                        <Undo2 size={15} />
                        Undo
                      </button>
                    )}
                  </div>
                </div>}
                {voice.error && !capture && !v2Screen && (
                  <p className="error small" role="alert">
                    {voice.error}
                  </p>
                )}
                {view === "review" && (
                  <h1 className="sr-only">Still right? · No Why yet</h1>
                )}
                {view !== "attention" && view !== "weekly" && (
                  <PagePurposeNote
                    view={view}
                    extra={
                      view === "review"
                        ? [UNPLACED_INTRO, `${REVIEW_LIST_INFO} ${REVIEW_LIST_INFO_TAIL}`, REVIEW_ACK_LINE]
                        : view === "ideas"
                          ? [FRONT_OF_MIND_INFO_MORE, ...FRONT_OF_MIND_PROMISE]
                          : view === "shopping"
                          ? [LIST_WORDING_GUIDE]
                          : view === "assets"
                            ? [ASSETS_INFO_MORE]
                            : view === "imperatives"
                              ? [IMPERATIVES_INFO]
                              : view === "linkcheck"
                                ? [LINK_CHECK_INFO]
                                : view === "compass-directory"
                                  ? [PILLARS_INFO]
                                  : undefined
                    }
                  />
                )}
                {view === "attention" && (
                  <TodayPlanView
                    workspace={store.workspace}
                    tasks={tasks}
                    readOnly={store.readOnly}
                    tidy={attentionItems}
                    askingTaskId={checkInTaskId}
                    here={location.position}
                    onUpkeep={item => openAsset(item)}
                    onBook={openUpkeepTask}
                    onOpenUpkeep={() => navigate("assets")}
                    workVisits={workDays(store.workspace, adelaideClock().date)
                      .filter(d => d.day === adelaideClock().date && d.savedToday === 0)
                      .map(d => {
                        const plan = visitPlan(store.workspace, d.site, d.day!);
                        return { siteId: d.site.id, text: `${d.site.name} visit today${plan.chosen.length ? ` · ${plan.chosen.length} extra${plan.chosen.length === 1 ? "" : "s"}` : ""}` };
                      })}
                    onOpenVisit={siteId => {
                      setWorkFocus(siteId);
                      navigate("work");
                    }}
                    onAddAt={openAdd}
                    onUndoToast={undoToast}
                    drum={(day, onDay, onOpenBlock) => (
                      <DayDrum
                        date={day}
                        onDate={onDay}
                        onOpenBlock={onOpenBlock}
                        workspace={store.workspace}
                        tasks={tasks}
                        onOpenTask={id => {
                          const t = tasks.find(x => x.id === id);
                          if (t) openTaskView(t);
                        }}
                        onAddAt={openAdd}
                      />
                    )}
                    checkIn={
                      <TodayCheckIn
                        workspace={store.workspace}
                        revision={store.cloud.revision}
                        readOnly={store.readOnly}
                        onOpenTask={commandCentreOpenTask}
                        onCompleteTask={commandCentreCompleteTask}
                        onOpenProject={commandCentreOpenProject}
                        onOpenImperative={commandCentreOpenImperative}
                        onAsking={setCheckInTaskId}
                      />
                    }
                    afterTidy={
                      <div id="overview-claude">
                        <ClaudeChangesPanel store={store} voice={voice} compact />
                      </div>
                    }
                    pool={shownIds => (
                      <TodayNextThing
                        poolOnly
                        poolFolded
                        hideIds={shownIds}
                        here={location.position}
                        workspace={store.workspace}
                        tasks={tasks}
                        day={now}
                        minute={adelaideClock().minutes}
                        readOnly={store.readOnly}
                        onChoose={chooseNextThing}
                        onDone={done}
                        onNotNow={notNow}
                        onStillOn={stillOn}
                        onDrop={dropFromPool}
                        onOpenPastDue={() => openAll("pastdue")}
                        onOpen={openTaskView}
                        onBook={bookTask}
                      />
                    )}
                    allWork={
                      <section id="all-work" className="tp-allwork" aria-label="All work">
                        <button
                          type="button"
                          className="tp-allwork-head"
                          aria-expanded={allWorkOpen}
                          onClick={() => setAllWorkOpen(v => !v)}
                        >
                          <span className="tp-allwork-text">
                            <span className="tp-allwork-title">All work · {tasks.filter(t => t.state !== "done" && !t.droppedAt).length} open</span>
                            <span className="tp-meta">Search, filter, grouped by project</span>
                          </span>
                          <ChevronDown size={18} aria-hidden="true" className={allWorkOpen ? "tp-allwork-chev is-open" : "tp-allwork-chev"} />
                        </button>
                        {allWorkOpen && (
                          <WorkViews
                            view="all"
                            workspace={store.workspace}
                            tasks={tasks}
                            projects={store.workspace.projects}
                            imperatives={store.workspace.imperatives}
                            search={search}
                            filter={filter}
                            onSearch={setSearch}
                            onFilter={setFilter}
                            onOpen={openTaskView}
                            onStart={start}
                            onDone={done}
                            onReview={review}
                            onAdd={() => openCapture()}
                            onOpenList={openList}
                          />
                        )}
                      </section>
                    }
                    onDone={id => done(id)}
                    onFinishedEarly={finishEarly}
                    onStart={task => start(task)}
                    onOpenFocus={() => setFocusOpen(true)}
                    onOpen={openTaskView}
                    onBookTask={bookTask}
                    onMove={openTaskWhen}
                    onDrop={dropFromPool}
                    onMutate={store.mutate}
                    onChoose={chooseNextThing}
                    onOpenList={openList}
                  />
                )}
                {view === "review" && (
                  <ReviewDueBanner
                    workspace={store.workspace}
                    onStart={() => navigate("weekly")}
                  />
                )}
                {view === "review" && (
                  <UnplacedPanel
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    readOnly={store.readOnly}
                    introInInfo
                  />
                )}
                {view === "attention" ? null : view === "time" ? (
                  <TimeReview
                    tasks={tasks}
                    projects={store.workspace.projects}
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    readOnly={store.readOnly}
                  />
                ) : view === "map" && mapItem ? (
                  <MapItemPage
                    workspace={store.workspace}
                    goalId={mapItem}
                    onMutate={store.mutate}
                    onOpenGoal={openGoal}
                    onOpenProject={openProjectById}
                    onOpenImperatives={() => navigate("imperatives")}
                    onBack={() => navigate("compass-directory")}
                    backLabel="Pillars & Goals"
                    voice={voice}
                    readOnly={store.readOnly}
                  />
                ) : view === "compass-directory" || view === "map" ? (
                  <PillarBoard
                    workspace={store.workspace}
                    onOpenGoal={openGoal}
                    onOpenProject={openProjectById}
                    onOpenTask={id => {
                      const t = store.workspace.tasks.find(x => x.id === id);
                      if (t) openTaskView(t);
                    }}
                    onMutate={store.mutate}
                    readOnly={store.readOnly}
                  />
                ) : view === "weekly" ? (
                  <WeeklyReviewFlow
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    onDone={() => navigate("attention")}
                    onOpenMap={() => navigate("map")}
                    voice={voice}
                    readOnly={store.readOnly}
                    readRef={weeklyReadRef}
                    onMakeFrontOfMindTask={openFrontOfMindTask}
                    upkeep={
                      <UpkeepDueList
                        workspace={store.workspace}
                        today={adelaideClock().date}
                        readOnly={store.readOnly}
                        onCreateTask={openUpkeepTask}
                        onOpenTask={id => {
                          const t = store.workspace.tasks.find(x => x.id === id);
                          if (t) openTaskView(t);
                        }}
                        onAct={openAsset}
                      />
                    }
                    hasAreas={hasAreaWork(store.workspace, adelaideClock().date) || hasWorkSuggestions(store.workspace, adelaideClock().date)}
                    areas={
                      <>
                        <OffersSection
                          workspace={store.workspace}
                          today={adelaideClock().date}
                          readOnly={store.readOnly}
                          change={update => !store.readOnly && Boolean(store.mutate(w => update(w, adelaideTimestamp())))}
                          onBook={job => openUpkeepTask(jobItem(job))}
                        />
                        <AreaSuggestions
                          workspace={store.workspace}
                          today={adelaideClock().date}
                          readOnly={store.readOnly}
                          change={update => !store.readOnly && Boolean(store.mutate(w => update(w, adelaideTimestamp())))}
                          onDoNow={job => openAsset({ ...jobItem(job) }, "log")}
                        />
                        <WorkSuggestions
                          workspace={store.workspace}
                          today={adelaideClock().date}
                          readOnly={store.readOnly}
                          change={update => {
                            if (store.readOnly) return false;
                            let changed = false;
                            const ok = store.mutate(w => {
                              const next = update(w, adelaideTimestamp());
                              changed = next !== w;
                              return next;
                            });
                            return Boolean(ok) && changed;
                          }}
                          onOpenWork={() => navigate("work")}
                        />
                      </>
                    }
                  />
                ) : view === "near" ? (
                  <NearMeView
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    onOpenNote={note => {
                      setLinkNoteId(note.id);
                      navigate("journal");
                    }}
                    location={location}
                    manualPlaceId={manualPlaceId}
                    onManualPlace={setManualPlaceId}
                    voice={voice}
                    readOnly={store.readOnly}
                  />
                ) : view === "compass-view" ? (
                  <CompassStatusView
                    workspace={store.workspace}
                    onOpenProject={openProjectById}
                    onOpenImperative={openImperativeById}
                    onRead={voice.read}
                  />
                ) : view === "imperatives" ? (
                  <ImperativesView
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    onOpenGoal={openGoal}
                    readOnly={store.readOnly}
                    focusId={focusImperativeId}
                    onFocusDone={() => setFocusImperativeId(null)}
                  />
                ) : view === "calendar" ? (
                  <CalendarView
                    {...(openBoard ? { initialMode: "board" as const } : {})}
                    workspace={store.workspace}
                    tasks={tasks}
                    projects={store.workspace.projects}
                    onMutate={store.mutate}
                    onAutoSave={(task, baseline, triggerWash) =>
                      saveCapturedTask(
                        task,
                        false,
                        triggerWash !== false,
                        baseline,
                        true
                      ) as TaskAutosaveSaveResult
                    }
                    autosaveCloud={autosaveCloud}
                    onOpenTask={openTaskView}
                    onOpenProject={openProjectById}
                    onPlanUpkeep={(item, date) => openUpkeepTask(item, date ?? undefined)}
                    onCaptureAt={openAdd}
                    readOnly={store.readOnly}
                    onReadText={readOutLoud}
                    onRegisterRead={reader => { calendarReadRef.current = reader; }}
                  />
                ) : view === "obligations" ? (
                  <ObligationsView
                    workspace={store.workspace}
                    day={now}
                    readOnly={store.readOnly}
                    voice={voice}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    focusId={focusObligationId}
                    scanFile={shareScanFile}
                    onScanFileUsed={() => setShareScanFile(null)}
                  />
                ) : view === "journal" ? (
                  <DailyLogView
                    voice={voice}
                    onConvertToTask={openNoteAsTask}
                    entries={store.workspace.dailyLog ?? []}
                    readOnly={!!store.readOnly}
                    onSave={saveDailyLog}
                    places={placesOf(store.workspace)}
                    focusId={linkNoteId}
                    onFocusDone={clearLinkNote}
                    listsFor={(entryId, linking, onDone) => (
                      <ParentLists
                        workspace={store.workspace}
                        target={{ kind: "note", id: entryId }}
                        readOnly={store.readOnly}
                        onMutate={listMutate}
                        onOpenList={openList}
                        quiet
                        startAdding={linking}
                        onAddingDone={onDone}
                      />
                    )}
                  />
                ) : view === "decisions" ? (
                  <DecisionLogView workspace={store.workspace} voice={voice} />
                ) : view === "evidence" ? (
                  <EvidenceFeedView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    onOpenTask={openTaskView}
                    onOpenProject={openProjectById}
                    onSaveEvidence={saveEvidence}
                    onDeleteEvidence={deleteEvidence}
                    voice={voice}
                  />
                ) : view === "sites" ? (
                  <SiteCardsView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    voice={voice}
                    onSave={saveSiteCard}
                    onStatusChange={changeSiteCardStatus}
                  />
                ) : view === "shopping" ? (
                  <ListsView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    readRef={listsReadRef}
                    focusTemplateId={listFocus}
                    onFocusHandled={() => setListFocus(null)}
                    onMutate={update => {
                      if (!allowed()) return false;
                      const accepted = store.mutate(update);
                      if (!accepted) {
                        toast.error("List change was not saved. Check sync and try again.");
                      }
                      return accepted;
                    }}
                  />
                ) : view === "work" ? (
                  <WorkView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    onMutate={update => {
                      if (!allowed()) return false;
                      const accepted = store.mutate(update);
                      if (!accepted) toast.error("Work change was not saved. Check sync and try again.");
                      return accepted;
                    }}
                    onOpenTask={id => {
                      const t = store.workspace.tasks.find(x => x.id === id);
                      if (t) openTaskView(t);
                    }}
                    onBook={job => openUpkeepTask(jobItem(job))}
                    onSkipped={undoToast}
                    onProblemTask={title => openCapture(false, "", title, "Found on a visit.", true)}
                    onEditPlace={siteId => {
                      setAssetFocus({ assetId: siteId });
                      navigate("assets");
                    }}
                    focus={workFocus}
                    onFocusHandled={() => setWorkFocus(null)}
                  />
                ) : view === "assets" ? (
                  <AssetsView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    onMutate={update => {
                      if (!allowed()) return false;
                      const accepted = store.mutate(update);
                      if (!accepted) {
                        toast.error(
                          "Asset change was not saved. Check sync and try again."
                        );
                      }
                      return accepted;
                    }}
                    readRef={assetsReadRef}
                    focus={assetFocus}
                    onFocusHandled={() => setAssetFocus(null)}
                    onCreateTask={openUpkeepTask}
                    onSkipped={undoToast}
                    onOpenTask={id => {
                      const t = store.workspace.tasks.find(x => x.id === id);
                      if (t) openTaskView(t);
                    }}
                    onOpenList={openList}
                    onOpenObligations={() => navigate("obligations")}
                    onOpenWork={() => navigate("work")}
                  />
                ) : view === "pipeline" ? (
                  <WorkPipelineView
                    workspace={store.workspace}
                    kinds={kinds}
                    onOpenTask={openTaskView}
                    onDone={id => done(id)}
                    onOpenProject={openProjectById}
                  />
                ) : view === "routine" ? (
                  <RoutineRunnerView
                    workspace={store.workspace}
                    kinds={kinds}
                    readOnly={store.readOnly}
                    onToggleChecklist={toggleRoutineChecklist}
                    onCompleteTask={id => done(id)}
                    onOpenTask={openTaskView}
                    onRead={voice.read}
                  />
                ) : view === "yearWheel" ? (
                  <YearWheelView
                    workspace={store.workspace}
                    day={now}
                    kinds={kinds}
                    onOpenTask={openTaskView}
                    onOpenProject={openProjectById}
                    onOpenObligation={openObligationById}
                    onOpenReview={() => navigate("weekly")}
                    onRead={voice.read}
                  />
                ) : view === "moveEnergy" ? (
                  <MoveEnergyView day={now} />
                ) : view === "sort" ? (
                  <SortView
                    workspace={store.workspace}
                    today={now}
                    readOnly={store.readOnly}
                    voice={voice}
                    onApply={applyCard}
                    onFinish={() => {
                      navigate("attention");
                    }}
                  />
                ) : view === "linkcheck" ? (
                  <LinkCheckView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    onMutate={store.mutate}
                    onOpenProject={openProjectById}
                  />
                ) : view === "blocks" ? (
                  <BlocksView
                    workspace={store.workspace}
                    tasks={tasks}
                    readOnly={store.readOnly}
                    onMutate={update => {
                      if (!allowed()) return false;
                      const accepted = store.mutate(update);
                      if (!accepted) toast.error("That was not saved. Check sync and try again.");
                      return accepted;
                    }}
                    readRef={blocksReadRef}
                    wrap={{ onDone: id => { done(id); }, onMove: openTaskWhen, onOpen: openTaskView, onUndoToast: undoToast }}
                  />
                ) : view === "ideas" ? (
                  <FrontOfMindView
                    workspace={store.workspace}
                    readOnly={store.readOnly}
                    onMutate={update => {
                      if (!allowed()) return false;
                      const accepted = store.mutate(update);
                      if (!accepted) toast.error("That was not saved. Check sync and try again.");
                      return accepted;
                    }}
                    onMakeTask={openFrontOfMindTask}
                    readRef={fomReadRef}
                  />
                ) : view === "weather" ? (
                  <WeatherView />
                ) : view === "people" ? (
                  <PeopleView
                    workspace={store.workspace}
                    day={now}
                    readOnly={store.readOnly}
                    onMutate={store.mutate}
                    voice={voice}
                  />
                ) : view === "credentialRenewals" ? (
                  <CredentialRenewalsView
                    workspace={store.workspace}
                    day={now}
                    readOnly={store.readOnly}
                    voice={voice}
                    onMutate={store.mutate}
                  />
                ) : view === "invoices" ? (
                  <InvoicesView
                    workspace={store.workspace}
                    day={now}
                    readOnly={store.readOnly}
                    voice={voice}
                    onMutate={store.mutate}
                  />
                ) : view === "projects" || view === "matrix" ? (
                  <LifeView
                    view={view}
                    workspace={store.workspace}
                    onMutate={store.mutate}
                    onOpenTask={openTaskView}
                    onAddTask={id => openCapture(false, id)}
                    onOpenGoal={openGoal}
                    focusProjectId={focusProjectId}
                    onFocusDone={() => setFocusProjectId(null)}
                    readOnly={store.readOnly}
                    onDoneTask={id => done(id)}
                    onOpenList={openList}
                    hub={projectsHub}
                  />
                ) : view === "cloud" ? (
                  <SharedDataPanel
                    store={store}
                    onSheet={() => navigate("sheet")}
                    voice={voice}
                  />
                ) : view === "sheet" ? (
                  <SheetView
                    store={store}
                    onConnect={() => navigate("cloud")}
                    onOpen={openTaskView}
                  />
                ) : view === "settings" ? (
                  <SettingsView
                    tasks={tasks}
                    kind={store.kind}
                    remindersPanel={
                      <RemindersPanel store={store} voice={voice} />
                    }
                    backupPanel={
                      <BackupPanel
                        store={store}
                        shared={store.cloud.active}
                        onRead={voice.read}
                        onStopReading={voice.stopSpeaking}
                        onRestore={
                          store.cloud.active
                            ? store.cloud.restoreBackup
                            : undefined
                        }
                        onRestored={() => {
                          closeTaskPanel();
                          setCapture(false);
                          setFocusOpen(false);
                          navigate("attention");
                          toast.success(
                            "Backup restored with its original identities and links."
                          );
                        }}
                      />
                    }
                    onScenario={s => {
                      store.loadDemo(s);
                      navigate("attention");
                      toast(
                        "Sample scenario loaded. Personal data was not touched."
                      );
                    }}
                    onImport={added => {
                      if (allowed())
                        store.mutate(w => ({
                          ...w,
                          tasks: [...w.tasks, ...added],
                        }));
                    }}
                    onPersonal={() => changeWorkspace("personal")}
                    onDemo={() => changeWorkspace("demo")}
                    installAvailable={!!install}
                    onInstall={async () => {
                      if (install) {
                        await install.prompt();
                        await install.userChoice;
                        setInstall(null);
                      }
                    }}
                    readOnly={store.readOnly}
                  />
                ) : (
                  <WorkViews
                    view={view}
                    workspace={store.workspace}
                    tasks={tasks}
                    projects={store.workspace.projects}
                    imperatives={store.workspace.imperatives}
                    search={search}
                    filter={filter}
                    onSearch={setSearch}
                    onFilter={setFilter}
                    onOpen={openTaskView}
                    onStart={start}
                    onDone={done}
                    onReview={review}
                    onAdd={() => openCapture()}
                    onOpenList={openList}
                  />
                )}
                {!v2Screen && <footer className="app-footer">
                  <span>
                    <ShieldCheck size={13} />
                    {store.kind === "demo"
                      ? "Sample data · browser only"
                      : store.cloud.active
                        ? `Personal server space · ${store.cloud.status}`
                        : "Personal browser space · not shared"}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => navigate("settings")}
                  >
                    Portable by design
                    <ArrowUpRightIcon />
                  </button>
                </footer>}
              </main>
            </div>
            <nav className="mobile-bottom" aria-label="Quick navigation">
              {MOBILE_TABS.map(tab => {
                const active =
                  view === tab.view;
                const Icon = TAB_ICONS[tab.key];
                return (
                  <button
                    key={tab.key}
                    className={active ? "active" : ""}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      navigate(tab.view);
                      setMobileMenu(false);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <Icon size={19} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
              <CaptureHoldButton
                className="tab-capture"
                onTap={() => openAdd()}
                onHold={() => window.location.assign("/voice?listen=1")}
              />
            </nav>
            {upkeepLogTaskId && (
              <UpkeepLogPrompt
                key={upkeepLogTaskId}
                workspace={store.workspace}
                taskId={upkeepLogTaskId}
                today={adelaideClock().date}
                onMutate={update => {
                  if (!allowed()) return false;
                  return store.mutate(update);
                }}
                onClose={() => setUpkeepLogTaskId(null)}
                onAfterPhoto={file => {
                  void photoActions.attach(upkeepLogTaskId, file, "after");
                }}
              />
            )}
            {afterPhotoTaskId && store.workspace.tasks.some(t => t.id === afterPhotoTaskId) && (
              <AfterPhotoPrompt
                key={afterPhotoTaskId}
                task={store.workspace.tasks.find(t => t.id === afterPhotoTaskId)!}
                onPick={file => {
                  void photoActions.attach(afterPhotoTaskId, file, "after");
                }}
                onClose={() => setAfterPhotoTaskId(null)}
              />
            )}
            {photoActions.banner && (
              <PhotoBanner
                key={photoActions.banner.key}
                banner={photoActions.banner}
                onClose={photoActions.closeBanner}
                onUndo={() => void photoActions.undoBanner()}
                onOpen={() => {
                  const task = store.workspace.tasks.find(t => t.id === photoActions.banner?.taskId);
                  photoActions.closeBanner();
                  if (task) openTaskView(task);
                }}
                onMarkUp={() => {
                  const current = photoActions.banner;
                  if (!current?.photoId) return;
                  photoActions.closeBanner();
                  setBannerMarkup({ taskId: current.taskId, photoId: current.photoId });
                }}
              />
            )}
            {bannerMarkup && (() => {
              const photo = photosOf(store.workspace.tasks.find(t => t.id === bannerMarkup.taskId)).find(
                p => p.id === bannerMarkup.photoId
              );
              if (!photo) return null;
              return (
                <PhotoMarkup
                  photo={photo}
                  onCancel={() => setBannerMarkup(null)}
                  onSave={shapes => {
                    if (allowed())
                      store.mutate(w =>
                        setPhotoMarkup(w, bannerMarkup.taskId, bannerMarkup.photoId, shapes, adelaideTimestamp())
                      );
                    setBannerMarkup(null);
                  }}
                />
              );
            })()}
            {notificationsOpen && (
              <NotificationsSheet
                workspace={store.workspace}
                readOnly={store.readOnly}
                onMutate={store.mutate}
                onClose={() => setNotificationsOpen(false)}
              />
            )}
            {v2Screen && screenMenu && (
              <TodayCalendarMenuSheet
                kind={screenMenu}
                page={v2Page}
                appearance={appearance}
                onAppearance={changeAppearance}
                connectionText={topbarConnectionText}
                flagCount={orphanReport(tasks).count}
                canUndo={store.canUndo}
                onClose={() => setScreenMenu(null)}
                onFlag={() => setOrphanOpen(true)}
                onConnection={() => navigate("cloud")}
                onIntention={() => setIntentionOpen("listen")}
                onReanchor={() => setReanchorOpen(true)}
                onBackups={() => navigate("settings")}
                onSpeak={() => openCapture(true)}
                onRead={readCurrentScreen}
                onUndo={() => {
                  if (!store.canUndo) return;
                  store.undo();
                  toast("Last change undone.");
                }}
                extraRows={[
                  ...(view === "assets" && (store.workspace.assets ?? []).some(a => a.logs.some(l => l.cost !== null))
                    ? [{ label: "Export costs (CSV)", onClick: () => downloadAssetCosts(store.workspace) }]
                    : []),
                  { label: "Notifications & sounds", onClick: () => setNotificationsOpen(true) },
                ]}
              />
            )}
            {v2Screen && (
              <CaptureHoldButton
                className="v2-floating-capture desktop-capture"
                onTap={() => openAdd()}
                onHold={() => window.location.assign("/voice?listen=1")}
              />
            )}
            <OrphanSheet
              open={orphanOpen}
              onClose={() => setOrphanOpen(false)}
              workspace={store.workspace}
              onMutate={store.mutate}
              onOpenTask={openTaskView}
              onRead={voice.read}
              readOnly={store.readOnly}
            />
            {selectedTask && taskPanelMode === "view" && (
              <TaskSheet
                key={`sheet-${selectedTask.id}`}
                task={selectedTask}
                workspace={store.workspace}
                today={now}
                minute={adelaideClock().minutes}
                readOnly={store.readOnly}
                openWhen={sheetWhen}
                onClose={closeTaskPanel}
                onApply={change => applyCard(selectedTask.id, change)}
                onDone={id => done(id, undefined, true)}
                onReopen={reopenDoneTask}
                onCompleteSubtask={id => done(id, undefined, true, true)}
                onOpenTask={openTaskView}
                onReorderSubtasks={reorderSubtasks}
                onConfirmSuggestion={(id, parentId) =>
                  updateSuggestedSubtask(id, parentId, "confirm")
                }
                onDismissSuggestion={(id, parentId) =>
                  updateSuggestedSubtask(id, parentId, "dismiss")
                }
                onConfirmAll={confirmAllSuggestedSubtasks}
                onRead={voice.read}
                canUndo={store.canUndo}
                onUndo={() => {
                  if (!store.canUndo) return;
                  store.undo();
                  toast("Last change undone.");
                }}
                onAllSettings={() => openTaskEditor(selectedTask)}
                onDelete={deleteTask}
                onSkipThis={skipThis}
                onOpenBoard={() => { closeTaskPanel(); navigate("compass-directory"); }}
                photos={
                  store.cloud.active && <TaskPhotos
                    task={tasks.find(task => task.id === selectedTask.id) ?? selectedTask}
                    keepLocation={keepsPhotoLocation(store.workspace)}
                    readOnly={store.readOnly}
                    busy={photoActions.busyTaskId === selectedTask.id}
                    onAdd={file => {
                      void photoActions.attach(selectedTask.id, file, null);
                    }}
                    onMutate={change => allowed() && Boolean(store.mutate(change))}
                  />
                }
                lists={
                  <ParentLists
                    workspace={store.workspace}
                    target={{ kind: "task", id: selectedTask.id }}
                    readOnly={store.readOnly}
                    onMutate={listMutate}
                    onOpenList={openList}
                  />
                }
              />
            )}
            {selectedTask && taskPanelMode === "edit" && (
              <TaskEditor
                key={selectedTask.id}
                task={selectedTask}
                tasks={tasks}
                projects={store.workspace.projects}
                imperatives={store.workspace.imperatives}
                whyChains={projectId =>
                  projectId ? chainsForProject(store.workspace, projectId) : []
                }
                onOpenGoal={id => {
                  closeTaskPanel();
                  openGoal(id);
                }}
                whyFor={projectId =>
                  describeWhy(
                    store.workspace,
                    store.workspace.projects.find(p => p.id === projectId)
                  )
                }
                onClose={() => setTaskPanelMode("view")}
                onOpenTask={openTaskView}
                onAddSubtask={newSubtask}
                places={placesOf(store.workspace)}
                lists={
                  <ParentLists
                    workspace={store.workspace}
                    target={{ kind: "task", id: selectedTask.id }}
                    readOnly={store.readOnly}
                    onMutate={listMutate}
                    onOpenList={openList}
                  />
                }
                onManagePlaces={() => {
                  closeTaskPanel();
                  navigate("near");
                }}
                placeSearchNear={location.position}
                onAddPlace={
                  store.readOnly
                    ? undefined
                    : input => {
                        let error = "";
                        const holder: { saved?: PlaceSaveResult } = {};
                        const ok = store.mutate(w => {
                          const r = addPlace(w, { ...input, radius: DEFAULT_RADIUS });
                          if (r.error !== null) {
                            error = r.error;
                            return w;
                          }
                          holder.saved = { place: r.place, places: placesOf(r.workspace), error: null };
                          return r.workspace;
                        });
                        if (error) return { place: null, error };
                        if (ok === false || !holder.saved)
                          return { place: null, error: "The place was not saved. Check sync and try again." };
                        return holder.saved;
                      }
                }
                onCompleteSubtask={id => done(id, undefined, true, true)}
                onDeleteSubtask={store.readOnly ? undefined : deleteSubtask}
                onReopenDropped={store.readOnly ? undefined : reopenDropped}
                onSave={task => {
                  if (!selectedTask) return false;
                  const result = saveTaskDraft(task, selectedTask, false);
                  if (!result.accepted) {
                    toast.error(result.message);
                    return false;
                  }
                  setTaskPanelMode("view");
                  toast.success(
                    storeRef.current.cloud.active
                      ? "Your edit is held here. Check sync confirmation above."
                      : "Your next step is saved."
                  );
                  return true;
                }}
                onAutosave={(task, baseline) =>
                  saveTaskDraft(task, baseline, true)
                }
                autosaveCloud={autosaveCloud}
                onDone={done}
                onRead={voice.read}
              />
            )}
            {pendingShare && !capture && (
              <ShareSheet
                key={pendingShare.at}
                share={pendingShare}
                photo={sharePhoto}
                tasks={tasks}
                captureProject={sessionProject?.title ?? null}
                canSave={
                  !store.readOnly &&
                  !store.cloud.previewing &&
                  !store.cloud.startupBlocked &&
                  (!store.cloud.active || (store.cloud.status === "synced" && !store.cloud.pending))
                }
                onSave={(kind, wording, link, extra) => {
                  if (!allowed()) return false;
                  let saved = false;
                  const accepted = store.mutate(w => {
                    const r = saveShare(w, { kind, wording, link, extra, stamp: adelaideTimestamp(), day: adelaideClock().date });
                    saved = !!r;
                    return r ? r.workspace : w;
                  });
                  if (!accepted || !saved) {
                    toast.error("That was not saved. Check sync and try again.");
                    return false;
                  }
                  toast.success(kind === "task" ? (sessionProject ? `Saved to ${sessionProject.title}, for Not set up.` : "Task saved, for Not set up.") : kind === "idea" ? "Saved to Front of Mind." : "Note saved.");
                  closeShare();
                  return true;
                }}
                onApplyMany={change => {
                  if (!allowed()) return false;
                  const ok = store.mutate(change);
                  if (ok) closeShare();
                  return ok;
                }}
                onPhotoTask={(file, words) => {
                  if (!allowed()) return;
                  void photoActions.startPhotoTask(
                    file,
                    words,
                    sessionProject ? { projectId: sessionProject.id, session: true } : null
                  );
                  closeShare();
                }}
                onScanBill={file => {
                  setShareScanFile(file);
                  closeShare();
                  navigate("obligations");
                }}
                onClose={closeShare}
              />
            )}
            {calendarAdd && (
              <CalendarAdd
                key={calendarAdd.kind}
                kind={calendarAdd.kind}
                carry={calendarAdd.carry}
                workspace={store.workspace}
                readOnly={store.readOnly}
                onMutate={update => allowed() && Boolean(storeRef.current.mutate(update))}
                onSwitch={switchAdd}
                onAdded={undoToast}
                onClose={() => setCalendarAdd(null)}
              />
            )}
            {capture && (
              <CaptureDialog
                voice={voice}
                focused={focused}
                initialText={captureInitialText}
                initialNotes={captureInitialNotes}
                initialLink={captureLink}
                manualReviewOnly={captureManualReviewOnly}
                sourceAlreadyShared={captureAssetSource !== null}
                projects={store.workspace.projects}
                tasks={tasks}
                autosaveCloud={autosaveCloud}
                initialProjectId={captureProjectId}
                places={store.workspace.places ?? []}
                imperatives={store.workspace.imperatives ?? []}
                zones={zoneChoices(blocksOf(store.workspace))}
                initialWhen={captureAt ? { date: captureAt.date, time: captureAt.time, minutes: captureAt.minutes ?? undefined } : undefined}
                onSwitchKind={captureTabs ? switchAdd : undefined}
                initialZoneId={captureAt?.zoneId ?? undefined}
                onAdd={(task, baseline) =>
                  saveCapturedTask(task, true, false, baseline, true)
                }
                onAutoSave={(task, baseline) =>
                  saveCapturedTask(task, false, true, baseline) as TaskAutosaveSaveResult
                }
                onClose={() => {
                  setCapture(false);
                  setCaptureAssetSource(null);
                  setCaptureFomSource(null);
                }}
                onAddFrontOfMind={addToFrontOfMind}
                onPhoto={!store.cloud.active ? undefined : (file, words, capturedTaskId, projectId) => {
                  if (capturedTaskId && store.workspace.tasks.some(t => t.id === capturedTaskId)) {
                    void photoActions.attach(capturedTaskId, file, "before", { banner: true });
                  } else {
                    // A session photo starts a new task in that project; otherwise no Place.
                    void photoActions.startPhotoTask(
                      file,
                      words,
                      projectId ? { projectId, session: projectId === store.workspace.captureSession?.projectId } : null
                    );
                  }
                }}
                captureSession={sessionProject ? { projectId: sessionProject.id, title: sessionProject.title } : null}
                onStartCaptureSession={startSession}
                onEndCaptureSession={endSession}
                onApplyMany={change => {
                  if (!allowed()) return false;
                  return store.mutate(change);
                }}
                onCommand={command => {
                  if (!focused || focused.state === "done") return false;
                  if (command === "complete") return done(focused.id);
                  else if (command === "defer") return defer(focused.id);
                  else
                    voice.read(
                      `${focused.title}. Next step: ${store.workspace.focus?.step || focused.nextAction}`
                    );
                  return true;
                }}
              />
            )}
            {focusOpen && focused && store.workspace.focus && !capture && (
              <FocusDialog
                task={focused}
                projectTitle={
                  store.workspace.projects.find(p => p.id === focused.projectId)
                    ?.title
                }
                focus={store.workspace.focus}
                remoteFocus={store.cloud.remoteFocus}
                takeoverPending={store.cloud.focusTransferPending}
                takeoverBlocked={store.readOnly}
                takeoverStatus={store.cloud.status}
                takeoverError={store.cloud.error}
                onTakeFocus={requestFocusHere}
                onFocus={focus => {
                  const accepted = store.saveFocus(focus, store.generation);
                  if (!accepted)
                    toast.error(
                      "Focus was not changed. Check sync or use explicit takeover."
                    );
                  return accepted;
                }}
                onClose={() => setFocusOpen(false)}
                onDone={done}
                onEdit={openTaskView}
                onRead={voice.read}
                onVoice={() => openCapture(true)}
              />
            )}
          </div>
          {intentionOpen && (
            <IntentionDialog onClose={() => setIntentionOpen(false)}>
              <TodayFrame
                workspace={store.workspace}
                onMutate={store.mutate}
                onOpenTask={t => {
                  setIntentionOpen(false);
                  openTaskView(t);
                }}
                onStartTask={t => {
                  setIntentionOpen(false);
                  start(t);
                }}
                readOnly={store.readOnly}
                blockedReason={intentionBlockedReason}
                syncStatus={store.cloud.active ? store.cloud.status : "local"}
                onRetry={store.cloud.active ? store.cloud.retry : undefined}
                voice={capture ? undefined : voice}
                autoListen={intentionOpen === "listen"}
              />
            </IntentionDialog>
          )}
          {reanchorOpen && (
            <ReanchorDialog
              workspace={store.workspace}
              day={now}
              nowTask={nowTask}
              onRead={voice.read}
              onClose={() => {
                voice.stopSpeaking();
                setReanchorOpen(false);
                if (view === "attention") {
                  setTimeout(
                    () =>
                      document.getElementById("today-now")?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      }),
                    50
                  );
                }
              }}
              onSetIntention={() => {
                voice.stopSpeaking();
                setReanchorOpen(false);
                setIntentionOpen("listen");
              }}
            />
          )}
        </AidsProvider>
        </PlacesContext.Provider>
      </TaskKindContext.Provider>
      </PhotoInputsProvider>
    </TaskListContext.Provider>
  );
}
function ArrowUpRightIcon() {
  return <span aria-hidden="true">↗</span>;
}
/** History line when a save changes which task this one sits under. */
function parentChangeNote(
  tasks: Task[],
  before: Task,
  after: Task
): string | null {
  const was = before.parent;
  const now = after.parent;
  if (was?.id === now?.id && was?.suggested === now?.suggested) return null;
  const title = (id: string) =>
    `“${tasks.find(t => t.id === id)?.title ?? "a task"}”`;
  if (!now)
    return was?.suggested
      ? `Rejected suggested parent ${title(was.id)}.`
      : "Moved to the top level.";
  if (was?.id === now.id && was.suggested && !now.suggested)
    return `Confirmed suggested parent ${title(now.id)}.`;
  return `Made it a subtask of ${title(now.id)}.`;
}
