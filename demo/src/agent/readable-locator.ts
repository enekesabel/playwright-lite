import type { Locator, Page } from "@playwright/test";

/** An element as the AI snapshot lists it. */
export type SnapshotEntry = { ref: string; role?: string; name?: string };

type Role = Parameters<Page["getByRole"]>[0];

/**
 * A locator for `entry` that reads like Playwright code, such as
 * `getByRole('button', { name: 'Add task' })`: the shortest role locator that
 * matches this element and no other, or its ref when none does.
 */
export async function readableLocator(
  page: Pick<Page, "getByRole" | "getByRef">,
  { ref, role, name }: SnapshotEntry
): Promise<Locator> {
  const byRef = page.getByRef(ref);
  if (!role) return byRef;
  const candidates = name
    ? [{ name }, { name, exact: true }]
    : [undefined];
  for (const options of candidates) {
    const byRole = page.getByRole(role as Role, options);
    if (
      (await byRole.count()) === 1 &&
      (await byRole.and(byRef).count()) === 1
    )
      return byRole;
  }
  return byRef;
}
