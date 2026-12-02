/**
 * Synthetic fixtures only. Never insert these into a database.
 *
 * Viewer/API contract: claimsWorkspace.dashboard.useQuery(undefined) still
 * returns {notes, quickNotes, tasks, completedTasks, scenes}; no viewer input or
 * userId parameter was added. Auth ctx.user.id is the sole personal owner.
 * Native Handler View does not mount the workspace body or its query/mutations.
 * Every workspace endpoint denies any x-impersonate-handler-id header (including
 * malformed/empty headers) before getDb(). There is no handler-to-user mapping.
 *
 * Parent browser targets:
 * - Tabs: Notes; Accident Workspace; Tasks & Alerts.
 * - Notes list button: Synthetic liability note; body role=textbox,
 *   accessible name Claim note body; Note title; Highlight color;
 *   Highlight selection; Add note tag; Save now; New note; Archive.
 * - Open existing note and wait >850ms: saveNote must remain uncalled.
 *   Edit its body/title: status Unsaved changes -> Saving… -> Saved; reject a
 *   save to get Save failed — edits retained and retained role=alert + Save now.
 * - Scene: Saved workspaces (#scene-version-picker), Workspace name
 *   (#scene-title), Loss location (#scene-location), First notice / facts of loss
 *   (#scene-facts), Driver narrative (#scene-narrative), Save version.
 * - Canvas #claims-scene-svg: drag vehicle shape, select then drag violet
 *   g.cursor-crosshair; IV label; IV rotation; Delete IV; Road label;
 *   Road label Main St x/y/rotation; Delete road label Main St; Evidence label
 *   text; note x/y/rotation; Delete note; Delete drawing 1.
 * - Map button near Loss location enters map in pan mode. Edit scene/Pan map
 *   switch whether objects intercept pointer events. Background stays map-
 *   interactive in select mode. Search loss location on map + Search map location.
 *   Mock Map SDK/geocoding too; SVG objects use diagram %, not geospatial anchors.
 * - Analyze liability calls existing kb.analyzeFault; mock {structured,
 *   determination}; never call a live model. Save version persists full result.
 * - Open full Liability Guide awaits saveScene.mutateAsync before navigating to
 *   /kb/liability-guide; rejected save must not navigate. Copy determination
 *   success only after navigator.clipboard.writeText resolves.
 * - Tasks show all 8 synthetic today tasks, not 5; Complete Synthetic follow-up N
 *   and Snooze Synthetic follow-up N are always visible. Overdue means before
 *   local today; Today includes all today's times; This week is future days
 *   through Saturday; Upcoming includes later and undated work. Snooze updates
 *   reminder to tomorrow local 09:00 and does not change due date.
 */
export function syntheticClaimsWorkspaceDashboard(now = new Date()) {
  const today = new Date(now);
  today.setHours(16, 0, 0, 0);
  const timestamp = new Date(now);
  return {
    notes: [
      {
        id: 101,
        userId: 1,
        title: "Synthetic liability note",
        content:
          "<p><strong>Synthetic facts only.</strong> Confirm the traffic signal.</p>",
        tags: ["liability"],
        isPinned: false,
        archivedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
    quickNotes: [
      {
        id: 201,
        userId: 1,
        content: "Synthetic reminder only",
        status: "active" as const,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
    tasks: Array.from({ length: 8 }, (_, index) => ({
      id: 301 + index,
      userId: 1,
      title: `Synthetic follow-up ${index + 1}`,
      details: "Synthetic test data; no customer record",
      priority: "normal" as const,
      status: "active" as const,
      dueAt: new Date(today),
      remindAt: null,
      repeatRule: "none",
      sourceNoteId: null,
      completedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    })),
    completedTasks: [],
    scenes: [
      {
        id: 401,
        userId: 1,
        title: "Synthetic intersection",
        versionLabel: "My Analysis",
        state: "MD",
        lossLocation: "Main St and First Ave",
        roadLayout: "four_way",
        analysisNotes: "Synthetic driver says stopped.",
        sceneData: {
          vehicles: [
            {
              id: "synthetic-vehicle",
              kind: "sedan",
              label: "IV",
              x: 50,
              y: 50,
              rotation: 0,
              color: "#2867b2",
            },
          ],
          marks: [
            {
              id: "synthetic-evidence",
              kind: "note",
              x: 72,
              y: 70,
              text: "Synthetic witness",
            },
          ],
          roadLabels: [
            { id: "synthetic-road-label", text: "Main St", x: 50, y: 18 },
          ],
          strokes: [],
          workpad: {
            narrative: "Synthetic driver says stopped.",
            folNarrative: "Synthetic facts of loss; verify signal.",
            analysis: null,
          },
        },
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  };
}
