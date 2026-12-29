import { describe, it, expect, vi, beforeEach } from "vitest"
import { format } from "date-fns"
import type { Project, Task } from "@tasktrove/types/core"
import type { DataFile } from "@tasktrove/types/data-file"
import { DEFAULT_EMPTY_DATA_FILE } from "@tasktrove/types/defaults"
import { INBOX_PROJECT_ID } from "@tasktrove/types/constants"
import {
  TEST_GROUP_ID_1,
  TEST_GROUP_ID_2,
  TEST_PROJECT_ID_1,
  TEST_PROJECT_ID_2,
  TEST_TASK_ID_1,
  TEST_TASK_ID_2,
  TEST_TASK_ID_3,
} from "@tasktrove/types/test-constants"
import { applyActionsToData, applyApprovedActions } from "./apply-actions"

vi.mock("@/lib/utils/safe-file-operations", () => ({
  safeReadDataFile: vi.fn(),
  safeWriteDataFile: vi.fn(),
}))

const { safeReadDataFile, safeWriteDataFile } = await import("@/lib/utils/safe-file-operations")

function makeProject(id: Project["id"], sectionId: Project["sections"][number]["id"]): Project {
  return {
    id,
    name: id === TEST_PROJECT_ID_1 ? "Work" : "Home",
    color: "#000000",
    sections: [
      {
        id: sectionId,
        name: "Default",
        color: "#000000",
        type: "section",
        items: [],
        isDefault: true,
      },
    ],
  }
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: TEST_TASK_ID_1,
    title: "Existing task",
    completed: false,
    priority: 4,
    labels: [],
    subtasks: [],
    comments: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    recurringMode: "dueDate",
    projectId: TEST_PROJECT_ID_1,
    ...overrides,
  }
}

function makeData(tasks: Task[] = []): DataFile {
  const work = makeProject(TEST_PROJECT_ID_1, TEST_GROUP_ID_1)
  const home = makeProject(TEST_PROJECT_ID_2, TEST_GROUP_ID_2)
  const firstSection = work.sections[0]
  if (firstSection) firstSection.items = tasks.map((t) => t.id)
  return { ...DEFAULT_EMPTY_DATA_FILE, tasks, projects: [work, home] }
}

function sectionItems(data: DataFile, projectId: Project["id"]): string[] {
  return data.projects.find((p) => p.id === projectId)?.sections[0]?.items ?? []
}

