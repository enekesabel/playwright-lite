import { Array, Error, Math } from "virtual:playwright-lite-globals";

import { isFirefox, isWebKit } from "./caret";

type Point = { x: number; y: number };

/**
 * A control whose value the browser changes for a real press on it, but mostly
 * not for a dispatched one: a slider, or a list box with its options.
 *
 * Emulating it would mean guessing at the browser's own layout of the control,
 * so a press that should have changed the value and did not is an error. For a
 * slider that takes a guess at the layout too, but one that only has to tell
 * whether the press would change anything.
 */
export type ValueControl = {
  /** Throws when the control still has the value it had before the press. */
  assertChanged(): void;
};

/**
 * Checks the drag that a left press at `start` on `target` can begin, read
 * right after the press. WebKit moves a slider for a dispatched press but not
 * for the moves after it, so the slider would silently stay where it was
 * pressed.
 */
export function sliderDrag(
  target: Element,
  start: Point
): ((end: Point) => void) | undefined {
  if (!isSlider(target) || target.matches(":disabled") || isFixed(target))
    return undefined;
  const { value } = target;
  const from = thumbMiddle(target);
  // The thumb keeps its distance to the mouse, and stops at the slider's ends.
  const held = from - positionAlong(target, start).along;
  return (end) => {
    // The page can shift the slider under a mouse that stays where it is, and
    // removing or disabling the slider ends a real drag too.
    if (
      (end.x === start.x && end.y === start.y) ||
      !target.isConnected ||
      target.matches(":disabled")
    )
      return;
    const { along, length, thumb } = positionAlong(target, end);
    const to = Math.min(Math.max(along + held, thumb / 2), length - thumb / 2);
    if (
      Math.abs(to - from) > 1 &&
      target.value === value &&
      valueAt(target, to) !== target.valueAsNumber
    )
      throw new Error(
        "The drag did not move the slider, because the browser moves it only for real mouse input. Set its value with fill() instead."
      );
  };
}

/** The control a left press on `target` should change, before that press. */
export function valueControl(
  target: Element,
  modifiers: readonly string[],
  point: Point
): ValueControl | undefined {
  if (target.matches(":disabled")) return undefined;
  if (isSlider(target)) {
    const slider = target;
    if (standsAt(slider, point)) return undefined;
    return watch(
      () => slider.value,
      "The press did not move the slider, because the browser moves it only for real mouse input. Set its value with fill() instead."
    );
  }
  // WebKit selects the option for a dispatched press too.
  const option = target.closest("option");
  const select = option?.closest("select");
  // Firefox does not count the options of a disabled <select> as disabled.
  if (!select || select.disabled) return undefined;
  const selected = () => Array.from(select.selectedOptions);
  const [only, second] = selected();
  if (option === only && !second && !modifiers.length) return undefined;
  return watch(
    () =>
      selected()
        .map(({ index }) => index)
        .join(),
    "The press did not select the option, because the browser selects it only for real mouse input. Use selectOption() on the <select> instead."
  );
}

/**
 * Whether a real press at `point` would leave the slider where it is: its value
 * is the one that belongs there or, in Chromium and WebKit, its thumb is there,
 * which such a press only takes hold of.
 */
function standsAt(slider: HTMLInputElement, point: Point): boolean {
  const { along, thumb } = positionAlong(slider, point);
  if (valueAt(slider, along) === slider.valueAsNumber) return true;
  // Firefox moves the thumb's middle to the point; a pixel is as near as it gets.
  const reach = isFirefox(slider.ownerDocument.defaultView!) ? 1 : thumb / 2;
  return Math.abs(thumbMiddle(slider) - along) <= reach;
}

/** The value that belongs to a place along the slider. */
function valueAt(slider: HTMLInputElement, along: number): number {
  const { length, thumb } = positionAlong(slider);
  const { min, range, mirrored, rounded } = scaleOf(slider);
  const place = (along - thumb / 2) / Math.max(length - thumb, 1);
  const share = Math.min(Math.max(mirrored ? 1 - place : place, 0), 1);
  return rounded(min + share * range);
}

/** How far along the slider the middle of its thumb stands. */
function thumbMiddle(slider: HTMLInputElement): number {
  const { length, thumb } = positionAlong(slider);
  const { min, range, mirrored } = scaleOf(slider);
  const share = range && (slider.valueAsNumber - min) / range;
  return (
    thumb / 2 + (mirrored ? 1 - share : share) * Math.max(length - thumb, 1)
  );
}

/** The values the slider can have, and whether they run from right to left. */
function scaleOf(slider: HTMLInputElement) {
  // The browser rounds and limits the value of a copy as it does the slider's.
  const copy = slider.cloneNode() as HTMLInputElement;
  const rounded = (value: number, step = slider.step) => {
    copy.step = step;
    copy.valueAsNumber = value;
    return copy.valueAsNumber;
  };
  const min = rounded(-1e300, "any");
  const window = slider.ownerDocument.defaultView!;
  return {
    min,
    range: rounded(1e300, "any") - min,
    mirrored: window.getComputedStyle(slider).direction === "rtl",
    rounded,
  };
}

/** Where along the slider `point` is, whichever way the slider lies. */
function positionAlong(
  slider: HTMLInputElement,
  { x, y }: Point = { x: 0, y: 0 }
) {
  const { left, top, width, height } = slider.getBoundingClientRect();
  const [along, length, thickness] =
    width >= height ? [x - left, width, height] : [y - top, height, width];
  // Chromium draws a thumb of 16 pixels, the others one of up to 20, also on a
  // thicker slider. The size a page's own style gives it cannot be read.
  const window = slider.ownerDocument.defaultView!;
  const largest = isFirefox(window) || isWebKit(window) ? 20 : 16;
  return { along, length, thumb: Math.min(Math.max(thickness, 16), largest) };
}

/** Whether the slider's `min`, `max` and `step` leave it only one value. */
function isFixed(slider: HTMLInputElement): boolean {
  const { rounded } = scaleOf(slider);
  return rounded(-1e300) === rounded(1e300);
}

function isSlider(element: Element): element is HTMLInputElement {
  return (
    element.localName === "input" &&
    (element as HTMLInputElement).type === "range"
  );
}

function watch(read: () => string, message: string): ValueControl {
  const before = read();
  return {
    assertChanged() {
      if (read() === before) throw new Error(message);
    },
  };
}
