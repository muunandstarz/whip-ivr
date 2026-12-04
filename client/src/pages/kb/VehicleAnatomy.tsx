import { useEffect, useRef, useState } from "react";
import { Car, Check, Search, X } from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import "./VehicleAnatomy.css";

// ─── Part definitions ─────────────────────────────────────────────────────────
const PARTS = [
  {
    id: 1,
    label: "Hood",
    x: 23,
    y: 40,
    description:
      "The hood covers the engine compartment. Damage here is documented as 'front hood' with photos of all four corners plus the latch area. Note any creasing, buckling, or hinge damage.",
    docTips: [
      "Photo all 4 corners",
      "Check latch & hinges",
      "Note crease direction (front-to-rear vs lateral)",
    ],
    commonClaims: ["Hail", "Front-end collision", "Pedestrian strike"],
  },
  {
    id: 2,
    label: "Windshield",
    x: 32,
    y: 37,
    description:
      "The front windshield. Document any chips, cracks, or spiderweb patterns. Note the size, location (driver's line of sight is critical), and whether it is a chip or a crack that has spread.",
    docTips: [
      "Measure crack length",
      "Note if in driver's direct line of sight",
      "Photo from inside and outside",
    ],
    commonClaims: ["Road debris", "Hail", "Vandalism"],
  },
  {
    id: 3,
    label: "Roof",
    x: 56,
    y: 24,
    description:
      "The roof panel. Hail damage appears as small dents across the surface. Collision damage may cause buckling or deformation. Always photograph from multiple angles — roof damage is easy to miss in standard photos.",
    docTips: [
      "Use raking light to reveal dents",
      "Count hail strikes if applicable",
      "Note any sunroof damage separately",
    ],
    commonClaims: ["Hail", "Falling object", "Rollover"],
  },
  {
    id: 4,
    label: "Rear Window",
    x: 83,
    y: 31,
    description:
      "The rear windshield (backglass). Document cracks, chips, or complete breakage. Note if the defroster grid is damaged. Rear glass replacement typically does not require recalibration unlike front windshields.",
    docTips: [
      "Check defroster grid",
      "Note if broken out vs cracked",
      "Photo from inside and outside",
    ],
    commonClaims: ["Vandalism", "Rear-end collision", "Hail"],
  },
  {
    id: 5,
    label: "Trunk / Deck Lid",
    x: 91,
    y: 38,
    description:
      "The trunk lid covers the cargo area. Document dents, creases, and latch/hinge damage. In rear-end collisions, the trunk lid is often the first panel affected. Note if the trunk still opens and closes properly.",
    docTips: [
      "Test latch operation",
      "Check hinges for bending",
      "Note if trunk seal is compromised",
    ],
    commonClaims: ["Rear-end collision", "Hail", "Vandalism"],
  },
  {
    id: 6,
    label: "Rear Bumper",
    x: 95,
    y: 59,
    description:
      "The rear bumper assembly including the bumper cover, reinforcement bar, and absorber. In low-speed rear impacts, damage may be limited to the cover. Higher-speed impacts affect the reinforcement and frame rails.",
    docTips: [
      "Check for hidden reinforcement damage",
      "Note if bumper cover is cracked vs dented",
      "Look for trailer hitch damage",
    ],
    commonClaims: ["Rear-end collision", "Backing accident", "Parking lot"],
  },
  {
    id: 7,
    label: "Rear Quarter Panel",
    x: 86,
    y: 47,
    description:
      "The rear quarter panel is the body panel behind the rear door, above the rear wheel arch. It is typically welded (not bolted) and may require sectioning or full replacement. Note any wheel arch damage.",
    docTips: [
      "Check wheel arch for deformation",
      "Note if panel is welded or bolted",
      "Inspect for frame/unibody damage behind panel",
    ],
    commonClaims: ["Sideswipe", "Rear-end collision", "Hail"],
  },
  {
    id: 8,
    label: "Rear Door",
    x: 65,
    y: 52,
    description:
      "The rear passenger door. Document dents, creases, and damage to the door shell, glass, and hinges. Check that the door opens, closes, and latches properly after impact.",
    docTips: [
      "Test door operation (open/close/latch)",
      "Check door glass for cracks",
      "Note hinge and striker alignment",
    ],
    commonClaims: ["Sideswipe", "Dooring", "Parking lot"],
  },
  {
    id: 9,
    label: "Front Door",
    x: 43,
    y: 52,
    description:
      "The front driver or passenger door. Pay special attention to the side mirror and any intrusion into the door cavity that could indicate structural damage.",
    docTips: [
      "Check side mirror",
      "Test window operation",
      "Look for intrusion into door cavity",
    ],
    commonClaims: ["Sideswipe", "T-bone", "Dooring"],
  },
  {
    id: 10,
    label: "Side Mirror",
    x: 37,
    y: 38,
    description:
      "The exterior side mirror. Document if the mirror housing is cracked, the glass is broken, or the mirror is folded/broken off. Note if the mirror has power fold, heated glass, or camera features — these affect replacement cost.",
    docTips: [
      "Note mirror features (camera, heated, power fold)",
      "Check if housing vs glass only",
      "Photo from front and rear angles",
    ],
    commonClaims: ["Sideswipe", "Vandalism", "Parking lot"],
  },
  {
    id: 11,
    label: "Front Fender",
    x: 28,
    y: 49,
    description:
      "The front fender is the panel over the front wheel. In front-end collisions, fender damage often accompanies hood and bumper damage. Check the wheel arch liner and inner fender for hidden damage.",
    docTips: [
      "Check inner fender/liner",
      "Note wheel arch deformation",
      "Look for headlight housing damage",
    ],
    commonClaims: ["Front-end collision", "Sideswipe", "Hail"],
  },
  {
    id: 12,
    label: "Front Bumper",
    x: 7,
    y: 59,
    description:
      "The front bumper assembly. In low-speed impacts, only the cover may be damaged. Higher-speed impacts affect the reinforcement bar, crash absorbers, and potentially the radiator support. Always check behind the cover.",
    docTips: [
      "Check behind cover for reinforcement damage",
      "Note if airbags deployed (indicates significant impact)",
      "Look for radiator/condenser damage",
    ],
    commonClaims: ["Front-end collision", "Backing accident", "Parking lot"],
  },
  {
    id: 13,
    label: "Front Wheel / Tire",
    x: 21,
    y: 62,
    description:
      "The front wheel and tire assembly. Document tire damage (sidewall, tread), wheel/rim damage (bent, cracked, curb rash), and any suspension components visible. Wheel damage often indicates suspension damage.",
    docTips: [
      "Check for bent rim",
      "Note tire sidewall vs tread damage",
      "Check for suspension damage if wheel is impacted",
    ],
    commonClaims: ["Pothole", "Curb strike", "Front-end collision"],
  },
  {
    id: 14,
    label: "Rear Wheel / Tire",
    x: 78,
    y: 62,
    description:
      "The rear wheel and tire assembly. Rear wheel damage in a side impact may indicate axle or suspension damage. Always check alignment after any wheel impact.",
    docTips: [
      "Check for axle damage in side impacts",
      "Note if wheel is tracking straight",
      "Document any wheel well damage",
    ],
    commonClaims: ["Pothole", "Sideswipe", "Rear-end collision"],
  },
  {
    id: 15,
    label: "Rocker Panel",
    x: 51,
    y: 66,
    description:
      "The rocker panel (sill) runs along the bottom of the vehicle between the front and rear wheels. Damage here is common in sideswipes and low-speed parking lot impacts. Note any dents, scrapes, or deformation.",
    docTips: [
      "Check for deformation (structural concern)",
      "Note length and depth of damage",
      "Photo from ground level",
    ],
    commonClaims: ["Sideswipe", "Parking lot", "Curb strike"],
  },
] as const;

