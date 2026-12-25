import { pipeUIMessageStreamToResponse } from "ai";
import * as genieRuntime from "../agent/runtime.js";

function runtimeOf(req) {
  return req.app.locals.genieRuntime;
}

/** GET /api/genie/status - non-secret provider configuration status. */
export function genieStatus(req, res) {
  res.json(runtimeOf(req).status());
}

/** POST /api/genie/chat - authenticated streaming chat with the MCP-backed agent. */
export async function genieChat(req, res) {
  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) abortController.abort();
  };
  res.once("close", onClose);

  try {
    const stream = await runtimeOf(req).chat({
      userId: req.auth.user.id,
      profile: req.auth.profile,
      token: req.auth.token,
      conversationId: req.validated.body.conversationId,
      messages: req.validated.body.messages,
      abortSignal: abortController.signal,
    });
    await pipeUIMessageStreamToResponse({ response: res, stream });
  } catch (error) {
    res.off("close", onClose);
    if (!res.headersSent) throw error;
    if (!res.writableEnded) res.end();
  }
}

/** POST /api/genie/confirm - explicit user confirmation; calls MCP place_order. */
export async function genieConfirm(req, res) {
  const result = await runtimeOf(req).confirm({
    userId: req.auth.user.id,
    conversationId: req.validated.body.conversationId,
    token: req.auth.token,
    approvedOverLimit: req.validated.body.approvedOverLimit === true,
  });
  res.json(result);
}

export { runtimeOf as _runtimeOf };
