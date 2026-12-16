import "./cues.css";

type Box = { x: number; y: number; width: number; height: number };

/** How long the click cue plays before the click lands. */
const clickCueMs = 450;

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

/** Draws a pointer over the lower part of `box`, near its start on a wide element. It stays until cleared. */
export function drawPointer(box: Box) {
  clearPointer();
  const pointer = document.createElement("div");
  pointer.className = "agent-pointer";
  pointer.dataset.testid = "agent-pointer";
  pointer.innerHTML = pointerSvg;
  pointer.style.left = `${box.x + Math.min(box.width * 0.75, 140)}px`;
  pointer.style.top = `${box.y + box.height * 0.6}px`;
  layer().append(pointer);
}

export function clearPointer() {
  document.querySelector(".agent-pointer")?.remove();
}

/** Spreads a ring from the centre of `box`, where the agent is about to click, and resolves once it has played. */
export function showClickCue(box: Box): Promise<void> {
  const cue = document.createElement("div");
  cue.className = "agent-click-cue";
  cue.dataset.testid = "agent-click-cue";
  cue.style.left = `${box.x + box.width / 2}px`;
  cue.style.top = `${box.y + box.height / 2}px`;
  layer().append(cue);
  return new Promise((resolve) =>
    setTimeout(() => {
      cue.remove();
      resolve();
    }, clickCueMs)
  );
}
