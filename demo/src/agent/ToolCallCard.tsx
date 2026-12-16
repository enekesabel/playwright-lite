type ToolCallCardProps = {
  name: string;
  parameters: unknown;
  status: "inProgress" | "executing" | "complete";
  result: string | undefined;
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

const quote = (value: unknown) => JSON.stringify(String(value ?? ""));

/** What a step does, and the Playwright Lite call it ran: on `locator` when its result names one. */
function describe(
  name: string,
  args: Record<string, unknown>,
  locator: unknown
) {
  const target =
    typeof locator === "string" ? locator : `page.getByRef(${quote(args.ref)})`;
  switch (name) {
    case "read_page":
      return {
        label:
          args.intent === "show"
            ? "Read the page, to show you"
            : args.intent === "do"
              ? "Read the page, to do it"
              : "Read the page",
        code: `page.locator("#app").ariaSnapshotJSON({ mode: "ai" })`,
      };
    case "go_to":
      return {
        label: `Follow ${args.element}`,
        code: `page.goto(${quote(args.url)})`,
      };
    case "point_at":
      return {
        label: `Point at ${args.element}`,
        code: `${target}.highlight()`,
      };
    case "click":
      return { label: `Click ${args.element}`, code: `${target}.click()` };
    case "fill":
      return {
        label: `Type ${quote(args.text)} into ${args.element}`,
        code: `${target}.pressSequentially(${quote(args.text)})`,
      };
    case "check":
      return { label: `Tick ${args.element}`, code: `${target}.check()` };
    case "uncheck":
      return { label: `Untick ${args.element}`, code: `${target}.uncheck()` };
    case "select_option":
      // Without an option, the step only opens the dropdown to read its options.
      return args.option === undefined
        ? { label: `Open ${args.element}`, code: `${target}.click()` }
        : {
            label: `Choose ${quote(args.option)} in ${args.element}`,
            code: `page.getByRole("option", { name: ${quote(args.option)} }).click()`,
          };
    default:
      return { label: name, code: "" };
  }
}

function parsed(result: string | undefined) {
  try {
    return record(JSON.parse(result ?? ""));
  } catch {
    // A result that is not JSON still finished.
    return {};
  }
}

function outcome(
  status: ToolCallCardProps["status"],
  result: Record<string, unknown>
) {
  if (status !== "complete") return { state: "running" as const };
  if (result.ok === false)
    return { state: "failed" as const, error: String(result.error) };
  return { state: "done" as const };
}

const icons = { running: "…", done: "✓", failed: "✕" };
const iconLabels = { running: "Running", done: "Done", failed: "Failed" };

/** One step the agent took: what it did, the Playwright Lite call behind it, and how it went. */
export function ToolCallCard({
  name,
  parameters,
  status,
  result,
}: ToolCallCardProps) {
  const output = parsed(result);
  const { label, code } = describe(name, record(parameters), output.locator);
  // The calls the step ran, when its result lists them, such as a dropdown's two clicks.
  const calls = Array.isArray(output.calls) ? output.calls.map(String) : [code];
  const { state, error } = outcome(status, output);
  return (
    <div className="agent-step" data-state={state} data-testid="agent-step">
      <span
        className="agent-step-icon"
        role="img"
        aria-label={iconLabels[state]}
      >
        {icons[state]}
      </span>
      <div className="agent-step-body">
        <div className="agent-step-label">{label}</div>
        {calls.filter(Boolean).map((call, index) => (
          <code key={index} className="agent-step-code">
            await {call}
          </code>
        ))}
        {error && <div className="agent-step-error">{error}</div>}
      </div>
    </div>
  );
}
