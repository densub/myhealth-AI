/**
 * Human body – front view with natural proportions and organic curves.
 * viewBox 0 0 200 420 (head ~1/7 of height, tapered torso, rounded limbs).
 * Paths use Bezier curves (C, Q) for a realistic silhouette.
 */
export const ANATOMY_PATHS = {
  // ---- Head: oval, natural skull shape ----
  head: {
    path: "M100 18 C72 20 50 42 50 72 C50 98 68 118 100 122 C132 118 150 98 150 72 C150 42 128 20 100 18 Z",
    label: "Head",
  },
  brain: {
    path: "M100 35 C78 38 62 58 62 82 C62 102 78 115 100 116 C122 115 138 102 138 82 C138 58 122 38 100 35 Z",
    label: "Brain",
  },
  eye: {
    path: "M82 62 C78 62 74 66 74 72 C74 78 78 82 82 82 C86 82 90 78 90 72 C90 66 86 62 82 62 Z M118 62 C114 62 110 66 110 72 C110 78 114 82 118 82 C122 82 126 78 126 72 C126 66 122 62 118 62 Z",
    label: "Eyes",
  },
  ear: {
    path: "M58 65 Q54 78 58 92 L64 78 Z M142 65 Q146 78 142 92 L136 78 Z",
    label: "Ears",
  },
  neck: {
    path: "M92 122 L82 122 Q72 128 72 145 L72 162 L100 168 L128 162 L128 145 Q128 128 118 122 L108 122 Z",
    label: "Neck",
  },

  // ---- Torso: natural chest taper, soft abdomen ----
  shoulder: {
    path: "M82 122 Q58 128 42 155 Q38 175 48 198 L78 168 Z M118 122 Q142 128 158 155 Q162 175 152 198 L122 168 Z",
    label: "Shoulders",
  },
  chest: {
    path: "M100 168 L78 165 L62 172 Q52 195 55 225 L68 258 L100 265 L132 258 L145 225 Q148 195 138 172 L122 165 Z",
    label: "Chest",
  },
  heart: {
    path: "M100 195 L82 188 Q75 198 78 212 L85 228 L100 235 L115 228 L122 212 Q125 198 118 188 Z",
    label: "Heart",
  },
  lungs: {
    path: "M82 188 L62 192 Q55 212 62 235 L78 228 Z M118 188 L138 192 Q145 212 138 235 L122 228 Z",
    label: "Lungs",
  },
  spine: {
    path: "M97 172 L103 172 L103 318 L97 318 Z",
    label: "Spine",
  },
  abdomen: {
    path: "M100 265 L68 258 L58 282 Q55 310 62 335 L78 348 L100 352 L122 348 L138 335 Q145 310 142 282 L132 258 Z",
    label: "Abdomen",
  },
  liver: {
    path: "M100 278 L115 275 L132 285 Q138 305 132 322 L118 332 L100 328 L92 312 Z",
    label: "Liver",
  },
  stomach: {
    path: "M100 278 L85 275 L68 285 Q62 305 68 322 L82 332 L100 328 L95 312 Z",
    label: "Stomach",
  },
  kidney: {
    path: "M82 305 Q78 318 85 328 L95 322 Q92 312 82 305 Z M118 305 Q122 318 115 328 L105 322 Q108 312 118 305 Z",
    label: "Kidneys",
  },
  pelvis: {
    path: "M100 352 L75 348 L62 358 Q55 378 62 395 L82 405 L100 408 L118 405 L138 395 Q145 378 138 358 L125 348 Z",
    label: "Pelvis",
  },

  // ---- Arms: natural hang with soft curves ----
  left_upper_arm: {
    path: "M78 165 L48 172 Q32 195 35 228 L52 255 L72 238 L68 198 Z",
    label: "Left upper arm",
  },
  left_elbow: {
    path: "M52 255 Q48 268 55 278 L68 272 L72 262 Z",
    label: "Left elbow",
  },
  left_forearm: {
    path: "M72 262 L55 278 Q48 298 52 318 L65 335 L78 328 L75 295 Z",
    label: "Left forearm",
  },
  left_hand: {
    path: "M65 335 L58 348 Q62 362 75 368 L85 358 L82 342 Z",
    label: "Left hand",
  },
  right_upper_arm: {
    path: "M122 165 L152 172 Q168 195 165 228 L148 255 L128 238 L132 198 Z",
    label: "Right upper arm",
  },
  right_elbow: {
    path: "M148 255 Q152 268 145 278 L132 272 L128 262 Z",
    label: "Right elbow",
  },
  right_forearm: {
    path: "M128 262 L145 278 Q152 298 148 318 L135 335 L122 328 L125 295 Z",
    label: "Right forearm",
  },
  right_hand: {
    path: "M135 335 L142 348 Q138 362 125 368 L115 358 L118 342 Z",
    label: "Right hand",
  },

  // ---- Legs: natural thigh taper, knee, calf ----
  left_thigh: {
    path: "M100 408 L82 405 L72 412 Q65 445 72 478 L88 495 L100 498 L108 478 L105 445 Z",
    label: "Left thigh",
  },
  left_knee: {
    path: "M88 495 Q85 505 92 512 L102 508 L108 498 Z",
    label: "Left knee",
  },
  left_calf: {
    path: "M108 498 L92 512 Q88 528 95 542 L108 552 L118 538 L115 518 Z",
    label: "Left calf",
  },
  left_ankle: {
    path: "M95 552 Q92 558 98 565 L108 562 L112 555 Z",
    label: "Left ankle",
  },
  left_foot: {
    path: "M98 565 L92 572 Q95 582 108 585 L122 578 L118 568 Z",
    label: "Left foot",
  },
  right_thigh: {
    path: "M100 408 L118 405 L128 412 Q135 445 128 478 L112 495 L100 498 L92 478 L95 445 Z",
    label: "Right thigh",
  },
  right_knee: {
    path: "M112 495 Q115 505 108 512 L98 508 L92 498 Z",
    label: "Right knee",
  },
  right_calf: {
    path: "M92 498 L108 512 Q112 528 105 542 L92 552 L82 538 L85 518 Z",
    label: "Right calf",
  },
  right_ankle: {
    path: "M105 552 Q108 558 102 565 L92 562 L88 555 Z",
    label: "Right ankle",
  },
  right_foot: {
    path: "M102 565 L108 572 Q105 582 92 585 L78 578 L82 568 Z",
    label: "Right foot",
  },

  hip: {
    path: "M82 405 L72 412 L72 445 L82 445 Z M118 405 L128 412 L128 445 L118 445 Z",
    label: "Hips",
  },
  wrist: {
    path: "M72 295 Q68 305 72 318 L78 312 Z M128 295 Q132 305 128 318 L122 312 Z",
    label: "Wrists",
  },
};

