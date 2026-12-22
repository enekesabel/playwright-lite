import { describe, expect, it } from "vitest";

import { inputTaskFor } from "./inputTask";

describe("inputTaskFor", () => {
  // One task dispatches 256 events, so each count cuts the first input at
  // another place, inside a step or between its steps.
  it.each([253, 254, 255, 256, 257, 258, 600])(
    "finishes an input of two steps and %i events before the next one starts",
    async (count) => {
      const input = inputTaskFor(window);
      const order: string[] = [];
      const run = async (name: string, events: number) => {
        const batch = {};
        for (const length of [events, 3]) {
          await input.start(batch);
          for (let event = 0; event < length; event++)
            await input.event(() => order.push(name));
        }
      };

      await Promise.all([run("first", count), run("second", 1)]);

      expect(order).toEqual([
        ...Array<string>(count + 3).fill("first"),
        ...Array<string>(4).fill("second"),
      ]);
    }
  );

  it("runs input on a window whose MessagePort is not its EventTarget", async () => {
    // jsdom's window has Node's MessageChannel, whose ports are not the
    // window's EventTargets.
    class ForeignChannel {
      readonly port2: MessagePort;
      readonly port1: Pick<MessagePort, "addEventListener" | "start">;
      constructor() {
        const { port1, port2 } = new MessageChannel();
        this.port2 = port2;
        this.port1 = {
          addEventListener: (
            ...args: Parameters<MessagePort["addEventListener"]>
          ) => port1.addEventListener(...args),
          start: () => port1.start(),
        };
      }
    }
    const foreignWindow = {
      MessageChannel: ForeignChannel,
    } as unknown as Window & typeof globalThis;

    const input = inputTaskFor(foreignWindow);
    await input.start();
    await expect(input.event(() => "dispatched")).resolves.toBe("dispatched");
  });
});