type Part = (typeof PARTS)[number];

// Separate readable callouts from the unchanged reference locations. The leader
// lines keep densely grouped parts selectable even in a compact mobile diagram.
const CALLOUTS: Record<number, { x: number; y: number }> = {
  1: { x: 10, y: 12 },
  2: { x: 30, y: 12 },
  3: { x: 50, y: 12 },
  4: { x: 70, y: 12 },
  5: { x: 90, y: 12 },
  12: { x: 10, y: 50 },
  11: { x: 30, y: 50 },
  10: { x: 50, y: 50 },
  7: { x: 70, y: 50 },
  6: { x: 90, y: 50 },
  13: { x: 10, y: 88 },
  9: { x: 30, y: 88 },
  15: { x: 50, y: 88 },
  8: { x: 70, y: 88 },
  14: { x: 90, y: 88 },
};

const GENERAL_GUIDE = [
  {
    title: "Photo Requirements",
    items: [
      "4-corner overview shots (all 4 sides of vehicle)",
      "Close-up of each damaged panel",
      "VIN plate (dashboard + door jamb)",
      "Odometer reading",
      "License plate (front and rear)",
      "Interior if airbags deployed",
    ],
  },
  {
    title: "Damage Description Format",
    items: [
      "Panel name + location (e.g. driver-side front door)",
      "Type of damage (dent, crease, scratch, crack, broken)",
      "Approximate size (small/medium/large or inches)",
      "Whether part is functional or not",
      "Any secondary damage (glass, lights, trim)",
    ],
  },
  {
    title: "Red Flags to Note",
    items: [
      "Damage inconsistent with reported accident type",
      "Pre-existing damage not noted at vehicle pickup",
      "Damage on multiple non-adjacent panels",
      "Airbag deployment without significant structural damage",
      "Frame or unibody damage (requires specialist assessment)",
    ],
  },
] as const;

