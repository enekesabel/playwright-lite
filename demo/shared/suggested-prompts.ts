/**
 * The chat's suggested prompts, its things to try. Each runs a fixed script on
 * the runtime (`server/scripts.ts`) instead of asking Jev, so it costs nothing
 * and works when the live agent is off. Text a prompt types is quoted in its
 * message, as a visitor's would be.
 */
export const suggestedPrompts = [
  "Show me where to create a project",
  "Open the Garden project",
  'Add "Call the bank" to Work',
  "Mark the dentist task done",
  "Hide the done tasks",
  "Switch to the dark theme",
] as const;

export type SuggestedMessage = (typeof suggestedPrompts)[number];

export function isSuggestedMessage(
  message: string
): message is SuggestedMessage {
  return (suggestedPrompts as readonly string[]).includes(message);
}

/**
 * The text a message asks to type: what it puts in double quotes, straight or
 * curly. Jev never writes text, so this is the only text the agent types.
 */
export function quotedValues(message: string): string[] {
  return [...message.matchAll(/"([^"]+)"|“([^”]+)”/g)].map(
    (match) => match[1] ?? match[2]
  );
}
