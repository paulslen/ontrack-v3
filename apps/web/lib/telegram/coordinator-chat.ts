import type { ActionResult, AssistantClientContext } from "@tasktrove/types/assistant"
import type { DataFile } from "@tasktrove/types/data-file"
import { applyApprovedActions } from "@/lib/ai/assistant/apply-actions"
import { summarizeAction } from "@/lib/ai/assistant/action-summary"
import {
  createEmptyChat,
  loadAssistantChat,
  saveAssistantChat,
} from "@/lib/ai/assistant/chat-store"
import {
  getPendingActions,
  prepareTurn,
  releaseCoordinator,
  tryClaimCoordinator,
  type PendingAction,
  type TurnFailure,
  type TurnInput,
} from "@/lib/ai/assistant/coordinator"
import { buildSystemPrompt } from "@/lib/ai/assistant/prompt"
import { runAssistantTurn } from "@/lib/ai/assistant/run-turn"
import { answerCallbackQuery, removeInlineKeyboard, sendMessage, sendTypingAction } from "./client"
import { escapeHtml, markdownToTelegramHtml, splitIntoChunks } from "./format"

/** The user's time zone, so "today" in Telegram matches their day, not the server's */
const DEFAULT_TELEGRAM_TIME_ZONE = "America/New_York"

/** Longest a single Telegram turn may run before it is abandoned */
const TURN_TIMEOUT_MS = 3 * 60 * 1000

/** Telegram's typing indicator lasts ~5s, so it is refreshed a little sooner */
const TYPING_REFRESH_MS = 4000

const BUSY_TEXT = "Still working on your last message. Try again in a moment."

const HELP_TEXT = [
  "Just talk to me like you would in the app's assistant panel. For example:",
  "• What's on my to-do for today?",
  "• Send me the 5 tasks you think are top priority",
  "• Dentist Friday at 3pm",
  "• Remind me to call Mom tomorrow and buy milk",
  "",
  "I'll propose changes with Approve / Reject buttons.",
  "/clear starts a fresh conversation (also clears the app panel).",
].join("\n")

function getTelegramContext(): AssistantClientContext {
  const timeZone = process.env.TELEGRAM_TIME_ZONE || DEFAULT_TELEGRAM_TIME_ZONE
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date())
  return { today, timeZone }
}

function describeFailure(failure: TurnFailure): string {
  switch (failure.code) {
    case "ai-disabled":
      return "AI isn't enabled. Turn it on and add an API key in TaskTrove's settings."
    case "no-pending":
      return "Those proposals are no longer waiting."
    case "data-read":
    case "chat-read":
    case "chat-write":
    case "invalid":
      return `Something went wrong: ${failure.message}`
  }
}

/** Sends Claude's markdown reply, falling back to plain text if Telegram rejects the HTML */
async function sendReply(chatId: number, markdown: string): Promise<void> {
  for (const chunk of splitIntoChunks(markdown)) {
    const sent = await sendMessage(chatId, markdownToTelegramHtml(chunk), { html: true })
    if (sent === undefined) await sendMessage(chatId, chunk)
  }
}

function keepTyping(chatId: number): () => void {
  void sendTypingAction(chatId)
  const timer = setInterval(() => void sendTypingAction(chatId), TYPING_REFRESH_MS)
  return () => clearInterval(timer)
}

function decisionData(decision: "approve" | "reject", pending: PendingAction[]): string {
  const first = pending[0]
  return first ? `${decision}:${first.toolUseId}` : decision
}

async function sendProposals(
  chatId: number,
  pending: PendingAction[],
  fileData: DataFile,
): Promise<void> {
  const lines = pending.map(({ action }, index) => {
    const { title, details } = summarizeAction(action, {
      taskTitle: (id) => fileData.tasks.find((t) => t.id === id)?.title,
      projectName: (id) => fileData.projects.find((p) => p.id === id)?.name,
      labelName: (id) => fileData.labels.find((l) => l.id === id)?.name,
    })
    const icon = action.name === "create_task" ? "➕" : "✏️"
    const number = pending.length > 1 ? `${index + 1}. ` : ""
    const detailLine = details.length > 0 ? `\n    ${escapeHtml(details.join(" · "))}` : ""
    return `${number}${icon} <b>${escapeHtml(title)}</b>${detailLine}`
  })

  await sendMessage(chatId, lines.join("\n"), {
    html: true,
    replyMarkup: {
      inline_keyboard: [
        [
          {
            text: pending.length > 1 ? "✅ Approve all" : "✅ Approve",
            callback_data: decisionData("approve", pending),
          },
          { text: "❌ Reject", callback_data: decisionData("reject", pending) },
        ],
      ],
    },
  })
}

