import assert from "node:assert/strict";
import test from "node:test";
import { pageLimits, readPage } from "./page.ts";

test("the page lists the elements the agent can act on, each with the heading and text before it", () => {
  const page = readPage("#/inbox", [
    { role: "heading", name: "Inbox", ref: "e1" },
    "Due today",
    {
      role: "list",
      children: [
        {
          role: "listitem",
          children: [{ role: "checkbox", name: "Book the dentist", ref: "e2" }],
        },
      ],
    },
    {
      role: "combobox",
      name: "Project",
      ref: "e3",
      children: [{ role: "generic", text: "Home" }],
    },
    {
      role: "listbox",
      ref: "e4",
      children: [
        { role: "option", name: "Home", selected: true },
        { role: "option", name: "Work" },
      ],
    },
    { role: "button", name: "Hidden", ref: "e5", ariaHidden: true },
  ]);
  assert.deepEqual(page, {
    route: "#/inbox",
    elements: [
      { ref: "e1", role: "heading", name: "Inbox" },
      {
        ref: "e2",
        role: "checkbox",
        name: "Book the dentist",
        heading: "Inbox",
        near: "Due today",
        checked: false,
      },
      {
        ref: "e3",
        role: "combobox",
        name: "Project",
        heading: "Inbox",
        near: "Due today",
        selected: "Home",
      },
      {
        ref: "e4",
        role: "listbox",
        name: "",
        heading: "Inbox",
        near: "Due today",
        options: ["Home", "Work"],
        selected: "Home",
      },
    ],
  });
});

test("a snapshot from the browser is never trusted: odd fields are dropped and the page stays small", () => {
  const many = Array.from({ length: 500 }, (_, index) => ({
    role: "button",
    name: "x".repeat(1000),
    ref: `e${index}`,
  }));
  const page = readPage("#/", [
    { role: "button", name: 7, ref: "not a ref!" },
    "plain text",
    42,
    null,
    ...many,
  ]);
  assert.equal(page.elements.length, pageLimits.elements);
  assert.equal(page.elements[0].name.length, pageLimits.text);
  assert.deepEqual(readPage("#/", "nonsense"), { route: "#/", elements: [] });

  let deep: unknown = { role: "button", name: "Deep", ref: "e1" };
  for (let level = 0; level < 10_000; level += 1)
    deep = { role: "generic", children: [deep] };
  assert.deepEqual(readPage("#/", [deep]).elements, []);
});
