export const CLAIMS_DESK_TIME_ZONE = "America/New_York";
export const CLAIMS_DESK_SLA_BUSINESS_MINUTES = 240;
export type ClaimsDeskCardKey =
  | "answered"
  | "voicemails"
  | "overdue"
  | "no_note";
export type ClaimsDeskFocusSelection =
  | "focus_overdue"
  | "focus_due_soon"
  | "focus_outside_hours"
  | "focus_callbacks";
export type ClaimsDeskSelection =
  | ClaimsDeskCardKey
  | ClaimsDeskFocusSelection
  | "inbound"
  | "inbound_missed"
  | "callbacks"
  | "callbacks_on_time"
  | "intake_to_return"
  | "voicemail_received"
  | "intake_received"
  | "business_inbound"
  | "business_answered";
export type ClaimsDeskPeriodKey =
  | "today"
  | "week"
  | "7d"
  | "30d"
  | "month"
  | "q1"
  | "q2"
  | "q3"
  | "q4"
  | "h1"
  | "h2"
  | "ytd"
  | "all";
export type ClaimsDeskTimeWindow =
  | "business_hours"
  | "before_hours"
  | "after_hours"
  | "weekend";
export type ClaimsDeskWaitBucket =
  | "under_15s"
  | "15_29s"
  | "30_59s"
  | "60_119s"
  | "120s_plus"
  | "unknown";
export type ClaimsDeskSnapshotInput = {
  period?: ClaimsDeskPeriodKey;
  month?: string;
  year?: number;
  handlerId?: number;
  selection?: ClaimsDeskSelection;
  day?: string;
  week?: string;
  hour?: number;
  dayOfWeek?: number;
  callStatus?: string;
  timeWindow?: "business_hours" | "before_hours" | "after_hours" | "weekend";
  assignment?: "automatic" | "manual" | "unknown";
  waitBucket?: ClaimsDeskWaitBucket;
  /** Elapsed receipt age, independent of the four Eastern business-hour SLA. */
  receivedWithinHours?: number;
  receivedAgeBucket?: "under_4h" | "4_24h" | "24_48h" | "48h_plus";
  sort?: "oldest" | "newest";
  offset?: number;
  limit?: number;
};
export type ClaimsDeskScope = {
  kind: "all" | "handler";
  handlerId: number | null;
  handlerName: string | null;
  sourceHandlerIds: number[];
};
/** Current priorities are independent of reporting/chart/receipt filters. */
export type ClaimsDeskFocus = {
  now: Date;
  scope: ClaimsDeskScope;
  overdue: number;
  dueSoon: number;
  outsideHoursMissed: number;
  dueSoonBusinessMinutes: 60;
  outsideHoursWindowHours: 24;
};
export type ClaimsDeskCallbackQueue = {
  now: Date;
  scope: ClaimsDeskScope;
  overdue: number;
  dueSoon: number;
  totalOpen: number;
  rows: ClaimsDeskRecord[];
  handlerSummary: {
    handlerId: number | null;
    handlerName: string | null;
    overdue: number;
    dueSoon: number;
    totalOpen: number;
  }[];
};
export type ClaimsDeskPeriod = {
  key: string;
  label: string;
  start: Date | null;
  end: Date;
  scheduledEnd?: Date;
  partial?: boolean;
  temporalStatus?: "elapsed" | "future";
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
  callStatus?: string | null;
  receivedTimeWindow?: ClaimsDeskTimeWindow;
  waitTimeSeconds?: number | null;
  waitTimeEvidence?: "verified_source_wait" | "unknown";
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
/** Counts describe retained inbound history, never verified offered-call coverage. */
export type ClaimsDeskPerformanceWindow = {
  key: string;
  label: string;
  start: Date | null;
  end: Date;
  scheduledEnd: Date;
  status: "recorded" | "no_records" | "future";
  partial: boolean;
  elapsedSeconds: number;
  coverage: "unverified";
  coverageReason: string;
  inboundReceived: number | null;
  inboundAnswered: number | null;
  inboundUnanswered: number | null;
  answerRate: number | null;
  businessHoursReceived: number | null;
  businessHoursAnswered: number | null;
  businessHoursAnswerRate: number | null;
  selection?: ClaimsDeskSnapshotInput;
};
export type ClaimsDeskPerformanceComparison = {
  available: boolean;
  basis: "equal_elapsed" | "unavailable";
  label: string;
  reason: string | null;
  current: ClaimsDeskPerformanceWindow;
  previous: ClaimsDeskPerformanceWindow | null;
  receivedChange: number | null;
  answeredChange: number | null;
  unansweredChange: number | null;
  answerRateChangePoints: number | null;
  percentReceivedChange: number | null;
};
export type ClaimsDeskPerformance = {
  selected: ClaimsDeskPerformanceWindow;
  comparison: ClaimsDeskPerformanceComparison;
  halfYearComparison: ClaimsDeskPerformanceComparison;
  calendarPeriods: ClaimsDeskPerformanceWindow[];
  ytdProgress: {
    year: number;
    calendarElapsedPercent: number;
    elapsedDays: number;
    daysInYear: number;
    targetStatus: "not_configured";
    current: ClaimsDeskPerformanceWindow;
    comparison: ClaimsDeskPerformanceComparison;
    months: ClaimsDeskPerformanceWindow[];
  };
  unanswered: {
    total: number;
    denominator: number;
    percentOfInbound: number | null;
    byTimeWindow: {
      timeWindow: ClaimsDeskTimeWindow;
      label: string;
      count: number;
      percentOfUnanswered: number | null;
      selection: {
        selection: "inbound_missed";
        timeWindow: ClaimsDeskTimeWindow;
      };
    }[];
    byOutcome: {
      status: string;
      count: number;
      percentOfUnanswered: number | null;
      selection: { selection: "inbound_missed"; callStatus: string };
    }[];
    abandonedWait: {
      status: "available" | "partial" | "unavailable";
      totalAbandoned: number;
      knownWaitCount: number;
      unknownWaitCount: number;
      medianSeconds: number | null;
      buckets: {
        key: ClaimsDeskWaitBucket;
        label: string;
        count: number;
        percentOfKnown: number | null;
        selection: {
          selection: "inbound_missed";
          callStatus: "abandoned";
          waitBucket: ClaimsDeskWaitBucket;
        };
      }[];
      reason: string;
    };
  };
  historicalAvailability: { status: "unavailable"; reason: string };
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
    byTimeWindow: {
      timeWindow: "business_hours" | "before_hours" | "after_hours" | "weekend";
      label: string;
      missed: number;
    }[];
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
  performance?: ClaimsDeskPerformance;
};
