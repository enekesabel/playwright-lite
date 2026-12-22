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
