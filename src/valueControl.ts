import { Array, Error } from "virtual:playwright-lite-globals";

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

/** The control a left press on `target` should change, before that press. */
export function valueControl(
  target: Element,
  modifiers: readonly string[],
  point: { x: number; y: number }
): ValueControl | undefined {
  if (target.matches(":disabled")) return undefined;
  if (
    target.localName === "input" &&
    (target as HTMLInputElement).type === "range"
  ) {
    const slider = target as HTMLInputElement;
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
  const untouched = slider.ownerDocument.createElement("input");
  for (const name of ["min", "max", "step"])
    untouched.setAttribute(name, slider.getAttribute(name) ?? "");
  untouched.type = "range";
  return slider.value === untouched.value;
}

/** Whether `point` is halfway along the slider, whichever way it lies. */
function isMiddle(
  slider: HTMLInputElement,
  { x, y }: { x: number; y: number }
): boolean {
  const { left, top, width, height } = slider.getBoundingClientRect();
  const offset = width >= height ? x - left - width / 2 : y - top - height / 2;
  return offset >= -1 && offset <= 1;
}

function watch(read: () => string, message: string): ValueControl {
  const before = read();
  return {
    assertChanged() {
      if (read() === before) throw new Error(message);
    },
  };
}
