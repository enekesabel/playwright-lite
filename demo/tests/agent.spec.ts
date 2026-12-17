import { expect, test, type Page } from "@playwright/test";
import { pacing } from "../src/agent/pacing.ts";

async function ask(page: Page, message: string) {
  const input = page.getByPlaceholder("Ask me to show or do something");
  await input.fill(message);
  await input.press("Enter");
}

function lastReply(page: Page) {
  return page.getByTestId("copilot-assistant-message").last();
}

const task = (page: Page, name: string) =>
  page.locator("#app").getByRole("checkbox", { name });

/** The app with its agent unpaced, for tests that do not judge the pacing. */
const fast = "/?pace=fast";

/** The app on a runtime with the live agent off. */
const offlinePaced = "/?runtime=http://localhost:4182/api/copilotkit";
const offline = `${offlinePaced}&pace=fast`;

type DomNode = {
  nodeName: string;
  nodeValue: string;
  children?: DomNode[];
  shadowRoots?: DomNode[];
};

/** The labels Playwright Lite's highlight shows. They sit in a closed shadow root, which only the DevTools protocol reads. */
async function highlightLabels(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { root } = (await cdp.send("DOM.getDocument", {
    depth: -1,
    pierce: true,
  })) as { root: DomNode };
  await cdp.detach();
  const labels: string[] = [];
  const visit = (node: DomNode) => {
    if (node.nodeName === "X-PW-TOOLTIP-LINE")
      labels.push((node.children ?? []).map((text) => text.nodeValue).join(""));
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])])
      visit(child);
  };
  visit(root);
  return labels;
}

test("a show-me request takes the visitor there and points at it", async ({
  page,
}) => {
  await page.goto(fast);
  await ask(page, "Show me where the projects are");

  await expect(lastReply(page)).toHaveText('Here it is: heading "Projects".');
  await expect(page).toHaveURL(/#\/projects$/);
  const heading = await page
    .getByRole("heading", { name: "Projects", level: 1 })
    .boundingBox();
  const pointer = await page.getByTestId("agent-pointer").boundingBox();
  expect(pointer!.x).toBeGreaterThanOrEqual(heading!.x);
  expect(pointer!.x).toBeLessThanOrEqual(heading!.x + heading!.width);
  expect(pointer!.y).toBeGreaterThanOrEqual(heading!.y);
  expect(pointer!.y).toBeLessThanOrEqual(heading!.y + heading!.height);

  // The highlight is labelled with a role locator, and the step shows the same call.
  await expect
    .poll(() => highlightLabels(page))
    .toEqual(["getByRole('heading', { name: 'Projects' })"]);
  await expect(page.getByTestId("agent-step").last()).toContainText(
    "await page.getByRole('heading', { name: 'Projects' }).highlight()"
  );
});

test("a do request types the quoted text and clicks, cueing the click", async ({
  page,
}) => {
  await page.goto(fast);
  // Records each click cue, which lasts only a moment.
  await page.evaluate(() => {
    const counter = window as unknown as { clickCues: number };
    counter.clickCues = 0;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (
            node instanceof HTMLElement &&
            node.dataset.testid === "agent-click-cue"
          )
            counter.clickCues += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });

  await ask(page, 'Add a task "Call the bank"');

  await expect(lastReply(page)).toHaveText("Done.");
  await expect(task(page, "Call the bank")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "New task" })).toHaveValue("");
  expect(
    await page.evaluate(
      () => (window as unknown as { clickCues: number }).clickCues
    )
  ).toBe(1);
});

test("a request that needs text without quotes asks for it", async ({
  page,
}) => {
  await page.goto(fast);
  await ask(page, "Add a task");

  await expect(lastReply(page)).toHaveText(
    'I need the words to type in quotes, like: Add "Buy milk" to Home.'
  );
  await expect(page.locator("#app").getByRole("checkbox")).toHaveCount(3);
});

test("without the live agent, the chat says so and the things to try still work", async ({
  page,
}) => {
  await page.goto(offline);
  await ask(page, 'Add a task "Pay rent"');

  await expect(lastReply(page)).toHaveText(
    "The live agent isn't available right now, but the things to try still work."
  );
  await expect(page.locator("#app").getByRole("checkbox")).toHaveCount(3);

  await page
    .getByRole("button", { name: 'Add "Call the bank" to Work', exact: true })
    .click();
  await expect(lastReply(page)).toHaveText("Done.");
  await expect(task(page, "Call the bank")).toBeVisible();
});

