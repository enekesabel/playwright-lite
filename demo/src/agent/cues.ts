import "./cues.css";

type Point = { x: number; y: number };

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The layer the cues draw in: over the page, outside `#app`, so the agent's snapshot never sees it. */
function layer() {
  let element = document.getElementById("agent-cues");
  if (!element) {
    element = document.createElement("div");
    element.id = "agent-cues";
    element.setAttribute("aria-hidden", "true");
    document.body.append(element);
  }
  return element;
}

const pointerSvg = `<svg viewBox="0 0 32 32" width="32" height="32"><path d="M4 2 L4 26 L10 20 L14 30 L18 28 L14 18 L23 18 Z" /></svg>`;

/** Where the pointer's tip is in its 32px box. */
const tip = { x: 4, y: 2 };

let pointer: HTMLElement | undefined;

/** Where the pointer first appears: beside the chat, which it comes from. */
function startPoint(): Point {
  const chat = document.querySelector("[data-copilot-sidebar]");
  const left = chat?.getBoundingClientRect().left ?? innerWidth;
  return { x: Math.max(0, left - 48), y: innerHeight * 0.55 };
}

function place(element: HTMLElement, { x, y }: Point) {
  element.style.transform = `translate(${x - tip.x}px, ${y - tip.y}px)`;
}

/**
 * Glides the agent's pointer from where it is to `point` over `ms`, and
 * resolves once it is there. `pointing` makes it bob there, as when it
 * shows the visitor something. It stays until cleared.
 */
export async function movePointer(point: Point, ms: number, pointing = false) {
  if (!pointer?.isConnected) {
    pointer = document.createElement("div");
    pointer.className = "agent-pointer";
    pointer.dataset.testid = "agent-pointer";
    pointer.innerHTML = pointerSvg;
    place(pointer, startPoint());
    layer().append(pointer);
    // Lays out the start, so the move below glides from it.
    pointer.getBoundingClientRect();
  }
  pointer.classList.remove("pointing");
  pointer.style.transitionDuration = `${ms}ms`;
  place(pointer, point);
  await sleep(ms);
  pointer.classList.toggle("pointing", pointing);
}

export function clearPointer() {
  pointer?.remove();
  pointer = undefined;
}

/** Spreads a ring from `point`, where the agent is about to click, and resolves once it has played for `ms`. */
export async function showClickCue({ x, y }: Point, ms: number) {
  const cue = document.createElement("div");
  cue.className = "agent-click-cue";
  cue.dataset.testid = "agent-click-cue";
  cue.style.left = `${x}px`;
  cue.style.top = `${y}px`;
  cue.style.animationDuration = `${ms}ms`;
  layer().append(cue);
  await sleep(ms);
  cue.remove();
}
