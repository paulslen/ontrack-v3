import React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { atom, Provider } from "jotai"
import type { Task } from "@tasktrove/types/core"
import { TEST_TASK_ID_1, TEST_TASK_ID_2, TEST_TASK_ID_3 } from "@tasktrove/types/test-constants"

const mockState = vi.hoisted((): { tasks: Task[] } => ({ tasks: [] }))

vi.mock("@tasktrove/atoms/ui/filtered-tasks", () => ({
  filteredTasksAtom: atom(() => mockState.tasks),
}))

vi.mock("@tasktrove/i18n", () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values?: Record<string, string>) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values?.[name] ?? ""),
  }),
}))

vi.mock("@/components/task/task-item", () => ({
  TaskItem: ({ taskId }: { taskId: string }) => <div data-testid="task-item">{taskId}</div>,
}))

vi.mock("@/components/task/task-schedule-popover", () => ({
  TaskSchedulePopover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock("@/components/task/upcoming-occurrences", () => ({
  UpcomingOccurrences: ({ task }: { task: Task }) => (
    <div data-testid="upcoming-occurrences">{task.id}</div>
  ),
}))

vi.mock("@/components/task/project-view-toolbar", () => ({
  ProjectViewToolbar: () => <div data-testid="toolbar" />,
}))

vi.mock("@/components/task/selection-toolbar", () => ({
  SelectionToolbar: () => null,
}))

vi.mock("@/components/task/view-empty-state", () => ({
  ViewEmptyState: ({ viewId }: { viewId: string }) => <div data-testid="empty-state">{viewId}</div>,
}))

import { RecurringView } from "./recurring-view"

const makeTask = (overrides: Partial<Task>): Task => ({
  id: TEST_TASK_ID_1,
  title: "Task",
  completed: false,
  priority: 4,
  labels: [],
  subtasks: [],
  comments: [],
  createdAt: new Date(2026, 10, 1),
  recurringMode: "dueDate",
  ...overrides,
})

const renderView = () =>
  render(
    <Provider>
      <RecurringView />
    </Provider>,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 1, 9, 0))
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe("RecurringView", () => {
  it("lists recurring tasks by next date with their schedule and upcoming dates", () => {
    mockState.tasks = [
      makeTask({
        id: TEST_TASK_ID_1,
        recurring: "RRULE:FREQ=MONTHLY;BYMONTHDAY=15",
        dueDate: new Date(2026, 11, 15),
      }),
      makeTask({
        id: TEST_TASK_ID_2,
        recurring: "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
        dueDate: new Date(2026, 11, 3),
      }),
      makeTask({ id: TEST_TASK_ID_3, recurring: "RRULE:FREQ=DAILY" }),
    ]
    renderView()

    const rows = screen.getAllByTestId("recurring-task-row")
    expect(rows.map((row) => within(row).getByTestId("task-item").textContent)).toEqual([
      TEST_TASK_ID_2,
      TEST_TASK_ID_1,
      TEST_TASK_ID_3,
    ])

    const [first, second, third] = rows
    if (!first || !second || !third) throw new Error("expected three rows")
    expect(
      within(first).getByRole("button", { name: "Edit schedule: Every Mon, Thu" }),
    ).toBeInTheDocument()
    expect(within(second).getByText("Monthly on the 15th")).toBeInTheDocument()
    expect(within(third).getByText("Every day")).toBeInTheDocument()
    expect(within(first).getByTestId("upcoming-occurrences")).toHaveTextContent(TEST_TASK_ID_2)
  })

  it("shows the empty state when there are no recurring tasks", () => {
    mockState.tasks = []
    renderView()

    expect(screen.getByTestId("empty-state")).toHaveTextContent("habits")
    expect(screen.queryByTestId("recurring-task-list")).not.toBeInTheDocument()
  })

  it("keeps the task composer available", () => {
    mockState.tasks = []
    renderView()

    expect(screen.getByTestId("toolbar")).toBeInTheDocument()
  })
})
