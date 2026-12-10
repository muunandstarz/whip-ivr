import {
  int,
  bigint,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  boolean,
  float,
  json,
  unique,
  index,
} from "drizzle-orm/mysql-core";

export * from "./rentalSchema";
export * from "./rentalReminderSchema";
export * from "./rentalSenderSchema";
export * from "./avowprintSchema";
export * from "./avowprintSigningSchema";
export * from "./avowprintReminderSchema";
export * from "./klutchSignoffSchema";
export * from "./avowWorkspaceSchema";
export * from "./avowGoogleSchema";
export { avowWorkspaceFolders, avowWorkspaceFileFolders } from "./avowWorkspaceFolderSchema";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  handlerProfileId: int("handlerProfileId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  onboardingSeenAt: timestamp("onboardingSeenAt"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// Claims team handlers
export const handlers = mysqlTable("handlers", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 128 }).notNull(),
  email: varchar("email", { length: 320 }),
  role: varchar("role", { length: 64 }), // e.g. "Claim Handler", "Claim Processor"
  extension: varchar("extension", { length: 3 }).unique(), // Nullable; preserves leading zeroes and serializes extension assignment.
  aircallUserId: int("aircallUserId"),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Handler = typeof handlers.$inferSelect;
export type InsertHandler = typeof handlers.$inferInsert;

