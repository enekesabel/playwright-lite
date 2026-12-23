import type { Mouse } from "@playwright/test";
import {
  Error,
  Math,
  Object,
  Promise,
  Set,
} from "virtual:playwright-lite-globals";

import {
  keepSelection,
  pressesSelection,
  selectForPress,
  selectsOnFocus,
  type KeptSelection,
} from "./caret";
import { inputShadowRoot } from "./closedShadowRoots";
import { DragDataStore, type DragEventType, type DropEffect } from "./drag";
import { flatTreeParent, flatTreeParentElement } from "./flatTree";
import { inputTaskFor } from "./inputTask";
import { perWindow } from "./hostGlobals";
import {
  guardLifetimeCalls,
  type LifetimeCalls,
  type PageLifetime,
} from "./lifetime";
import type { ActionDeadline } from "./page";
import {
  type CaptureReport,
  PointerCapture,
  pointerCaptureObservationFor,
} from "./pointerCapture";
import { validateFloat, validateInteger } from "./protocolValidation";
import { RemovalWatch } from "./removalWatch";
import type { Press, TopLayer } from "./topLayer";
import { sliderDrag, valueControl, type ValueControl } from "./valueControl";

type MouseButton = "left" | "middle" | "right";
type Point = { x: number; y: number };

/** The pointer an event reports, and its size and pressure while pressed. */
type PointerSource = {
  pointerId: number;
  pointerType: "mouse" | "touch";
  pressedSize: number;
  pressedPressure: number;
};

/** Chromium's mouse: pointer id 1, pressure 0.5 while a button is held. */
const MOUSE: PointerSource = {
  pointerId: 1,
  pointerType: "mouse",
  pressedSize: 1,
  pressedPressure: 0.5,
};

/** The two event kinds whose over/out and enter/leave state Chromium keeps apart. */
type BoundaryKind = "pointer" | "mouse";

/**
 * The element under the mouse at the last boundary update, for its pointer
 * events and its mouse events apart: a tap's compatibility mouse events move
 * only the second, as in Chromium. A window has one, as in Chromium, so a
 * `Page` leaves what another `Page` of the same window, open or closed, hovers.
 * `at` is where the mouse was then, or where a drag has moved it since.
 */
const hoveredFor = perWindow(
  (): Record<BoundaryKind, Element | undefined> & { at?: Point } => ({
    pointer: undefined,
    mouse: undefined,
  })
);

/**
 * The Page action an input belongs to; the mouse API itself has no deadline.
 * Raw inputs with the same `batch` are sent together and share a task.
 */
export type PointerInput = {
  deadline?: ActionDeadline;
  action: string;
  batch?: object;
};

/** What the pointer needs from the Page that owns the document. */
export type PointerHost = {
  readonly window: Window & typeof globalThis;
  modifiers(): readonly string[];
  /** The focused element, followed into open shadow roots; the body when none is. */
  deepActiveElement(): Element;
  readonly topLayer: TopLayer;
  assertDeadline(deadline: ActionDeadline | undefined, action: string): void;
  wait(
    durationMs: number | undefined,
    deadline: ActionDeadline | undefined,
    action: string
  ): Promise<void>;
};

/** `MouseEvent.button` for each button, and its bit in `MouseEvent.buttons`. */
const BUTTONS = {
  left: { code: 0, bit: 1 },
  middle: { code: 1, bit: 4 },
  right: { code: 2, bit: 2 },
} as const;

/** Refused once the mouse's page has closed; see `guardLifetimeCalls`. */
const MOUSE_LIFETIME_CALLS: Record<LifetimeCalls<BrowserMouse, Mouse>, true> = {
  click: true,
  dblclick: true,
  down: true,
  move: true,
  up: true,
  wheel: true,
};

/**
 * `page.mouse`: the pinned client `Mouse` members, their arguments checked
 * the way the pinned protocol does, over the Page's one `Pointer`. The
 * pointer stays private, so a consumer reaches only these six members.
 */
export class BrowserMouse implements Mouse {
  static {
    guardLifetimeCalls(
      BrowserMouse.prototype,
      MOUSE_LIFETIME_CALLS,
      "mouse",
      (mouse) => mouse.#lifetime
    );
  }

  readonly #pointer: Pointer;
  readonly #lifetime: PageLifetime;

  constructor(pointer: Pointer, lifetime: PageLifetime) {
    this.#pointer = pointer;
    this.#lifetime = lifetime;
  }

  async move(x: number, y: number, options: { steps?: number } = {}) {
    await api("mouse.move", async () => {
      const params = { ...options };
      const point = { x: validateFloat(x, "x"), y: validateFloat(y, "y") };
      const steps =
        params.steps === undefined ? 1 : validateInteger(params.steps, "steps");
      await this.#pointer.moveTo(point, { action: "mouse.move" }, steps);
    });
  }

  async down(
    options: { button?: MouseButton; clickCount?: number } = {}
  ): Promise<void> {
    await api("mouse.down", async () => {
      const { button, clickCount } = pressOptions(options);
      await this.#pointer.press(button, clickCount, { action: "mouse.down" });
      this.#pointer.assertControlChanged();
    });
  }

  async up(
    options: { button?: MouseButton; clickCount?: number } = {}
  ): Promise<void> {
    await api("mouse.up", async () => {
      const { button, clickCount } = pressOptions(options);
      await this.#pointer.release(button, clickCount, { action: "mouse.up" });
      this.#pointer.assertControlChanged();
    });
  }

  async click(
    x: number,
    y: number,
    options: { button?: MouseButton; clickCount?: number; delay?: number } = {}
  ): Promise<void> {
    await api("mouse.click", () => this.#clickAt("mouse.click", x, y, options));
  }

  async dblclick(
    x: number,
    y: number,
    options: { button?: MouseButton; delay?: number } = {}
  ): Promise<void> {
    // Pinned client input.ts: a click with clickCount 2, under its own name.
    await api("mouse.dblclick", () =>
      this.#clickAt("mouse.dblclick", x, y, { ...options, clickCount: 2 })
    );
  }

  async wheel(deltaX: number, deltaY: number): Promise<void> {
    await api("mouse.wheel", () =>
      this.#pointer.wheel(
        {
          x: validateFloat(deltaX, "deltaX"),
          y: validateFloat(deltaY, "deltaY"),
        },
        { action: "mouse.wheel" }
      )
    );
  }

