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
  // Chromium draws a thumb of 16 pixels, the others one of up to 20, also on a
  // thicker slider. The size a page's own style gives it cannot be read.
  const window = slider.ownerDocument.defaultView!;
  const largest = isFirefox(window) || isWebKit(window) ? 20 : 16;
  return { along, length, thumb: Math.min(Math.max(thickness, 16), largest) };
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
