import { Object } from "virtual:playwright-lite-globals";

type BrowserWindow = Window & typeof globalThis;
type Point = { x: number; y: number };
type TextField = HTMLInputElement | HTMLTextAreaElement;

/** How a press selects, beyond where it lands. */
type Press = {
  /** 1 places the caret, 2 selects the word, 3 and more the paragraph. */
  clickCount: number;
  /** Extends the selection to the point, as a press with Shift held does. */
  extend: boolean;
};

/**
 * The selection change of a left or middle button press on `target`: the
 * caret goes to the text position nearest `point`, a double click selects the
 * word there and a triple click the paragraph.
 */
export function selectForPress(
  window: BrowserWindow,
  target: Element,
  point: Point,
  press: Press
) {
  if (!selectable(window, target)) return;
  const position = window.document.caretPositionFromPoint?.(point.x, point.y, {
    shadowRoots: rootsToSearch(window, target),
  });
  if (!position) {
    // Safari before 26.2 cannot say which text is under a point. The end of
    // the field is where a press beside short text lands.
    if (
      !window.document.caretPositionFromPoint &&
      isTextField(target) &&
      press.clickCount <= 1 &&
      !press.extend
    )
      selectInField(window, target, target.value.length, press);
    return;
  }
  const { offsetNode: node, offset } = position;
  if (isTextField(target)) {
    if (node === target) selectInField(window, target, offset, press);
    else if (target.localName === "textarea" && !target.contains(node))
      selectInField(window, target, innerOffset(node, offset), press);
  } else if (editingHost(node) === editingHost(target)) {
    // Never from the page into an editor: selecting there would focus it.
    selectInContent(window, node, offset, press);
  }
}

/**
 * Runs `focus`, the focus change of a press, and returns whether a focus
 * listener of the page selected text, as a field that selects its content on
 * focus does. The browser leaves that selection alone.
 */
export function selectsOnFocus(
  window: BrowserWindow,
  focus: () => void
): boolean {
  // `focus()` restores a field's selection before its events in Chromium and
  // Firefox, and selects the whole field after them in WebKit, so the page's
  // own change is the one between its first and its last listener.
  const selected = () => window.getSelection()?.toString() ?? "";
  let before = "";
  let after = "";
  const first = () => {
    before = after = selected();
  };
  const last = () => {
    after = selected();
  };
  window.addEventListener("focus", first, true);
  window.addEventListener("focusin", last);
  try {
    focus();
  } finally {
    window.removeEventListener("focus", first, true);
    window.removeEventListener("focusin", last);
  }
  return after !== "" && after !== before;
}

function selectInField(
  window: BrowserWindow,
  field: TextField,
  offset: number,
  { clickCount, extend }: Press
) {
  const { value, selectionStart: start, selectionEnd: end } = field;
  const multiline = field.localName === "textarea";
  // A password hides where its words are, so a double click selects it all.
  const word = clickCount === 2 && field.type !== "password";
  if (clickCount > 1 && !word && !multiline) return field.select();
  // Email and number fields have a selection but no offsets to set it by.
  if (start === null || end === null)
    return selectByMoving(
      window,
      field as HTMLInputElement,
      word ? wordAt(window, value, offset) : [offset, offset]
    );
  if (extend) {
    const anchor = field.selectionDirection === "backward" ? end : start;
    if (offset < anchor) field.setSelectionRange(offset, anchor, "backward");
    else field.setSelectionRange(anchor, offset, "forward");
  } else if (clickCount <= 1) field.setSelectionRange(offset, offset);
  else if (word) field.setSelectionRange(...wordAt(window, value, offset));
  else {
    const [lineStart, lineEnd] = lineAt(value, offset);
    // An end past the value is clamped to it.
    field.setSelectionRange(
      lineStart,
      isFirefox(window) ? lineEnd : lineEnd + 1
    );
  }
}

function selectByMoving(
  window: BrowserWindow,
  field: HTMLInputElement,
  [start, end]: [number, number]
) {
  const { value } = field;
  // Also what a number field reports for text that is no number.
  if (!value) return;
  if (end - start === value.length) return field.select();
  if (isFirefox(window)) {
    // Firefox moves only the document's selection, never a field's. Setting
    // the value does move the caret, to its end. The prototype's setter,
    // because a page may watch the field's own.
    const { set } = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )!;
    set!.call(field, "");
    set!.call(field, value);
    return;
  }
  const selection = window.getSelection();
  if (!selection) return;
  field.select();
  selection.modify("move", "backward", "lineboundary");
  for (let index = 0; index < end; index++)
    selection.modify(index < start ? "move" : "extend", "forward", "character");
}

function selectInContent(
  window: BrowserWindow,
  node: Node,
  offset: number,
  { clickCount, extend }: Press
) {
  const selection = window.getSelection();
  if (!selection) return;
  if (extend && selection.anchorNode) return selection.extend(node, offset);
  if (clickCount <= 1 || node.nodeType !== 3)
    return selection.collapse(node, offset);
  const texts = paragraphTexts(window, node as Text);
  const text = texts.map(({ data }) => data).join("");
  let index = offset;
  for (const before of texts.slice(0, texts.indexOf(node as Text)))
    index += before.length;
  const whiteSpace = window.getComputedStyle(node.parentElement!).whiteSpace;
  const [start, end] =
    clickCount === 2
      ? wordAt(window, text, index)
      : // A line feed ends a line only where white space is kept.
        /^(pre|break-spaces)/.test(whiteSpace)
        ? lineAt(text, index)
        : [0, text.length];
  selection.setBaseAndExtent(
    ...positionIn(texts, start),
    ...positionIn(texts, end)
  );
  // The paragraph's break too, up to the start of the next one.
  if (clickCount > 2 && !isFirefox(window))
    selection.modify("extend", "forward", "character");
}

