import { Array, Error, Math } from "virtual:playwright-lite-globals";

import { isFirefox } from "./caret";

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
  const from = thumbOffset(target, start);
  return (end) => {
    // The page can shift the slider under a mouse that stays where it is, and
    // removing or disabling the slider ends a real drag too.
    if (
      (end.x === start.x && end.y === start.y) ||
      !target.isConnected ||
      target.matches(":disabled")
    )
      return;
    if (Math.abs(thumbOffset(target, end) - from) > 1 && target.value === value)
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
  const { along, length, thumb } = positionAlong(slider, point);
  const travel = Math.max(length - thumb, 1);
  const window = slider.ownerDocument.defaultView!;
  let place = (along - thumb / 2) / travel;
  if (window.getComputedStyle(slider).direction === "rtl") place = 1 - place;

  // The browser rounds and limits the value of a copy as it does the slider's.
  const copy = slider.cloneNode() as HTMLInputElement;
  const rounded = (value: number, step: string) => {
    copy.step = step;
    copy.valueAsNumber = value;
    return copy.valueAsNumber;
  };
  const min = rounded(-1e300, "any");
  const range = rounded(1e300, "any") - min;
  const pressed = min + Math.min(Math.max(place, 0), 1) * range;
  const value = slider.valueAsNumber;
  if (rounded(pressed, slider.step) === value) return true;
  // Firefox moves the thumb's middle to the point; a pixel is as near as it gets.
  const reach = isFirefox(window) ? 1 : thumb / 2;
  return Math.abs((value - min) / range - place) * travel <= reach;
}

/** Where along the slider `point` is, whichever way the slider lies. */
function positionAlong(slider: HTMLInputElement, { x, y }: Point) {
  const { left, top, width, height } = slider.getBoundingClientRect();
  const [along, length, thickness] =
    width >= height ? [x - left, width, height] : [y - top, height, width];
  // Browsers draw a thumb of 16 to 20 pixels, also on a thicker slider. The
  // size a page's own style gives it cannot be read.
  return { along, length, thumb: Math.min(Math.max(thickness, 16), 20) };
}

/** Whether the slider's `min`, `max` and `step` leave it only one value. */
function isFixed(slider: HTMLInputElement): boolean {
  const probe = slider.cloneNode() as HTMLInputElement;
  probe.value = "-1e300";
  const lowest = probe.value;
  probe.value = "1e300";
  return probe.value === lowest;
}

/**
 * How far along the slider `point` puts the middle of the thumb, which stops
 * at the slider's ends.
 */
function thumbOffset(slider: HTMLInputElement, point: Point): number {
  const { along, length, thumb } = positionAlong(slider, point);
  return Math.min(Math.max(along, thumb / 2), length - thumb / 2);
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
