import { NextResponse } from "next/server"
import {
  AssistantRequestSchema,
  type AssistantStreamEvent,
  type AssistantTranscriptResponse,
} from "@tasktrove/types/assistant"
import { ApiErrorCode } from "@tasktrove/types/api-errors"
import type { ErrorResponse } from "@tasktrove/types/api-responses"
import { validateRequestBody, createErrorResponse } from "@/lib/utils/validation"
import { withApiLogging, type EnhancedRequest } from "@/lib/middleware/api-logger"
import { withAuthentication } from "@/lib/middleware/auth"
import { withApiVersion } from "@/lib/middleware/api-version"
import {
  createEmptyChat,
  loadAssistantChat,
  saveAssistantChat,
} from "@/lib/ai/assistant/chat-store"
import {
  isCoordinatorBusy,
  prepareTurn,
  releaseCoordinator,
  tryClaimCoordinator,
  type TurnFailure,
} from "@/lib/ai/assistant/coordinator"
import { buildSystemPrompt } from "@/lib/ai/assistant/prompt"
import { runAssistantTurn } from "@/lib/ai/assistant/run-turn"
import { buildTranscript } from "@/lib/ai/assistant/transcript"

function busyResponse(): NextResponse<ErrorResponse> {
  return createErrorResponse(
    "Assistant is busy",
    "The assistant is still working on the previous message",
    409,
    ApiErrorCode.RESOURCE_CONFLICT,
  )
}

function chatReadError(): NextResponse<ErrorResponse> {
  return createErrorResponse(
    "Failed to read assistant chat",
    "File reading or validation failed",
    500,
    ApiErrorCode.DATA_FILE_READ_ERROR,
  )
}

function turnFailureResponse(failure: TurnFailure): NextResponse<unknown | ErrorResponse> {
  switch (failure.code) {
    case "data-read":
      return createErrorResponse(
        failure.message,
        "File reading or validation failed",
        500,
        ApiErrorCode.DATA_FILE_READ_ERROR,
      )
    case "chat-read":
      return chatReadError()
    case "chat-write":
      return createErrorResponse(
        failure.message,
        "File writing failed",
        500,
        ApiErrorCode.DATA_FILE_WRITE_ERROR,
      )
    case "ai-disabled":
      return NextResponse.json({ error: failure.message }, { status: 403 })
    case "invalid":
      return NextResponse.json({ error: failure.message }, { status: 400 })
    case "no-pending":
      return NextResponse.json({ error: failure.message }, { status: 409 })
  }
}

/**
 * GET /api/v1/ai/assistant
 *
 * Returns the master assistant conversation as display items.
 */
async function getTranscript(): Promise<NextResponse<AssistantTranscriptResponse | ErrorResponse>> {
  const chat = await loadAssistantChat()
  if (!chat) return chatReadError()
  return NextResponse.json<AssistantTranscriptResponse>({ items: buildTranscript(chat) })
}

/**
 * POST /api/v1/ai/assistant
 *
 * Sends a user message, or the user's decisions on pending proposals, and streams
 * the assistant's work back as newline-delimited JSON events.
 */
async function postToAssistant(
  request: EnhancedRequest,
): Promise<NextResponse<unknown | ErrorResponse>> {
  const validation = await validateRequestBody(request, AssistantRequestSchema)
  if (!validation.success) return validation.error
  const body = validation.data

  if (!tryClaimCoordinator()) return busyResponse()
  let streamStarted = false

  try {
    const prepared = await prepareTurn(
      body.kind === "message"
        ? { kind: "message", text: body.text }
        : { kind: "decisions", results: body.results },
    )
    if (!prepared.ok) return turnFailureResponse(prepared.failure)
    const { client, model, contextFile, chat } = prepared.turn
    const system = buildSystemPrompt(body.context, contextFile, "app")
    const abortController = new AbortController()
    const encoder = new TextEncoder()

    const readable = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: AssistantStreamEvent): void => {
          // The client went away; enqueueing on a cancelled stream would throw
          if (abortController.signal.aborted) return
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        }
        try {
          await runAssistantTurn({
            client,
            model,
            system,
            chat,
            emit,
            signal: abortController.signal,
          })
        } catch (err) {
          if (!abortController.signal.aborted) {
            emit({ type: "error", message: err instanceof Error ? err.message : "Unknown error" })
          }
        } finally {
          releaseCoordinator()
          if (!abortController.signal.aborted) {
            emit({ type: "done" })
            controller.close()
          }
        }
      },
      cancel() {
        abortController.abort()
      },
    })

    streamStarted = true
    return new NextResponse(readable, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } finally {
    if (!streamStarted) releaseCoordinator()
  }
}

/**
 * DELETE /api/v1/ai/assistant
 *
 * Clears the master assistant conversation.
 */
async function clearConversation(): Promise<NextResponse<{ success: true } | ErrorResponse>> {
  if (isCoordinatorBusy()) return busyResponse()
  if (!(await saveAssistantChat(createEmptyChat()))) {
    return createErrorResponse(
      "Failed to clear assistant chat",
      "File writing failed",
      500,
      ApiErrorCode.DATA_FILE_WRITE_ERROR,
    )
  }
  return NextResponse.json({ success: true })
}

export const GET = withApiVersion(
  withAuthentication(
    withApiLogging(getTranscript, {
      endpoint: "/api/v1/ai/assistant",
      module: "api-v1-ai-assistant",
    }),
  ),
)

export const POST = withApiVersion(
  withAuthentication(
    withApiLogging(postToAssistant, {
      endpoint: "/api/v1/ai/assistant",
      module: "api-v1-ai-assistant",
    }),
  ),
)

export const DELETE = withApiVersion(
  withAuthentication(
    withApiLogging(clearConversation, {
      endpoint: "/api/v1/ai/assistant",
      module: "api-v1-ai-assistant",
    }),
  ),
)
