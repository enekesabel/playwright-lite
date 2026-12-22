import { describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";

describe("Keyboard", () => {
  // Contract coverage: the pinned drag tests press only Escape during a
  // drag. Chromium delivers no other key until the drag ends.
  it("dispatches no key events during a drag, but keeps the keys it holds", async () => {
    document.body.innerHTML =
      '<div id=a draggable=true style="position: absolute; left: 10px; top: 10px; width: 80px; height: 80px"></div>' +
      '<div id=b style="position: absolute; left: 110px; top: 10px; width: 80px; height: 80px"></div>';
    document
      .getElementById("b")!
      .addEventListener("dragover", (event) => event.preventDefault());
    const page = createPage();
    const log: string[] = [];
    const listening = new AbortController();
    for (const type of ["keydown", "keyup", "dragover"])
      document.addEventListener(
        type,
        (event) =>
          log.push(
            event instanceof KeyboardEvent
              ? `${type} ${event.key}`
              : `${type} shift=${(event as DragEvent).shiftKey}`
          ),
        { signal: listening.signal }
      );

    try {
      await page.mouse.move(20, 20);
      await page.mouse.down();
      await page.mouse.move(120, 20);
      await page.keyboard.down("Shift");
      await page.keyboard.press("a");
      await page.mouse.move(125, 20);
      await page.mouse.up();
      await page.keyboard.up("Shift");
    } finally {
      listening.abort();
    }

    expect(log).toEqual([
      "dragover shift=true",
      "dragover shift=true",
      "keyup Shift",
    ]);
  });

  it("does not activate a newly focused button during Space keydown or keyup", async () => {
    document.body.innerHTML =
      "<button id=keydown-first>first</button><button id=keydown-second>second</button>";
    const page = createPage();
    const keydownFirst = document.querySelector(
      "#keydown-first"
    ) as HTMLButtonElement;
    const keydownSecond = document.querySelector(
      "#keydown-second"
    ) as HTMLButtonElement;
    let keydownClicks = 0;
    keydownFirst.addEventListener("click", () => keydownClicks++);
    keydownSecond.addEventListener("click", () => keydownClicks++);
    keydownFirst.addEventListener("keydown", () => keydownSecond.focus());

    keydownFirst.focus();
    await page.keyboard.press("Space");
    expect(keydownClicks).toBe(0);

    document.body.innerHTML =
      "<button id=keyup-first>first</button><button id=keyup-second>second</button>";
    const keyupFirst = document.querySelector(
      "#keyup-first"
    ) as HTMLButtonElement;
    const keyupSecond = document.querySelector(
      "#keyup-second"
    ) as HTMLButtonElement;
    let keyupClicks = 0;
    keyupFirst.addEventListener("click", () => keyupClicks++);
    keyupSecond.addEventListener("click", () => keyupClicks++);
    keyupFirst.addEventListener("keyup", () => keyupSecond.focus());

    keyupFirst.focus();
    await page.keyboard.press("Space");
    expect(keyupClicks).toBe(0);
  });

  it("waits for keyup focus microtasks before Space activation", async () => {
    document.body.innerHTML =
      "<button id=queued-first>first</button><button id=queued-second>second</button>";
    const page = createPage();
    const queuedFirst = document.querySelector(
      "#queued-first"
    ) as HTMLButtonElement;
    const queuedSecond = document.querySelector(
      "#queued-second"
    ) as HTMLButtonElement;
    let queuedClicks = 0;
    queuedFirst.addEventListener("click", () => queuedClicks++);
    queuedSecond.addEventListener("click", () => queuedClicks++);
    queuedFirst.addEventListener("keyup", () =>
      queueMicrotask(() => queuedSecond.focus())
    );

    queuedFirst.focus();
    await page.keyboard.press("Space");
    expect(queuedClicks).toBe(0);

    document.body.innerHTML =
      "<button id=nested-first>first</button><button id=nested-second>second</button>";
    const nestedFirst = document.querySelector(
      "#nested-first"
    ) as HTMLButtonElement;
    const nestedSecond = document.querySelector(
      "#nested-second"
    ) as HTMLButtonElement;
    let nestedClicks = 0;
    nestedFirst.addEventListener("click", () => nestedClicks++);
    nestedSecond.addEventListener("click", () => nestedClicks++);
    nestedFirst.addEventListener("keyup", () =>
      queueMicrotask(() => queueMicrotask(() => nestedSecond.focus()))
    );

    nestedFirst.focus();
    await page.keyboard.press("Space");
    expect(nestedClicks).toBe(0);
  });

  it("dispatches each key input in one task, running nested microtasks between its events", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const seen: string[] = [];
    const tasks: Record<string, number> = {};
    let task = 0;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      task++;
      port2.postMessage(null);
    };
    port2.postMessage(null);
    const types = ["keydown", "keypress", "input", "keyup"];
    try {
      for (const type of types)
        input.addEventListener(type, () => {
          tasks[type] = task;
          seen.push(type);
          queueMicrotask(() =>
            queueMicrotask(() =>
              queueMicrotask(() => seen.push(`${type} done`))
            )
          );
        });
      input.focus();
      await page.keyboard.press("a");
    } finally {
      port1.close();
    }
    expect(seen).toEqual(types.flatMap((type) => [type, `${type} done`]));
    // Pinned Keyboard.press sends the key up once the key down has landed.
    expect(tasks.keypress).toBe(tasks.keydown);
    expect(tasks.input).toBe(tasks.keydown);
    expect(tasks.keyup).toBeGreaterThan(tasks.keydown!);
  });

  // Playwright 1.66 gives the same order: the browser handles each raw input
  // whole, in the order it was sent.
  it("dispatches concurrent key inputs one after another, in call order", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const seen: string[] = [];
    for (const type of ["keydown", "input", "keyup"])
      input.addEventListener(type, (event) =>
        seen.push(
          `${type}:${(event as KeyboardEvent).key ?? (event as InputEvent).data}`
        )
      );
    input.focus();

    await Promise.all([
      page.keyboard.press("a"),
      page.keyboard.press("b"),
      page.keyboard.insertText("c"),
    ]);

    expect(input.value).toBe("abc");
    expect(seen).toEqual([
      "keydown:a",
      "input:a",
      "keydown:b",
      "input:b",
      "input:c",
      "keyup:a",
      "keyup:b",
    ]);
  });

  it("stops page.keyboard input queued before the page closes", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    // WebKit gives an input the text of the one it replaces.
    input.value = "";
    input.focus();
    const typing = page.keyboard.insertText("x");
    await page.close();
    await expect(typing).rejects.toThrow();
    expect(input.value).toBe("");
  });

  it("exposes stable page.keyboard state to the current focused element", async () => {
    document.body.innerHTML =
      "<input id=input /><textarea id=textarea></textarea>";
    const page = createPage();
    const keyboard = page.keyboard;
    const input = document.querySelector("#input") as HTMLInputElement;
    const textarea = document.querySelector("#textarea") as HTMLTextAreaElement;
    const events: Array<{
      key: string;
      repeat: boolean;
      shift: boolean;
      type: string;
    }> = [];
    input.addEventListener("keydown", (event) => {
      const key = event as KeyboardEvent;
      events.push({
        key: key.key,
        repeat: key.repeat,
        shift: key.shiftKey,
        type: key.type,
      });
    });

    input.focus();
    expect(page.keyboard).toBe(keyboard);
    await keyboard.down("Shift");
    await keyboard.down("a");
    await keyboard.down("a");
    await keyboard.up("a");
    await keyboard.up("Shift");
    await keyboard.insertText("嗨");
    textarea.focus();
    await keyboard.type("ok");

    expect(input.value).toBe("aa嗨");
    expect(textarea.value).toBe("ok");
    expect(events).toContainEqual({
      key: "a",
      repeat: false,
      shift: true,
      type: "keydown",
    });
    expect(events).toContainEqual({
      key: "a",
      repeat: true,
      shift: true,
      type: "keydown",
    });
  });

  it("honors keyboard cancellation and emits beforeinput before input", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const events: string[] = [];
    input.focus();
    input.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "a") event.preventDefault();
    });
    input.addEventListener("keypress", (event) => {
      if ((event as KeyboardEvent).key === "b") event.preventDefault();
    });
    input.addEventListener("beforeinput", (event) => {
      events.push(`before:${(event as InputEvent).data}`);
      if ((event as InputEvent).data === "c") event.preventDefault();
    });
    input.addEventListener("input", (event) =>
      events.push(`input:${(event as InputEvent).data}`)
    );

    await page.keyboard.press("a");
    await page.keyboard.press("b");
    await page.keyboard.press("c");
    await page.keyboard.insertText("d");

    expect(input.value).toBe("d");
    expect(events).toEqual(["before:c", "before:d", "input:d"]);
  });

  it("orders keyboard chords, suppresses modified text, and replaces contenteditable selection", async () => {
    document.body.innerHTML =
      "<input id=input value=before /><div id=editor contenteditable>before</div>";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const editor = document.querySelector("#editor") as HTMLElement;
    const events: string[] = [];
    for (const type of ["keydown", "keyup"])
      input.addEventListener(type, (event) =>
        events.push(`${type}:${(event as KeyboardEvent).key}`)
      );

    input.focus();
    const started = Date.now();
    await page.keyboard.press("Control+Shift+a", { delay: 5 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(4);
    expect(events).toEqual([
      "keydown:Control",
      "keydown:Shift",
      "keydown:a",
      "keyup:a",
      "keyup:Shift",
      "keyup:Control",
    ]);
    expect(input.value).toBe("before");
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(6);

    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    await page.keyboard.insertText("after");
    expect(editor.textContent).toBe("after");
  });

  it("uses pinned descriptions and current focus for direct keyboard events", async () => {
    document.body.innerHTML = "<input id=first /><input id=second />";
    const page = createPage();
    const first = document.querySelector("#first") as HTMLInputElement;
    const second = document.querySelector("#second") as HTMLInputElement;
    const events: Array<Record<string, unknown>> = [];
    first.focus();
    first.addEventListener("keydown", (event) => {
      const key = event as KeyboardEvent;
      events.push({
        target: "first",
        type: key.type,
        key: key.key,
        code: key.code,
        keyCode: key.keyCode,
        which: key.which,
        location: key.location,
        composed: key.composed,
      });
      second.focus();
    });
    second.addEventListener("keyup", (event) => {
      const key = event as KeyboardEvent;
      events.push({ target: "second", type: key.type, key: key.key });
    });
    second.addEventListener("keypress", (event) => {
      const key = event as KeyboardEvent;
      events.push({
        target: "second",
        type: key.type,
        key: key.key,
        charCode: key.charCode,
        which: key.which,
      });
    });

    await page.keyboard.press("Numpad1", { delay: 1 });
    first.focus();
    await page.keyboard.press("a");

    expect(events).toContainEqual({
      target: "first",
      type: "keydown",
      key: "End",
      code: "Numpad1",
      keyCode: 35,
      which: 35,
      location: 3,
      composed: true,
    });
    expect(events).toContainEqual({
      target: "second",
      type: "keyup",
      key: "End",
    });
    expect(events).toContainEqual({
      target: "second",
      type: "keypress",
      key: "a",
      charCode: 97,
      which: 97,
    });
  });

  it("uses the current focus for each keyboard phase after nested microtasks", async () => {
    document.body.innerHTML = "<input id=first /><input id=second />";
    const page = createPage();
    const first = document.querySelector("#first") as HTMLInputElement;
    const second = document.querySelector("#second") as HTMLInputElement;
    const events: string[] = [];
    for (const input of [first, second]) {
      for (const type of [
        "keydown",
        "keypress",
        "beforeinput",
        "input",
        "keyup",
      ])
        input.addEventListener(type, () => events.push(`${type}:${input.id}`));
    }
    first.addEventListener("keydown", () =>
      queueMicrotask(() => queueMicrotask(() => second.focus()))
    );

    first.focus();
    await page.keyboard.press("a");

    expect(first.value).toBe("");
    expect(second.value).toBe("a");
    expect(events).toEqual([
      "keydown:first",
      "keypress:second",
      "beforeinput:second",
      "input:second",
      "keyup:second",
    ]);
  });

  it("follows focus inside nested open shadow roots", async () => {
    document.body.innerHTML = "<div id=outer></div>";
    const page = createPage();
    const outer = document.querySelector("#outer")!;
    const outerRoot = outer.attachShadow({ mode: "open" });
    const inner = document.createElement("div");
    outerRoot.append(inner);
    const innerRoot = inner.attachShadow({ mode: "open" });
    const input = document.createElement("input");
    innerRoot.append(input);

    input.focus();
    await page.keyboard.type("a");

    expect(input.value).toBe("a");
  });

  it("rechecks editability after keydown microtasks", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const events: string[] = [];
    for (const type of ["keydown", "keypress", "beforeinput", "input"])
      input.addEventListener(type, () => events.push(type));
    input.addEventListener("keydown", () =>
      queueMicrotask(() => queueMicrotask(() => (input.readOnly = true)))
    );

    input.focus();
    await page.keyboard.press("a");

    expect(input.value).toBe("");
    expect(events).toEqual(["keydown", "keypress"]);
  });

  it("dispatches textInput between beforeinput and input when a key types or text is inserted", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const events: string[] = [];
    for (const type of [
      "keydown",
      "keypress",
      "beforeinput",
      "textInput",
      "input",
      "keyup",
    ])
      input.addEventListener(type, () => events.push(type));
    const typed: Array<string | null> = [];
    input.addEventListener("textInput", (event) => {
      typed.push((event as TextEvent).data);
    });

    input.focus();
    await page.keyboard.press("f");
    await page.keyboard.insertText("gh");

    expect(input.value).toBe("fgh");
    expect(typed).toEqual(["f", "gh"]);
    // Chromium's Input.insertText dispatches textInput like a typed key,
    // without the key events around it.
    expect(events).toEqual([
      "keydown",
      "keypress",
      "beforeinput",
      "textInput",
      "input",
      "keyup",
      "beforeinput",
      "textInput",
      "input",
    ]);
  });

  it("does not type or insert text whose textInput event is canceled", async () => {
    document.body.innerHTML = "<input id=input />";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const events: string[] = [];
    for (const type of ["textInput", "input", "keyup"])
      input.addEventListener(type, () => events.push(type));
    input.addEventListener("textInput", (event) => event.preventDefault());

    // WebKit gives an input the text of the one it replaces.
    input.value = "";
    input.focus();
    await page.keyboard.press("f");
    await page.keyboard.insertText("g");

    expect(input.value).toBe("");
    expect(events).toEqual(["textInput", "keyup", "textInput"]);
  });

  // Contract coverage: the corpus inserts text only into text fields.
  // Chromium's Input.insertText reaches beforeinput and textInput on any
  // focused element, and only textInput on the body when nothing has focus.
  it("dispatches inserted text to a focused element that takes no text", async () => {
    document.body.innerHTML = "<input id=input readonly /><button>b</button>";
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const button = document.querySelector("button")!;
    const events: string[] = [];
    const record = (event: Event) =>
      events.push(
        `${event.type}@${(event.target as Element).localName}(${
          (event as InputEvent | TextEvent).data
        })`
      );
    for (const type of ["beforeinput", "textInput", "input"])
      document.addEventListener(type, record, true);

    try {
      input.focus();
      await page.keyboard.insertText("a");
      button.focus();
      await page.keyboard.insertText("b");
      button.blur();
      await page.keyboard.insertText("c");
    } finally {
      for (const type of ["beforeinput", "textInput", "input"])
        document.removeEventListener(type, record, true);
    }

    expect(input.value).toBe("");
    expect(events).toEqual([
      "beforeinput@input(a)",
      "textInput@input(a)",
      "beforeinput@button(b)",
      "textInput@button(b)",
      "textInput@body(c)",
    ]);
  });

  it("preserves Enter input metadata through textarea insertion", async () => {
    document.body.innerHTML = "<textarea id=textarea></textarea>";
    const page = createPage();
    const textarea = document.querySelector("#textarea") as HTMLTextAreaElement;
    const events: Array<{
      type: string;
      data: string | null;
      inputType: string;
    }> = [];
    for (const type of ["beforeinput", "input"])
      textarea.addEventListener(type, (event) => {
        const input = event as InputEvent;
        events.push({ type, data: input.data, inputType: input.inputType });
      });

    textarea.focus();
    await page.keyboard.press("Enter");

    expect(textarea.value).toBe("\n");
    expect(events).toEqual([
      { type: "beforeinput", data: null, inputType: "insertLineBreak" },
      { type: "input", data: null, inputType: "insertLineBreak" },
    ]);
  });

  // Contract coverage: no corpus spec types into a file input. Chromium's
  // Input.insertText reaches beforeinput and textInput on any focused input,
  // but only a text field inserts the text.
  it("types and inserts no text into a file input", async () => {
    document.body.innerHTML = "<input type=file />";
    const page = createPage();
    const input = document.querySelector("input") as HTMLInputElement;
    const events: string[] = [];
    for (const type of [
      "keydown",
      "keypress",
      "beforeinput",
      "textInput",
      "input",
      "keyup",
    ])
      input.addEventListener(type, (event) =>
        events.push(
          "data" in event ? `${type}(${(event as InputEvent).data})` : type
        )
      );

    input.focus();
    await page.keyboard.type("a");
    await page.keyboard.insertText("xy");

    expect(input.value).toBe("");
    expect(input.files).toHaveLength(0);
    expect(events).toEqual([
      "keydown",
      "keypress",
      "keyup",
      "beforeinput(xy)",
      "textInput(xy)",
    ]);
  });

  it("types into the element an action focused inside nested closed shadow roots", async () => {
    const { roots } = await closedShadow("<input id=field>", { depth: 2 });
    const page = createPage();

    await page.locator("closed=field").focus();
    await page.keyboard.type("ab");

    expect(roots[1].querySelector("input")!.value).toBe("ab");
  });

  it("sends keys to the host of a closed shadow root no action has targeted", async () => {
    const { roots } = await closedShadow("<input id=field>");
    const page = createPage();
    const field = roots[0].querySelector("input")!;
    const targets: string[] = [];
    const record = (event: Event) => targets.push((event.target as Element).id);
    document.addEventListener("keydown", record);

    field.focus();
    try {
      await page.keyboard.type("a");
    } finally {
      document.removeEventListener("keydown", record);
    }

    expect(field.value).toBe("");
    expect(targets).toEqual(["host"]);
  });
});