  async #clickAt(
    action: string,
    x: number,
    y: number,
    options: { button?: MouseButton; clickCount?: number; delay?: number }
  ) {
    const params = { ...options };
    const point = { x: validateFloat(x, "x"), y: validateFloat(y, "y") };
    const delay =
      params.delay === undefined
        ? undefined
        : validateFloat(params.delay, "delay");
    const { button, clickCount } = pressOptions(params);
    await this.#pointer.click(point, button, clickCount, delay, { action });
  }
}

/**
 * The one pointer of a Page: the analogue of pinned `server/input.ts` Mouse,
 * which `page.mouse` and the pointer actions (`click()`, `hover()` and their
 * relatives) share, plus the events Chromium derives from that raw input
 * (`server/chromium/crInput.ts`). Taps (`page.touchscreen` and `tap()`) run
 * here too, since their compatibility mouse events move the same mouse state,
 * and so does HTML drag and drop, which pinned `crDragDrop.ts` intercepts
 * from the mouse. Every event is script-dispatched in the current document,
 * each raw input's events in one task (see `inputTask.ts`).
 */
export class Pointer {
  /** Pinned input.ts Mouse starts at the document origin and tracks its moves. */
  private position: Point = { x: 0, y: 0 };
  private readonly hovered: ReturnType<typeof hoveredFor>;
  /** Chromium numbers each new touch point after the mouse's pointer id 1. */
  private nextTouchId = 2;
  /** The held buttons, pinned input.ts Mouse `_buttons`. */
  private readonly pressed = new Set<MouseButton>();
  /**
   * Chromium keeps one click target: each press sets it, a release or a drag
   * consumes it. Until then `mouseup` reports the click count as its
   * `detail`, even after the element has been removed.
   */
  private clickTargetSet = false;
  /**
   * The element the click target was set to. Chromium forgets it once the
   * element or an ancestor is removed, or moved with `moveBefore()`, even if
   * it is back by the release, which then clicks nothing.
   */
  private readonly clickTarget = new RemovalWatch();
  /**
   * Chromium's `mouse_down_may_start_drag_`: where a single left press whose
   * `mousedown` went uncanceled was made. The next move with the left button
   * held tries a drag from there; any other press or a release forgets it.
   */
  private dragPress: Point | undefined;
  /** What the left button's press means for open popovers and dialogs. */
  private layerPress: Press | undefined;
  /** The control the last press should have changed, unless the page canceled it. */
  private pressedControl: ValueControl | undefined;
  /** Checks what the held left button dragged, unless the page canceled its press. */
  private draggedSlider: ReturnType<typeof sliderDrag>;
  /** Where the left button last came up, which a concurrent action's move cannot shift. */
  private leftReleasedAt: Point = { x: 0, y: 0 };
  /** The selection the last press landed in, until its release places the caret. */
  private keptSelection: KeptSelection | undefined;
  /** The HTML drag in progress, from the move that starts it to its drop or cancel. */
  private drag: ActiveDrag | undefined;
  /** A canceled `pointerdown` withholds `mousedown`, `mousemove` and `mouseup` until every button is up. */
  private mouseEventsWithheld = false;
  /** Pinned Mouse `_lastButton`: Chromium reports it as a move's `which`. */
  private lastButton: MouseButton | undefined;
  /** Where the last move event fired, for `movementX` and `movementY`. */
  private lastMove: Point | undefined;
  /** The mouse's explicit pointer capture, which needs a held button. */
  private readonly mouseCapture = new PointerCapture(
    MOUSE.pointerId,
    () => this.pressed.size > 0 && !this.drag
  );
  /** The captures of the touch points taps hold down. */
  private readonly touchCaptures = new Set<PointerCapture>();
  /** Restores the capture members `observeCapture` wrapped. */
  private unobserveCapture: (() => void) | undefined;

  constructor(private readonly host: PointerHost) {
    this.hovered = hoveredFor(host.window);
  }

  /** Restores what the pointer installed on the host; `page.close()` calls it. */
  dispose() {
    this.unobserveCapture?.();
    this.unobserveCapture = undefined;
    this.mouseCapture.clear();
  }

  /** Pinned crInput.ts mouseWheel at the current position. */
  async wheel(delta: Point, input: PointerInput) {
    await this.start(input);
    const point = this.position;
    await this.task(() => {
      // crInput.ts sends mouseWheel without a button or buttons mask.
      const target = this.hitTarget(point);
      const event = new this.host.window.WheelEvent("wheel", {
        ...this.eventInit("wheel", point, { button: -1, buttons: 0 }),
        deltaX: delta.x,
        deltaY: delta.y,
        deltaMode: 0,
      });
      // A constructed WheelEvent reports the deltas as its legacy
      // wheelDelta fields; the pinned Chromium reports one notch, 120,
      // against the direction of each delta.
      const notch = (value: number) => (value ? -Math.sign(value) * 120 : 0);
      Object.defineProperties(event, {
        wheelDeltaX: { value: notch(delta.x) },
        wheelDeltaY: { value: notch(delta.y) },
        wheelDelta: { value: notch(delta.y) || notch(delta.x) },
      });
      if (dispatch(target, event)) this.scrollForWheel(target, delta);
    });
    // After a scroll the browser updates the element under the pointer, which
    // another `Page` may have moved since; the wheel itself moves nothing.
    await this.updateHover(this.hovered.at ?? point);
  }

  /**
   * Pinned Mouse.move: `steps` interpolated positions between the previous
   * position and `point`, the last landing exactly on it.
   */
  async moveTo(point: Point, input: PointerInput, steps = 1) {
    const from = this.position;
    this.position = point;
    for (let step = 1; step <= steps; step++)
      await this.moveStep(
        {
          x: from.x + (point.x - from.x) * (step / steps),
          y: from.y + (point.y - from.y) * (step / steps),
        },
        input
      );
  }

  /**
   * Pinned Mouse.click: a move to `point`, then a press and release for each
   * click count, `delay` apart. Without a delay pinned Mouse.click sends the
   * move, after its steps when there are several, and every press and
   * release at once, so the deadline cannot stop the click halfway.
   */
  async click(
    point: Point,
    button: MouseButton,
    clickCount: number,
    delay: number | undefined,
    input: PointerInput,
    steps = 1
  ) {
    const batch = {};
    if (!delay && steps <= 1) input = { ...this.unexpiring(input), batch };
    await this.moveTo(point, input, steps);
    if (!delay) input = { ...this.unexpiring(input), batch };
    // Without a delay pinned Mouse.click sends its move, down and up back to
    // back at `point`; with one it awaits each, so down and up land where the
    // mouse is then, which a concurrent move can change.
    const at = delay ? undefined : point;
    for (let count = 1; count <= clickCount; count++) {
      await this.press(button, count, input, at);
      await this.host.wait(delay, input.deadline, input.action);
      await this.release(button, count, input, at);
      this.assertControlChanged();
      if (count < clickCount)
        await this.host.wait(delay, input.deadline, input.action);
    }
  }