describe("applyActionsToData", () => {
  it("creates a task with parsed dates and places it in the project's default section", () => {
    const { data, results } = applyActionsToData(makeData(), [
      {
        toolUseId: "t1",
        action: {
          name: "create_task",
          input: {
            title: "Call Mom",
            dueDate: "2026-12-30",
            dueTime: "15:00",
            priority: 2,
            projectId: TEST_PROJECT_ID_1,
          },
        },
      },
    ])

    expect(results).toEqual([
      { toolUseId: "t1", status: "approved", message: expect.stringContaining("Created task") },
    ])
    const created = data.tasks.find((t) => t.title === "Call Mom")
    expect(created).toBeDefined()
    expect(created?.priority).toBe(2)
    expect(created?.dueDate && format(created.dueDate, "yyyy-MM-dd")).toBe("2026-12-30")
    expect(created?.dueTime && format(created.dueTime, "HH:mm")).toBe("15:00")
    expect(created && sectionItems(data, TEST_PROJECT_ID_1)).toContain(created?.id)
    expect(created).not.toHaveProperty("sectionId")
  })

  it("puts a task with no project in the Inbox", () => {
    const { data } = applyActionsToData(makeData(), [
      { toolUseId: "t1", action: { name: "create_task", input: { title: "Buy milk" } } },
    ])
    expect(data.tasks[0]?.projectId).toBe(INBOX_PROJECT_ID)
    expect(data.tasks[0]?.completed).toBe(false)
  })

  it("updates fields and clears nulled ones", () => {
    const task = makeTask({ dueDate: new Date(2026, 11, 1) })
    const { data, results } = applyActionsToData(makeData([task]), [
      {
        toolUseId: "t1",
        action: {
          name: "update_task",
          input: { taskId: TEST_TASK_ID_1, title: "Renamed", priority: 1, dueDate: null },
        },
      },
    ])
    expect(results[0]?.status).toBe("approved")
    const updated = data.tasks.find((t) => t.id === TEST_TASK_ID_1)
    expect(updated?.title).toBe("Renamed")
    expect(updated?.priority).toBe(1)
    expect(updated?.dueDate).toBeUndefined()
  })

  it("moves a task between projects' sections", () => {
    const { data } = applyActionsToData(makeData([makeTask()]), [
      {
        toolUseId: "t1",
        action: {
          name: "update_task",
          input: { taskId: TEST_TASK_ID_1, projectId: TEST_PROJECT_ID_2 },
        },
      },
    ])
    expect(data.tasks[0]?.projectId).toBe(TEST_PROJECT_ID_2)
    expect(sectionItems(data, TEST_PROJECT_ID_1)).not.toContain(TEST_TASK_ID_1)
    expect(sectionItems(data, TEST_PROJECT_ID_2)).toContain(TEST_TASK_ID_1)
  })

  it("completing a recurring task advances it and keeps a completed history copy", () => {
    const task = makeTask({ recurring: "RRULE:FREQ=DAILY", dueDate: new Date(2026, 11, 29) })
    const { data } = applyActionsToData(makeData([task]), [
      {
        toolUseId: "t1",
        action: { name: "update_task", input: { taskId: TEST_TASK_ID_1, completed: true } },
      },
    ])
    const current = data.tasks.find((t) => t.id === TEST_TASK_ID_1)
    expect(current?.completed).toBe(false)
    expect(current?.recurring).toBe("RRULE:FREQ=DAILY")
    expect(current?.dueDate && current.dueDate > new Date(2026, 11, 29)).toBe(true)

    const history = data.tasks.find((t) => t.id !== TEST_TASK_ID_1)
    expect(history?.completed).toBe(true)
    expect(history?.recurring).toBeUndefined()
    expect(history && sectionItems(data, TEST_PROJECT_ID_1)).toContain(history?.id)
  })

  it("reports missing and archived tasks as failed but applies the rest", () => {
    const archived = makeTask({ id: TEST_TASK_ID_2, archived: true })
    const { data, results } = applyActionsToData(makeData([makeTask(), archived]), [
      {
        toolUseId: "missing",
        action: {
          name: "update_task",
          input: { taskId: TEST_TASK_ID_3, title: "x" },
        },
      },
      {
        toolUseId: "archived",
        action: { name: "update_task", input: { taskId: TEST_TASK_ID_2, title: "x" } },
      },
      {
        toolUseId: "ok",
        action: { name: "update_task", input: { taskId: TEST_TASK_ID_1, completed: true } },
      },
    ])
    expect(results.map((r) => [r.toolUseId, r.status])).toEqual([
      ["missing", "failed"],
      ["archived", "failed"],
      ["ok", "approved"],
    ])
    expect(data.tasks.find((t) => t.id === TEST_TASK_ID_1)?.completed).toBe(true)
    expect(data.tasks.find((t) => t.id === TEST_TASK_ID_2)?.title).toBe("Existing task")
  })
})

describe("applyApprovedActions", () => {
  beforeEach(() => {
    vi.mocked(safeReadDataFile).mockReset()
    vi.mocked(safeWriteDataFile).mockReset()
  })

  const createAction = {
    toolUseId: "t1",
    action: { name: "create_task" as const, input: { title: "Buy milk" } },
  }

  it("reads, applies and writes the data file once", async () => {
    vi.mocked(safeReadDataFile).mockResolvedValue(makeData())
    vi.mocked(safeWriteDataFile).mockResolvedValue(true)

    const results = await applyApprovedActions([createAction])

    expect(results[0]?.status).toBe("approved")
    expect(safeWriteDataFile).toHaveBeenCalledTimes(1)
    const written = vi.mocked(safeWriteDataFile).mock.calls[0]?.[0].data
    expect(written?.tasks.map((t) => t.title)).toEqual(["Buy milk"])
  })

  it("marks everything failed when the write fails", async () => {
    vi.mocked(safeReadDataFile).mockResolvedValue(makeData())
    vi.mocked(safeWriteDataFile).mockResolvedValue(false)

    const results = await applyApprovedActions([createAction])

    expect(results).toEqual([
      { toolUseId: "t1", status: "failed", message: "Couldn't save the changes." },
    ])
  })

  it("marks everything failed when the data can't be read", async () => {
    vi.mocked(safeReadDataFile).mockResolvedValue(undefined)

    const results = await applyApprovedActions([createAction])

    expect(results[0]?.status).toBe("failed")
    expect(safeWriteDataFile).not.toHaveBeenCalled()
  })
})
