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

/** What a step does, in words. */
function label(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "read_page":
      return args.intent === "show"
        ? "Read the page, to show you"
        : args.intent === "do"
          ? "Read the page, to do it"
          : "Read the page";
    case "go_to":
      return `Follow ${args.element}`;
    case "point_at":
      return `Point at ${args.element}`;
    case "click":
      return `Click ${args.element}`;
    case "fill":
      return `Type ${quote(args.text)} into ${args.element}`;
    case "check":
      return `Tick ${args.element}`;
    case "uncheck":
      return `Untick ${args.element}`;
    case "select_option":
      // Without an option, the step only opens the dropdown to read its options.
      return args.option === undefined
        ? `Open ${args.element}`
        : `Choose ${quote(args.option)} in ${args.element}`;
    default:
      return name;
  }
}

function parsed(result: string | undefined) {
  try {
    return record(JSON.parse(result ?? ""));
  } catch {
    return {};
  }
}

const icons = { running: "…", done: "✓", failed: "✕" };
const iconLabels = { running: "Running", done: "Done", failed: "Failed" };

/** One step the agent took: what it did, the Playwright Lite calls it made, and how it went. */
export function ToolCallCard({
  name,
  parameters,
  status,
  result,
}: ToolCallCardProps) {
  const output = parsed(result);
  const state =
    status !== "complete" ? "running" : output.ok === false ? "failed" : "done";
  const calls = Array.isArray(output.calls) ? output.calls.map(String) : [];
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
        <div className="agent-step-label">
          {label(name, record(parameters))}
        </div>
        {calls.map((call, index) => (
          <code key={index} className="agent-step-code">
            await {call}
          </code>
        ))}
        {state === "failed" && (
          <div className="agent-step-error">{String(output.error)}</div>
        )}
      </div>
    </div>
  );
}