/**
 * Runs one coordinator turn and sends its reply, then any proposals, to Telegram.
 * Call only while holding the coordinator claim.
 */
async function runTurn(chatId: number, input: TurnInput): Promise<void> {
  const stopTyping = keepTyping(chatId)
  try {
    const prepared = await prepareTurn(input)
    if (!prepared.ok) {
      await sendMessage(chatId, describeFailure(prepared.failure))
      return
    }
    const { client, model, contextFile, chat, fileData } = prepared.turn
    const firstNewMessage = chat.messages.length
    const errors: string[] = []

    await runAssistantTurn({
      client,
      model,
      system: buildSystemPrompt(getTelegramContext(), contextFile, "telegram"),
      chat,
      emit: (event) => {
        if (event.type === "error") errors.push(event.message)
      },
      signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
    })
    stopTyping()

    // Each model step's text is its own block, so join them as paragraphs
    const reply = chat.messages
      .slice(firstNewMessage)
      .flatMap((message) =>
        message.role === "assistant"
          ? message.content.flatMap((block) => (block.type === "text" ? [block.text.trim()] : []))
          : [],
      )
      .filter((text) => text.length > 0)
      .join("\n\n")

    if (reply) await sendReply(chatId, reply)
    for (const error of errors) await sendMessage(chatId, `⚠️ ${error}`)

    const pending = getPendingActions(chat)
    if (pending.length > 0) await sendProposals(chatId, pending, fileData)
  } catch (error) {
    await sendMessage(
      chatId,
      `Something went wrong: ${error instanceof Error ? error.message : "unknown error"}`,
    )
  } finally {
    stopTyping()
  }
}

/** Handles a text message from the authorized chat */
export async function handleTelegramText(chatId: number, text: string): Promise<void> {
  const command = text.toLowerCase().split(/[\s@]/)[0]
  if (command === "/start" || command === "/help") {
    await sendMessage(chatId, HELP_TEXT)
    return
  }

  if (!tryClaimCoordinator()) {
    await sendMessage(chatId, BUSY_TEXT)
    return
  }
  try {
    if (command === "/clear") {
      const cleared = await saveAssistantChat(createEmptyChat())
      await sendMessage(chatId, cleared ? "Started a fresh conversation." : "Couldn't clear it.")
      return
    }
    await runTurn(chatId, { kind: "message", text })
  } finally {
    releaseCoordinator()
  }
}

const DECISION_PATTERN = /^(approve|reject):(.+)$/

/** Handles a tap on a proposal's Approve or Reject button */
export async function handleTelegramDecision(
  chatId: number,
  callbackQueryId: string,
  data: string,
  messageId: number,
): Promise<void> {
  const match = DECISION_PATTERN.exec(data)
  const decision = match?.[1]
  const firstToolUseId = match?.[2]
  if (!decision || !firstToolUseId) {
    await answerCallbackQuery(callbackQueryId)
    return
  }

  if (!tryClaimCoordinator()) {
    await answerCallbackQuery(callbackQueryId, BUSY_TEXT)
    return
  }
  try {
    const chat = await loadAssistantChat()
    const pending = chat ? getPendingActions(chat) : []
    // The buttons belong to an older set of proposals that was already decided
    if (pending[0]?.toolUseId !== firstToolUseId) {
      await answerCallbackQuery(callbackQueryId, "Those proposals are no longer waiting.")
      await removeInlineKeyboard(chatId, messageId)
      return
    }

    await answerCallbackQuery(callbackQueryId, decision === "approve" ? "Applying…" : "Rejected")
    await removeInlineKeyboard(chatId, messageId)

    const results: ActionResult[] =
      decision === "approve"
        ? await applyApprovedActions(pending)
        : pending.map(({ toolUseId }) => ({ toolUseId, status: "rejected", message: "" }))

    await runTurn(chatId, { kind: "decisions", results })
  } finally {
    releaseCoordinator()
  }
}