  /**
   * Throws when the last press landed on a slider or an option that kept its
   * value, or dragged a slider that did. Called once the input is complete, so
   * the page has seen all of it and may have changed the value itself.
   */
  assertControlChanged() {
    const { pressedControl, draggedSlider } = this;
    this.pressedControl = this.draggedSlider = undefined;
    pressedControl?.assertChanged();
    if (this.pressed.has("left")) this.draggedSlider = draggedSlider;
    else draggedSlider?.(this.leftReleasedAt);
  }

  /**
   * Drops the checks of a drag that failed after its release, which would
   * otherwise throw from a later call. While the button is held they stay for
   * the `mouse.up()` that ends the drag.
   */
  forgetReleasedControl() {
    if (!this.pressed.has("left"))
      this.pressedControl = this.draggedSlider = undefined;
  }

  /**
   * Pinned crInput.ts tap: one touch point pressed and lifted at `point`,
   * which Chromium turns into touch pointer events and touch events on the
   * element under it and, unless a touch event was canceled, a tap gesture's
   * compatibility mouse events. The touch point holds implicit pointer
   * capture of the element it pressed while it is down, which its
   * `pointerdown` listeners can release or move to another element. The
   * mouse's position stays where it was, as in pinned input.ts; each tap is a
   * single tap, since no gesture detector counts taps.
   */
  async tap(point: Point, input: PointerInput) {
    await this.start(input);
    const touch: PointerSource = {
      pointerId: this.nextTouchId++,
      pointerType: "touch",
      pressedSize: 2,
      pressedPressure: 1,
    };
    // The touch point can capture until its `pointerup` has fired, and the
    // browser knows its id until `touchend`.
    let down = true;
    const capture = new PointerCapture(touch.pointerId, () => down);
    this.touchCaptures.add(capture);
    this.observeCapture();
    try {
      await this.tapDown(point, touch, capture, () => (down = false));
      this.assertControlChanged();
    } finally {
      // An interrupted tap still ends its capture, which stops observing
      // removals.
      capture.clear();
      this.touchCaptures.delete(capture);
      this.disposeIfIdle();
    }
  }

  private async tapDown(
    point: Point,
    touch: PointerSource,
    capture: PointerCapture,
    lift: () => void
  ) {
    const pressed = { button: 0, buttons: 1 };
    const released = { button: 0, buttons: 0 };
    const touchTarget = this.hitTarget(point);
    let target = touchTarget;
    this.host.topLayer.userActive();
    await this.boundary("pointer", undefined, target, point, pressed, touch);
    // Chromium sets the implicit capture before `pointerdown` reaches its
    // listeners.
    capture.pending = target;
    const pointerAllowed = await this.task(() =>
      this.fire(target, "pointerdown", point, pressed, touch)
    );
    const started = await this.task(() =>
      this.fireTouch(touchTarget, "touchstart", point, true)
    );
    // Without a capture target still in the document, the element under the
    // touch point takes its events.
    const gained = await this.processCapture(capture, point, released, touch);
    const next = capture.current ?? this.hitTarget(point);
    if (next !== target) {
      await this.boundary("pointer", target, next, point, released, touch);
      target = next;
    }
    if (gained)
      await this.task(() =>
        this.fire(gained.target, "gotpointercapture", point, released, touch)
      );
    await this.task(() =>
      this.fire(target, "pointerup", point, released, touch)
    );
    lift();
    capture.pending = undefined;
    await this.processCapture(capture, point, released, touch);
    await this.boundary("pointer", target, undefined, point, released, touch);
    const ended = await this.task(() =>
      this.fireTouch(touchTarget, "touchend", point, false)
    );
    this.touchCaptures.delete(capture);
    if (started && ended) await this.tapGesture(point, pointerAllowed, touch);
  }

  /**
   * Chromium's gesture tap at the tap point rounded to whole pixels: mouse
   * over/out and enter/leave for the element under it, then `mousemove`,
   * `mousedown`, which moves focus as a press does, and `mouseup` unless the
   * touch's `pointerdown` was canceled, and a `click` from the touch pointer.
   */
  private async tapGesture(
    touchPoint: Point,
    pointerAllowed: boolean,
    touch: PointerSource
  ) {
    const point = { x: Math.round(touchPoint.x), y: Math.round(touchPoint.y) };
    // Their screen coordinates are the touch point's, truncated.
    const screen = {
      x: Math.trunc(touchPoint.x),
      y: Math.trunc(touchPoint.y),
    };
    // With the mouse events withheld, Chromium reports the boundary events
    // as pressing the left button: `button` 0 and `which` 1.
    const idle = { button: pointerAllowed ? -1 : 0, buttons: 0, screen };
    const target = this.hitTarget(point);
    const previous = this.hovered.mouse;
    this.hovered.mouse = target;
    if (previous !== target)
      await this.boundary("mouse", previous, target, point, idle);
    let pressTarget: Element | undefined;
    let kept: KeptSelection | undefined;
    if (pointerAllowed) {
      await this.task(() =>
        this.fire(this.hitTarget(point), "mousemove", point, {
          ...idle,
          button: -1,
        })
      );
      await this.task(() => {
        pressTarget = this.hitTarget(point);
        const control = valueControl(pressTarget, this.host.modifiers(), point);
        const allowed = this.fire(pressTarget, "mousedown", point, {
          button: 0,
          buttons: 1,
          detail: 1,
          screen,
        });
        if (!allowed) return;
        this.pressedControl = control;
        kept = this.defaultPress(pressTarget, "left", 1, point);
      });
      await this.task(() => {
        const allowed = this.fire(this.hitTarget(point), "mouseup", point, {
          button: 0,
          buttons: 0,
          detail: 1,
          screen,
        });
        if (!allowed) kept = undefined;
        else if (kept?.until === "mouseup") kept.placeCaret(point);
      });
    }
    let onClosedBackdrop = false;
    await this.task(() => {
      const release = this.hitTarget(point);
      const { topLayer } = this.host;
      onClosedBackdrop = topLayer.released(
        topLayer.pressed(release, point),
        release,
        point
      );
    });
    if (onClosedBackdrop) return;
    await this.task(() => {
      const release = this.hitTarget(point);
      const clicked = commonAncestor(pressTarget ?? release, release);
      if (clicked)
        this.fire(
          clicked,
          "click",
          point,
          { button: 0, buttons: 0, detail: 1, screen },
          touch
        );
      if (kept?.until === "click") kept.placeCaret(point);
    });
  }

