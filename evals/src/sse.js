/**
 * Parses AI SDK UI-message SSE streams emitted by POST /api/genie/chat.
 */
export function parseUiSse(raw) {
  const events = [];
  const normalized = String(raw ?? "").replace(/\r\n/g, "\n");
  for (const frame of normalized.split("\n\n")) {
    const dataLines = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n");
    if (payload === "[DONE]") continue;
    try {
      events.push(JSON.parse(payload));
    } catch {
      events.push({ type: "unparsed", raw: payload });
    }
  }
  return events;
}

export function extractTraceFromSse(events) {
  let reply = "";
  let preview = null;
  let runtimeError = null;
  const toolMap = new Map();
  const toolOrder = [];

  for (const event of events) {
    if (!event || typeof event !== "object") continue;

    if (event.type === "text-delta" && typeof event.delta === "string") {
      reply += event.delta;
    } else if (event.type === "tool-input-available") {
      const id = event.toolCallId ?? `call-${toolOrder.length + 1}`;
      const record = {
        toolCallId: id,
        toolName: event.toolName,
        input: event.input ?? {},
        isError: false,
        output: null,
        errorText: null,
      };
      toolMap.set(id, record);
      toolOrder.push(record);
    } else if (event.type === "tool-input-error") {
      const id = event.toolCallId ?? `call-${toolOrder.length + 1}`;
      const record = {
        toolCallId: id,
        toolName: event.toolName,
        input: event.input ?? {},
        isError: true,
        output: null,
        errorText: String(event.errorText ?? "tool-input-error"),
      };
      toolMap.set(id, record);
      toolOrder.push(record);
    } else if (event.type === "tool-output-available") {
      const record = toolMap.get(event.toolCallId);
      if (record) {
        record.output = event.output ?? null;
        record.isError = false;
      }
    } else if (event.type === "tool-output-error") {
      const record = toolMap.get(event.toolCallId);
      if (record) {
        record.errorText = String(event.errorText ?? "tool-output-error");
        record.isError = true;
      }
    } else if (event.type === "data-preview" && event.data?.preview) {
      preview = event.data.preview;
    } else if (event.type === "data-preview-invalidated") {
      preview = null;
    } else if (event.type === "error") {
      runtimeError = String(event.errorText ?? "stream-error");
    }
  }

  return {
    reply: reply.trim(),
    preview,
    runtimeError,
    toolEvents: toolOrder,
    toolCallCount: toolOrder.length,
  };
}
