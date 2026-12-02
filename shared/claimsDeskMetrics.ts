export const CLAIMS_DESK_TIME_ZONE = "America/New_York";
export const CLAIMS_DESK_SLA_BUSINESS_MINUTES = 240;
export type ClaimsDeskCardKey =
  | "answered"
  | "voicemails"
  | "overdue"
  | "no_note";
export type ClaimsDeskSelection =
  | ClaimsDeskCardKey
  | "inbound"
  | "inbound_missed"
  | "callbacks"
  | "callbacks_on_time"
  | "intake_to_return"
  | "voicemail_received"
  | "intake_received"
  | "business_inbound"
  | "business_answered";
export type ClaimsDeskSnapshotInput = {
  period?: "today" | "7d" | "30d" | "month" | "all";
  month?: string;
  handlerId?: number;
  selection?: ClaimsDeskSelection;
  day?: string;
  week?: string;
  hour?: number;
  dayOfWeek?: number;
  callStatus?: string;
  timeWindow?: "business_hours" | "before_hours" | "after_hours" | "weekend";
  assignment?: "automatic" | "manual" | "unknown";
  offset?: number;
  limit?: number;
};
export type ClaimsDeskScope = {
  kind: "all" | "handler";
  handlerId: number | null;
  handlerName: string | null;
  sourceHandlerIds: number[];
};
export type ClaimsDeskPeriod = {
  key: string;
  label: string;
  start: Date | null;
  end: Date;
  comparison: {
    available: boolean;
    reason: string | null;
    currentStart: Date | null;
    currentEnd: Date;
    previousStart: Date | null;
    previousEnd: Date | null;
  };
};
export type ClaimsDeskRecord = {
  key: string;
  callHistoryId: number | null;
  aircallCallId: string | null;
  intakeId: number | null;
  receivedAt: Date;
  callerName: string | null;
  callerPhone: string | null;
  callerOrg: string | null;
  category: string;
  summary: string | null;
  handlerId: number | null;
  handlerName: string | null;
  sourceHandlerIds: number[];
  status: string;
  source: string;
  direction: string | null;
  waitingBusinessMinutes: number | null;
  callbackDueAt: Date | null;
  callbackAt: Date | null;
  slaState:
    | "on_time"
    | "late"
    | "overdue"
    | "pending"
    | "closed_without_callback"
    | "not_applicable";
  localNoteState: "present" | "missing" | "unavailable";
  snapsheetNoteState: "unavailable";
  assignment: "automatic" | "manual" | "unknown";
};
export type ClaimsDeskComparison = {
  current: number | null;
  basis: "today_same_weekday_equal_elapsed" | "unavailable";
  available: boolean;
  label: string;
  previous: number | null;
  change: number | null;
  percentChange: number | null;
  reason: string | null;
};
export type ClaimsDeskCard = {
  key: ClaimsDeskCardKey;
  count: number;
  label: string;
  trend: { day: string; count: number }[];
  trendMeaning: string;
  status: {
    kind: "on_target" | "watch" | "over_target" | "unavailable";
    label: string;
    reason: string;
  };
  comparison: ClaimsDeskComparison;
  selection: ClaimsDeskSelection;
};
export type ClaimsDeskHandlerMetric = {
  handlerId: number;
  name: string;
  sourceHandlerIds: number[];
  inboundAnswered: number;
  inboundUnanswered?: number;
  offeredCalls: number | null;
  answerRate: number | null;
  denominatorStatus: "available" | "partial" | "unavailable";
  denominatorReason: string;
  backlog: {
    total: number;
    automatic: number;
    manual: number;
    unknown: number;
  };
  answeredSelection: { selection: "answered"; handlerId: number };
  backlogSelection: { selection: "intake_to_return"; handlerId: number };
};
export type ClaimsDeskSnapshot = {
  now: Date;
  scope: ClaimsDeskScope;
  period: ClaimsDeskPeriod;
  today: {
    inboundReceived: number;
    inboundAnswered: number;
    answerRate: number | null;
    businessHoursReceived: number;
    businessHoursAnswered: number;
    businessHoursAnswerRate: number | null;
    overdueCallbacks: number;
    oldestWaitingBusinessMinutes: number | null;
  };
  cards: Record<ClaimsDeskCardKey, ClaimsDeskCard>;
  inboundWeek: {
    day: string;
    label: string;
    received: number;
    answered: number;
    missed: number;
    answeredSelection: { selection: "answered"; day: string };
    missedSelection: { selection: "inbound_missed"; day: string };
  }[];
  callbackWeeks: {
    week: string;
    label: string;
    total: number;
    onTime: number;
    late: number;
    overdue: number;
    pending: number;
    excludedClosedWithoutCallback: number;
    rate: number | null;
    target: 90;
    selection: { selection: "callbacks"; week: string };
    onTimeSelection: { selection: "callbacks_on_time"; week: string };
  }[];
  records: {
    rows: ClaimsDeskRecord[];
    total: number;
    offset: number;
    limit: number;
    selection: ClaimsDeskSelection;
    day: string | null;
    week: string | null;
  };
  intakeToReturn: number;
  missedBreakdown?: {
    total: number;
    businessHours: number;
    byHour: { hour: number; missed: number }[];
    byDayOfWeek: { dayOfWeek: number; label: string; missed: number }[];
    byTimeWindow: { timeWindow: "business_hours" | "before_hours" | "after_hours" | "weekend"; label: string; missed: number }[];
    byStatus: { status: string; missed: number }[];
  };
  reconciliation: {
    voicemailReceived: number;
    voicemailCallHistory: number;
    voicemailIntakes: number;
    matched: number;
    callHistoryOnly: number;
    intakeOnly: number;
    intakeReceived: number;
    nonVoicemailIntakes: number;
    duplicateCallsCollapsed: number;
    duplicateIntakesCollapsed: number;
    notesUnavailableCalls: number;
    explanation: string;
  };
  handlerMetrics: ClaimsDeskHandlerMetric[];
  limitations: { code: string; message: string }[];
};
