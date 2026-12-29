import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { NextRequest } from "next/server"

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>()
  // Run background work immediately so the test can observe it
  return { ...actual, after: (task: () => unknown) => void task() }
})
vi.mock("@/lib/telegram/coordinator-chat", () => ({
  handleTelegramText: vi.fn().mockResolvedValue(undefined),
  handleTelegramDecision: vi.fn().mockResolvedValue(undefined),
}))

const { POST } = await import("./route")
const { handleTelegramText, handleTelegramDecision } = await import(
  "@/lib/telegram/coordinator-chat"
)

let nextUpdateId = 1

function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new NextRequest("http://localhost/api/telegram/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  )
}

function textUpdate(chatId: number, text: string, updateId = nextUpdateId++) {
  return { update_id: updateId, message: { message_id: 1, chat: { id: chatId }, text } }
}

describe("POST /api/telegram/webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("TELEGRAM_CHAT_ID", "42")
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("passes messages from the authorized chat to the coordinator", async () => {
    const response = await post(textUpdate(42, "  what's on today?  "))
    expect(response.status).toBe(200)
    expect(handleTelegramText).toHaveBeenCalledWith(42, "what's on today?")
  })

  it("ignores other chats", async () => {
    await post(textUpdate(99, "hi"))
    expect(handleTelegramText).not.toHaveBeenCalled()
  })

  it("handles a repeated update only once", async () => {
    const update = textUpdate(42, "hi")
    await post(update)
    await post(update)
    expect(handleTelegramText).toHaveBeenCalledTimes(1)
  })

  it("passes button taps to the decision handler", async () => {
    await post({
      update_id: nextUpdateId++,
      callback_query: {
        id: "cb1",
        data: "approve:toolu_1",
        message: { message_id: 7, chat: { id: 42 } },
      },
    })
    expect(handleTelegramDecision).toHaveBeenCalledWith(42, "cb1", "approve:toolu_1", 7)
  })

  it("answers 200 to updates it can't read", async () => {
    const response = await post({ nonsense: true })
    expect(response.status).toBe(200)
    expect(handleTelegramText).not.toHaveBeenCalled()
  })

  it("requires the webhook secret when one is configured", async () => {
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "s3cret")
    const rejected = await post(textUpdate(42, "hi"))
    expect(rejected.status).toBe(401)

    await post(textUpdate(42, "hi"), { "x-telegram-bot-api-secret-token": "s3cret" })
    expect(handleTelegramText).toHaveBeenCalledTimes(1)
  })
})
