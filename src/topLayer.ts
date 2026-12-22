import { Event } from "virtual:playwright-lite-globals";
import { flatTreeParentElement } from "./flatTree";

type Point = { x: number; y: number };

/** Where a button went down, for the release that may dismiss something. */
export type Press = {
  target: Element;
  point: Point;
  popover: HTMLElement | undefined;
};

/** What dismissing needs from the Page that owns the document. */
export type TopLayerHost = {
  readonly window: Window & typeof globalThis;
  /** The elements matching a CSS selector, open shadow roots included, in document order. */
  query(selector: string): Element[];
  deepActiveElement(): Element;
};

/**
 * Closes open dialogs and popovers as the browser does for a real Escape key
 * or a click beside them, which it does for no event a script sends.
 *
 * A document does not tell in which order they were opened. With several open
 * the top one is found from what they contain, whose button opens them, and
 * where the focus is.
 */
export class TopLayer {
  /**
   * The page canceled a dialog's `cancel` event and nobody has used the page
   * since. Browsers let a page hold a dialog open only once in that state.
   */
  private cancelRefused = false;

  constructor(private readonly host: TopLayerHost) {}

  /** A press or a key other than Escape and the modifiers: the user is active again. */
  userActive() {
    this.cancelRefused = false;
  }

  /** The default action of an Escape keydown. */
  escape() {
    const popover = this.topmost(this.openPopovers());
    const dialog = this.topDialog();
    if (popover && !(dialog && contains(popover, dialog)))
      popover.hidePopover();
    else if (dialog && closedBy(dialog) !== "none") this.close(dialog);
  }

  pressed(target: Element, point: Point): Press {
    return { target, point, popover: this.popoverFor(target) };
  }

  /**
   * Light dismiss: a press and release beside every open popover closes them
   * all, and one inside a popover, or on the button that opens it, closes only
   * those opened from it. A dialog that allows it closes the same way. Returns
   * whether the press was on the backdrop of the dialog it closed.
   */
  released(press: Press, target: Element, point: Point): boolean {
    const popover = this.popoverFor(target);
    if (popover === press.popover)
      for (const open of this.openPopovers())
        if (open !== popover && (!popover || this.isAbove(open, popover)))
          if (open.matches(":popover-open")) open.hidePopover();
    const dialog = this.topDialog();
    if (
      !dialog ||
      closedBy(dialog) !== "any" ||
      isInside(dialog, press.target, press.point) ||
      isInside(dialog, target, point)
    )
      return false;
    this.close(dialog);
    return !dialog.open && press.target === dialog;
  }

  private close(dialog: HTMLDialogElement) {
    const refusable = !this.cancelRefused;
    if (refusable && dialog.requestClose) dialog.requestClose();
    else if (
      dialog.dispatchEvent(new Event("cancel", { cancelable: refusable }))
    )
      dialog.close();
    if (refusable) this.cancelRefused = dialog.open;
  }

  /** The open popovers that Escape and a click elsewhere close. */
  private openPopovers(): HTMLElement[] {
    if (!this.host.window.CSS.supports("selector(:popover-open)")) return [];
    return (this.host.query(":popover-open") as HTMLElement[]).filter(
      ({ popover }) => popover !== "manual"
    );
  }

  /** The dialog on top among those that can be closed from outside. */
  private topDialog(): HTMLDialogElement | undefined {
    const open = this.host.query("dialog[open]") as HTMLDialogElement[];
    const modal = this.topmost(
      open.filter((dialog) => dialog.matches(":modal"))
    );
    // A dialog opened with show() takes part only when it says so.
    const closable = open.filter(
      (dialog) =>
        !dialog.matches(":modal") &&
        ["any", "closerequest"].includes(closedBy(dialog)) &&
        // Everything outside a modal dialog is inert.
        (!modal || contains(modal, dialog))
    );
    return this.topmost(closable) ?? modal;
  }

  private topmost<T extends HTMLElement>(open: T[]): T | undefined {
    const top = open.filter(
      (element) => !open.some((other) => this.isAbove(other, element))
    );
    if (top.length < 2) return top[0];
    // Opening an `auto` popover closes the hints, so an open hint came last.
    const hint = top.find(({ popover }) => popover === "hint");
    if (hint) return hint;
    const { document } = this.host.window;
    // The backdrop of a modal dialog covers the viewport and is hit as the
    // dialog itself.
    const hit = document.elementFromPoint(0, 0);
    return (
      top.find((element) => contains(element, this.host.deepActiveElement())) ??
      top.find((element) => !!hit && contains(element, hit)) ??
      top[top.length - 1]
    );
  }

  /** Whether `element` was opened from `below`: from inside it, or by a button there. */
  private isAbove(element: HTMLElement, below: HTMLElement): boolean {
    if (element === below) return false;
    if (contains(below, element)) return true;
    return this.invokers().some(
      (invoker) => invokes(invoker, element) && contains(below, invoker)
    );
  }

  private invokers(): Element[] {
    return this.host.query("[popovertarget], [commandfor]");
  }

  /** The open popover a press on `target` belongs to. */
  private popoverFor(target: Element): HTMLElement | undefined {
    const open = this.openPopovers();
    if (!open.length) return undefined;
    for (
      let element: Element | undefined = target;
      element;
      element = flatTreeParentElement(element)
    ) {
      const current = element;
      const popover = open.find(
        (candidate) => candidate === current || invokes(current, candidate)
      );
      if (popover) return popover;
    }
    return undefined;
  }
}

function invokes(invoker: Element, popover: Element): boolean {
  const { popoverTargetElement, commandForElement } = invoker as Element & {
    popoverTargetElement?: Element | null;
    commandForElement?: Element | null;
  };
  return popoverTargetElement === popover || commandForElement === popover;
}

/** How a dialog can be closed from outside. */
function closedBy(dialog: HTMLDialogElement): string {
  const { closedBy: value } = dialog as { closedBy?: string };
  const modal = dialog.matches(":modal");
  // A browser without the attribute closes modal dialogs on Escape only.
  return value ?? (modal ? "closerequest" : "none");
}

/** Whether a press lands in the dialog's box, and not on its backdrop. */
function isInside(
  dialog: HTMLDialogElement,
  target: Element,
  { x, y }: Point
): boolean {
  if (target !== dialog) return contains(dialog, target);
  const box = dialog.getBoundingClientRect();
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** Whether `node` is `element` or stands inside it, shadow content included. */
function contains(element: Element, node: Element): boolean {
  for (
    let current: Element | undefined = node;
    current;
    current = flatTreeParentElement(current)
  )
    if (current === element) return true;
  return false;
}
