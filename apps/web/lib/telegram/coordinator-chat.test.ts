import { describe, it, expect, vi, beforeEach } from "vitest"
import type { AssistantChatFile } from "@tasktrove/types/assistant"
import { DEFAULT_EMPTY_DATA_FILE } from "@tasktrove/types/defaults"
import { TEST_TASK_ID_1 } from "@tasktrove/types/test-constants"
import type { PreparedTurn } from "@/lib/ai/assistant/coordinator"

vi.mock("./client", () => ({
  sendMessage: vi.fn().mockResolvedValue(1),
  sendTypingAction: vi.fn().mockResolvedValue(undefined),
  answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
  removeInlineKeyboard: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("@/lib/ai/assistant/run-turn", () => ({ runAssistantTurn: vi.fn() }))
vi.mock("@/lib/ai/assistant/apply-actions", () => ({ applyApprovedActions: vi.fn() }))
vi.mock("@/lib/ai/assistant/chat-store", () => ({
  createEmptyChat: () => ({ messages: [], actionStatuses: {}, pendingResults: {} }),
  loadAssistantChat: vi.fn(),
  saveAssistantChat: vi.fn().mockResolvedValue(true),
}))
vi.mock("@/lib/ai/assistant/coordinator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/assistant/coordinator")>()
  return { ...actual, prepareTurn: vi.fn() }
})

const client = await import("./client")
const { runAssistantTurn } = await import("@/lib/ai/assistant/run-turn")
const { applyApprovedActions } = await import("@/lib/ai/assistant/apply-actions")
const { loadAssistantChat, saveAssistantChat } = await import("@/lib/ai/assistant/chat-store")
const { prepareTurn, isCoordinatorBusy, tryClaimCoordinator, releaseCoordinator } = await import(
  "@/lib/ai/assistant/coordinator"
)
const { handleTelegramText, handleTelegramDecision } = await import("./coordinator-chat")

const CHAT_ID = 42

function emptyChat(): AssistantChatFile {
  return { messages: [], actionStatuses: {}, pendingResults: {} }
}

function preparedTurn(chat: AssistantChatFile): { ok: true; turn: PreparedTurn } {
  return {
    ok: true,
    turn: {
      // The client is only passed through to the mocked runAssistantTurn
      client: Object.create(null),
      model: "claude-test",
      contextFile: "",
      chat,
      fileData: {
        ...DEFAULT_EMPTY_DATA_FILE,
        tasks: [
          {
            id: TEST_TASK_ID_1,
            title: "Buy milk",
            completed: false,
            priority: 4,
            labels: [],
            subtasks: [],
            comments: [],
            createdAt: new Date(),
            recurringMode: "dueDate",
          },
        ],
      },
    },
  }
}

/** Makes the mocked model reply with text and, optionally, pending proposals */
function replyWith(text: string, proposals: { id: string; title: string }[] = []): void {
  vi.mocked(runAssistantTurn).mockImplementation(async ({ chat }) => {
    chat.messages.push({
      role: "assistant",
      content: [
        { type: "text", text },
        ...proposals.map(({ id, title }) => ({
          type: "tool_use" as const,
          id,
          name: "create_task",
          input: { title },
        })),
      ],
    })
  })
}

function sentTexts(): string[] {
  return vi.mocked(client.sendMessage).mock.calls.map(([, text]) => text)
}

describe("handleTelegramText", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    releaseCoordinator()
  })

  it("answers /help without calling the model", async () => {
    await handleTelegramText(CHAT_ID, "/help")
    expect(sentTexts()[0]).toContain("Just talk to me")
    expect(prepareTurn).not.toHaveBeenCalled()
  })

  it("sends the coordinator's reply as Telegram HTML and releases the conversation", async () => {
    const chat = emptyChat()
    vi.mocked(prepareTurn).mockResolvedValue(preparedTurn(chat))
    replyWith("Today:\n- **Buy milk**")

    await handleTelegramText(CHAT_ID, "what's on my to do for today")

    expect(prepareTurn).toHaveBeenCalledWith({
      kind: "message",
      text: "what's on my to do for today",
    })
    expect(vi.mocked(client.sendMessage)).toHaveBeenCalledWith(
      CHAT_ID,
      "Today:\n• <b>Buy milk</b>",
      { html: true },
    )
    expect(isCoordinatorBusy()).toBe(false)
  })

  it("follows the reply with proposals and Approve / Reject buttons", async () => {
    const chat = emptyChat()
    vi.mocked(prepareTurn).mockResolvedValue(preparedTurn(chat))
    replyWith("Adding these.", [
      { id: "toolu_1", title: "Call Mom" },
      { id: "toolu_2", title: "Dentist" },
    ])

    await handleTelegramText(CHAT_ID, "call mom and book dentist")

    const proposalCall = vi.mocked(client.sendMessage).mock.calls.at(-1)
    expect(proposalCall?.[1]).toContain("1. ➕ <b>Call Mom</b>")
    expect(proposalCall?.[1]).toContain("2. ➕ <b>Dentist</b>")
    expect(proposalCall?.[2]?.replyMarkup?.inline_keyboard[0]).toEqual([
      { text: "✅ Approve all", callback_data: "approve:toolu_1" },
      { text: "❌ Reject", callback_data: "reject:toolu_1" },
    ])
  })

  it("explains when AI is turned off", async () => {
    vi.mocked(prepareTurn).mockResolvedValue({
      ok: false,
      failure: { code: "ai-disabled", message: "off" },
    })
    await handleTelegramText(CHAT_ID, "hi")
    expect(sentTexts()[0]).toContain("AI isn't enabled")
  })

  it("turns the message away while another reply is running", async () => {
    tryClaimCoordinator()
    await handleTelegramText(CHAT_ID, "hi")
    expect(sentTexts()[0]).toContain("Still working")
    expect(prepareTurn).not.toHaveBeenCalled()
  })

  it("/clear empties the shared conversation", async () => {
    await handleTelegramText(CHAT_ID, "/clear")
    expect(saveAssistantChat).toHaveBeenCalledWith({
      messages: [],
      actionStatuses: {},
      pendingResults: {},
    })
    expect(sentTexts()[0]).toBe("Started a fresh conversation.")
  })
})