  /**
   * One raw move. While a drag is in progress it drags over the document
   * instead (pinned crDragDrop.ts `interceptDragCausedByMove`); a move with
   * the left button held since a press that may start one tries a drag.
   */
  private async moveStep(point: Point, input: PointerInput) {
    await this.start(input);
    if (this.drag) return this.dragOver(this.drag, point);
    // A move is sent with the last pressed button, or with none after a
    // release; with none Chromium ends capture even while a button is held.
    if (!this.lastButton) this.mouseCapture.pending = undefined;
    const buttons = this.buttonsMask();
    const gained = await this.processCapture(this.mouseCapture, point, {
      button: -1,
      buttons,
    });
    await this.updateHover(point, undefined, gained);
    const movement = this.lastMove
      ? { x: point.x - this.lastMove.x, y: point.y - this.lastMove.y }
      : undefined;
    this.lastMove = point;
    const targets = this.eventTargets(point);
    await this.task(() =>
      this.fire(targets.pointer(), "pointermove", point, {
        button: -1,
        buttons,
        movement,
      })
    );
    if (!this.mouseEventsWithheld)
      await this.task(() =>
        this.fire(targets.mouse(), "mousemove", point, {
          button: this.lastButtonCode(),
          buttons,
          movement,
        })
      );
    // Pinned crDragDrop.ts intercepts a drag only on a move with the left
    // button last pressed.
    if (this.dragPress && this.lastButton === "left")
      await this.startDrag(this.dragPress, point);
  }

  /**
   * Chromium's drag start, with no distance threshold: `dragstart` at the
   * press point on the nearest draggable flat-tree ancestor of the element
   * now there. Unless that is canceled, the press no longer clicks, the
   * pointer is canceled and leaves the element under it, and the drag enters
   * the element under `point`.
   */
  private async startDrag(pressPoint: Point, point: Point) {
    this.dragPress = undefined;
    const source = draggableAncestor(this.hitTarget(pressPoint));
    if (!source) return;
    const store = new DragDataStore(this.host.window);
    const started = await this.task(() =>
      this.fireDrag(source, "dragstart", pressPoint, store)
    );
    if (!started) return;
    this.pressedControl = this.draggedSlider = undefined;
    this.clickTargetSet = false;
    this.clickTarget.element = undefined;
    const captured = this.mouseCapture.current;
    this.mouseCapture.clear();
    const hovered = this.hovered.pointer;
    this.hovered.pointer = undefined;
    // Chromium reports these at the viewport origin, as a pressed left button.
    const origin = { x: 0, y: 0 };
    const canceled = { button: 0, buttons: 0 };
    // A captured pointer is canceled at its capture target, which loses
    // capture there instead of the pointer leaving it.
    if (captured) {
      await this.task(() =>
        this.fire(captured, "pointercancel", origin, canceled)
      );
      await this.task(() =>
        this.fire(
          this.captureEventTarget(captured),
          "lostpointercapture",
          origin,
          canceled
        )
      );
    } else if (hovered) {
      await this.task(() =>
        this.fire(hovered, "pointercancel", origin, canceled)
      );
      await this.boundary("pointer", hovered, undefined, origin, canceled);
    }
    this.drag = {
      source,
      store,
      target: undefined,
      dragOverOnly: false,
      operation: "none",
    };
    await this.dragOver(this.drag, point);
  }

  /**
   * Chromium's `EventHandler::UpdateDragAndDrop` for the element under
   * `point`: `drag` on the source, then `dragenter` on a new target and
   * `dragleave` on the previous one; the next update over the same target
   * fires only `dragover`, and every later one `drag` and `dragover`. The
   * canceled `dragenter` or `dragover` chooses the drag's operation.
   */
  private async dragOver(drag: ActiveDrag, point: Point) {
    this.hovered.at = point;
    const target = this.hitTarget(point);
    const previous = drag.target;
    const entering = target !== previous;
    if (entering || !drag.dragOverOnly)
      await this.task(() =>
        this.fireDrag(drag.source, "drag", point, drag.store)
      );
    await this.task(() => {
      const canceled = entering
        ? !this.fireDrag(target, "dragenter", point, drag.store, {
            relatedTarget: previous,
          })
        : !this.fireDrag(target, "dragover", point, drag.store);
      drag.operation = drag.store.chosenOperation(canceled);
    });
    if (entering && previous)
      await this.task(() =>
        this.fireDrag(previous, "dragleave", point, drag.store, {
          relatedTarget: target,
        })
      );
    drag.target = target;
    drag.dragOverOnly = entering;
  }

  /**
   * Pinned crDragDrop.ts `drop`: Chromium drags over `point` once more,
   * then drops on the target when an operation was chosen, and otherwise
   * cancels with `drag` and `dragleave`; the source gets `dragend`.
   */
  private async drop(drag: ActiveDrag, point: Point) {
    await this.dragOver(drag, point);
    this.drag = undefined;
    const target = drag.target!;
    if (drag.operation !== "none")
      await this.task(() =>
        this.fireDrag(target, "drop", point, drag.store, {
          operation: drag.operation,
        })
      );
    else {
      await this.task(() =>
        this.fireDrag(drag.source, "drag", point, drag.store)
      );
      await this.task(() =>
        this.fireDrag(target, "dragleave", point, drag.store)
      );
    }
    await this.task(() =>
      this.fireDrag(drag.source, "dragend", point, drag.store, {
        operation: drag.operation,
      })
    );
  }

  /** Whether an HTML drag is in progress, pinned crDragDrop.ts `isDragging`. */
  get dragging(): boolean {
    return !!this.drag;
  }

  /**
   * Pinned crDragDrop.ts `cancelDrag`, which pinned crInput.ts runs for an
   * Escape keydown: the source gets `dragend` with no operation, and the
   * button stays held. Resolves whether a drag was in progress.
   */
  async cancelDrag(): Promise<boolean> {
    const drag = this.drag;
    if (!drag) return false;
    this.drag = undefined;
    await this.task(() =>
      this.fireDrag(drag.source, "dragend", this.position, drag.store)
    );
    return true;
  }

