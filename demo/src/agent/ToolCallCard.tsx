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

const icons = {
  running: {
    text: "…",
    label: "Running",
    className: "bg-muted text-muted-foreground",
  },
  done: { text: "✓", label: "Done", className: "bg-green-50 text-green-700" },
  failed: { text: "✕", label: "Failed", className: "bg-red-50 text-red-600" },
};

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
  const icon = icons[state];
  return (
    <div
      className="bg-card my-1.5 flex gap-2.5 rounded-md border px-3 py-2.5 text-[13px] shadow-xs"
      data-testid="agent-step"
    >
      <span
        className={`mt-px grid size-[18px] flex-none place-items-center rounded-full text-[11px] font-bold ${icon.className}`}
        role="img"
        aria-label={icon.label}
      >
        {icon.text}
      </span>
      <div className="min-w-0">
        <div className="font-medium">{label(name, record(parameters))}</div>
        {calls.map((call, index) => (
          <code
            key={index}
            className="text-muted-foreground mt-0.5 block font-mono text-[11.5px] break-words"
          >
            await {call}
          </code>
        ))}
        {state === "failed" && (
          <div className="text-red-600">{String(output.error)}</div>
        )}
      </div>
    </div>
  );
}
