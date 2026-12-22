import { EventTarget, Promise } from "virtual:playwright-lite-globals";

import { perWindow } from "./hostGlobals";

/**
 * The events one input task can dispatch before the rest go to another:
 * a move's boundary events for an element about 60 levels deep. Each costs a
 * listener on the window's port, added once.
 */
const EVENTS_PER_TASK = 256;

/**
 * The window's input tasks, shared by the pointer and the keyboard: the
 * analogue of the browser dispatching raw input.
 *
 * Chromium dispatches every event of one raw input in one task, and runs
 * every microtask its listeners queue before the next event. Pinned
 * Playwright sends each raw input on its own and waits for it, except that
 * `Mouse.click` without a delay sends its move, presses and releases
 * together, which then land in one task.
 *
 * Here a raw input's events are the listeners of one `MessagePort` message.
 * After each listener the browser runs microtasks, during which the input's
 * code queues its next event before the next listener runs; the first
 * listener that finds nothing queued ends the dispatch. A listener added
 * during a dispatch does not run, so the message has a fixed number.
 */
export interface InputTask {
  /**
   * Resolves at the start of a new raw input: in a task of its own, or as
   * part of the last one started when that has the same `batch`.
   */
  start(batch?: object): Promise<void>;
  /** Runs `run` as the next event of the raw input in progress. */
  event<T>(run: () => T): Promise<T>;
}

export const inputTaskFor = perWindow(createInputTask);

/** The host's own, taken before a page script such as zone.js can wrap it. */
const addEventListener = EventTarget.prototype.addEventListener;

/** A queued `start` of a new raw input has `start`, holding its batch. */
type Queued = { run: () => void; start?: { batch?: object } };

function createInputTask(browserWindow: Window & typeof globalThis): InputTask {
  let running: (() => void)[] = [];
  const waiting: Queued[] = [];
  let currentBatch: object | undefined;
  let dispatching = false;
  let posted = false;
  const { port1, port2 } = new browserWindow.MessageChannel();
  // jsdom's window has Node's MessageChannel, whose ports are not its
  // EventTargets.
  const listen =
    port1 instanceof EventTarget
      ? addEventListener
      : (port1 as Pick<MessagePort, "addEventListener">).addEventListener;
  const post = () => {
    if (posted) return;
    posted = true;
    port2.postMessage(null);
  };
  /**
   * The input in progress goes on before the next one starts, also when it
   * needed more events than one task has.
   */
  const queue = (run: () => void) => {
    if (dispatching) running.push(run);
    else {
      const next = waiting.findIndex(({ start }) => start);
      waiting.splice(next < 0 ? waiting.length : next, 0, { run });
      post();
    }
  };
  for (let index = 0; index < EVENTS_PER_TASK; index++)
    listen.call(port1, "message", (event) => {
      if (index === 0) {
        posted = false;
        dispatching = true;
        // One raw input per task: the events still queued for the input in
        // progress, or else the next input to start, whose events would
        // otherwise interleave with another's.
        let taken = waiting.findIndex(({ start }) => start);
        if (taken === 0) {
          currentBatch = waiting[0].start!.batch;
          taken = 1;
        } else if (taken < 0) taken = waiting.length;
        running = waiting.splice(0, taken).map(({ run }) => run);
      }
      const run = running.shift();
      if (run && index < EVENTS_PER_TASK - 1) return run();
      // The input is done, or the message has no listener left for the
      // rest: what is still queued goes to the next task.
      dispatching = false;
      waiting.unshift(...running.map((next) => ({ run: next })));
      running = [];
      if (run) run();
      else event.stopImmediatePropagation();
      if (waiting.length) post();
    });
  port1.start();
  // A port's first message is slow to arrive; send it now rather than with
  // the first input.
  post();
  return {
    start: (batch) =>
      new Promise((resolve) => {
        if (batch && batch === currentBatch) queue(() => resolve());
        else {
          waiting.push({ run: () => resolve(), start: { batch } });
          post();
        }
      }),
    event: (run) =>
      new Promise((resolve, reject) =>
        queue(() => {
          try {
            resolve(run());
          } catch (error) {
            reject(error);
          }
        })
      ),
  };
}
