/**
 * How fast the agent's steps play out, in milliseconds, so a visitor can follow
 * each one as in a guided onboarding. Every timing lives here.
 */
export type Pacing = {
  /** The pointer's glide to the element a step acts on. */
  pointerMove: number;
  /** The pause with the pointer on the element, before the step acts. */
  pointerRest: number;
  /** The click cue, which plays before every click. */
  clickCue: number;
  /** The pause between the click cue and the click. */
  afterCue: number;
  /** The delay between typed characters. */
  typeDelay: number;
  /** The pause after each step, so its change registers before the next. */
  betweenSteps: number;
};

export const pacing: Pacing = {
  pointerMove: 650,
  pointerRest: 300,
  clickCue: 450,
  afterCue: 150,
  typeDelay: 70,
  betweenSteps: 500,
};

/**
 * For visitors who ask for reduced motion: the pointer jumps instead of
 * gliding and the cue is brief, while the pauses and the typing stay, so the
 * steps can still be followed.
 */
export const reducedMotionPacing: Pacing = {
  ...pacing,
  pointerMove: 0,
  clickCue: 150,
};

/** For tests only: every step at once. A production build never uses it. */
export const fastPacing: Pacing = {
  pointerMove: 0,
  pointerRest: 0,
  clickCue: 0,
  afterCue: 0,
  typeDelay: 0,
  betweenSteps: 0,
};

/**
 * The pacing for the next step. A development build takes `?pace=fast`, so
 * tests that do not judge the pacing run at once; a production build ignores
 * it, so the demo always runs paced.
 */
export function choosePacing({
  reducedMotion,
  dev,
  search,
}: {
  reducedMotion: boolean;
  dev: boolean;
  /** The page's query string, such as `?pace=fast`. */
  search: string;
}): Pacing {
  if (dev && new URLSearchParams(search).get("pace") === "fast")
    return fastPacing;
  return reducedMotion ? reducedMotionPacing : pacing;
}

/**
 * Playwright Lite's timeout for typing `text`: its one timeout covers the
 * whole call, so the delays between characters are added to the usual one.
 */
export function typingTimeout(
  text: string,
  { typeDelay }: Pacing,
  actionTimeout: number
) {
  return actionTimeout + text.length * typeDelay;
}