  /**
   * crInput.ts mousePressed. The first button down is a `pointerdown`, and so
   * is the same button again with no other held; a further button is a chorded
   * `pointermove`, while `mousedown` fires for each.
   * An allowed `mousedown` moves focus as the browser does, and for a single
   * left press it may start a drag. During a drag the press is only held.
   * While a button is held, the page can capture the mouse. It lands where
   * the mouse was when called, as pinned Mouse.down reads `_x` and `_y`, so
   * a concurrent action's move cannot shift it.
   */
  async press(
    button: MouseButton,
    clickCount: number,
    input: PointerInput,
    point = this.position
  ) {
    await this.start(input);
    const repeated = this.pressed.delete(button);
    const first = this.pressed.size === 0;
    this.pressed.add(button);
    this.lastButton = button;
    if (this.drag) return;
    this.dragPress = undefined;
    this.pressedControl = undefined;
    if (button === "left") this.draggedSlider = undefined;
    this.keptSelection = undefined;
    if (first) this.observeCapture();
    const fields = {
      button: BUTTONS[button].code,
      buttons: this.buttonsMask(),
    };
    const gained = await this.processCapture(this.mouseCapture, point, fields);
    // Like the release, boundary events the press brings carry its button.
    await this.updateHover(point, fields.button, gained);
    const targets = this.eventTargets(point);
    this.clickTargetSet = true;
    this.clickTarget.element = targets.mouse();
    this.host.topLayer.userActive();
    // Chromium closes nothing when another button is down during the press.
    this.layerPress =
      button === "left" && this.pressed.size === 1
        ? this.host.topLayer.pressed(targets.pointer(), point)
        : undefined;
    const pointerAllowed = await this.task(() =>
      this.fire(
        targets.pointer(),
        first ? "pointerdown" : "pointermove",
        point,
        fields
      )
    );
    // A repeated `pointerdown` does not undo an earlier one's cancellation.
    if (first)
      this.mouseEventsWithheld =
        !pointerAllowed || (repeated && this.mouseEventsWithheld);
    if (!this.mouseEventsWithheld)
      await this.task(() => {
        const current = targets.mouse();
        const control =
          button === "left"
            ? valueControl(current, this.host.modifiers(), point)
            : undefined;
        const allowed = this.fire(current, "mousedown", point, {
          ...fields,
          detail: clickCount,
        });
        if (!allowed) return;
        this.pressedControl = control;
        if (button === "left") this.draggedSlider = sliderDrag(current, point);
        this.keptSelection = this.defaultPress(
          current,
          button,
          clickCount,
          point
        );
        if (button === "left" && clickCount <= 1) this.dragPress = point;
      });
    if (button === "right")
      await this.task(() =>
        this.fire(targets.mouse(), "contextmenu", point, fields)
      );
  }

  /**
   * crInput.ts mouseReleased. The last button up is a `pointerup`, an
   * earlier one a chorded `pointermove`. The release that consumes the click
   * target fires `click` (`auxclick` for other buttons) on the capture target
   * or else the nearest common ancestor of the press and release targets,
   * then `dblclick` for a second left click. During a drag any release drops
   * instead.
   *
   * The last button up loses pointer capture right after `mouseup`, and once
   * the click has fired the pointer enters the element under it; an earlier
   * one keeps it. Like `press`, it lands where the mouse was when called.
   */
  async release(
    button: MouseButton,
    clickCount: number,
    input: PointerInput,
    point = this.position
  ) {
    await this.start(input);
    try {
      await this.releaseButton(button, clickCount, point);
    } finally {
      // A release interrupted before its last button lost capture still
      // ends it, so the next move goes to the element under the pointer.
      if (this.pressed.size === 0) this.mouseCapture.clear();
      // A consumed click target is no longer watched.
      if (!this.clickTargetSet) this.clickTarget.element = undefined;
      this.disposeIfIdle();
    }
  }

  private async releaseButton(
    button: MouseButton,
    clickCount: number,
    point: Point
  ) {
    this.pressed.delete(button);
    if (button === "left") this.leftReleasedAt = point;
    this.lastButton = undefined;
    this.dragPress = undefined;
    let kept = this.keptSelection;
    this.keptSelection = undefined;
    if (this.drag) return this.drop(this.drag, point);
    const fields = {
      button: BUTTONS[button].code,
      buttons: this.buttonsMask(),
    };
    // crInput.ts sends mouseReleased without force, so its pressure is 0.
    const released = { ...fields, pressure: 0 };
    const gained = await this.processCapture(
      this.mouseCapture,
      point,
      released
    );
    await this.updateHover(point, fields.button, gained);
    const last = this.pressed.size === 0;
    const targets = this.eventTargets(point);
    const captured = this.mouseCapture.current;
    const releaseTarget = targets.pointer();
    await this.task(() =>
      this.fire(
        targets.pointer(),
        last ? "pointerup" : "pointermove",
        point,
        released
      )
    );
    const withheld = this.mouseEventsWithheld;
    if (last) this.mouseEventsWithheld = false;
    const clickTargetSet = this.clickTargetSet;
    this.clickTargetSet = false;
    if (!withheld)
      await this.task(() => {
        const allowed = this.fire(targets.mouse(), "mouseup", point, {
          ...fields,
          detail: clickTargetSet ? clickCount : 0,
        });
        if (!allowed) kept = undefined;
        else if (kept?.until === "mouseup") kept.placeCaret(point);
      });
    const { layerPress } = this;
    if (button === "left" && layerPress) {
      this.layerPress = undefined;
      await this.task(() => {
        // A dialog closed by a press on its own backdrop gets no click.
        if (this.host.topLayer.released(layerPress, releaseTarget, point))
          this.clickTarget.element = undefined;
      });
    }
    if (last) {
      this.mouseCapture.pending = undefined;
      await this.processCapture(this.mouseCapture, point, released);
    }
    if (clickTargetSet && clickCount >= 1) {
      let clicked: Element | undefined;
      await this.task(() => {
        // Read after the `pointerup` and `mouseup` listeners, whose removals
        // count too.
        const pressTarget = this.clickTarget.element;
        this.clickTarget.element = undefined;
        if (!pressTarget) return;
        clicked = captured?.isConnected
          ? captured
          : commonAncestor(pressTarget, this.hitTarget(point));
        if (clicked)
          this.fire(clicked, button === "left" ? "click" : "auxclick", point, {
            ...fields,
            detail: clickCount,
          });
      });
      if (clicked && button === "left" && clickCount === 2)
        await this.task(() =>
          this.fire(clicked!, "dblclick", point, {
            ...fields,
            detail: clickCount,
          })
        );
    }
    if (kept?.until === "click") await this.task(() => kept!.placeCaret(point));
    if (last && captured) await this.updateHover(point, fields.button);
  }

