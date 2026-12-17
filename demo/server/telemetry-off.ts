// CopilotKit's runtime reports usage to CopilotKit unless this is set, and it
// reads it once, when its module first loads. Import this module before any
// module that imports @copilotkit/runtime. Nothing from the demo leaves the
// runtime except its Jev calls.
process.env.COPILOTKIT_TELEMETRY_DISABLED = "true";