/** The text nodes that share a paragraph with `node`, across inline elements. */
function paragraphTexts(window: BrowserWindow, node: Text): Text[] {
  const blockOf = (child: Node) => {
    let element = child.parentElement;
    while (
      element?.parentElement &&
      /^(inline$|contents$)/.test(window.getComputedStyle(element).display)
    )
      element = element.parentElement;
    return element;
  };
  const block = blockOf(node);
  if (!block) return [node];
  const walker = window.document.createTreeWalker(block, 1 | 4);
  let texts: Text[] = [];
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    if (next.nodeType === 3 && blockOf(next) === block)
      texts.push(next as Text);
    else if (next.nodeType === 3 || (next as Element).localName === "br") {
      if (texts.includes(node)) break;
      texts = [];
    }
  }
  return texts;
}

function positionIn(texts: Text[], index: number): [Text, number] {
  let rest = index;
  for (const text of texts) {
    if (rest <= text.length) return [text, rest];
    rest -= text.length;
  }
  const last = texts[texts.length - 1];
  return [last, last.length];
}

/**
 * The word at `offset`, or the space or punctuation there. A caret offset does
 * not tell which side of it was pressed; next to a word, the word is meant.
 */
function wordAt(
  window: BrowserWindow,
  text: string,
  offset: number
): [number, number] {
  let found: [number, number] = [offset, offset];
  let foundWord = false;
  const [lineStart, lineEnd] = lineAt(text, offset);
  const segments = new window.Intl.Segmenter(undefined, {
    granularity: "word",
  }).segment(text.slice(lineStart, lineEnd));
  for (const { index, segment, isWordLike = false } of segments) {
    const start = lineStart + index;
    const end = start + segment.length;
    if (start > offset) break;
    if (end < offset || (foundWord && !isWordLike)) continue;
    found = [start, end];
    foundWord = isWordLike;
  }
  return found;
}

/** The line of `text` at `offset`, without its line feed. */
function lineAt(text: string, offset: number): [number, number] {
  const end = text.indexOf("\n", offset);
  return [
    offset ? text.lastIndexOf("\n", offset - 1) + 1 : 0,
    end < 0 ? text.length : end,
  ];
}

/** Firefox selects a paragraph without its break, where others take it too. */
function isFirefox(window: BrowserWindow): boolean {
  return window.CSS.supports("-moz-appearance", "none");
}

function isTextField(element: Element): element is TextField {
  return (
    element.localName === "textarea" ||
    (element.localName === "input" &&
      /^(text|search|tel|url|password|email|number)$/.test(
        (element as HTMLInputElement).type
      ))
  );
}

/** Whether a press on `element` moves the selection. */
function selectable(window: BrowserWindow, element: Element): boolean {
  if (element.matches(":disabled")) return false;
  if (isTextField(element)) return true;
  if (element.closest("button, select, input")) return false;
  if (editingHost(element)) return true;
  for (
    let current: Element | null = element;
    current;
    current = current.parentElement
  ) {
    const { userSelect, webkitUserSelect } = window.getComputedStyle(current);
    const value = userSelect ?? webkitUserSelect;
    // Firefox leaves an inherited value unresolved.
    if (value !== "auto") return value !== "none";
  }
  return true;
}

/** The outermost element of the editor that `node` is in. */
function editingHost(node: Node): Element | undefined {
  let host: Element | undefined;
  for (
    let element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    element;
    element = element.parentElement
  )
    if ((element as HTMLElement).isContentEditable) host = element;
  return host;
}

/** The shadow roots `caretPositionFromPoint()` may look into for `element`. */
function rootsToSearch(window: BrowserWindow, element: Element): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  for (
    let root = element.getRootNode();
    // Node types, not constructors: a page may delete its own globals.
    root.nodeType === 11 && (root as ShadowRoot).host;
    root = (root as ShadowRoot).host.getRootNode()
  )
    roots.push(root as ShadowRoot);
  // WebKit counts a textarea's offset from the start of the line. Given any
  // root, it reports the textarea's inner text instead; see `innerOffset`.
  if (!roots.length && element.localName === "textarea")
    roots.push(
      window.document.createElement("div").attachShadow({ mode: "open" })
    );
  return roots;
}

/** The offset in a textarea's value of a position in WebKit's inner text. */
function innerOffset(node: Node, offset: number): number {
  const length = (child: Node) =>
    child.nodeType === 3 ? (child as Text).length : 1;
  let index = node.nodeType === 3 ? offset : 0;
  let before =
    node.nodeType === 3
      ? node.previousSibling
      : offset
        ? node.childNodes[offset - 1]
        : null;
  for (; before; before = before.previousSibling) index += length(before);
  return index;
}