  /**
   * Boundary events for a new element under the pointer, in Chromium's
   * order: `pointerout`, `pointerleave` from the innermost left element out,
   * `pointerover`, `pointerenter` from the outermost entered element in, then
   * the same four mouse events. The paths are flat-tree ancestors, from the
   * document down, so a shadow host is entered with its shadow content; after
   * the element under the pointer is removed, Chromium enters the whole path
   * again.
   *
   * Chromium updates the element under a still pointer on a timer after a
   * layout change; a press or release that finds a new element brings the
   * boundary events itself, and they carry its `button`.
   *
   * A captured pointer stays over its capture target wherever it is. When
   * the pointer has just gained capture, `gotpointercapture` fires between
   * its pointer and its mouse boundary events.
   */
  private async updateHover(
    point: Point,
    changedButton?: number,
    gained?: GainedCapture
  ) {
    this.hovered.at = point;
    const target = this.mouseCapture.current ?? this.hitTarget(point);
    const buttons = this.buttonsMask();
    for (const kind of ["pointer", "mouse"] as const) {
      const previous = this.hovered[kind];
      if (previous !== target) {
        this.hovered[kind] = target;
        const button =
          changedButton ?? (kind === "pointer" ? -1 : this.lastButtonCode());
        await this.boundary(kind, previous, target, point, { button, buttons });
      }
      if (kind === "pointer" && gained)
        await this.task(() =>
          this.fire(gained.target, "gotpointercapture", point, gained.fields)
        );
    }
  }

  /** Wraps the capture members while the mouse can capture or holds capture. */
  private observeCapture() {
    try {
      this.unobserveCapture ??= pointerCaptureObservationFor(
        this.host.window
      ).subscribe(this.recordCapture);
    } catch {
      // The page has locked one of the capture functions. Input goes on, and
      // only a capture the page asks for is not kept.
    }
  }

  private readonly recordCapture: CaptureReport = (call) => {
    this.mouseCapture.record(call);
    for (const capture of this.touchCaptures) capture.record(call);
  };

  /** Restores the capture members once no pointer can capture or holds capture. */
  private disposeIfIdle() {
    if (
      this.pressed.size === 0 &&
      this.mouseCapture.idle &&
      this.touchCaptures.size === 0
    )
      this.dispose();
  }

  /**
   * Chromium's `ProcessPendingPointerCapture` before a pointer event with
   * `fields`: the pending capture target becomes the current one, and the
   * old one gets `lostpointercapture`. Resolves the target that gained
   * capture, for the caller to announce after the pointer boundary events.
   */
  private async processCapture(
    capture: PointerCapture,
    point: Point,
    fields: EventFields,
    source = MOUSE
  ): Promise<GainedCapture | undefined> {
    const pending = capture.pending;
    const previous = capture.current;
    if (pending === previous) return undefined;
    capture.current = pending;
    if (previous)
      await this.task(() =>
        this.fire(
          this.captureEventTarget(previous),
          "lostpointercapture",
          point,
          fields,
          source
        )
      );
    return pending && { target: pending, fields };
  }

  /** Chromium sends `lostpointercapture` to the document once the target has left it. */
  private captureEventTarget(target: Element): Node {
    return target.isConnected ? target : this.host.window.document;
  }

  /**
   * Where a mouse pointer event at `point` and its compatibility mouse event
   * go: the capture target, or else the element under the point. When the
   * pointer event's listeners remove the capture target, Chromium sends the
   * mouse event to its nearest ancestor still in the document.
   */
  private eventTargets(point: Point): {
    pointer(): Element;
    mouse(): Element;
  } {
    const captured = this.mouseCapture.current;
    if (!captured) {
      const hit = () => this.hitTarget(point);
      return { pointer: hit, mouse: hit };
    }
    // Taken before the pointer event, whose listeners may remove the target.
    const path = flatTreePath(captured);
    return {
      pointer: () => captured,
      mouse: () => {
        for (let index = path.length - 1; index >= 0; index--) {
          const node = path[index];
          if (node.isConnected && node.nodeType === 1) return node as Element;
        }
        return this.host.window.document.documentElement;
      },
    };
  }

  /**
   * One pointer's or the mouse's over/out and enter/leave events for moving
   * from `previous` to `target`, either of which may be none. A removed
   * `previous` gets no events and the whole path of `target` is entered.
   */
  private async boundary(
    kind: BoundaryKind,
    previous: Element | undefined,
    target: Element | undefined,
    point: Point,
    fields: Omit<EventFields, "relatedTarget">,
    source = MOUSE
  ) {
    const previousPath = previous?.isConnected ? flatTreePath(previous) : [];
    const path = target ? flatTreePath(target) : [];
    const left = previousPath.filter((node) => !path.includes(node)).reverse();
    const entered = path.filter((node) => !previousPath.includes(node));
    const send = (node: Node, type: string, relatedTarget?: Element) =>
      this.task(() =>
        this.fire(
          node,
          `${kind}${type}`,
          point,
          { ...fields, relatedTarget },
          source
        )
      );
    if (previous?.isConnected) await send(previous, "out", target);
    for (const node of left) await send(node, "leave", target);
    if (!target) return;
    await send(target, "over", previous);
    for (const node of entered) await send(node, "enter", previous);
  }

  private lastButtonCode(): number {
    return this.lastButton ? BUTTONS[this.lastButton].code : -1;
  }

  private buttonsMask(): number {
    let mask = 0;
    for (const button of this.pressed.keys()) mask |= BUTTONS[button].bit;
    return mask;
  }

  /** `elementFromPoint()`, followed into open and recorded closed roots. */
  private hitTarget(point: Point): Element {
    const document = this.host.window.document;
    let target =
      document.elementFromPoint(point.x, point.y) ?? document.documentElement;
    for (
      let root = inputShadowRoot(target);
      root;
      root = inputShadowRoot(target)
    ) {
      const inner = root.elementFromPoint(point.x, point.y);
      if (!inner || inner === target) break;
      target = inner;
    }
    return target;
  }

  /**
   * What the browser does for an allowed `mousedown`: it moves focus, then
   * the caret or the selection. A right press is left out, because what it
   * selects for the context menu depends on the platform. A single press inside
   * the selection leaves that to the release, and returns it.
   */
  private defaultPress(
    element: Element,
    button: MouseButton,
    clickCount: number,
    point: Point
  ): KeptSelection | undefined {
    const { window } = this.host;
    const extend = this.host.modifiers().includes("Shift");
    const inside =
      clickCount <= 1 && !extend && pressesSelection(window, element, point);
    const selected = selectsOnFocus(window, () => this.focusForPress(element));
    if (selected || button === "right" || !element.isConnected)
      return undefined;
    if (inside) return keepSelection(window, element, point);
    selectForPress(window, element, point, { clickCount, extend });
    return undefined;
  }

