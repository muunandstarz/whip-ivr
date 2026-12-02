// Immutable baseline from the pre-repair Vehicle Anatomy page.
// Keeps source wording independent of the repaired implementation.
export const ORIGINAL_PARTS = [
  {
    id: 1,
    label: "Hood",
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
    description:
      "The roof panel. Hail damage appears as small dents across the surface. Collision damage may cause buckling or deformation. Always photograph from multiple angles \u2014 roof damage is easy to miss in standard photos.",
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
    description:
      "The exterior side mirror. Document if the mirror housing is cracked, the glass is broken, or the mirror is folded/broken off. Note if the mirror has power fold, heated glass, or camera features \u2014 these affect replacement cost.",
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

export const ORIGINAL_GUIDE = [
  "4-corner overview shots (all 4 sides of vehicle)",
  "Close-up of each damaged panel",
  "VIN plate (dashboard + door jamb)",
  "Odometer reading",
  "License plate (front and rear)",
  "Interior if airbags deployed",
  "Panel name + location (e.g. driver-side front door)",
  "Type of damage (dent, crease, scratch, crack, broken)",
  "Approximate size (small/medium/large or inches)",
  "Whether part is functional or not",
  "Any secondary damage (glass, lights, trim)",
  "Damage inconsistent with reported accident type",
  "Pre-existing damage not noted at vehicle pickup",
  "Damage on multiple non-adjacent panels",
  "Airbag deployment without significant structural damage",
  "Frame or unibody damage (requires specialist assessment)",
] as const;