/** Each thing to try, and what its script leaves on the page. */
const thingsToTry: [string, string, (page: Page) => Promise<void>][] = [
  [
    "Show me where to create a project",
    'Here it is: textbox "New project".',
    async (page) => {
      await expect(page).toHaveURL(/#\/projects$/);
      await expect(page.getByTestId("agent-pointer")).toBeVisible();
    },
  ],
  [
    "Open the Garden project",
    "Done.",
    async (page) => {
      await expect(page).toHaveURL(/#\/projects\/2$/);
      await expect(
        page.getByRole("heading", { name: "Garden", level: 1 })
      ).toBeVisible();
    },
  ],
  [
    'Add "Call the bank" to Work',
    "Done.",
    async (page) => {
      await expect(
        page
          .locator("#app")
          .getByRole("listitem")
          .filter({
            has: page.getByRole("checkbox", { name: "Call the bank" }),
          })
      ).toContainText("Work");
    },
  ],
  [
    "Mark the dentist task done",
    "Done.",
    async (page) => {
      await expect(task(page, "Book the dentist")).toBeChecked();
    },
  ],
  [
    "Hide the done tasks",
    "Done.",
    async (page) => {
      await expect(page.locator("#app").getByRole("checkbox")).toHaveCount(2);
      await expect(task(page, "Send the weekly report")).toHaveCount(0);
    },
  ],
  [
    "Switch to the dark theme",
    "Done.",
    async (page) => {
      await expect(page.locator("#app")).toHaveClass(/theme-dark/);
    },
  ],
];

for (const [prompt, reply, check] of thingsToTry)
  test(`"${prompt}" runs its script without the live agent`, async ({
    page,
  }) => {
    await page.goto(offline);
    await page.getByRole("button", { name: prompt, exact: true }).click();

    await expect(lastReply(page)).toHaveText(reply);
    await check(page);
  });

test("a do request chooses a project in the shadcn Select, opening it first", async ({
  page,
}) => {
  await page.goto(fast);
  await ask(page, "Choose Garden as the project");

  await expect(lastReply(page)).toHaveText("Done.");
  await expect(
    page.locator("#app").getByRole("combobox", { name: "Project" })
  ).toHaveText("Garden");
  const steps = page.getByTestId("agent-step");
  await expect(steps.nth(1)).toContainText('Open combobox "Project"');
  await expect(steps.nth(2)).toContainText(
    "getByRole('option', { name: 'Garden', exact: true }).click()"
  );
});

test("a do request ticks a task's shadcn checkbox", async ({ page }) => {
  await page.goto(fast);
  await ask(page, "Tick Water the plants");

  await expect(lastReply(page)).toHaveText("Done.");
  await expect(task(page, "Water the plants")).toBeChecked();
  await expect(task(page, "Book the dentist")).not.toBeChecked();
});

test("a paced run glides the pointer and types a character at a time", async ({
  page,
}) => {
  const text = "Call the bank";
  test.setTimeout(60_000);
  await page.goto(offlinePaced);
  // Records the field's value at each keystroke, and when.
  await page.evaluate(() => {
    const typed: { value: string; at: number }[] = [];
    (window as unknown as { typed: typeof typed }).typed = typed;
    document.addEventListener(
      "input",
      (event) => {
        if (
          event.target instanceof HTMLInputElement &&
          document.getElementById("app")?.contains(event.target)
        )
          typed.push({ value: event.target.value, at: performance.now() });
      },
      true
    );
  });

  await page
    .getByRole("button", { name: `Add "${text}" to Work`, exact: true })
    .click();
  await expect(page.getByTestId("agent-pointer")).toHaveCSS(
    "transition-duration",
    `${pacing.pointerMove / 1000}s`
  );
  await expect(lastReply(page)).toHaveText("Done.", { timeout: 45_000 });

  const typed = await page.evaluate(
    () =>
      (window as unknown as { typed: { value: string; at: number }[] }).typed
  );
  expect(typed.map(({ value }) => value)).toEqual(
    [...text].map((_, index) => text.slice(0, index + 1))
  );
  // Spread out as a person types, not set at once.
  expect(typed.at(-1)!.at - typed[0].at).toBeGreaterThanOrEqual(
    (text.length - 1) * pacing.typeDelay * 0.8
  );
  await expect(task(page, text)).toBeVisible();
});