  /**
   * The browser's focus on press: the nearest mouse-focusable flat-tree
   * ancestor of the pressed element receives focus; with none, the focused
   * element blurs. Focusing never scrolls, as with a real press.
   */
  private focusForPress(element: Element) {
    const active = this.host.deepActiveElement();
    for (
      let node: Element | undefined = element;
      node;
      node = flatTreeParentElement(node)
    ) {
      if (node === active) return;
      if (!mouseFocusable(node)) continue;
      (node as HTMLElement).focus({ preventScroll: true });
      // Focus may land on a delegate; any change means this node took it.
      if (this.host.deepActiveElement() !== active) return;
    }
    if (active !== this.host.window.document.body)
      (active as HTMLElement).blur?.();
  }

  /**
   * The wheel's default action: the nearest ancestor that can scroll in the
   * delta's direction, or else the viewport, scrolls by the deltas at once.
   */
  private scrollForWheel(target: Element, delta: Point) {
    const { window } = this.host;
    const { document } = window;
    for (
      let element: Element | undefined = target;
      element;
      element = flatTreeParentElement(element)
    ) {
      if (element === document.documentElement || element === document.body)
        continue;
      const style = window.getComputedStyle(element);
      if (
        canScroll(
          style.overflowX,
          element.scrollLeft,
          element.clientWidth,
          element.scrollWidth,
          delta.x
        ) ||
        canScroll(
          style.overflowY,
          element.scrollTop,
          element.clientHeight,
          element.scrollHeight,
          delta.y
        )
      ) {
        element.scrollBy({ left: delta.x, top: delta.y, behavior: "instant" });
        return;
      }
    }
    // The viewport takes the root's overflow, or the body's when the root's is visible.
    const root = window.getComputedStyle(document.documentElement);
    const viewport =
      root.overflowX === "visible" &&
      root.overflowY === "visible" &&
      document.body
        ? window.getComputedStyle(document.body)
        : root;
    // The viewport scrolls unless its overflow is hidden or clipped.
    const blocked = (overflow: string) =>
      overflow === "hidden" || overflow === "clip";
    window.scrollBy({
      left: blocked(viewport.overflowX) ? 0 : delta.x,
      top: blocked(viewport.overflowY) ? 0 : delta.y,
      behavior: "instant",
    });
  }

  /**
   * Begins one raw input in the window's input task, checking the deadline,
   * abort and closure once, before its first event.
   */
  private async start(input: PointerInput) {
    await inputTaskFor(this.host.window).start(input.batch);
    this.host.assertDeadline(input.deadline, input.action);
  }

  /**
   * Checks the deadline once. Pinned crInput.ts hands a raw input to the
   * browser at once, which then dispatches every event of it, so the
   * returned input is never stopped.
   */
  private unexpiring(input: PointerInput): PointerInput {
    this.host.assertDeadline(input.deadline, input.action);
    return { ...input, deadline: { timeout: 0, expiresAt: Infinity } };
  }

  /** One event of the current raw input, in the window's input task. */
  private task<T>(run: () => T): Promise<T> {
    return inputTaskFor(this.host.window).event(run);
  }

  /**
   * One event as Chromium builds it: pointer events for the pointer, with
   * `click`, `auxclick` and `contextmenu` also PointerEvents but not primary,
   * and MouseEvents for the rest.
   */
  private fire(
    target: Node,
    type: string,
    point: Point,
    fields: EventFields,
    source = MOUSE
  ): boolean {
    // Chromium never dispatches these to a disabled form control or its
    // content; the press still moves focus.
    if (CLICK_EVENTS.has(type) && insideDisabledControl(target)) return true;
    const { PointerEvent, MouseEvent } = this.host.window;
    const init = this.eventInit(type, point, fields);
    const pointer = {
      pointerId: source.pointerId,
      pointerType: source.pointerType,
    };
    return dispatch(
      target,
      type.startsWith("pointer") || type.endsWith("pointercapture")
        ? new PointerEvent(type, {
            ...init,
            ...pointer,
            isPrimary: true,
            width: fields.buttons ? source.pressedSize : 1,
            height: fields.buttons ? source.pressedSize : 1,
            pressure:
              fields.pressure ?? (fields.buttons ? source.pressedPressure : 0),
          })
        : type === "click" || type === "auxclick" || type === "contextmenu"
          ? new PointerEvent(type, { ...init, ...pointer })
          : fields.dataTransfer
            ? new this.host.window.DragEvent(type, {
                ...init,
                dataTransfer: fields.dataTransfer,
              })
            : new MouseEvent(type, init)
    );
  }

  /**
   * A drag event as Chromium builds it: at `point`, left button with none
   * held except in `dragstart`, and no modifiers in `dragend`. The store is
   * readied for the event first; `drop` and `dragend` report `operation`.
   */
  private fireDrag(
    target: Node,
    type: DragEventType,
    point: Point,
    store: DragDataStore,
    {
      relatedTarget,
      operation,
    }: { relatedTarget?: Element; operation?: DropEffect } = {}
  ): boolean {
    store.prepare(type, operation);
    return this.fire(target, type, point, {
      button: 0,
      buttons: type === "dragstart" ? this.buttonsMask() : 0,
      relatedTarget,
      dataTransfer: store.dataTransfer,
      modifiers: type === "dragend" ? [] : undefined,
    });
  }

