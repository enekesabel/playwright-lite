import { Array, Error, Math } from "virtual:playwright-lite-globals";

type Point = { x: number; y: number };

/**
 * A control whose value the browser changes for a real press on it, but mostly
 * not for a dispatched one: a slider, or a list box with its options.
 *
 * Emulating it would mean guessing at the browser's own layout of the control,
 * so a press that should have changed the value and did not is an error.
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
    // Pressing the middle of a slider that stands in the middle changes nothing.
    if (isAtMiddle(slider) && isMiddle(slider, point)) return undefined;
    return watch(
      () => slider.value,
      "The press did not move the slider, because the browser moves it only for real mouse input. Set its value with fill() instead."
    );
  }
  const select = target.closest("select");
  // Firefox does not count the options of a disabled <select> as disabled.
  if (!select || select.disabled) return undefined;
  const option = target.closest("option");
  const selected = () => Array.from(select.selectedOptions);
  if (option) {
    const [only, second] = selected();
    if (option === only && !second && !modifiers.length) return undefined;
  } else {
    // WebKit reports the list box for a press on one of its options, which
    // have no boxes there. Elsewhere such a press is beside the options.
    const listBox = select.multiple || select.size > 1;
    if (!listBox || select.options[0]?.getClientRects().length !== 0)
      return undefined;
  }
  return watch(
    () =>
      selected()
        .map(({ index }) => index)
        .join(),
    "The press did not select the option, because the browser selects it only for real mouse input. Use selectOption() on the <select> instead."
  );
}

/**
 * Whether the slider has the value of a press on its middle. That is the value
 * the browser gives a slider that has none, rounded to the step.
 */
function isAtMiddle(slider: HTMLInputElement): boolean {
  return slider.value === untouched(slider).value;
}

/** Whether the slider's `min`, `max` and `step` leave it only one value. */
function isFixed(slider: HTMLInputElement): boolean {
  const probe = untouched(slider);
  probe.value = "-1e300";
  const lowest = probe.value;
  probe.value = "1e300";
  return probe.value === lowest;
}

/** A slider with the same possible values that nothing has moved yet. */
function untouched(slider: HTMLInputElement): HTMLInputElement {
  const copy = slider.ownerDocument.createElement("input");
  for (const name of ["min", "max", "step"])
    copy.setAttribute(name, slider.getAttribute(name) ?? "");
  copy.type = "range";
  return copy;
}

/** Whether `point` is halfway along the slider, whichever way it lies. */
function isMiddle(slider: HTMLInputElement, point: Point): boolean {
  const { along, length } = positionAlong(slider, point);
  const offset = along - length / 2;
  return offset >= -1 && offset <= 1;
}

/**
 * How far along the slider `point` puts the middle of the thumb, which is as
 * wide as the slider is thick and stops at the slider's ends.
 */
function thumbOffset(slider: HTMLInputElement, point: Point): number {
  const { along, length, thickness } = positionAlong(slider, point);
  return Math.min(Math.max(along, thickness / 2), length - thickness / 2);
}

function positionAlong(slider: HTMLInputElement, { x, y }: Point) {
  const { left, top, width, height } = slider.getBoundingClientRect();
  return width >= height
    ? { along: x - left, length: width, thickness: height }
    : { along: y - top, length: height, thickness: width };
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
