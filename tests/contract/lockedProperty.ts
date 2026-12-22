/** Makes `holder[name]` read-only, as a page can, while `run` runs. */
export async function withLocked(
  holder: object,
  name: string,
  run: () => void | Promise<void>
) {
  const descriptor = Object.getOwnPropertyDescriptor(holder, name)!;
  Object.defineProperty(holder, name, { ...descriptor, writable: false });
  try {
    await run();
  } finally {
    Object.defineProperty(holder, name, descriptor);
  }
}

/**
 * Gives `holder[name]` a setter of the page's own while `run` runs. It takes
 * `value`, then playwright-lite's replacement, and refuses to take `value` back.
 */
export async function withRefusingSetter(
  holder: object,
  name: string,
  value: unknown,
  run: () => void | Promise<void>
) {
  const descriptor = Object.getOwnPropertyDescriptor(holder, name)!;
  let current = value;
  Object.defineProperty(holder, name, {
    configurable: true,
    get: () => current,
    set: (next: unknown) => {
      if (next === value) throw new Error("The page's setter refuses");
      current = next;
    },
  });
  try {
    await run();
  } finally {
    Object.defineProperty(holder, name, descriptor);
  }
}