  /**
   * A touch event for the one touch point of a tap, as crInput.ts sends it:
   * radius 1, force 1, identifier 0; `touches` is empty once it lifts.
   */
  private fireTouch(
    target: Element,
    type: "touchstart" | "touchend",
    point: Point,
    down: boolean
  ): boolean {
    const { Touch, TouchEvent } = this.host.window;
    const x = Math.fround(point.x);
    const y = Math.fround(point.y);
    const touch = new Touch({
      identifier: 0,
      target,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      pageX: x + this.host.window.scrollX,
      pageY: y + this.host.window.scrollY,
      radiusX: 1,
      radiusY: 1,
      rotationAngle: 0,
      force: 1,
    });
    const touches = down ? [touch] : [];
    const modifiers = this.host.modifiers();
    return dispatch(
      target,
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: this.host.window,
        touches,
        targetTouches: touches,
        changedTouches: [touch],
        altKey: modifiers.includes("Alt"),
        ctrlKey: modifiers.includes("Control"),
        metaKey: modifiers.includes("Meta"),
        shiftKey: modifiers.includes("Shift"),
      })
    );
  }

  private eventInit(
    type: string,
    point: Point,
    fields: EventFields
  ): MouseEventInit {
    // Enter and leave events neither bubble nor cancel nor cross shadow roots;
    // pointer capture events bubble but do not cancel, and neither do the
    // events that end a pointer or a drag.
    const flows = !/^(pointer|mouse)(enter|leave)$/.test(type);
    const modifiers = fields.modifiers ?? this.host.modifiers();
    return {
      bubbles: flows,
      cancelable: flows && !UNCANCELABLE.test(type),
      composed: flows,
      button: fields.button,
      buttons: fields.buttons,
      detail: fields.detail ?? 0,
      // Chromium keeps input coordinates in single precision.
      clientX: Math.fround(point.x),
      clientY: Math.fround(point.y),
      // Like pinned WebViewInput, screen coordinates are the client ones.
      screenX: fields.screen?.x ?? Math.fround(point.x),
      screenY: fields.screen?.y ?? Math.fround(point.y),
      movementX: fields.movement?.x ?? 0,
      movementY: fields.movement?.y ?? 0,
      view: this.host.window,
      relatedTarget: fields.relatedTarget ?? null,
      altKey: modifiers.includes("Alt"),
      ctrlKey: modifiers.includes("Control"),
      metaKey: modifiers.includes("Meta"),
      shiftKey: modifiers.includes("Shift"),
    };
  }
}

/**
 * `button` is -1 when no button changed; MouseEvents then report 0 and a
 * `which` of 0, as Chromium's own moves do.
 */
type EventFields = {
  button: number;
  buttons: number;
  detail?: number;
  relatedTarget?: Element;
  movement?: Point;
  pressure?: number;
  /** Screen coordinates other than the client ones. */
  screen?: Point;
  /** Makes the event a DragEvent carrying this drag data store. */
  dataTransfer?: DataTransfer;
  /** Modifier keys other than the keyboard's. */
  modifiers?: readonly string[];
};

/** A capture target that `gotpointercapture` announces, with its event's fields. */
type GainedCapture = { target: Element; fields: EventFields };

/**
 * An HTML drag in progress: pinned crDragDrop.ts `_dragState` together with
 * what Chromium's renderer keeps for it (`drag_src_`, `drag_target_`,
 * `should_only_fire_drag_over_event_` and the operation it last chose).
 */
type ActiveDrag = {
  readonly source: Element;
  readonly store: DragDataStore;
  target: Element | undefined;
  dragOverOnly: boolean;
  operation: DropEffect;
};

/** Events that flow but cannot be canceled. */
const UNCANCELABLE = /capture$|^pointercancel$|^dragleave$|^dragend$/;

const CLICK_EVENTS = new Set(["mousedown", "mouseup", "click", "dblclick"]);
const FORM_CONTROLS = new Set(["button", "input", "select", "textarea"]);

/**
 * Not for what else a disabled fieldset holds, nor for what is inside a
 * disabled form control of the page's own: Chromium sends those the events.
 */
function insideDisabledControl(node: Node): boolean {
  let element = node.nodeType === 1 ? (node as Element) : undefined;
  // Under slotted text WebKit reports the slot, Chromium the slot's host.
  while (element?.localName === "slot")
    element = flatTreeParentElement(element);
  if (element?.matches(":disabled:not(fieldset, optgroup, option)"))
    return true;
  for (; element; element = flatTreeParentElement(element))
    if (FORM_CONTROLS.has(element.localName) && element.matches(":disabled"))
      return true;
  return false;
}

/** Marks the event for the pinned hit-target interceptor, as WebViewInput does. */
function dispatch(target: Node, event: Event): boolean {
  Object.defineProperty(event, "__pwTrustedSynthetic", { value: true });
  return target.dispatchEvent(event);
}

async function api(name: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error) error.message = `${name}: ${error.message}`;
    throw error;
  }
}

function pressOptions(options: { button?: unknown; clickCount?: unknown }): {
  button: MouseButton;
  clickCount: number;
} {
  const { button = "left", clickCount = 1 } = options;
  if (typeof button !== "string" || !Object.hasOwn(BUTTONS, button))
    throw new Error("button: expected one of (left|right|middle)");
  return {
    button: button as MouseButton,
    clickCount: validateInteger(clickCount, "clickCount"),
  };
}

function userScrollable(overflow: string): boolean {
  return overflow === "auto" || overflow === "scroll" || overflow === "overlay";
}

function canScroll(
  overflow: string,
  offset: number,
  size: number,
  extent: number,
  delta: number
): boolean {
  if (!delta || !userScrollable(overflow)) return false;
  return delta > 0 ? offset + size < extent : offset > 0;
}

/** `node` and its flat-tree ancestors, from the document down. */
function flatTreePath(node: Node): Node[] {
  const path: Node[] = [];
  for (
    let current: Node | undefined = node;
    current;
    current = flatTreeParent(current)
  )
    path.unshift(current);
  return path;
}

/**
 * The element a press on `element` drags: its nearest flat-tree ancestor that
 * is draggable, by `draggable="true"` or by default as a link or an image.
 */
function draggableAncestor(element: Element): Element | undefined {
  for (
    let node: Element | undefined = element;
    node;
    node = flatTreeParentElement(node)
  )
    if ((node as HTMLElement).draggable === true) return node;
  return undefined;
}

/** The nearest connected flat-tree ancestor both elements share. */
function commonAncestor(a: Element, b: Element): Element | undefined {
  if (!a.isConnected) return undefined;
  const path = flatTreePath(b);
  for (
    let node: Element | undefined = a;
    node;
    node = flatTreeParentElement(node)
  )
    if (path.includes(node)) return node;
  return undefined;
}

/**
 * Whether a press can focus the element, as Chromium's mouse focusability:
 * elements focusable by default or by `tabindex`, editing hosts and shadow
 * hosts that delegate focus. Elements `focus()` accepts only as keyboard
 * stops, such as scroll containers, are skipped, and so are labels and
 * legends, whose `focus()` moves focus to their control; a label's click
 * activation focuses the control instead.
 */
function mouseFocusable(element: Element): boolean {
  const html = element as HTMLElement;
  if (typeof html.focus !== "function") return false;
  if (element.hasAttribute("tabindex")) return true;
  if (element.localName === "label" || element.localName === "legend")
    return false;
  return (
    html.tabIndex >= 0 ||
    html.isContentEditable ||
    !!inputShadowRoot(element)?.delegatesFocus
  );
}
