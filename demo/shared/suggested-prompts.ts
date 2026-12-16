/**
 * The chat's suggested prompts. Each runs a fixed script on the runtime
 * (`server/scripts.ts`) instead of asking Jev, so it costs nothing and works
 * when the live agent is off. Text a prompt types is a preset value, quoted in
 * its message, and its `preset` says so in the chat.
 */
export const suggestedPrompts = [
  { message: "Show me the Projects page" },
  { message: 'Add a task "Buy milk"', preset: "Buy milk" },
  { message: "Turn on email notifications" },
  { message: "Switch to the dark theme" },
] as const satisfies readonly { message: string; preset?: string }[];

export type SuggestedMessage = (typeof suggestedPrompts)[number]["message"];

export function isSuggestedMessage(
  message: string
): message is SuggestedMessage {
  return suggestedPrompts.some((prompt) => prompt.message === message);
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
