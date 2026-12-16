import assert from "node:assert/strict";
import test from "node:test";
import { readableLocator } from "./readable-locator.ts";

/** A locator that knows which of the fake page's elements it matches. */
type FakeLocator = { label: string; elements: Set<string> };

/**
 * A page whose role locators match the elements `roles` lists for each
 * `role "name"` (with `exact` when the options say so), and whose refs each
 * match the element of the same name.
 */
function fakePage(roles: Record<string, string[]>) {
  const locator = (
    label: string,
    elements: string[]
  ): FakeLocator & {
    count(): Promise<number>;
    and(other: FakeLocator): FakeLocator;
  } => ({
    label,
    elements: new Set(elements),
    async count() {
      return this.elements.size;
    },
    and(other) {
      return locator(
        `${label}.and(${other.label})`,
        elements.filter((element) => other.elements.has(element))
      );
    },
  });
  return {
    getByRef: (ref: string) => locator(`ref ${ref}`, [ref]),
    getByRole: (role: string, options?: { name?: string; exact?: boolean }) => {
      const label = [
        role,
        options?.name !== undefined && `"${options.name}"`,
        options?.exact && "exact",
      ]
        .filter(Boolean)
        .join(" ");
      return locator(label, roles[label] ?? []);
    },
  };
}

async function chosen(
  roles: Record<string, string[]>,
  entry: { ref: string; role?: string; name?: string }
) {
  // The fake has only the members the choice uses.
  const page = fakePage(roles) as unknown as Parameters<
    typeof readableLocator
  >[0];
  return ((await readableLocator(page, entry)) as unknown as FakeLocator).label;
}

test("an element its role and name match alone gets that role locator", async () => {
  assert.equal(
    await chosen(
      { 'button "Add task"': ["e24"] },
      { ref: "e24", role: "button", name: "Add task" }
    ),
    'button "Add task"'
  );
});

test("a name that is part of another's gets an exact role locator", async () => {
  assert.equal(
    await chosen(
      {
        'checkbox "Buy milk"': ["e30", "e31"],
        'checkbox "Buy milk" exact': ["e30"],
      },
      { ref: "e30", role: "checkbox", name: "Buy milk" }
    ),
    'checkbox "Buy milk" exact'
  );
});

test("an element without a name gets its role alone when that is unique", async () => {
  assert.equal(
    await chosen(
      { combobox: ["e12"] },
      { ref: "e12", role: "combobox", name: "" }
    ),
    "combobox"
  );
});

test("the ref stays when no role locator matches this element alone", async () => {
  const cases: [Record<string, string[]>, string][] = [
    [
      {
        'button "Delete"': ["e40", "e41"],
        'button "Delete" exact': ["e40", "e41"],
      },
      "two elements share the role and name",
    ],
    [
      {
        'button "Delete"': ["e41"],
        'button "Delete" exact': ["e41"],
      },
      "the only match is another element",
    ],
    [{}, "nothing matches"],
  ];
  for (const [roles, why] of cases)
    assert.equal(
      await chosen(roles, { ref: "e40", role: "button", name: "Delete" }),
      "ref e40",
      why
    );
  assert.equal(await chosen({}, { ref: "e40" }), "ref e40", "no role");
});
