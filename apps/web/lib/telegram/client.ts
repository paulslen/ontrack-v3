import { z } from "zod"

const TelegramResponseSchema = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  description: z.string().optional(),
})

const SentMessageSchema = z.object({ message_id: z.number() })

export interface InlineKeyboardButton {
  text: string
  callback_data: string
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][]
}

/** Calls a Bot API method; returns its result, or undefined after logging the failure */
async function callTelegram(method: string, payload: Record<string, unknown>): Promise<unknown> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) {
    console.error("TELEGRAM_BOT_TOKEN is not set")
    return undefined
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const parsed = TelegramResponseSchema.safeParse(await response.json())
    if (!parsed.success || !parsed.data.ok) {
      const reason = parsed.success ? parsed.data.description : "unreadable response"
      console.error(`Telegram ${method} failed:`, reason)
      return undefined
    }
    return parsed.data.result
  } catch (error) {
    console.error(`Telegram ${method} failed:`, error)
    return undefined
  }
}

interface SendMessageOptions {
  /** Send as Telegram HTML; the caller must have escaped the text */
  html?: boolean
  replyMarkup?: InlineKeyboardMarkup
}

/** Sends a message; returns its id, or undefined if it couldn't be sent */
export async function sendMessage(
  chatId: number,
  text: string,
  options: SendMessageOptions = {},
): Promise<number | undefined> {
  const result = await callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    ...(options.html && { parse_mode: "HTML" }),
    ...(options.replyMarkup && { reply_markup: options.replyMarkup }),
  })
  const sent = SentMessageSchema.safeParse(result)
  return sent.success ? sent.data.message_id : undefined
}

/** Shows "typing…" in the chat for about five seconds */
export async function sendTypingAction(chatId: number): Promise<void> {
  await callTelegram("sendChatAction", { chat_id: chatId, action: "typing" })
}

/** Acknowledges a button tap, optionally with a short toast */
export async function answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
  await callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text && { text }),
  })
}

/** Removes the buttons under a message */
export async function removeInlineKeyboard(chatId: number, messageId: number): Promise<void> {
  await callTelegram("editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: [] },
  })
}