describe("handleTelegramDecision", () => {
  function chatWithPending(): AssistantChatFile {
    return {
      messages: [
        { role: "user", content: [{ type: "text", text: "call mom" }] },
        {
          role: "assistant",
          content: [
            { type: "tool_use", id: "toolu_1", name: "create_task", input: { title: "Call Mom" } },
          ],
        },
      ],
      actionStatuses: {},
      pendingResults: {},
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    releaseCoordinator()
  })

  it("applies approved proposals on the server and tells the coordinator", async () => {
    vi.mocked(loadAssistantChat).mockResolvedValue(chatWithPending())
    vi.mocked(applyApprovedActions).mockResolvedValue([
      { toolUseId: "toolu_1", status: "approved", message: "Created task." },
    ])
    vi.mocked(prepareTurn).mockResolvedValue(preparedTurn(emptyChat()))
    replyWith("Done, added Call Mom.")

    await handleTelegramDecision(CHAT_ID, "cb1", "approve:toolu_1", 7)

    expect(client.removeInlineKeyboard).toHaveBeenCalledWith(CHAT_ID, 7)
    expect(applyApprovedActions).toHaveBeenCalledWith([
      { toolUseId: "toolu_1", action: { name: "create_task", input: { title: "Call Mom" } } },
    ])
    expect(prepareTurn).toHaveBeenCalledWith({
      kind: "decisions",
      results: [{ toolUseId: "toolu_1", status: "approved", message: "Created task." }],
    })
    expect(sentTexts()).toContain("Done, added Call Mom.")
    expect(isCoordinatorBusy()).toBe(false)
  })

  it("rejects without touching the data", async () => {
    vi.mocked(loadAssistantChat).mockResolvedValue(chatWithPending())
    vi.mocked(prepareTurn).mockResolvedValue(preparedTurn(emptyChat()))
    replyWith("OK, skipped.")

    await handleTelegramDecision(CHAT_ID, "cb1", "reject:toolu_1", 7)

    expect(applyApprovedActions).not.toHaveBeenCalled()
    expect(prepareTurn).toHaveBeenCalledWith({
      kind: "decisions",
      results: [{ toolUseId: "toolu_1", status: "rejected", message: "" }],
    })
  })

  it("ignores buttons from proposals that are no longer pending", async () => {
    vi.mocked(loadAssistantChat).mockResolvedValue(chatWithPending())

    await handleTelegramDecision(CHAT_ID, "cb1", "approve:toolu_old", 7)

    expect(client.answerCallbackQuery).toHaveBeenCalledWith(
      "cb1",
      "Those proposals are no longer waiting.",
    )
    expect(client.removeInlineKeyboard).toHaveBeenCalledWith(CHAT_ID, 7)
    expect(applyApprovedActions).not.toHaveBeenCalled()
    expect(prepareTurn).not.toHaveBeenCalled()
  })
})
