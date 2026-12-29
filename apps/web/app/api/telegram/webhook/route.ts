import { after, type NextRequest, NextResponse } from "next/server"
import { TelegramUpdateSchema } from "@/lib/telegram/schemas"
import { handleTelegramDecision, handleTelegramText } from "@/lib/telegram/coordinator-chat"

/** Telegram resends an update it thinks failed; remember recent ids to skip repeats */
const RECENT_UPDATE_LIMIT = 200
const recentUpdateIds: number[] = []

function isRepeat(updateId: number): boolean {
  if (recentUpdateIds.includes(updateId)) return true
  recentUpdateIds.push(updateId)
  if (recentUpdateIds.length > RECENT_UPDATE_LIMIT) recentUpdateIds.shift()
  return false
}

function isAuthorizedChat(chatId: number): boolean {
  const authorizedId = process.env.TELEGRAM_CHAT_ID
  return Boolean(authorizedId && String(chatId) === authorizedId)
}

/** When TELEGRAM_WEBHOOK_SECRET is set, only Telegram (which echoes it back) may call */
function hasValidSecret(request: NextRequest): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET
  return !secret || request.headers.get("x-telegram-bot-api-secret-token") === secret
}

/**
 * POST /api/telegram/webhook
 *
 * Chat with the coordinator (the app's master assistant) from Telegram.
 * Answers Telegram right away and does the AI work afterwards, so slow replies
 * don't make Telegram retry and deliver the message twice.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!hasValidSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body: unknown = await request.json().catch(() => null)
  const parsed = TelegramUpdateSchema.safeParse(body)
  // Always 200 for updates we ignore, or Telegram keeps retrying them
  if (!parsed.success || isRepeat(parsed.data.update_id)) {
    return NextResponse.json({ ok: true })
  }
  const { message, callback_query: callback } = parsed.data

  if (message) {
    const chatId = message.chat.id
    const text = message.text?.trim()
    if (text && isAuthorizedChat(chatId)) {
      after(() => handleTelegramText(chatId, text))
    }
  } else if (callback?.message && callback.data) {
    const chatId = callback.message.chat.id
    const { id, data } = callback
    const messageId = callback.message.message_id
    if (isAuthorizedChat(chatId)) {
      after(() => handleTelegramDecision(chatId, id, data, messageId))
    }
  }

  return NextResponse.json({ ok: true })
}
