import Anthropic from "@anthropic-ai/sdk"
import type { ActionResult, AssistantAction, AssistantChatFile } from "@tasktrove/types/assistant"
import type { DataFile } from "@tasktrove/types/data-file"
import { safeReadDataFile } from "@/lib/utils/safe-file-operations"
import { loadAssistantChat, saveAssistantChat } from "./chat-store"
import { resolvePendingTurn } from "./run-turn"
import { buildTranscript, getPendingTurn } from "./transcript"

/**
 * One conversation, one writer: the app panel and Telegram share the coordinator
 * chat, so a request that would change it while a reply is still running is
 * turned away rather than interleaved.
 */
let isBusy = false

/** Claims the conversation; false if another reply is still running */
export function tryClaimCoordinator(): boolean {
  if (isBusy) return false
  isBusy = true
  return true
}

export function releaseCoordinator(): void {
  isBusy = false
}

export function isCoordinatorBusy(): boolean {
  return isBusy
}

export type TurnInput =
  | { kind: "message"; text: string }
  | { kind: "decisions"; results: ActionResult[] }

export type TurnFailureCode =
  | "data-read"
  | "ai-disabled"
  | "chat-read"
  | "invalid"
  | "no-pending"
  | "chat-write"

export interface TurnFailure {
  code: TurnFailureCode
  message: string
}

export interface PreparedTurn {
  client: Anthropic
  model: string
  contextFile: string
  chat: AssistantChatFile
  fileData: DataFile
}

/**
 * Adds the user's message, or their decisions on pending proposals, to the saved
 * conversation and returns what's needed to run Claude's reply.
 * Call only while holding the coordinator claim.
 */
export async function prepareTurn(
  input: TurnInput,
): Promise<{ ok: true; turn: PreparedTurn } | { ok: false; failure: TurnFailure }> {
  const fail = (code: TurnFailureCode, message: string) =>
    ({ ok: false, failure: { code, message } }) as const

  const fileData = await safeReadDataFile()
  if (!fileData) return fail("data-read", "Failed to read data file")

  const aiSettings = fileData.settings.ai
  if (!aiSettings.enabled || !aiSettings.apiKey) {
    return fail("ai-disabled", "AI is not enabled or no API key is configured")
  }

  const chat = await loadAssistantChat()
  if (!chat) return fail("chat-read", "Failed to read assistant chat")

  if (input.kind === "message") {
    const resolved = resolvePendingTurn(chat, fileData, "new-message")
    if (!resolved.ok) return fail("invalid", resolved.error)
    chat.messages.push({
      role: "user",
      content: [...resolved.results, { type: "text", text: input.text }],
    })
  } else {
    if (!getPendingTurn(chat)) return fail("no-pending", "No proposals are waiting")
    const decisions = new Map(input.results.map((result) => [result.toolUseId, result]))
    const resolved = resolvePendingTurn(chat, fileData, decisions)
    if (!resolved.ok) return fail("invalid", resolved.error)
    chat.messages.push({ role: "user", content: resolved.results })
  }

  if (!(await saveAssistantChat(chat))) return fail("chat-write", "Failed to save assistant chat")

  return {
    ok: true,
    turn: {
      client: new Anthropic({ apiKey: aiSettings.apiKey }),
      model: aiSettings.model,
      contextFile: aiSettings.contextFile,
      chat,
      fileData,
    },
  }
}

export interface PendingAction {
  toolUseId: string
  action: AssistantAction
}

/** The proposals waiting for the user's decision, in the order Claude made them */
export function getPendingActions(chat: AssistantChatFile): PendingAction[] {
  return buildTranscript(chat).flatMap((item) =>
    item.kind === "action" && item.status === "pending"
      ? [{ toolUseId: item.toolUseId, action: item.action }]
      : [],
  )
}
