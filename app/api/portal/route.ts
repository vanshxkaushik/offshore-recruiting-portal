import { NextResponse } from "next/server";
import { validActions, type Action, type Command } from "../../workflow";
import { PortalError } from "../../../lib/portal-errors";
import { requireSession } from "../../../lib/session";

const validId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(value);
const validText = (value: unknown): value is string => typeof value === "string" && value.length <= 1000;

function commandFrom(value: unknown): Command {
  if (!value || typeof value !== "object") throw new PortalError(400, "This request is incomplete.");
  const input = value as Record<string, unknown>;
  switch (input.kind) {
    case "readNotification":
      if (validId(input.jobId) && validId(input.candidateId) && typeof input.version === "number" && Number.isSafeInteger(input.version) && input.version > 0) {
        return { kind: "readNotification", jobId: input.jobId, candidateId: input.candidateId, version: input.version };
      }
      break;
    case "submit":
      if (Array.isArray(input.ids) && input.ids.length > 0 && input.ids.length <= 100 && input.ids.every(validId)) {
        return { kind: "submit", ids: [...new Set(input.ids)] };
      }
      break;
    case "note":
      if (validId(input.id) && validText(input.note) && input.note.trim() && validText(input.internalNote)) {
        return { kind: "note", id: input.id, note: input.note.trim(), internalNote: input.internalNote.trim() };
      }
      break;
    case "decision":
      if (validId(input.id) && validActions.includes(input.action as Action) && validText(input.message) && typeof input.version === "number" && Number.isSafeInteger(input.version) && input.version >= 0) {
        const action = input.action as Action;
        if ((action === "question" || action === "reply") && !input.message.trim()) break;
        return { kind: "decision", id: input.id, action, message: input.message.trim(), version: input.version };
      }
      break;
  }
  throw new PortalError(400, "Check the details and try again.");
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function errorResponse(error: unknown) {
  if (error instanceof PortalError) return json({ error: error.message }, error.status);
  console.error("Shortlist request failed", error);
  return json({ error: "The portal could not complete the request. Try again shortly." }, 500);
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const jobId = new URL(request.url).searchParams.get("jobId") ?? undefined;
    if (jobId !== undefined && !validId(jobId)) throw new PortalError(404, "This workspace could not be found.");
    const workspace = await session.read(jobId);
    if (!workspace) throw new PortalError(404, "This workspace could not be found.");
    return json(workspace);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.host;
    const protocol = process.env.VERCEL ? "https:" : url.protocol;
    if (origin && origin !== `${protocol}//${host}`) throw new PortalError(403, "Open the portal directly to save changes.");
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new PortalError(415, "Submit this action from the portal.");
    const session = await requireSession();
    const jobId = url.searchParams.get("jobId");
    if (!validId(jobId)) throw new PortalError(404, "This workspace could not be found.");
    const command = commandFrom(await request.json().catch(() => null));
    return json(await session.change(jobId, command));
  } catch (error) {
    return errorResponse(error);
  }
}
