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

/** What a step does, and the Playwright Lite call it ran. */
function describe(name: string, args: Record<string, unknown>) {
  const target = `page.getByRef(${quote(args.ref)})`;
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
        code: `${target}.fill(${quote(args.text)})`,
      };
    case "check":
      return { label: `Tick ${args.element}`, code: `${target}.check()` };
    case "uncheck":
      return { label: `Untick ${args.element}`, code: `${target}.uncheck()` };
    case "select_option":
      return {
        label: `Choose ${quote(args.option)} in ${args.element}`,
        code: `${target}.selectOption({ label: ${quote(args.option)} })`,
      };
    default:
      return { label: name, code: "" };
  }
}

function outcome(status: ToolCallCardProps["status"], result?: string) {
  if (status !== "complete") return { state: "running" as const };
  try {
    const parsed = record(JSON.parse(result ?? ""));
    if (parsed.ok === false)
      return { state: "failed" as const, error: String(parsed.error) };
  } catch {
    // A result that is not JSON still finished.
  }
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
  const { label, code } = describe(name, record(parameters));
  const { state, error } = outcome(status, result);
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
        {code && <code className="agent-step-code">await {code}</code>}
        {error && <div className="agent-step-error">{error}</div>}
      </div>
    </div>
  );
}
