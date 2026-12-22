import { Map, TypeError, WeakMap } from "virtual:playwright-lite-globals";

/**
 * Replacing a function the host document owns is the last resort: it is only
 * done where neither a listener nor a native observer can report what
 * Playwright reports. A page nobody subscribed on replaces nothing.
 */

export type HostFunction = (...args: never[]) => unknown;

/**
 * One instance per window, created by `create` on first use and shared by
 * every later caller for the same window.
 */
export function perWindow<T>(
  create: (browserWindow: Window & typeof globalThis) => T
): (browserWindow: Window & typeof globalThis) => T {
  const instances = new WeakMap<Window, T>();
  return (browserWindow) => {
    let instance = instances.get(browserWindow);
    if (instance === undefined)
      instances.set(browserWindow, (instance = create(browserWindow)));
    return instance;
  };
}

/**
 * A host function to replace: `holder[name]`, and what receives each call.
 * `intercept` gets the original to forward to, and is called directly by the
 * proxy's `apply` trap, so the call chain above it has a fixed depth.
 */
export interface HostMember<T extends HostFunction = HostFunction> {
  readonly holder: Record<string, unknown>;
  readonly name: string;
  intercept(original: T, thisArg: unknown, args: unknown[]): unknown;
}

/**
 * A host function replaced by a callable `Proxy` between `install` and
 * `restore`.
 *
 * The proxy traps only `apply`, so `name`, `length` and
 * `Function.prototype.toString` keep answering for the original function, and
 * `this` and the arguments reach it untouched: a call with a receiver the
 * platform object rejects still throws the same `TypeError`. A proxy from an
 * earlier install intercepts only while the holder holds it again, put back by
 * a Site, and otherwise forwards untouched: a Site's wrapper that closed over
 * it then keeps working without the call being reported a second time.
 */
class WrappedHostFunction {
  private original: HostFunction | undefined;
  private proxy: HostFunction | undefined;

  constructor(private readonly member: HostMember) {}

  install() {
    const { holder, name } = this.member;
    const original = holder[name] as HostFunction;
    const proxy: HostFunction = new Proxy(original, {
      apply: (target, thisArg, args) =>
        this.proxy === proxy ||
        (this.proxy !== undefined && holder[name] === proxy)
          ? this.member.intercept(target, thisArg, args)
          : Reflect.apply(target, thisArg, args),
    });
    this.original = original;
    this.proxy = proxy;
    // An assignment would throw too, but each browser words that differently.
    if (!Reflect.set(holder, name, proxy))
      throw new TypeError(
        `The page has locked "${name}", which playwright-lite needs to replace for this call`
      );
  }

  restore() {
    const { holder, name } = this.member;
    const { original, proxy } = this;
    // Cleared first, so a proxy the page keeps in place only forwards, also
    // when the page's own setter throws below.
    this.proxy = undefined;
    this.original = undefined;
    // A wrapper the host installed after ours closes over ours; assigning the
    // original back would strip it. Leave the property alone unless it still
    // holds the proxy this object installed. `Reflect.set` does not throw when
    // the page has locked the property since, so the other functions are still
    // put back.
    if (proxy && holder[name] === proxy) Reflect.set(holder, name, original);
  }
}

/**
 * Host functions replaced together as one subscription, and the reporters
 * subscribed to them. Every wrapper is installed when the first reporter
 * subscribes and restored when the last one releases.
 *
 * This is the only subscription count: a reporter subscribed n times is
 * reported to once per call, until its n-th release.
 */
export class HostObservation<Report extends (...args: never[]) => void> {
  private readonly wrappers: readonly WrappedHostFunction[];
  private readonly reporters = new Map<Report, number>();

  constructor(
    members: readonly HostMember[],
    private readonly options: {
      /** Runs after the first subscription has installed the wrappers. */
      onFirstSubscribe?: () => void;
      /** Runs after the last release has restored the wrappers. */
      onLastRelease?: () => void;
    } = {}
  ) {
    this.wrappers = members.map((member) => new WrappedHostFunction(member));
  }

  /**
   * Reports to `report` until the returned release is called. The release is
   * idempotent. Throws, leaving nothing replaced, when the page has locked one
   * of the functions.
   */
  subscribe(report: Report): () => void {
    const first = this.reporters.size === 0;
    // Registered before installing: assigning a wrapper can run a Site
    // accessor synchronously, which must already see an active subscription
    // and must not start a second installation by subscribing again.
    this.reporters.set(report, (this.reporters.get(report) ?? 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const held = this.reporters.get(report)! - 1;
      if (held > 0) {
        this.reporters.set(report, held);
        return;
      }
      this.reporters.delete(report);
      if (this.reporters.size > 0) return;
      const errors: unknown[] = [];
      for (const wrapper of this.wrappers)
        try {
          wrapper.restore();
        } catch (error) {
          errors.push(error);
        }
      this.options.onLastRelease?.();
      if (errors.length) throw errors[0];
    };
    if (first)
      try {
        for (const wrapper of this.wrappers) wrapper.install();
        this.options.onFirstSubscribe?.();
      } catch (error) {
        try {
          release();
        } catch {
          // The caller needs the error that came first, which explains this one.
        }
        throw error;
      }
    return release;
  }

  /**
   * Calls every subscribed reporter once, synchronously, over a snapshot
   * taken now. A reporter's throw is not caught: it reaches the caller and
   * skips the reporters after it.
   */
  report(...args: Parameters<Report>): void {
    for (const reporter of [...this.reporters.keys()]) reporter(...args);
  }
}