// AI-processed intake records from voicemails
export const intakeRecords = mysqlTable("intake_records", {
  id: int("id").autoincrement().primaryKey(),
  aircallCallId: varchar("aircallCallId", { length: 64 }).unique(),
  callerPhone: varchar("callerPhone", { length: 32 }),
  callerName: varchar("callerName", { length: 256 }),
  callerOrg: varchar("callerOrg", { length: 256 }),
  callerType: mysqlEnum("callerType", [
    "carrier",
    "law_office",
    "medical_provider",
    "member",
    "claimant",
    "police",
    "unknown",
  ]).default("unknown"),
  whipClaimNumber: varchar("whipClaimNumber", { length: 128 }),
  callerRefNumber: varchar("callerRefNumber", { length: 128 }),
  callbackPhone: varchar("callbackPhone", { length: 32 }),
  callbackEmail: varchar("callbackEmail", { length: 320 }),
  message: text("message"),
  rawTranscript: text("rawTranscript"),
  handlerId: int("handlerId"),
  handlerName: varchar("handlerName", { length: 128 }),
  status: mysqlEnum("status", ["open", "closed", "escalated"]).default("open").notNull(),
  isRepeatCaller: boolean("isRepeatCaller").default(false).notNull(),
  repeatCallCount: int("repeatCallCount").default(0).notNull(),
  priority: mysqlEnum("priority", ["normal", "high", "urgent"]).default("normal").notNull(),
  source: mysqlEnum("source", ["voicemail", "manual", "live_call"]).default("voicemail").notNull(),
  routingMethod: mysqlEnum("routingMethod", ["ivr", "extension", "manual"]).default("ivr"),
  aircallRecordingUrl: text("aircallRecordingUrl"),
  notes: text("notes"),
  // Claim number matching
  claimMatchType: varchar("claimMatchType", { length: 32 }), // exact | vin_fragment | claim_fragment | partial | none
  claimMatchConfidence: int("claimMatchConfidence"), // 0-100
  snapsheetClaimUrl: text("snapsheetClaimUrl"), // direct link to Snapsheet claim
  // Callback QA tracking
  callbackDueBy: timestamp("callbackDueBy"), // EOB of day voicemail received (5pm local)
  callbackAt: timestamp("callbackAt"),       // when handler actually called back
  callbackHandlerName: varchar("callbackHandlerName", { length: 128 }), // who made the callback
  // Labels: JSON array of strings e.g. ['after_hours', 'direct_voicemail', 'weekend']
  labels: text("labels").default("[]"), // JSON string array
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type IntakeRecord = typeof intakeRecords.$inferSelect;
export type InsertIntakeRecord = typeof intakeRecords.$inferInsert;

// Full call history synced from Aircall API
export const callHistory = mysqlTable("call_history", {
  id: int("id").autoincrement().primaryKey(),
  aircallCallId: varchar("aircallCallId", { length: 64 }).notNull().unique(),
  direction: mysqlEnum("direction", ["inbound", "outbound"]).notNull(),
  status: mysqlEnum("status", [
    "answered",
    "missed",
    "voicemail",
    "transferred",
    "abandoned",
  ]).notNull(),
  callerPhone: varchar("callerPhone", { length: 32 }),
  callerName: varchar("callerName", { length: 256 }),
  aircallNumberId: int("aircallNumberId"),
  aircallNumberName: varchar("aircallNumberName", { length: 128 }),
  agentId: int("agentId"),
  agentName: varchar("agentName", { length: 128 }),
  handlerId: int("handlerId"),
  durationSeconds: int("durationSeconds").default(0),
  waitTimeSeconds: int("waitTimeSeconds").default(0),
  recordingUrl: text("recordingUrl"),
  voicemailUrl: text("voicemailUrl"),
  hasIntakeRecord: boolean("hasIntakeRecord").default(false),
  intakeRecordId: int("intakeRecordId"),
  callerType: varchar("callerType", { length: 50 }),
  callerOrg: varchar("callerOrg", { length: 256 }),
  whipClaimNumber: varchar("whipClaimNumber", { length: 64 }),
  rawTranscript: text("rawTranscript"),
  callSummary: text("callSummary"),
  classifiedByAI: boolean("classifiedByAI").default(false),
  ivrEligible: boolean("ivrEligible").default(false),
  startedAt: timestamp("startedAt").notNull(),
  endedAt: timestamp("endedAt"),
  lossIntakeClaimId: int("lossIntakeClaimId"),
  matchConfidence: float("matchConfidence"),
  callSource: mysqlEnum("callSource", ["ring_group", "extension", "outbound"]),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type CallHistory = typeof callHistory.$inferSelect;
export type InsertCallHistory = typeof callHistory.$inferInsert;

// Weekly AI QA scores per call/agent
export const qaScores = mysqlTable("qa_scores", {
  id: int("id").autoincrement().primaryKey(),
  callHistoryId: int("callHistoryId").notNull(),
  aircallCallId: varchar("aircallCallId", { length: 64 }).notNull(),
  agentId: int("agentId"),
  agentName: varchar("agentName", { length: 128 }),
  handlerId: int("handlerId"),
  weekOf: timestamp("weekOf").notNull(),
  transcript: text("transcript"),
  // Scores 1-10
  greetingScore: float("greetingScore"),
  holdManagementScore: float("holdManagementScore"),
  resolutionScore: float("resolutionScore"),
  empathyScore: float("empathyScore"),
  callControlScore: float("callControlScore"),
  overallScore: float("overallScore"),
  improvementNotes: text("improvementNotes"),
  strengths: text("strengths"),
  rawAiResponse: text("rawAiResponse"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type QaScore = typeof qaScores.$inferSelect;
export type InsertQaScore = typeof qaScores.$inferInsert;

// Repeat caller tracking
export const callerProfiles = mysqlTable("caller_profiles", {
  id: int("id").autoincrement().primaryKey(),
  phone: varchar("phone", { length: 32 }).notNull().unique(),
  name: varchar("name", { length: 256 }),
  org: varchar("org", { length: 256 }),
  callerType: mysqlEnum("callerType", [
    "carrier",
    "law_office",
    "medical_provider",
    "member",
    "claimant",
    "police",
    "unknown",
  ]).default("unknown"),
  totalCalls: int("totalCalls").default(1).notNull(),
  lastCallAt: timestamp("lastCallAt").defaultNow().notNull(),
  claimNumbers: text("claimNumbers"), // JSON array of claim numbers seen
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CallerProfile = typeof callerProfiles.$inferSelect;
export type InsertCallerProfile = typeof callerProfiles.$inferInsert;

// Manager-pushed QA scorecards per handler per week
export const qaScorecards = mysqlTable("qa_scorecards", {
  id: int("id").autoincrement().primaryKey(),
  handlerId: int("handlerId").notNull(),
  handlerName: varchar("handlerName", { length: 128 }).notNull(),
  weekOf: varchar("weekOf", { length: 16 }).notNull(), // ISO date string e.g. "2026-04-21"
  // Scores 1-10
  greetingScore: float("greetingScore"),
  holdManagementScore: float("holdManagementScore"),
  resolutionScore: float("resolutionScore"),
  empathyScore: float("empathyScore"),
  callControlScore: float("callControlScore"),
  overallScore: float("overallScore"),
  strengths: text("strengths"),
  improvements: text("improvements"),
  managerComments: text("managerComments"),
  submittedBy: varchar("submittedBy", { length: 128 }), // manager name
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type QaScorecard = typeof qaScorecards.$inferSelect;
export type InsertQaScorecard = typeof qaScorecards.$inferInsert;

// ─── Claims QA ──────────────────────────────────────────────────────────────
// The Claims QA programme keeps the full, immutable scoring record separate from
// the legacy Weekly QA scorecard summary. Rubric wording is copied to result rows
// at evaluation time so historical audits retain their original standard.
export const claimsQaRubricVersions = mysqlTable("claims_qa_rubric_versions", {
  id: int("id").autoincrement().primaryKey(),
  version: varchar("version", { length: 32 }).notNull().unique(),
  source: varchar("source", { length: 255 }).notNull(),
  status: mysqlEnum("status", ["draft", "published", "retired"]).default("published").notNull(),
  notes: text("notes"),
  createdBy: varchar("created_by", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  publishedAt: timestamp("published_at"),
});
export type ClaimsQaRubricVersion = typeof claimsQaRubricVersions.$inferSelect;

export const claimsQaRubricItems = mysqlTable("claims_qa_rubric_items", {
  id: int("id").autoincrement().primaryKey(),
  rubricVersionId: int("rubric_version_id").notNull(),
  itemKey: varchar("item_key", { length: 32 }).notNull(),
  role: varchar("role", { length: 64 }).notNull(),
  category: varchar("category", { length: 128 }).notNull(),
  checkText: text("check_text").notNull(),
  passingStandard: text("passing_standard").notNull(),
  whereToFind: varchar("where_to_find", { length: 512 }).notNull(),
  gradingMethod: varchar("grading_method", { length: 64 }).notNull(),
  critical: boolean("critical").default(false).notNull(),
  active: boolean("active").default(true).notNull(),
  categoryWeight: float("category_weight"),
  rewriteFlaggedAt: timestamp("rewrite_flagged_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, table => ({
  versionItem: unique("claims_qa_rubric_items_version_item_unique").on(table.rubricVersionId, table.itemKey),
}));
export type ClaimsQaRubricItem = typeof claimsQaRubricItems.$inferSelect;

export const claimsQaEvaluations = mysqlTable("claims_qa_evaluations", {
  id: int("id").autoincrement().primaryKey(),
  evaluationKey: varchar("evaluation_key", { length: 96 }).notNull().unique(),
  sourceLegacyScorecardId: int("source_legacy_scorecard_id").unique(),
  sourceCallHistoryId: int("source_call_history_id"),
  claimNumber: varchar("claim_number", { length: 128 }),
  exposureId: varchar("exposure_id", { length: 128 }),
  role: varchar("role", { length: 64 }).notNull(),
  periodStart: timestamp("period_start"),
  periodEnd: timestamp("period_end"),
  auditDate: timestamp("audit_date").defaultNow().notNull(),
  handlerId: int("handler_id").notNull(),
  handlerName: varchar("handler_name", { length: 128 }).notNull(),
  handlerEmail: varchar("handler_email", { length: 320 }),
  auditorUserId: int("auditor_user_id"),
  auditorName: varchar("auditor_name", { length: 255 }),
  status: mysqlEnum("status", ["not_released", "released", "responded", "in_adjudication", "closed"]).default("not_released").notNull(),
  originalItemsScored: int("original_items_scored").default(0).notNull(),
  originalItemsMet: int("original_items_met").default(0).notNull(),
  originalNotApplicable: int("original_not_applicable").default(0).notNull(),
  originalNotDeterminable: int("original_not_determinable").default(0).notNull(),
  originalCriticalFailures: int("original_critical_failures").default(0).notNull(),
  originalPassRate: float("original_pass_rate"),
  originalRating: varchar("original_rating", { length: 32 }).notNull(),
  reviewItemsScored: int("review_items_scored"),
  reviewItemsMet: int("review_items_met"),
  reviewCriticalFailures: int("review_critical_failures"),
  passRateAfterReview: float("pass_rate_after_review"),
  ratingAfterReview: varchar("rating_after_review", { length: 32 }),
  auditorSummary: text("auditor_summary"),
  areasForImprovement: text("areas_for_improvement"),
  legacyPayload: text("legacy_payload"),
  handlerOverallResponse: text("handler_overall_response"),
  handlerSignedOffAt: timestamp("handler_signed_off_at"),
  releasedAt: timestamp("released_at"),
  releasedByUserId: int("released_by_user_id"),
  releasedByName: varchar("released_by_name", { length: 255 }),
  closedAt: timestamp("closed_at"),
  closedByUserId: int("closed_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type ClaimsQaEvaluation = typeof claimsQaEvaluations.$inferSelect;

export const claimsQaEvaluationResults = mysqlTable("claims_qa_evaluation_results", {
  id: int("id").autoincrement().primaryKey(),
  evaluationId: int("evaluation_id").notNull(),
  rubricItemId: int("rubric_item_id"),
  itemKey: varchar("item_key", { length: 32 }).notNull(),
  category: varchar("category", { length: 128 }).notNull(),
  checkText: text("check_text").notNull(),
  passingStandard: text("passing_standard").notNull(),
  whereToFind: varchar("where_to_find", { length: 512 }).notNull(),
  gradingMethod: varchar("grading_method", { length: 64 }).notNull(),
  critical: boolean("critical").default(false).notNull(),
  result: mysqlEnum("result", ["pending", "met", "not_met", "not_applicable", "not_determinable"]).default("pending").notNull(),
  evidence: text("evidence"),
  evidenceLocator: text("evidence_locator"),
  auditorNote: text("auditor_note"),
  requiresHumanConfirmation: boolean("requires_human_confirmation").default(false).notNull(),
  humanConfirmedAt: timestamp("human_confirmed_at"),
  humanConfirmedByUserId: int("human_confirmed_by_user_id"),
  humanConfirmedByName: varchar("human_confirmed_by_name", { length: 255 }),
  handlerResponse: mysqlEnum("handler_response", ["agree", "disagree"]),
  handlerResponseComment: text("handler_response_comment"),
  respondedAt: timestamp("responded_at"),
  adjudicationOutcome: mysqlEnum("adjudication_outcome", ["upheld", "overturned_handling_correct", "overturned_rubric_defect"]),
  adjudicationNote: text("adjudication_note"),
  adjudicatedAt: timestamp("adjudicated_at"),
  adjudicatedByUserId: int("adjudicated_by_user_id"),
  adjudicatedByName: varchar("adjudicated_by_name", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, table => ({
  evaluationItem: unique("claims_qa_evaluation_results_evaluation_item_unique").on(table.evaluationId, table.itemKey),
}));
export type ClaimsQaEvaluationResult = typeof claimsQaEvaluationResults.$inferSelect;

export const claimsQaMessages = mysqlTable("claims_qa_messages", {
  id: int("id").autoincrement().primaryKey(),
  evaluationId: int("evaluation_id").notNull(),
  authorUserId: int("author_user_id"),
  authorHandlerId: int("author_handler_id"),
  authorName: varchar("author_name", { length: 255 }).notNull(),
  body: text("body").notNull(),
  visibility: mysqlEnum("visibility", ["handler", "leadership"]).default("handler").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type ClaimsQaMessage = typeof claimsQaMessages.$inferSelect;

export const claimsQaCalibrations = mysqlTable("claims_qa_calibrations", {
  id: int("id").autoincrement().primaryKey(),
  evaluationId: int("evaluation_id").notNull(),
  status: mysqlEnum("status", ["open", "complete"]).default("open").notNull(),
  createdByUserId: int("created_by_user_id"),
  createdByName: varchar("created_by_name", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});
export type ClaimsQaCalibration = typeof claimsQaCalibrations.$inferSelect;

export const claimsQaCalibrationScores = mysqlTable("claims_qa_calibration_scores", {
  id: int("id").autoincrement().primaryKey(),
  calibrationId: int("calibration_id").notNull(),
  evaluationResultId: int("evaluation_result_id").notNull(),
  reviewerUserId: int("reviewer_user_id").notNull(),
  reviewerName: varchar("reviewer_name", { length: 255 }).notNull(),
  result: mysqlEnum("result", ["met", "not_met", "not_applicable", "not_determinable"]).notNull(),
  evidence: text("evidence"),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
}, table => ({
  calibrationReview: unique("claims_qa_calibration_scores_calibration_reviewer_result_unique").on(table.calibrationId, table.reviewerUserId, table.evaluationResultId),
}));
export type ClaimsQaCalibrationScore = typeof claimsQaCalibrationScores.$inferSelect;

export const claimsQaRubricChanges = mysqlTable("claims_qa_rubric_changes", {
  id: int("id").autoincrement().primaryKey(),
  rubricItemId: int("rubric_item_id"),
  rubricVersionId: int("rubric_version_id").notNull(),
  scope: varchar("scope", { length: 255 }).notNull(),
  changeSummary: text("change_summary").notNull(),
  reason: text("reason").notNull(),
  changedByUserId: int("changed_by_user_id"),
  changedByName: varchar("changed_by_name", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type ClaimsQaRubricChange = typeof claimsQaRubricChanges.$inferSelect;

// ─── Callback Logs ────────────────────────────────────────────────────────────
export const callbackLogs = mysqlTable("callback_logs", {
  id: int("id").autoincrement().primaryKey(),
  intakeId: int("intakeId").notNull(),
  handlerName: varchar("handlerName", { length: 128 }),
  calledAt: timestamp("calledAt").defaultNow(),
  disposition: mysqlEnum("disposition", ["reached", "no_answer", "left_voicemail", "wrong_number", "busy", "emailed", "sent_sms"]).notNull(),
  notes: text("notes"),
  outcome: mysqlEnum("outcome", ["resolved", "escalated", "follow_up", "closed"]).default("follow_up"),
});
export type CallbackLog = typeof callbackLogs.$inferSelect;
export type InsertCallbackLog = typeof callbackLogs.$inferInsert;

// ─── Pre-Authorizations ───────────────────────────────────────────────────────
export const preAuthorizations = mysqlTable("pre_authorizations", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 128 }),
  role: mysqlEnum("role", ["admin", "user"]).notNull().default("user"),
  handlerProfileId: int("handlerProfileId"),
  addedBy: varchar("addedBy", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type PreAuthorization = typeof preAuthorizations.$inferSelect;
export type InsertPreAuthorization = typeof preAuthorizations.$inferInsert;

// ─── Call Scripts (editable by admins in Settings) ────────────────────────────
export const callScripts = mysqlTable("call_scripts", {
  id: int("id").autoincrement().primaryKey(),
  callerType: varchar("callerType", { length: 64 }).notNull().unique(),
  label: varchar("label", { length: 128 }).notNull(),
  script: text("script").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  updatedBy: varchar("updatedBy", { length: 255 }),
});
export type CallScript = typeof callScripts.$inferSelect;
export type InsertCallScript = typeof callScripts.$inferInsert;

// ─── Error Reports ────────────────────────────────────────────────────────────
export const errorReports = mysqlTable("error_reports", {
  id: int("id").autoincrement().primaryKey(),
  message: text("message").notNull(),
  stack: text("stack"),
  url: varchar("url", { length: 1024 }),
  route: varchar("route", { length: 512 }),
  userAgent: varchar("userAgent", { length: 512 }),
  userId: int("userId"),
  userName: varchar("userName", { length: 255 }),
  userEmail: varchar("userEmail", { length: 320 }),
  resolvedAt: timestamp("resolvedAt"),
  resolvedBy: varchar("resolvedBy", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type ErrorReport = typeof errorReports.$inferSelect;
export type InsertErrorReport = typeof errorReports.$inferInsert;

// ─── Saved Report Presets ─────────────────────────────────────────────────────
export const savedReports = mysqlTable("saved_reports", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: varchar("description", { length: 512 }),
  config: json("config").notNull(), // ReportConfig JSON
  createdBy: varchar("createdBy", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type SavedReport = typeof savedReports.$inferSelect;
export type InsertSavedReport = typeof savedReports.$inferInsert;

// ─── Loss Intake Monitoring ───────────────────────────────────────────────────
export const lossIntakeClaims = mysqlTable("loss_intake_claims", {
  id: int("id").autoincrement().primaryKey(),
  slackKey: varchar("slackKey", { length: 128 }).notNull().unique(),
  channelId: varchar("channelId", { length: 32 }).notNull(),
  channelName: varchar("channelName", { length: 128 }).notNull(),
  slackMessageTs: varchar("slackMessageTs", { length: 32 }).notNull(),
  slackPermalink: text("slackPermalink"),
  postedAt: timestamp("postedAt").notNull(),
  memberName: varchar("memberName", { length: 255 }),
  customerId: varchar("customerId", { length: 128 }),
  vinLastSix: varchar("vinLastSix", { length: 16 }),
  // Preserve the source fragment when a correction in the Slack thread changes
  // the working VIN. The corrected value owns matching and duplicate collapse.
  reportedVinLastSix: varchar("reported_vin_last_six", { length: 16 }),
  vinCorrectionEvidence: text("vin_correction_evidence"),
  market: varchar("market", { length: 128 }),
  vehicleType: mysqlEnum("vehicleType", ["gas", "ev_tesla", "unknown"]).default("unknown").notNull(),
  memberPhone: varchar("member_phone", { length: 64 }),
  preferredLanguage: varchar("preferred_language", { length: 128 }),
  assignedHandlerId: int("assignedHandlerId"),
  assignedAgent: varchar("assignedAgent", { length: 128 }),
  stage: mysqlEnum("stage", ["awaiting_outreach", "outreach_started", "contact_attempts", "complete"]).default("awaiting_outreach").notNull(),
  hasPhotos: boolean("hasPhotos").default(false).notNull(),
  attachmentCount: int("attachmentCount").default(0).notNull(),
  firstContactAt: timestamp("firstContactAt"),
  firstContactMinutes: float("firstContactMinutes"),
  slaState: mysqlEnum("slaState", ["within_sla", "at_risk", "breached"]).default("within_sla").notNull(),
  slaType: varchar("slaType", { length: 20 }).default("immediate").notNull(),
  slaDeadlineAt: timestamp("slaDeadlineAt"),
  completedAt: timestamp("completedAt"),
  intakeCycleMinutes: float("intakeCycleMinutes"),
  factsOfLoss: text("factsOfLoss"),
  preliminaryLiability: text("preliminaryLiability"),
  rideshareStatus: varchar("rideshareStatus", { length: 255 }),
  noAnswerAttempts: int("noAnswerAttempts").default(0).notNull(),
  contactAttempts: int("contactAttempts").default(0).notNull(),
  dateOfLoss: varchar("dateOfLoss", { length: 64 }),
  templatePostedAt: timestamp("templatePostedAt"),
  templatePostMinutesFromContact: float("templatePostMinutesFromContact"),
  templatePostMinutesFromReport: float("templatePostMinutesFromReport"),
  storeTeamTagged: boolean("storeTeamTagged").default(false).notNull(),
  folQualityScore: float("folQualityScore"),
  teslaFootageRequested: boolean("teslaFootageRequested"),
  qualityScore: float("qualityScore"),
  missingElements: text("missingElements"),
  // @claims-intake tag SLA (set when @claims-intake is mentioned in the thread)
  claimsIntakeTaggedAt: bigint("claims_intake_tagged_at", { mode: "number" }),
  claimsIntakeSlaType: varchar("claims_intake_sla_type", { length: 32 }),
  claimsIntakeSlaDeadlineAt: bigint("claims_intake_sla_deadline_at", { mode: "number" }),
  // Duplicate FNOL detection: set when this post is a forwarded copy of an existing claim
  isDuplicate: boolean("is_duplicate").default(false).notNull(),
  originalSlackKey: varchar("original_slack_key", { length: 255 }),
  // Overflow routing: set when both in-store agents are busy and this claim should go to Ana Padilla
  overflowRouted: boolean("overflow_routed").default(false).notNull(),
  // A representative claims an item before working it. This is independent of
  // contact/template completion, preventing parallel duplicate outreach.
  intakeClaimedByHandlerId: int("intake_claimed_by_handler_id"),
  intakeClaimedByName: varchar("intake_claimed_by_name", { length: 128 }),
  intakeClaimedAt: timestamp("intake_claimed_at"),

  // Dispatch model: source normalization, business-hour SLA, on-site priority, and filing status.
  sourceKind: mysqlEnum("source_kind", ["structured", "unstructured"]).default("structured").notNull(),
  onSiteFlag: boolean("on_site_flag").default(false).notNull(),
  onSiteDetectedAt: timestamp("on_site_detected_at"),
  onSiteReason: text("on_site_reason"),
  // Market tabs are scheduling sources only; Slack owns on-site arrival.
  inspectionScheduledAt: timestamp("inspection_scheduled_at"),
  inspectionScheduleSource: varchar("inspection_schedule_source", { length: 32 }),
  firstResponseBusinessMinutes: float("first_response_business_minutes"),
  templateBusinessMinutes: float("template_business_minutes"),
  slaTargetBusinessMinutes: int("sla_target_business_minutes"),
  claimId: varchar("claim_id", { length: 128 }),
  filingState: mysqlEnum("filing_state", ["filed", "unfiled", "pending_statement", "unverified"]).default("unverified").notNull(),
  filingEvidence: text("filing_evidence"),
  duplicateGroupKey: varchar("duplicate_group_key", { length: 255 }),
  dataWarnings: text("data_warnings"),

  // Processor queue. This is separate from the automated filing-state read of
  // All Reported IncidentsStatus so processors can visibly coordinate work.
  processorStatus: mysqlEnum("processor_status", ["not_started", "filing", "filed", "not_a_claim"]).default("not_started").notNull(),
  processorClaimNumber: varchar("processor_claim_number", { length: 128 }),
  processorTakenByHandlerId: int("processor_taken_by_handler_id"),
  processorTakenByName: varchar("processor_taken_by_name", { length: 128 }),
  processorTakenAt: timestamp("processor_taken_at"),
  processorNotAClaimReason: varchar("processor_not_a_claim_reason", { length: 500 }),
  processorStatusUpdatedAt: timestamp("processor_status_updated_at"),
  processorStatusUpdatedBy: varchar("processor_status_updated_by", { length: 255 }),
  // Filed records remain visible, greyed out, through the local business day
  // so a working queue never silently reshuffles beneath a processor.
  processorFiledVisibleUntil: timestamp("processor_filed_visible_until"),

  lastSyncedAt: timestamp("lastSyncedAt").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type LossIntakeClaim = typeof lossIntakeClaims.$inferSelect;
export type InsertLossIntakeClaim = typeof lossIntakeClaims.$inferInsert;

/** Daily productivity is computed from live Intake records and frozen at 5 PM ET. */
export const lossIntakeDailyMetrics = mysqlTable("loss_intake_daily_metrics", {
  id: int("id").autoincrement().primaryKey(),
  dateKey: varchar("date_key", { length: 16 }).notNull(),
  handlerId: int("handler_id").notNull(),
  handlerName: varchar("handler_name", { length: 128 }).notNull(),
  itemsClaimed: int("items_claimed").default(0).notNull(),
  firstContacts: int("first_contacts").default(0).notNull(),
  statementsObtained: int("statements_obtained").default(0).notNull(),
  templatesPosted: int("templates_posted").default(0).notNull(),
  openAtClose: int("open_at_close").default(0).notNull(),
  medianBusinessMinutes: float("median_business_minutes"),
  snapshotAt: timestamp("snapshot_at").defaultNow().notNull(),
}, table => ({
  handlerDate: unique("loss_intake_daily_metrics_handler_date_unique").on(table.dateKey, table.handlerId),
}));
export type LossIntakeDailyMetric = typeof lossIntakeDailyMetrics.$inferSelect;

// Processor-confirmed exclusions are VIN-scoped so a duplicate or erroneous
// notice does not reappear in subsequent source sweeps. The reason remains
// auditable rather than silently suppressing work.
export const lossIntakeProcessorVinExclusions = mysqlTable("loss_intake_processor_vin_exclusions", {
  id: int("id").autoincrement().primaryKey(),
  vinLastSix: varchar("vin_last_six", { length: 16 }).notNull().unique(),
  reason: varchar("reason", { length: 500 }).notNull(),
  markedByHandlerId: int("marked_by_handler_id"),
  markedByName: varchar("marked_by_name", { length: 128 }).notNull(),
  markedAt: timestamp("marked_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type LossIntakeProcessorVinExclusion = typeof lossIntakeProcessorVinExclusions.$inferSelect;

export const lossIntakeSourceLinks = mysqlTable("loss_intake_source_links", {
  id: int("id").autoincrement().primaryKey(),
  claimId: int("claim_id").notNull(),
  slackKey: varchar("slack_key", { length: 128 }).notNull().unique(),
  channelId: varchar("channel_id", { length: 32 }).notNull(),
  channelName: varchar("channel_name", { length: 128 }).notNull(),
  slackPermalink: text("slack_permalink"),
  postedAt: timestamp("posted_at").notNull(),
  sourceRole: mysqlEnum("source_role", ["primary", "duplicate"]).default("primary").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type LossIntakeSourceLink = typeof lossIntakeSourceLinks.$inferSelect;
export type InsertLossIntakeSourceLink = typeof lossIntakeSourceLinks.$inferInsert;

export const lossIntakeEvents = mysqlTable("loss_intake_events", {
  id: int("id").autoincrement().primaryKey(),
  slackEventKey: varchar("slackEventKey", { length: 128 }).notNull().unique(),
  claimId: int("claimId").notNull(),
  slackEventTs: varchar("slackEventTs", { length: 32 }).notNull(),
  occurredAt: timestamp("occurredAt").notNull(),
  actorSlackUserId: varchar("actorSlackUserId", { length: 32 }),
  actorName: varchar("actorName", { length: 128 }),
  eventType: mysqlEnum("eventType", ["posted", "acknowledgment", "contact_attempt", "completion", "other"]).notNull(),
  body: text("body"),
  metadata: json("metadata"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type LossIntakeEvent = typeof lossIntakeEvents.$inferSelect;
export type InsertLossIntakeEvent = typeof lossIntakeEvents.$inferInsert;

export const lossIntakeQualityItems = mysqlTable("loss_intake_quality_items", {
  id: int("id").autoincrement().primaryKey(),
  claimId: int("claimId").notNull(),
  criterion: varchar("criterion", { length: 64 }).notNull(),
  result: mysqlEnum("result", ["pass", "fail", "not_applicable"]).notNull(),
  points: float("points").default(0).notNull(),
  maxPoints: float("maxPoints").default(0).notNull(),
  evidence: text("evidence"),
  sourceEventId: int("sourceEventId"),
  coachingNote: text("coachingNote"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type LossIntakeQualityItem = typeof lossIntakeQualityItems.$inferSelect;
export type InsertLossIntakeQualityItem = typeof lossIntakeQualityItems.$inferInsert;

export const lossIntakeQas = mysqlTable("loss_intake_qas", {
  id: int("id").autoincrement().primaryKey(),
  claimId: int("claimId").notNull(),
  handlerId: int("handlerId").notNull(),
  handlerName: varchar("handlerName", { length: 128 }).notNull(),
  status: mysqlEnum("status", ["draft", "reviewed", "sent", "opened", "acknowledged", "resolved"]).default("draft").notNull(),
  overallScore: float("overallScore"),
  strengths: text("strengths"),
  coachingOpportunities: text("coachingOpportunities"),
  managerComments: text("managerComments"),
  repResponse: text("repResponse"),
  createdBy: varchar("createdBy", { length: 255 }),
  draftedAt: timestamp("draftedAt").defaultNow().notNull(),
  reviewedAt: timestamp("reviewedAt"),
  sentAt: timestamp("sentAt"),
  openedAt: timestamp("openedAt"),
  acknowledgedAt: timestamp("acknowledgedAt"),
  resolvedAt: timestamp("resolvedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type LossIntakeQa = typeof lossIntakeQas.$inferSelect;
export type InsertLossIntakeQa = typeof lossIntakeQas.$inferInsert;

export const lossIntakeSettings = mysqlTable("loss_intake_settings", {
  id: int("id").autoincrement().primaryKey(),
  configKey: varchar("configKey", { length: 64 }).notNull().unique(),
  claimsChannelId: varchar("claimsChannelId", { length: 32 }).default("CHWRXH4HK").notNull(),
  remoteMarketsChannelId: varchar("remoteMarketsChannelId", { length: 32 }).default("C092UPKR79D").notNull(),
  escalationsChannelId: varchar("escalations_channel_id", { length: 32 }).default("C03LK1Z8XFG").notNull(),
  claimsProcessingChannelId: varchar("claims_processing_channel_id", { length: 32 }).default("C08UF1Z61QE").notNull(),
  claimsProcessorsChannelId: varchar("claims_processors_channel_id", { length: 32 }).default("C0C1F9BRM6Y").notNull(),
  claimsIntakeRepsChannelId: varchar("claims_intake_reps_channel_id", { length: 32 }).default("C0C1DHLHKND").notNull(),
  firstContactSlaMinutes: int("firstContactSlaMinutes").default(10).notNull(),
  atRiskMinutes: int("atRiskMinutes").default(7).notNull(),
  qaDueHours: int("qaDueHours").default(24).notNull(),
  scoringWeights: json("scoringWeights"),
  agentAssignments: json("agentAssignments"),
  scheduleCronTaskUid: varchar("scheduleCronTaskUid", { length: 65 }),
  dispatchScheduleTaskUid: varchar("dispatch_schedule_task_uid", { length: 65 }),
  processorsDigestMessageTs: varchar("processors_digest_message_ts", { length: 32 }),
  processorsDigestSignature: varchar("processors_digest_signature", { length: 64 }),
  processorsDigestDateKey: varchar("processors_digest_date_key", { length: 16 }),
  intakeDigestMessageTs: varchar("intake_digest_message_ts", { length: 32 }),
  intakeDigestSignature: varchar("intake_digest_signature", { length: 64 }),
  intakeDigestDateKey: varchar("intake_digest_date_key", { length: 16 }),
  // Daily Slack copy is opt-in and its destination is administrator-configured.
  intakeSlackDestinationChannelId: varchar("intake_slack_destination_channel_id", { length: 32 }),
  intakeSlackPublishingEnabled: boolean("intake_slack_publishing_enabled").default(false).notNull(),
  lastSuccessfulSyncAt: timestamp("lastSuccessfulSyncAt"),
  lastSyncError: text("lastSyncError"),
  updatedBy: varchar("updatedBy", { length: 255 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type LossIntakeSetting = typeof lossIntakeSettings.$inferSelect;
export type InsertLossIntakeSetting = typeof lossIntakeSettings.$inferInsert;

// ─── Loss Intake Call QA ─────────────────────────────────────────────────────
export const lossIntakeCallQas = mysqlTable("loss_intake_call_qas", {
  id: int("id").autoincrement().primaryKey(),
  lossIntakeClaimId: int("lossIntakeClaimId").notNull(),
  callHistoryId: int("callHistoryId").notNull(),
  aircallCallId: varchar("aircallCallId", { length: 64 }).notNull(),
  agentName: varchar("agentName", { length: 128 }),
  callDirection: mysqlEnum("callDirection", ["inbound", "outbound"]).default("outbound"),
  callStatus: varchar("callStatus", { length: 32 }),
  durationSeconds: int("durationSeconds").default(0),
  recordingUrl: text("recordingUrl"),
  transcript: text("transcript"),
  // AI QA Scores (1-10)
  greetingScore: float("greetingScore"),
  folDocumentedScore: float("folDocumentedScore"),
  rideshareAskedScore: float("rideshareAskedScore"),
  professionalCloseScore: float("professionalCloseScore"),
  empathyScore: float("empathyScore"),
  overallScore: float("overallScore"),
  strengths: text("strengths"),
  improvements: text("improvements"),
  rawAiResponse: text("rawAiResponse"),
  scoredAt: timestamp("scoredAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type LossIntakeCallQa = typeof lossIntakeCallQas.$inferSelect;
export type InsertLossIntakeCallQa = typeof lossIntakeCallQas.$inferInsert;

export const lossIntakeSyncRuns = mysqlTable("loss_intake_sync_runs", {
  id: int("id").autoincrement().primaryKey(),
  status: mysqlEnum("status", ["running", "success", "failed"]).default("running").notNull(),
  claimsDiscovered: int("claimsDiscovered").default(0).notNull(),
  claimsUpdated: int("claimsUpdated").default(0).notNull(),
  eventsProcessed: int("eventsProcessed").default(0).notNull(),
  errorMessage: text("errorMessage"),
  startedAt: timestamp("startedAt").defaultNow().notNull(),
  completedAt: timestamp("completedAt"),
});
export type LossIntakeSyncRun = typeof lossIntakeSyncRuns.$inferSelect;
export type InsertLossIntakeSyncRun = typeof lossIntakeSyncRuns.$inferInsert;

// ─── Internal tickets: handler-reported bugs, issues, and suggestions ─────────
// Reporter identity is a server-side snapshot from the authenticated account;
// it is never trusted from a browser-submitted value.
export const internalTickets = mysqlTable("internal_tickets", {
  id: int("id").autoincrement().primaryKey(),
  ticketType: mysqlEnum("ticket_type", ["bug", "issue", "suggestion", "other"]).notNull(),
  title: varchar("title", { length: 180 }).notNull(),
  body: text("body").notNull(),
  status: mysqlEnum("status", ["new", "triaged", "in_progress", "ready_for_approval", "approved_for_production", "resolved", "closed"]).default("new").notNull(),
  priority: mysqlEnum("priority", ["low", "normal", "high", "urgent"]).default("normal").notNull(),
  reporterUserId: int("reporter_user_id").notNull(),
  reporterName: varchar("reporter_name", { length: 255 }),
  reporterEmail: varchar("reporter_email", { length: 320 }),
  reporterHandlerId: int("reporter_handler_id"),
  ownerNotifiedAt: timestamp("owner_notified_at"),
  ownerNotificationError: text("owner_notification_error"),
  triageNote: text("triage_note"),
  triagedByUserId: int("triaged_by_user_id"),
  triagedByName: varchar("triaged_by_name", { length: 255 }),
  triagedAt: timestamp("triaged_at"),
  productionReadyAt: timestamp("production_ready_at"),
  productionReadyByUserId: int("production_ready_by_user_id"),
  productionReadyByName: varchar("production_ready_by_name", { length: 255 }),
  productionReadyNotifiedAt: timestamp("production_ready_notified_at"),
  productionReadyNotificationError: text("production_ready_notification_error"),
  productionApprovedAt: timestamp("production_approved_at"),
  productionApprovedByUserId: int("production_approved_by_user_id"),
  productionApprovedByName: varchar("production_approved_by_name", { length: 255 }),
  productionApprovedNotifiedAt: timestamp("production_approved_notified_at"),
  productionApprovedNotificationError: text("production_approved_notification_error"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type InternalTicket = typeof internalTickets.$inferSelect;
export type InsertInternalTicket = typeof internalTickets.$inferInsert;

// One durable row binds the daily digest Heartbeat to this feature and makes
// repeat callbacks idempotent for the Eastern business date.
export const ticketDigestAutomation = mysqlTable("ticket_digest_automation", {
  id: int("id").autoincrement().primaryKey(),
  isEnabled: boolean("is_enabled").default(true).notNull(),
  scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }).unique(),
  lastDigestForDate: varchar("last_digest_for_date", { length: 16 }),
  lastRunAt: timestamp("last_run_at"),
  lastRunError: text("last_run_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type TicketDigestAutomation = typeof ticketDigestAutomation.$inferSelect;

// Remote Ops @claims-intake handoff records
// Created when a Remote Ops rep tags @claims-intake in their Slack channel
export const remoteOpsIntakes = mysqlTable("remote_ops_intakes", {
  id: int("id").autoincrement().primaryKey(),
  slackTs: varchar("slackTs", { length: 64 }).notNull(),          // Slack message timestamp (unique per channel)
  channelId: varchar("channelId", { length: 64 }).notNull(),      // Slack channel ID
  threadTs: varchar("threadTs", { length: 64 }),                  // Thread parent ts if in a thread
  messageText: text("messageText"),                               // Full message text from Slack
  triggeredBySlackId: varchar("triggeredBySlackId", { length: 64 }), // Slack user ID who tagged @claims-intake
  triggeredByName: varchar("triggeredByName", { length: 128 }),   // Display name of the triggering user
  slackPermalink: varchar("slackPermalink", { length: 512 }),     // Deep link to the Slack message
  // SLA
  slaDueAt: timestamp("slaDueAt").notNull(),                      // When the intake must be claimed by
  slaType: mysqlEnum("slaType", ["business_hours", "after_hours"]).notNull(), // Which SLA rule applied
  // Status
  status: mysqlEnum("status", ["pending", "claimed", "complete"]).default("pending").notNull(),
  claimedByHandlerId: int("claimedByHandlerId"),                  // Handler who claimed it
  claimedByName: varchar("claimedByName", { length: 128 }),
  claimedAt: timestamp("claimedAt"),
  completedAt: timestamp("completedAt"),
  // Parsed context from message (AI-extracted if available)
  memberName: varchar("memberName", { length: 256 }),
  customerId: varchar("customerId", { length: 128 }),
  market: varchar("market", { length: 128 }),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type RemoteOpsIntake = typeof remoteOpsIntakes.$inferSelect;
export type InsertRemoteOpsIntake = typeof remoteOpsIntakes.$inferInsert;

// ─── Document Generator: Drafts ───────────────────────────────────────────────
export const docgenDrafts = mysqlTable("docgen_drafts", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  tabKey: varchar("tabKey", { length: 64 }).notNull(),      // e.g. "release-bi", "tl-settlement"
  tabLabel: varchar("tabLabel", { length: 128 }).notNull(), // Human-readable tab name
  claimNumber: varchar("claimNumber", { length: 64 }),
  formData: json("formData").notNull(),                     // Full form state as JSON
  status: mysqlEnum("status", ["draft", "finalized"]).default("draft").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type DocgenDraft = typeof docgenDrafts.$inferSelect;
export type InsertDocgenDraft = typeof docgenDrafts.$inferInsert;

// ─── Document Generator: Favorites ────────────────────────────────────────────
export const docgenFavorites = mysqlTable("docgen_favorites", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  tabKey: varchar("tabKey", { length: 64 }).notNull(),
  tabLabel: varchar("tabLabel", { length: 128 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type DocgenFavorite = typeof docgenFavorites.$inferSelect;

// ─── Document Generator: Recent Documents ─────────────────────────────────────
export const docgenRecentDocs = mysqlTable("docgen_recent_docs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  tabKey: varchar("tabKey", { length: 64 }).notNull(),
  tabLabel: varchar("tabLabel", { length: 128 }).notNull(),
  claimNumber: varchar("claimNumber", { length: 64 }),
  documentName: varchar("documentName", { length: 256 }).notNull(),
  status: mysqlEnum("status", ["draft", "sent", "finalized"]).default("draft").notNull(),
  pdfDataUrl: text("pdfDataUrl"),                           // base64 data URL for preview
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type DocgenRecentDoc = typeof docgenRecentDocs.$inferSelect;

// ─── Document Generator: Shared Templates ─────────────────────────────────────
export const docgenSharedTemplates = mysqlTable("docgen_shared_templates", {
  id: int("id").autoincrement().primaryKey(),
  fromUserId: int("fromUserId").notNull(),
  toUserId: int("toUserId").notNull(),
  tabKey: varchar("tabKey", { length: 64 }).notNull(),
  tabLabel: varchar("tabLabel", { length: 128 }).notNull(),
  templateName: varchar("templateName", { length: 256 }).notNull(),
  formData: json("formData").notNull(),
  message: text("message"),
  isRead: boolean("isRead").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type DocgenSharedTemplate = typeof docgenSharedTemplates.$inferSelect;

// ─── Carrier Rebuttal OEM Evidence Library ─────────────────────────────────────
// Metadata and outbound links only. This catalog must never retain source PDFs,
// owner-manual text, screenshots, source excerpts, object-storage keys, or case
// upload bytes. Handlers supply their own marked case evidence at use time.
export const oemProcedureSources = mysqlTable("oem_procedure_sources", {
  id: int("id").autoincrement().primaryKey(),
  sourceKey: varchar("source_key", { length: 160 }).notNull().unique(),
  manufacturer: varchar("manufacturer", { length: 96 }).notNull(),
  make: varchar("make", { length: 96 }).notNull(),
  modelKey: varchar("model_key", { length: 96 }),
  modelLabel: varchar("model_label", { length: 160 }).notNull(),
  modelYearStart: int("model_year_start"),
  modelYearEnd: int("model_year_end"),
  sourceKind: mysqlEnum("source_kind", ["official_collision_procedure", "owner_manual_reference", "pending"]).notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  publisher: varchar("publisher", { length: 256 }).notNull(),
  sourceUrl: text("source_url"),
  revisionDisplay: varchar("revision_display", { length: 512 }).notNull(),
  accessedOn: varchar("accessed_on", { length: 32 }).notNull(),
  topic: varchar("topic", { length: 256 }).notNull(),
  relevanceNote: text("relevance_note").notNull(),
  status: mysqlEnum("status", ["active", "reference_only", "pending", "retired"]).default("active").notNull(),
  exportAllowed: boolean("export_allowed").default(false).notNull(),
  termsUrl: text("terms_url"),
  termsNote: text("terms_note").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  index("oem_procedure_sources_vehicle_idx").on(table.make, table.modelKey, table.modelYearStart, table.modelYearEnd),
  index("oem_procedure_sources_status_idx").on(table.status, table.sourceKind),
]);
export type OemProcedureSource = typeof oemProcedureSources.$inferSelect;

// Team-visible AI review audit. It contains only structured case facts and
// metadata source keys selected by the handler; it deliberately has no raw source
// document, upload text, image, storage key, or manual-content field.
export const carrierRebuttalAiReviews = mysqlTable("carrier_rebuttal_ai_reviews", {
  id: int("id").autoincrement().primaryKey(),
  claimNumber: varchar("claim_number", { length: 96 }).notNull(),
  vehicleYear: int("vehicle_year").notNull(),
  vehicleMake: varchar("vehicle_make", { length: 96 }).notNull(),
  vehicleModel: varchar("vehicle_model", { length: 128 }).notNull(),
  vin: varchar("vin", { length: 40 }),
  selectedSourceKeys: json("selected_source_keys").notNull(),
  // Opaque IDs point to the originating claim record only; no source body, URL,
  // file name, or storage key is copied into the Carrier Rebuttal audit.
  selectedClaimSourceIds: json("selected_claim_source_ids").notNull(),
  inputFingerprint: varchar("input_fingerprint", { length: 96 }).notNull(),
  modelId: varchar("model_id", { length: 96 }).notNull(),
  status: mysqlEnum("status", ["claude_completed", "claude_unavailable", "claude_malformed", "manual_review_required"]).notNull(),
  reviewOutput: json("review_output").notNull(),
  createdByUserId: int("created_by_user_id").notNull(),
  createdByName: varchar("created_by_name", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("carrier_rebuttal_ai_reviews_claim_created_idx").on(table.claimNumber, table.createdAt),
  index("carrier_rebuttal_ai_reviews_created_idx").on(table.createdAt),
]);
export type CarrierRebuttalAiReview = typeof carrierRebuttalAiReviews.$inferSelect;

// Structured DV-reader outcomes for all team members. No PDF, raw extracted
// text, screenshot, filename, document URL, or object-storage key is retained.
export const insuranceDirectDvReviews = mysqlTable("insurance_direct_dv_reviews", {
  id: int("id").autoincrement().primaryKey(),
  claimNumber: varchar("claim_number", { length: 96 }).notNull(),
  modelId: varchar("model_id", { length: 96 }).notNull(),
  status: mysqlEnum("status", ["parsed", "failed"]).notNull(),
  reviewOutput: json("review_output").notNull(),
  createdByUserId: int("created_by_user_id").notNull(),
  createdByName: varchar("created_by_name", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("insurance_direct_dv_reviews_claim_created_idx").on(table.claimNumber, table.createdAt),
]);

// ─── Claim Correspondence: Document Generator ─────────────────────────────────
// This is a claim-number-scoped internal record for correspondence prepared in
// Document Generator. It deliberately has no provider message/thread fields and
// only supports CREATED_NOT_SENT records; it must never activate Mailroom or
// dispatch email by saving a record here.
export const claimCorrespondence = mysqlTable("claim_correspondence", {
  id: int("id").autoincrement().primaryKey(),
  claimNumber: varchar("claimNumber", { length: 64 }).notNull(),
  recipientName: varchar("recipientName", { length: 256 }),
  recipientEmail: varchar("recipientEmail", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 512 }).notNull(),
  bodyText: text("bodyText").notNull(),
  status: mysqlEnum("status", ["created_not_sent"]).default("created_not_sent").notNull(),
  createdByUserId: int("createdByUserId").notNull(),
  createdByName: varchar("createdByName", { length: 256 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => [
  index("claim_correspondence_claim_created_idx").on(table.claimNumber, table.createdAt),
]);
export type ClaimCorrespondence = typeof claimCorrespondence.$inferSelect;
export type InsertClaimCorrespondence = typeof claimCorrespondence.$inferInsert;

// ─── Claims Workspace: Personal Adjuster Desk ─────────────────────────────────
// These records deliberately remain user-scoped working material. They do not
// represent claim-system-of-record data and never write back to Snapsheet.
export const claimsWorkspaceNotes = mysqlTable("claims_workspace_notes", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  content: text("content").notNull(),
  tags: json("tags"),
  isPinned: boolean("is_pinned").default(false).notNull(),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type ClaimsWorkspaceNote = typeof claimsWorkspaceNotes.$inferSelect;

export const claimsWorkspaceQuickNotes = mysqlTable("claims_workspace_quick_notes", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull(),
  content: varchar("content", { length: 1000 }).notNull(),
  status: mysqlEnum("status", ["active", "archived", "converted"]).default("active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type ClaimsWorkspaceQuickNote = typeof claimsWorkspaceQuickNotes.$inferSelect;

export const claimsWorkspaceTasks = mysqlTable("claims_workspace_tasks", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  details: text("details"),
  priority: mysqlEnum("priority", ["normal", "high", "urgent"]).default("normal").notNull(),
  status: mysqlEnum("status", ["active", "completed", "archived"]).default("active").notNull(),
  dueAt: timestamp("due_at"),
  remindAt: timestamp("remind_at"),
  repeatRule: varchar("repeat_rule", { length: 32 }).default("none").notNull(),
  sourceNoteId: int("source_note_id"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type ClaimsWorkspaceTask = typeof claimsWorkspaceTasks.$inferSelect;

export const claimsWorkspaceScenes = mysqlTable("claims_workspace_scenes", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  versionLabel: varchar("version_label", { length: 128 }).default("My Analysis").notNull(),
  state: varchar("state", { length: 8 }),
  lossLocation: varchar("loss_location", { length: 512 }),
  roadLayout: varchar("road_layout", { length: 32 }).default("four_way").notNull(),
  sceneData: json("scene_data").notNull(),
  analysisNotes: text("analysis_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type ClaimsWorkspaceScene = typeof claimsWorkspaceScenes.$inferSelect;

// ─── Mail / Fax Bot ────────────────────────────────────────────────────────────

/** Global bot configuration (single row, id=1) */
export const mailBotConfig = mysqlTable("mail_bot_config", {
  id: int("id").autoincrement().primaryKey(),
  scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }),
  cronExpression: varchar("cron_expression", { length: 64 }).default("0 0 18 * * 2-5"),
  scheduleEnabled: boolean("schedule_enabled").default(false).notNull(),
  batchSize: int("batch_size").default(3).notNull(),
  processMailChannel: boolean("process_mail_channel").default(true).notNull(),
  processFax: boolean("process_fax").default(true).notNull(),
  lookbackHours: int("lookback_hours").default(24).notNull(),
  scanMode: varchar("scan_mode", { length: 16 }).default("hours").notNull(),
  slackBotToken: varchar("slack_bot_token", { length: 256 }),
  claimsMailChannelId: varchar("claims_mail_channel_id", { length: 32 }).default("C07R60KAC2C").notNull(),
  claimsHubChannelId: varchar("claims_hub_channel_id", { length: 32 }).default("CHWRXH4HK").notNull(),
  googleSheetId: varchar("google_sheet_id", { length: 128 }),
  appsScriptUrl: varchar("apps_script_url", { length: 512 }),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  // ── Backlog Clearance Mode ──────────────────────────────────────────────────
  backlogModeEnabled: boolean("backlog_mode_enabled").default(false).notNull(),
  backlogModeEndDate: varchar("backlog_mode_end_date", { length: 12 }).default("2026-10-03"),
  backlogBatchSize: int("backlog_batch_size").default(22).notNull(),
  backlogSplitRatio: float("backlog_split_ratio").default(0.50).notNull(),
  backlogReviewedMarkers: varchar("backlog_reviewed_markers", { length: 256 }).default("white_check_mark,eyes,heavy_check_mark"),
});
export type MailBotConfig = typeof mailBotConfig.$inferSelect;

/** Per-agent configuration for assignment rules */
export const mailBotAgents = mysqlTable("mail_bot_agents", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 128 }).notNull(),
  slackId: varchar("slack_id", { length: 64 }).notNull(),
  role: mysqlEnum("role", ["legal", "lor_roundrobin", "bi_injury", "pd", "general_roundrobin", "total_loss", "subro_docs"]).notNull(),
  dailyCap: int("daily_cap").default(3).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  roundRobinOrder: int("round_robin_order").default(0).notNull(),
  isOverflowTarget: boolean("is_overflow_target").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export type MailBotAgent = typeof mailBotAgents.$inferSelect;

/** PTO / out-of-office dates for agents */
export const mailBotPto = mysqlTable("mail_bot_pto", {
  id: int("id").autoincrement().primaryKey(),
  agentId: int("agent_id").notNull(),
  startDate: varchar("start_date", { length: 16 }).notNull(),
  endDate: varchar("end_date", { length: 16 }).notNull(),
  note: varchar("note", { length: 256 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type MailBotPto = typeof mailBotPto.$inferSelect;

/** Assignment log — every item processed by the bot */
export const mailBotAssignments = mysqlTable("mail_bot_assignments", {
  id: int("id").autoincrement().primaryKey(),
  source: mysqlEnum("source", ["slack_mail", "gmail_fax"]).notNull(),
  slackMessageTs: varchar("slack_message_ts", { length: 64 }),
  slackChannelId: varchar("slack_channel_id", { length: 32 }),
  fileName: varchar("file_name", { length: 512 }),
  messageText: text("message_text"),
  mailType: varchar("mail_type", { length: 64 }).notNull(),
  isLegal: boolean("is_legal").default(false).notNull(),
  assignedTo: varchar("assigned_to", { length: 128 }).notNull(),
  assignedSlackId: varchar("assigned_slack_id", { length: 64 }).notNull(),
  claimNumber: varchar("claim_number", { length: 64 }),
  state: varchar("state", { length: 4 }),
  vehicleType: varchar("vehicle_type", { length: 64 }),
  team: varchar("team", { length: 64 }),
  reviewedBy: varchar("reviewed_by", { length: 128 }),
  actionTaken: varchar("action_taken", { length: 256 }),
  fileLocation: varchar("file_location", { length: 512 }),
  notes: text("notes"),
  deadline: varchar("deadline", { length: 32 }),
  dollarAmount: varchar("dollar_amount", { length: 32 }),
  denialSent: boolean("denial_sent").default(false),
  denialType: varchar("denial_type", { length: 64 }),
  status: mysqlEnum("status", ["open", "in_review", "actioned", "closed"]).default("open").notNull(),
  processedAt: timestamp("processed_at").defaultNow().notNull(),
  runId: varchar("run_id", { length: 64 }),
});
export type MailBotAssignment = typeof mailBotAssignments.$inferSelect;

/** Bot run log — one row per execution */
export const mailBotRuns = mysqlTable("mail_bot_runs", {
  id: int("id").autoincrement().primaryKey(),
  runId: varchar("run_id", { length: 64 }).notNull(),
  trigger: mysqlEnum("trigger", ["scheduled", "manual_mail", "manual_fax"]).notNull(),
  source: mysqlEnum("source", ["slack_mail", "gmail_fax", "both"]).notNull(),
  itemsFound: int("items_found").default(0).notNull(),
  itemsAssigned: int("items_assigned").default(0).notNull(),
  itemsSkipped: int("items_skipped").default(0).notNull(),
  errors: text("errors"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  durationMs: int("duration_ms"),
});
export type MailBotRun = typeof mailBotRuns.$inferSelect;

// ─── Loss of Use Calculator ───────────────────────────────────────────────────
/** Saved LOU calculation sessions */
export const louCalcs = mysqlTable("lou_calcs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  // Claim info (parsed from estimate or entered manually)
  whipClaimNo: varchar("whipClaimNo", { length: 64 }),
  adverseClaimNo: varchar("adverseClaimNo", { length: 64 }),
  dol: varchar("dol", { length: 32 }),
  adverseCarrier: varchar("adverseCarrier", { length: 128 }),
  vehicle: varchar("vehicle", { length: 128 }),
  vin: varchar("vin", { length: 32 }),
  memberDriver: varchar("memberDriver", { length: 128 }),
  registeredOwner: varchar("registeredOwner", { length: 128 }),
  vehicleStatus: varchar("vehicleStatus", { length: 64 }),
  vehicleClass: varchar("vehicleClass", { length: 32 }),
  // Repair period
  repairFacility: varchar("repairFacility", { length: 128 }),
  roNumber: varchar("roNumber", { length: 64 }),
  dropOff: varchar("dropOff", { length: 32 }),
  pickUp: varchar("pickUp", { length: 32 }),
  totalDays: int("totalDays"),
  daysClaimed: int("daysClaimed"),
  // Calculation
  dailyRate: int("dailyRate"),
  totalLou: int("totalLou"),
  // Utilization log (JSON array of daily entries)
  utilizationLog: text("utilizationLog"),
  // Uploaded estimate file key
  estimateFileKey: varchar("estimateFileKey", { length: 512 }),
  estimateFileUrl: varchar("estimateFileUrl", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type LouCalc = typeof louCalcs.$inferSelect;

// ─── Claims Mail Triage ───────────────────────────────────────────────────────
import {
  date as drizzleDate,
  datetime,
  uniqueIndex,
} from "drizzle-orm/mysql-core";

const MAIL_CATEGORIES = [
  'injury_pip_bi', 'inbound_subro', 'existing_claim_followup',
  'outbound_subro', 'total_loss', 'legal_or_high_risk', 'other_or_unclear',
] as const;

export const teams = mysqlTable('teams', {
  id: int('id').primaryKey().autoincrement(),
  name: varchar('name', { length: 128 }).notNull(),
  isReviewLane: int('is_review_lane').default(0),
  slaHours: int('sla_hours').default(48),
  forwardOnAssign: int('forward_on_assign').default(0),
  active: int('active').default(1),
});
export type Team = typeof teams.$inferSelect;

export const teamMembers = mysqlTable('team_members', {
  id: int('id').primaryKey().autoincrement(),
  teamId: int('team_id').notNull(),
  handlerId: int('handler_id').notNull(),
}, (t) => ({ uniq: uniqueIndex('team_member_uniq').on(t.teamId, t.handlerId) }));
export type TeamMember = typeof teamMembers.$inferSelect;

export const categoryRouting = mysqlTable('category_routing', {
  id: int('id').primaryKey().autoincrement(),
  category: mysqlEnum('category', MAIL_CATEGORIES).notNull().unique(),
  teamId: int('team_id').notNull(),
});
export type CategoryRouting = typeof categoryRouting.$inferSelect;

export const mailSettings = mysqlTable('mail_settings', {
  key: varchar('key', { length: 64 }).primaryKey(),
  value: varchar('value', { length: 255 }).notNull(),
});
export type MailSetting = typeof mailSettings.$inferSelect;

  export const mailItems = mysqlTable('mail_items', {
  id: int('id').primaryKey().autoincrement(),
  source: mysqlEnum('source', ['email', 'mail', 'fax', 'manual']).notNull(),
  externalId: varchar('external_id', { length: 255 }).notNull(),
  receivedAt: datetime('received_at').notNull(),
  status: mysqlEnum('status', ['new', 'assigned', 'resolved', 'escalated']).notNull().default('new'),
  category: mysqlEnum('category', MAIL_CATEGORIES),
  confidence: int('confidence'),
  needsReview: int('needs_review').default(0),
  isDemand: int('is_demand').default(0),
  isMedicalBill: int('is_medical_bill').notNull().default(0),
  isArchived: int('is_archived').notNull().default(0),
  summaryNote: varchar('summary_note', { length: 300 }),
  preReviewed: int('pre_reviewed').default(0),
  initialCategory: mysqlEnum('initial_category', MAIL_CATEGORIES),
  initialHandlerId: int('initial_handler_id'),
  initialConfidence: int('initial_confidence'),
  assignedTeamId: int('assigned_team_id'),
  assignedHandlerId: int('assigned_handler_id'),
  assignedAt: datetime('assigned_at'),
  dueAt: datetime('due_at'),
  remindAt: datetime('remind_at'),
  lastRemindedAt: datetime('last_reminded_at'),
  claimNumber: varchar('claim_number', { length: 64 }),
  fromName: varchar('from_name', { length: 255 }),
  fromEmail: varchar('from_email', { length: 255 }),
  senderOrg: varchar('sender_org', { length: 255 }),
  adverseCarrier: varchar('adverse_carrier', { length: 255 }),
  claimantName: varchar('claimant_name', { length: 255 }),
  dateOfLoss: varchar('date_of_loss', { length: 32 }),
  requestedAction: text('requested_action'),
  urgency: mysqlEnum('urgency', ['low', 'normal', 'high', 'urgent']).default('normal'),
  reason: text('reason'),
  demandDate: varchar('demand_date', { length: 32 }),
  responseDueDate: varchar('response_due_date', { length: 32 }),
  subject: varchar('subject', { length: 512 }),
  bodyText: text('body_text'),
  gmailThreadId: varchar('gmail_thread_id', { length: 255 }),
  slackChannelId: varchar('slack_channel_id', { length: 64 }),
  slackMessageTs: varchar('slack_message_ts', { length: 32 }),
  slackPermalink: varchar('slack_permalink', { length: 512 }),
  claimEmail: varchar('claim_email', { length: 255 }),
  sourceHandledAt: datetime('source_handled_at'),
  resolvedAt: datetime('resolved_at'),
  resolutionOutcome: varchar('resolution_outcome', { length: 32 }),
  resolvedByHandlerId: int('resolved_by_handler_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow(),
}, (t) => ({
  dedupe: uniqueIndex('mail_items_dedupe').on(t.source, t.externalId),
  byStatus: index('mail_items_status_idx').on(t.status),
  byHandler: index('mail_items_handler_idx').on(t.assignedHandlerId),
  byTeam: index('mail_items_team_idx').on(t.assignedTeamId),
  byDue: index('mail_items_due_idx').on(t.dueAt),
}));
export type MailItem = typeof mailItems.$inferSelect;
export type InsertMailItem = typeof mailItems.$inferInsert;

export const mailItemFiles = mysqlTable('mail_item_files', {
  id: int('id').primaryKey().autoincrement(),
  itemId: int('item_id').notNull(),
  storageKey: varchar('storage_key', { length: 512 }).notNull(),
  filename: varchar('filename', { length: 255 }),
  contentType: varchar('content_type', { length: 128 }),
  sizeBytes: int('size_bytes'),
  slackFileId: varchar('slack_file_id', { length: 64 }),
  createdAt: timestamp('created_at').defaultNow(),
});
export type MailItemFile = typeof mailItemFiles.$inferSelect;

export const mailItemNotes = mysqlTable('mail_item_notes', {
  id: int('id').primaryKey().autoincrement(),
  itemId: int('item_id').notNull(),
  byUserId: int('by_user_id'),
  note: text('note').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
}, (t) => ({ byItem: index('mail_notes_item_idx').on(t.itemId) }));
export type MailItemNote = typeof mailItemNotes.$inferSelect;

export const mailRoutingHistory = mysqlTable('mail_routing_history', {
  id: int('id').primaryKey().autoincrement(),
  itemId: int('item_id').notNull(),
  action: mysqlEnum('action', ['classified', 'assigned', 'rerouted', 'escalated', 'resolved']).notNull(),
  fromHandlerId: int('from_handler_id'),
  toHandlerId: int('to_handler_id'),
  byUserId: int('by_user_id'),
  reason: text('reason'),
  createdAt: timestamp('created_at').defaultNow(),
}, (t) => ({ byItem: index('mail_routing_item_idx').on(t.itemId) }));
export type MailRoutingHistory = typeof mailRoutingHistory.$inferSelect;

export const mailQaSnapshots = mysqlTable('mail_qa_snapshots', {
  id: int('id').primaryKey().autoincrement(),
  periodStart: drizzleDate('period_start').notNull(),
  periodEnd: drizzleDate('period_end').notNull(),
  totalIngested: int('total_ingested'),
  autoAssigned: int('auto_assigned'),
  sentToReview: int('sent_to_review'),
  routeAccuracyPct: int('route_accuracy_pct'),
  withinSlaPct: int('within_sla_pct'),
  overdueCount: int('overdue_count'),
  medianResolveMins: int('median_resolve_mins'),
  metricsJson: text('metrics_json'),
  createdAt: timestamp('created_at').defaultNow(),
});
export type MailQaSnapshot = typeof mailQaSnapshots.$inferSelect;

// ─── Dashboard announcements and team celebrations ───────────────────────────

export const dashboardAnnouncements = mysqlTable('dashboard_announcements', {
  id: int('id').primaryKey().autoincrement(),
  title: varchar('title', { length: 180 }).notNull(),
  message: text('message').notNull(),
  kind: mysqlEnum('kind', ['feature', 'message']).default('message').notNull(),
  category: mysqlEnum('category', ['whats_new', 'birthday', 'holiday', 'new_hire', 'mvp', 'daily']).default('whats_new').notNull(),
  actionLabel: varchar('action_label', { length: 80 }),
  actionHref: varchar('action_href', { length: 512 }),
  isActive: boolean('is_active').default(true).notNull(),
  startsAt: datetime('starts_at'),
  endsAt: datetime('ends_at'),
  /** True only for the daily persisted morning-message history. */
  isAutomated: boolean('is_automated').default(false).notNull(),
  /** Eastern calendar day, used to keep a retried daily job idempotent. */
  automatedForDate: varchar('automated_for_date', { length: 10 }).unique(),
  createdByUserId: int('created_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  activeWindow: index('dashboard_announcements_active_window_idx').on(t.isActive, t.startsAt, t.endsAt),
}));
export type DashboardAnnouncement = typeof dashboardAnnouncements.$inferSelect;

/** Single project-level control and durable task UID for daily announcement Heartbeat. */
export const dashboardAnnouncementAutomation = mysqlTable('dashboard_announcement_automation', {
  id: int('id').primaryKey().autoincrement(),
  isEnabled: boolean('is_enabled').default(true).notNull(),
  scheduleCronTaskUid: varchar('schedule_cron_task_uid', { length: 65 }).unique(),
  lastRunAt: timestamp('last_run_at'),
  lastRunError: text('last_run_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
});
export type DashboardAnnouncementAutomation = typeof dashboardAnnouncementAutomation.$inferSelect;

/** Birthday is intentionally limited to month/day and requires opt-in; no birth year is collected. */
export const userBirthdayPreferences = mysqlTable('user_birthday_preferences', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id').notNull().unique(),
  birthMonth: int('birth_month'),
  birthDay: int('birth_day'),
  isOptedIn: boolean('is_opted_in').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  birthdayLookup: index('user_birthday_preferences_lookup_idx').on(t.isOptedIn, t.birthMonth, t.birthDay),
}));
export type UserBirthdayPreference = typeof userBirthdayPreferences.$inferSelect;

// ─── Klutch Policy Documents ─────────────────────────────────────────────────
// These records are the system of record for issued Klutch policies and claim-file
// document audits. They intentionally do not reuse personal DocGen drafts/recent
// history, which is user-scoped and pruned.
export const klutchNumberSequences = mysqlTable('klutch_number_sequences', {
  sequenceKey: varchar('sequence_key', { length: 32 }).primaryKey(),
  lastIssued: int('last_issued').default(0).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
});
export type KlutchNumberSequence = typeof klutchNumberSequences.$inferSelect;

export const klutchPolicies = mysqlTable('klutch_policies', {
  id: int('id').primaryKey().autoincrement(),
  policyNumber: varchar('policy_number', { length: 24 }).notNull().unique(),
  policySequence: int('policy_sequence').notNull().unique(),
  issueRequestKey: varchar('issue_request_key', { length: 96 }).notNull().unique(),
  initialIssueFingerprint: varchar('initial_issue_fingerprint', { length: 64 }).default('').notNull(),
  leaseId: varchar('lease_id', { length: 128 }).notNull(),
  memberName: varchar('member_name', { length: 255 }).notNull(),
  memberNumber: varchar('member_number', { length: 128 }).notNull(),
  vinNormalized: varchar('vin_normalized', { length: 40 }).notNull(),
  vehicle: varchar('vehicle', { length: 255 }).notNull(),
  previousPolicyId: int('previous_policy_id'),
  newLeaseConfirmed: boolean('new_lease_confirmed').default(false).notNull(),
  state: varchar('state', { length: 2 }).notNull(),
  effectiveOn: drizzleDate('effective_on').notNull(),
  expiresOn: drizzleDate('expires_on').notNull(),
  initialIssueReferenceOn: drizzleDate('initial_issue_reference_on'),
  initialIssueTermCount: int('initial_issue_term_count').default(1).notNull(),
  status: mysqlEnum('status', ['active', 'cancelled', 'expired']).default('active').notNull(),
  cancelledOn: drizzleDate('cancelled_on'),
  cancellationReason: text('cancellation_reason'),
  terms: json('terms').notNull(),
  createdByUserId: int('created_by_user_id').notNull(),
  createdByName: varchar('created_by_name', { length: 255 }).notNull(),
  updatedByUserId: int('updated_by_user_id').notNull(),
  updatedByName: varchar('updated_by_name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  activeLease: index('klutch_policies_lease_status_idx').on(t.leaseId, t.status),
  stateDates: index('klutch_policies_state_dates_idx').on(t.state, t.effectiveOn, t.expiresOn),
  vinStatus: index('klutch_policies_vin_status_idx').on(t.vinNormalized, t.status),
  memberLookup: index('klutch_policies_member_lookup_idx').on(t.memberName, t.memberNumber),
}));
export type KlutchPolicy = typeof klutchPolicies.$inferSelect;

/** A lockable per-VIN register serializes duplicate-lease decisions across
 * simultaneous handler sessions. Policy rows retain the actual history. */
export const klutchVinRegister = mysqlTable('klutch_vin_register', {
  vinNormalized: varchar('vin_normalized', { length: 40 }).primaryKey(),
  latestPolicyId: int('latest_policy_id'),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
});
export type KlutchVinRegister = typeof klutchVinRegister.$inferSelect;

export const klutchPolicyTerms = mysqlTable('klutch_policy_terms', {
  id: int('id').primaryKey().autoincrement(),
  policyId: int('policy_id').notNull(),
  termNumber: int('term_number').notNull(),
  revisionNumber: int('revision_number').default(1).notNull(),
  termMonths: int('term_months').notNull(),
  transactionType: varchar('transaction_type', { length: 16 }).notNull(),
  effectiveOn: drizzleDate('effective_on').notNull(),
  expiresOn: drizzleDate('expires_on').notNull(),
  terms: json('terms').notNull(),
  createdByUserId: int('created_by_user_id').notNull(),
  createdByName: varchar('created_by_name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({
  policyTermRevision: uniqueIndex('klutch_policy_terms_policy_term_revision_uniq').on(t.policyId, t.termNumber, t.revisionNumber),
}));
export type KlutchPolicyTerm = typeof klutchPolicyTerms.$inferSelect;

export const klutchClaims = mysqlTable('klutch_claims', {
  id: int('id').primaryKey().autoincrement(),
  policyId: int('policy_id').notNull(),
  klutchClaimNumber: varchar('klutch_claim_number', { length: 24 }).notNull().unique(),
  claimSequence: int('claim_sequence'),
  snapsheetClaimNumber: varchar('snapsheet_claim_number', { length: 128 }).notNull().unique(),
  createdByUserId: int('created_by_user_id').notNull(),
  createdByName: varchar('created_by_name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({
  policyLookup: index('klutch_claims_policy_idx').on(t.policyId),
}));
export type KlutchClaim = typeof klutchClaims.$inferSelect;

export const klutchPolicyEvents = mysqlTable('klutch_policy_events', {
  id: int('id').primaryKey().autoincrement(),
  policyId: int('policy_id').notNull(),
  eventType: mysqlEnum('event_type', ['issued', 'renewed', 'corrected', 'terms_amended', 'cancelled', 'claim_mapped', 'document_created']).notNull(),
  actorUserId: int('actor_user_id').notNull(),
  actorName: varchar('actor_name', { length: 255 }).notNull(),
  metadata: json('metadata'),
  occurredAt: timestamp('occurred_at').defaultNow().notNull(),
}, (t) => ({
  policyEvents: index('klutch_policy_events_policy_idx').on(t.policyId, t.occurredAt),
}));
export type KlutchPolicyEvent = typeof klutchPolicyEvents.$inferSelect;

export const klutchPolicyDocuments = mysqlTable('klutch_policy_documents', {
  id: int('id').primaryKey().autoincrement(),
  policyId: int('policy_id').notNull(),
  claimId: int('claim_id'),
  termId: int('term_id'),
  documentType: mysqlEnum('document_type', ['declarations', 'tnc_denial', 'carrier_position', 'cancellation_notice', 'endorsement', 'direction_of_pay']).notNull(),
  documentVersion: varchar('document_version', { length: 48 }).notNull(),
  deliveryStatus: mysqlEnum('delivery_status', ['CREATED_NOT_SENT']).default('CREATED_NOT_SENT').notNull(),
  policyTransactionType: varchar('policy_transaction_type', { length: 16 }).default('new').notNull(),
  policyNumber: varchar('policy_number', { length: 24 }).notNull(),
  klutchClaimNumber: varchar('klutch_claim_number', { length: 24 }),
  memberName: varchar('member_name', { length: 255 }).notNull(),
  handlerTitle: varchar('handler_title', { length: 255 }).notNull(),
  inputSnapshot: json('input_snapshot').notNull(),
  createdByUserId: int('created_by_user_id').notNull(),
  createdByName: varchar('created_by_name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({
  policyDocument: index('klutch_policy_documents_policy_type_idx').on(t.policyId, t.documentType, t.createdAt),
  claimDocument: index('klutch_policy_documents_claim_type_idx').on(t.claimId, t.documentType, t.createdAt),
  policyLog: index('klutch_policy_documents_number_created_idx').on(t.policyNumber, t.createdAt),
  transactionLog: index('klutch_policy_documents_transaction_created_idx').on(t.policyTransactionType, t.createdAt),
}));
export type KlutchPolicyDocument = typeof klutchPolicyDocuments.$inferSelect;

export const klutchEndorsementApprovals = mysqlTable('klutch_endorsement_approvals', {
  id: int('id').primaryKey().autoincrement(),
  policyId: int('policy_id').notNull(),
  claimId: int('claim_id'),
  carrierRequestEvidence: text('carrier_request_evidence').notNull(),
  managerName: varchar('manager_name', { length: 255 }).notNull(),
  approvalConfirmed: boolean('approval_confirmed').default(false).notNull(),
  approvedByUserId: int('approved_by_user_id').notNull(),
  approvedByName: varchar('approved_by_name', { length: 255 }).notNull(),
  approvedAt: timestamp('approved_at').defaultNow().notNull(),
}, (t) => ({
  policyApproval: index('klutch_endorsement_approvals_policy_idx').on(t.policyId, t.approvedAt),
}));
export type KlutchEndorsementApproval = typeof klutchEndorsementApprovals.$inferSelect;

/** Per-handler working drafts and signature preferences. These are deliberately
 * separate from the shared policy register and cannot alter issued policy data. */
export const klutchPolicyDrafts = mysqlTable('klutch_policy_drafts', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id').notNull().unique(),
  handlerName: varchar('handler_name', { length: 255 }).default('').notNull(),
  handlerTitle: varchar('handler_title', { length: 255 }).default('').notNull(),
  draft: json('draft').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
});
export type KlutchPolicyDraft = typeof klutchPolicyDrafts.$inferSelect;

/** Only issued receipt facts; no uploaded file/PDF storage. Auto-increment IDs
 * guarantee unique printed numbers across handlers and concurrent sessions. */
export const totalReconPaymentReceipts = mysqlTable('total_recon_payment_receipts', {
  id: int('id').primaryKey().autoincrement(),
  requestKey: varchar('request_key', { length: 36 }).notNull().unique(),
  claimNumber: varchar('claim_number', { length: 96 }).notNull(),
  inputSnapshot: json('input_snapshot').notNull(),
  inputHash: varchar('input_hash', { length: 64 }).notNull(),
  createdByUserId: int('created_by_user_id').notNull(),
  createdByName: varchar('created_by_name', { length: 255 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, t => ({ claimCreated: index('total_recon_receipts_claim_created_idx').on(t.claimNumber, t.createdAt) }));

export { avowWorkspaceTemplates } from "./avowWorkspaceTemplateSchema";
export { avowWorkspaceWorkflows } from "./avowWorkspaceWorkflowSchema";