describe("Escape", () => {
  const open = () =>
    [
      ...document.querySelectorAll<HTMLElement>("dialog[open], :popover-open"),
    ].map(({ id }) => id);
  const dialog = (id: string) =>
    document.querySelector<HTMLDialogElement>(`#${id}`)!;

  it.each([
    ["a modal dialog", "<dialog id=a><input></dialog>", []],
    [
      "nothing when the page cancels the keydown",
      `<dialog id=a onkeydown="event.preventDefault()"><input></dialog>`,
      ["a"],
    ],
    [
      "nothing with closedby=none",
      "<dialog id=a closedby=none><input></dialog>",
      // Safari before the attribute closes it, as it does for a real key.
      "closedBy" in HTMLDialogElement.prototype ? ["a"] : [],
    ],
  ])("closes %s", async (_, html, left) => {
    document.body.innerHTML = html;
    dialog("a").showModal();

    await createPage().keyboard.press("Escape");

    expect(open()).toEqual(left);
  });

  it("lets the page keep a dialog open once until the user acts again", async () => {
    document.body.innerHTML = "<dialog id=a><input></dialog>";
    const page = createPage();
    const refusable: boolean[] = [];
    dialog("a").addEventListener("cancel", (event) => {
      refusable.push(event.cancelable);
      event.preventDefault();
    });
    dialog("a").showModal();

    await page.keyboard.press("Escape");
    await page.keyboard.press("x");
    await page.keyboard.press("Escape");
    expect(open()).toEqual(["a"]);
    await page.keyboard.press("Escape");

    expect(open()).toEqual([]);
    expect(refusable).toEqual([true, true, false]);
  });

  // Only WebKit counts these as the user acting again.
  it.each([
    "Shift",
    "Control",
    "Alt",
    "Meta",
    "AltGraph",
    "CapsLock",
    "NumLock",
    "ScrollLock",
  ])(
    "lets the page cancel Escape again after %s only in WebKit",
    async (modifier) => {
      document.body.innerHTML = "<dialog id=a><input></dialog>";
      const page = createPage();
      dialog("a").addEventListener("cancel", (event) => event.preventDefault());
      dialog("a").showModal();

      await page.keyboard.press("Escape");
      await page.keyboard.press(modifier);
      expect(open()).toEqual(["a"]);
      await page.keyboard.press("Escape");

      expect(open()).toEqual(server.browser === "webkit" ? ["a"] : []);
    }
  );

  it("leaves a dialog that is not modal open", async () => {
    document.body.innerHTML = "<dialog id=a><input></dialog>";
    dialog("a").show();

    await createPage().keyboard.press("Escape");

    expect(open()).toEqual(["a"]);
  });

  it("closes the dialog opened last, whatever their order in the document", async () => {
    document.body.innerHTML =
      "<dialog id=a><input></dialog><dialog id=b><input></dialog>";
    const page = createPage();
    dialog("b").showModal();
    dialog("a").showModal();

    await page.keyboard.press("Escape");
    expect(open()).toEqual(["b"]);
    await page.keyboard.press("Escape");
    expect(open()).toEqual([]);
  });

  it("closes the top popover before the one that opened it and the dialog below", async () => {
    document.body.innerHTML =
      "<div id=c popover>c</div>" +
      "<div id=b popover><button popovertarget=c>open</button></div>" +
      "<div id=m popover=manual>m</div>" +
      "<dialog id=a><input></dialog>";
    const page = createPage();
    dialog("a").showModal();
    document.querySelector<HTMLElement>("#m")!.showPopover();
    document.querySelector<HTMLElement>("#b")!.showPopover();
    document.querySelector<HTMLElement>("#b button")!.click();
    expect(open()).toEqual(["c", "b", "m", "a"]);

    for (const left of [["b", "m", "a"], ["m", "a"], ["m"], ["m"]]) {
      await page.keyboard.press("Escape");
      expect(open()).toEqual(left);
    }
  });

  it("closes a hint before the menu below it, whatever their order in the document", async () => {
    document.body.innerHTML =
      "<div id=hint popover=hint>hint</div>" +
      "<div id=menu popover><button autofocus>item</button></div>";
    const page = createPage();
    document.querySelector<HTMLElement>("#menu")!.showPopover();
    document.querySelector<HTMLElement>("#hint")!.showPopover();
    expect(open()).toEqual(["hint", "menu"]);

    await page.keyboard.press("Escape");
    expect(open()).toEqual(["menu"]);
    await page.keyboard.press("Escape");
    expect(open()).toEqual([]);
  });

  it("closes a dialog inside an open shadow root", async () => {
    document.body.innerHTML = "<div id=host></div>";
    const root = document
      .querySelector("#host")!
      .attachShadow({ mode: "open" });
    root.innerHTML = "<dialog><input></dialog>";
    root.querySelector("dialog")!.showModal();

    await createPage().keyboard.press("Escape");

    expect(root.querySelector("dialog")!.open).toBe(false);
  });
});
