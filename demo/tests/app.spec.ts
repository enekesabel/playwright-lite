import { expect, test, type Page } from "@playwright/test";

/** The sample app, driven directly: the behaviour the agent works with. */
const app = (page: Page) => page.locator("#app");

const row = (page: Page, task: string) =>
  app(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { name: task }) });

/** What a dropdown shows: shadcn's Select lists its options only while open. */
const selected = (page: Page, name: string) =>
  app(page).getByRole("combobox", { name });

/** Opens the dropdown `name` and clicks `option` in the list it opens. */
async function choose(page: Page, name: string, option: string) {
  await app(page).getByRole("combobox", { name }).click();
  await app(page).getByRole("option", { name: option, exact: true }).click();
}

async function addTask(page: Page, title: string) {
  await app(page).getByRole("textbox", { name: "New task" }).fill(title);
  await app(page).getByRole("button", { name: "Add task" }).click();
}

test("a new task goes to the project chosen, which starts at the default project", async ({
  page,
}) => {
  await page.goto("/#/settings");
  await choose(page, "Default project", "Garden");
  await app(page).getByRole("link", { name: "Inbox" }).click();

  await expect(selected(page, "Project")).toHaveText("Garden");
  await addTask(page, "Plant tulips");
  await expect(row(page, "Plant tulips")).toContainText("Garden");

  await choose(page, "Project", "Work");
  await addTask(page, "Call the bank");
  await expect(row(page, "Call the bank")).toContainText("Work");
  await expect(selected(page, "Project")).toHaveText("Garden");
});

test("a project opens on its own page with its tasks", async ({ page }) => {
  await page.goto("/#/projects");
  await app(page).getByRole("link", { name: "Garden" }).click();

  await expect(page).toHaveURL(/#\/projects\/2$/);
  await expect(
    app(page).getByRole("heading", { name: "Garden", level: 1 })
  ).toBeVisible();
  await expect(app(page).getByRole("checkbox")).toHaveCount(1);
  await expect(row(page, "Water the plants")).toBeVisible();
});

test("a renamed project keeps its tasks under its new name", async ({
  page,
}) => {
  await page.goto("/#/projects/2");
  await app(page)
    .getByRole("textbox", { name: "Project name" })
    .fill("Backyard");
  await app(page).getByRole("button", { name: "Rename" }).click();

  await expect(
    app(page).getByRole("heading", { name: "Backyard", level: 1 })
  ).toBeVisible();
  await app(page).getByRole("link", { name: "Inbox" }).click();
  await expect(row(page, "Water the plants")).toContainText("Backyard");
  await app(page).getByRole("link", { name: "Projects" }).click();
  await expect(app(page).getByRole("link", { name: "Backyard" })).toBeVisible();
  await expect(app(page).getByRole("link", { name: "Garden" })).toHaveCount(0);
});

test("an archived project leaves the lists until it is restored, and its tasks stay", async ({
  page,
}) => {
  // Home is the default project, so new tasks fall back to the first active one.
  await page.goto("/#/projects/1");
  await app(page).getByRole("button", { name: "Archive project" }).click();
  await expect(app(page).getByText("Archived", { exact: true })).toBeVisible();

  await app(page).getByRole("link", { name: "All projects" }).click();
  await expect(app(page).getByRole("article")).toHaveText([/Garden/, /Work/]);
  await expect(
    app(page).getByRole("heading", { name: "Archived" })
  ).toBeVisible();

  await app(page).getByRole("link", { name: "Inbox" }).click();
  await expect(selected(page, "Project")).toHaveText("Garden");
  await app(page).getByRole("combobox", { name: "Project" }).click();
  await expect(app(page).getByRole("option")).toHaveText(["Garden", "Work"]);
  await page.keyboard.press("Escape");
  await expect(row(page, "Book the dentist")).toContainText("Home");

  await app(page).getByRole("link", { name: "Projects" }).click();
  await app(page).getByRole("link", { name: "Home" }).click();
  await app(page).getByRole("button", { name: "Restore project" }).click();
  await app(page).getByRole("link", { name: "Inbox" }).click();
  await expect(selected(page, "Project")).toHaveText("Home");
});

test("the inbox shows all, open or done tasks", async ({ page }) => {
  await page.goto("/");
  const tasks = app(page).getByRole("checkbox");

  await choose(page, "Show", "Open");
  await expect(tasks).toHaveCount(2);
  await choose(page, "Show", "Done");
  await expect(tasks).toHaveCount(1);
  await expect(tasks).toBeChecked();
  await choose(page, "Show", "All");
  await expect(tasks).toHaveCount(3);
});