const controlFocus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

// Search only the existing reference content; never infer a vehicle-specific result.
function matchingParts(query: string): readonly Part[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return PARTS.filter(part => {
    const content = [
      String(part.id),
      part.label,
      part.description,
      ...part.docTips,
      ...part.commonClaims,
    ]
      .join(" ")
      .toLocaleLowerCase();
    return words.every(word => content.includes(word));
  });
}

export default function VehicleAnatomy() {
  const [activePart, setActivePart] = useState<Part | null>(null);
  const [query, setQuery] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const lastSelectionRef = useRef<HTMLButtonElement | null>(null);
  const parts = matchingParts(query);

  useEffect(() => {
    if (activePart) detailRef.current?.focus();
  }, [activePart]);

  function selectPart(part: Part, button: HTMLButtonElement) {
    lastSelectionRef.current = button;
    setActivePart(part);
    // Reselecting keeps the guidance open and returns focus to it.
    // New selections focus after React commits the updated heading.
    if (activePart?.id === part.id) detailRef.current?.focus();
  }

  function clearSearch() {
    setQuery("");
    searchRef.current?.focus();
  }

  function closeDetail() {
    setActivePart(null);
    const lastSelection = lastSelectionRef.current;
    // A search change or closed disclosure may hide the original control.
    if (
      lastSelection?.isConnected &&
      !lastSelection.closest("details:not([open])")
    ) {
      lastSelection.focus();
    } else {
      searchRef.current?.focus();
    }
  }

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Vehicle Anatomy"
        description="Find a vehicle component and review its damage documentation guidance. Search by part name, damage, documentation tip, or claim type."
        icon={Car}
        className="anatomy-page max-w-6xl"
      >
        <section
          aria-labelledby="anatomy-search-heading"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
        >
          <h2 id="anatomy-search-heading" className="font-semibold">
            Find a component
          </h2>
          <p
            id="anatomy-search-help"
            className="mt-1 text-sm leading-6 text-muted-foreground"
          >
            General sedan reference, not a model-specific repair or coverage
            determination. Try “backglass”, “hail”, or “hinge”.
          </p>
          <label
            htmlFor="anatomy-search"
            className="mt-3 block text-sm font-medium"
          >
            Search components and guidance
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-48">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-muted-foreground"
              />
              <input
                ref={searchRef}
                id="anatomy-search"
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Escape" && query) {
                    event.preventDefault();
                    clearSearch();
                  }
                }}
                aria-describedby="anatomy-search-help anatomy-result-count"
                autoComplete="off"
                placeholder="Part name, damage, or claim type"
                className={`min-h-11 w-full rounded-lg border border-border bg-background py-2 pl-10 pr-3 text-base text-foreground ${controlFocus}`}
              />
            </div>
            {query && (
              <button
                type="button"
                onClick={clearSearch}
                className={`min-h-11 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground ${controlFocus}`}
              >
                Clear search
              </button>
            )}
          </div>
          <p
            id="anatomy-result-count"
            role="status"
            className="mt-2 text-sm text-muted-foreground"
          >
            {parts.length === 0
              ? "No matching components"
              : `${parts.length} of ${PARTS.length} components${query.trim() ? " match your search" : " available"}`}
          </p>
        </section>

        <div
          className="anatomy-workspace"
          aria-label="Vehicle component workspace"
        >
          <details
            open
            className="anatomy-visual min-w-0 rounded-xl border border-border bg-card text-card-foreground"
          >
            <summary
              className={`min-h-11 cursor-pointer rounded-xl p-4 font-semibold sm:px-5 ${controlFocus}`}
            >
              Side-profile diagram{" "}
              <span className="text-sm font-normal text-muted-foreground">
                · General sedan
              </span>
            </summary>
            <div className="min-w-0 px-4 pb-4 sm:px-5 sm:pb-5">
              <p
                id="anatomy-diagram-help"
                className="mb-3 text-sm leading-6 text-muted-foreground"
              >
                Front is left; rear is right. Numbered callouts point to
                approximate locations. Select a number or use the larger
                component labels. Search filters both.
              </p>
              {imageFailed ? (
                <div
                  role="status"
                  className="rounded-lg border border-dashed border-border bg-muted p-4 text-sm leading-6 text-foreground"
                >
                  The reference image could not load. All component guidance
                  remains available in the searchable list; unverified pins are
                  not shown.
                </div>
              ) : (
                <div
                  role="group"
                  aria-label="Sedan component diagram"
                  aria-describedby="anatomy-diagram-help"
                  className="anatomy-diagram-region rounded-lg border border-border"
                >
                  <div className="anatomy-diagram-canvas">
                    <img
                      src="/manus-storage/sedan-anatomy_c3bdb4de.png"
                      alt="General sedan side profile, front left and rear right"
                      onError={() => setImageFailed(true)}
                      className="absolute inset-0 h-full w-full object-contain"
                      draggable={false}
                    />
                    <svg
                      viewBox="0 0 100 56.25"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="anatomy-leaders"
                    >
                      {parts.map(part => (
                        <g
                          key={part.id}
                          data-selected={activePart?.id === part.id}
                        >
                          <line
                            x1={part.x}
                            y1={part.y * 0.5625}
                            x2={CALLOUTS[part.id].x}
                            y2={CALLOUTS[part.id].y * 0.5625}
                          />
                          <circle cx={part.x} cy={part.y * 0.5625} r="0.65" />
                        </g>
                      ))}
                    </svg>
                    {parts.map(part => (
                      <button
                        type="button"
                        key={part.id}
                        onClick={event => selectPart(part, event.currentTarget)}
                        aria-label={`Diagram component ${part.id}: ${part.label}`}
                        aria-pressed={activePart?.id === part.id}
                        aria-controls="anatomy-detail"
                        title={part.label}
                        data-reference-x={part.x}
                        data-reference-y={part.y}
                        className={`anatomy-pin absolute flex items-center justify-center rounded-full border-2 text-xs font-bold ${controlFocus} ${activePart?.id === part.id ? "border-foreground bg-accent text-accent-foreground ring-2 ring-ring" : "border-border bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`}
                        style={{
                          left: `${CALLOUTS[part.id].x}%`,
                          top: `${CALLOUTS[part.id].y}%`,
                          transform: "translate(-50%, -50%)",
                        }}
                      >
                        {part.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </details>

          <section
            ref={detailRef}
            id="anatomy-detail"
            tabIndex={-1}
            aria-labelledby="anatomy-detail-heading"
            onKeyDown={event => {
              if (event.key === "Escape" && activePart) {
                event.preventDefault();
                closeDetail();
              }
            }}
            className={`anatomy-guidance min-w-0 scroll-mt-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5 ${controlFocus}`}
          >
            {activePart ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">
                      Component {activePart.id} · Documentation guidance
                    </p>
                    <h2
                      id="anatomy-detail-heading"
                      className="mt-1 break-words text-xl font-semibold"
                    >
                      {activePart.label}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={closeDetail}
                    aria-label="Close component guidance"
                    title="Close component guidance (Escape)"
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-accent hover:text-accent-foreground ${controlFocus}`}
                  >
                    <X aria-hidden="true" className="h-5 w-5" />
                  </button>
                </div>
                {query.trim() &&
                  !parts.some(part => part.id === activePart.id) && (
                    <p className="mt-3 rounded-lg border border-border bg-muted p-3 text-sm leading-6 text-foreground">
                      Selected component is outside the current search results.
                      Clear search to show its label again.
                    </p>
                  )}
                <p className="mt-4 break-words text-base leading-7">
                  {activePart.description}
                </p>
                <h3 className="mt-5 font-semibold">Documentation Tips</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-6 marker:text-muted-foreground">
                  {activePart.docTips.map(tip => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
                <h3 className="mt-5 font-semibold">Common Claim Types</h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {activePart.commonClaims.map(claim => (
                    <li
                      key={claim}
                      className="rounded-md border border-border bg-muted px-2.5 py-1 text-sm text-foreground"
                    >
                      {claim}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs leading-5 text-muted-foreground">
                  Claim types are reference examples, not a coverage decision.
                  Press Escape to return to component selection.
                </p>
              </>
            ) : (
              <>
                <Car
                  aria-hidden="true"
                  className="mb-3 h-6 w-6 text-muted-foreground"
                />
                <h2 id="anatomy-detail-heading" className="font-semibold">
                  Select a component
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Choose a labeled component to read its description,
                  documentation tips, and common claim types. The compact
                  diagram uses the same numbered components as the labels.
                </p>
              </>
            )}
          </section>

          <section
            aria-labelledby="anatomy-list-heading"
            className="anatomy-components min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
          >
            <h2 id="anatomy-list-heading" className="font-semibold">
              Components
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Select a label to open guidance. Use Tab, then Enter or Space.
            </p>
            {parts.length ? (
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {parts.map(part => (
                  <li key={part.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={event => selectPart(part, event.currentTarget)}
                      aria-pressed={activePart?.id === part.id}
                      aria-controls="anatomy-detail"
                      className={`flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${controlFocus} ${activePart?.id === part.id ? "border-foreground bg-accent text-accent-foreground font-semibold" : "border-border bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`}
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-xs font-semibold text-foreground"
                      >
                        {part.id}
                      </span>
                      <span className="min-w-0 flex-1 break-words">
                        {part.label}
                      </span>
                      {activePart?.id === part.id && (
                        <Check
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0"
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-border bg-muted p-4 text-foreground">
                <h3 className="break-words text-sm font-semibold">
                  No components match “{query.trim()}”.
                </h3>
                <p className="mt-1 break-words text-sm leading-6">
                  Try a shorter part name, damage term, or claim type. This
                  reference contains 15 general sedan components.
                </p>
                <button
                  type="button"
                  onClick={clearSearch}
                  className={`mt-3 min-h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium text-card-foreground hover:bg-accent hover:text-accent-foreground ${controlFocus}`}
                >
                  Show all components
                </button>
              </div>
            )}
          </section>
        </div>

        <section
          aria-labelledby="anatomy-guide-heading"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
        >
          <h2 id="anatomy-guide-heading" className="font-semibold">
            General Vehicle Documentation Guide
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
            {GENERAL_GUIDE.map(group => (
              <div key={group.title} className="min-w-0">
                <h3 className="text-sm font-semibold">{group.title}</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-6 marker:text-muted-foreground">
                  {group.items.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </ResourcePageFrame>
    </WhipLayout>
  );
}