/** Draw order: back to front for correct overlap */
export const ANATOMY_DRAW_ORDER = [
  "spine",
  "left_foot", "left_ankle", "left_calf", "left_knee", "left_thigh",
  "right_foot", "right_ankle", "right_calf", "right_knee", "right_thigh",
  "pelvis", "abdomen", "kidney", "liver", "stomach", "chest", "lungs", "heart",
  "left_hand", "left_forearm", "left_elbow", "left_upper_arm",
  "right_hand", "right_forearm", "right_elbow", "right_upper_arm",
  "shoulder", "neck", "ear", "eye", "brain", "head",
  "hip", "wrist",
];

export const PART_TO_AREA = {
  head: "head", brain: "brain", eye: "eye", ear: "ear", neck: "neck",
  shoulder: "shoulder", chest: "chest", heart: "heart", lungs: "lungs", spine: "spine",
  abdomen: "abdomen", liver: "liver", stomach: "stomach", kidney: "kidney",
  pelvis: "pelvis", hip: "hip",
  left_upper_arm: "shoulder", right_upper_arm: "shoulder",
  left_elbow: "elbow", right_elbow: "elbow",
  left_forearm: "elbow", right_forearm: "elbow",
  wrist: "wrist", left_hand: "hand", right_hand: "hand",
  left_thigh: "thigh", right_thigh: "thigh",
  left_knee: "knee", right_knee: "knee",
  left_calf: "ankle", right_calf: "ankle",
  left_ankle: "ankle", right_ankle: "ankle",
  left_foot: "foot", right_foot: "foot",
};

export const AREA_LABELS = {
  head: "Head", brain: "Brain", eye: "Eyes", ear: "Ears", neck: "Neck",
  shoulder: "Shoulder", chest: "Chest", heart: "Heart", lungs: "Lungs", spine: "Spine",
  abdomen: "Abdomen", liver: "Liver", stomach: "Stomach", kidney: "Kidneys",
  pelvis: "Pelvis", hip: "Hip", elbow: "Elbow", wrist: "Wrist", hand: "Hand",
  thigh: "Thigh", knee: "Knee", ankle: "Ankle", foot: "Foot",
  general: "General",
};
