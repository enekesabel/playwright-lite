import { expect, test, type Page } from "@playwright/test";

async function ask(page: Page, message: string) {
  const input = page.getByPlaceholder('Try: add a task "Call the bank"');
  await input.fill(message);
  await input.press("Enter");
}

function lastReply(page: Page) {
  return page.getByTestId("copilot-assistant-message").last();
}

const task = (page: Page, name: string) =>
  page.locator("#app").getByRole("checkbox", { name });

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
  await page.goto("/");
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
  await page.goto("/");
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
  await page.goto("/");
  await ask(page, "Add a task");

  await expect(lastReply(page)).toHaveText(
    'I need the text to type. Put it in double quotes, like: add a task "Buy milk".'
  );
  await expect(page.locator("#app").getByRole("checkbox")).toHaveCount(3);
});

test("without the live agent, the chat says so and suggested prompts still work", async ({
  page,
}) => {
  await page.goto("/?runtime=http://localhost:4182/api/copilotkit");
  await ask(page, 'Add a task "Call the bank"');

  await expect(lastReply(page)).toHaveText(
    "The live agent isn't available right now. The suggested prompts still work."
  );
  await expect(page.locator("#app").getByRole("checkbox")).toHaveCount(3);

  await page
    .getByRole("button", { name: 'Add a task "Buy milk" (preset text)' })
    .click();
  await expect(lastReply(page)).toHaveText("Done.");
  await expect(task(page, "Buy milk")).toBeVisible();
});
