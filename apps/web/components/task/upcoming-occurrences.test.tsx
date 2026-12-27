import React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { atom, Provider } from "jotai"
import type { Task } from "@tasktrove/types/core"
import { TEST_TASK_ID_1 } from "@tasktrove/types/test-constants"

const updateCalls = vi.hoisted((): unknown[] => [])

vi.mock("@tasktrove/atoms/core/tasks", () => ({
  updateTaskAtom: atom(null, (_get, _set, payload: unknown) => {
    updateCalls.push(payload)
  }),
}))

vi.mock("@tasktrove/i18n", () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values?: Record<string, string>) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values?.[name] ?? ""),
  }),
}))

import { UpcomingOccurrences } from "./upcoming-occurrences"

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: TEST_TASK_ID_1,
  title: "Water plants",
  completed: false,
  priority: 4,
  labels: [],
  subtasks: [],
  comments: [],
  createdAt: new Date(2026, 10, 1),
  recurringMode: "dueDate",
  // Mondays and Thursdays, next one Mon Dec 7 2026
  recurring: "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
  dueDate: new Date(2026, 11, 7),
  ...overrides,
})

const renderChips = (task: Task) =>
  render(
    <Provider>
      <UpcomingOccurrences task={task} count={4} />
    </Provider>,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 1, 9, 0))
  updateCalls.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe("UpcomingOccurrences", () => {
  it("shows the current due date and the next dates, marking skipped ones", () => {
    renderChips(makeTask({ skippedDates: ["2026-12-14"] }))

    const chips = screen.getAllByRole("button")
    expect(chips.map((chip) => chip.textContent)).toEqual(["Mon 7", "Thu 10", "Mon 14", "Thu 17"])
    expect(chips[2]).toHaveAttribute("aria-pressed", "true")
    expect(chips[2]).toHaveAccessibleName("Bring back Monday, Dec 14")
    expect(chips[1]).toHaveAttribute("aria-pressed", "false")
    expect(chips[1]).toHaveAccessibleName("Skip Thursday, Dec 10")
  })

  it("skips a future date", () => {
    renderChips(makeTask())
    fireEvent.click(screen.getByRole("button", { name: "Skip Thursday, Dec 10" }))

    expect(updateCalls).toEqual([
      {
        updateRequest: {
          id: TEST_TASK_ID_1,
          dueDate: new Date(2026, 11, 7),
          skippedDates: ["2026-12-10"],
        },
      },
    ])
  })

  it("brings back a skipped date", () => {
    renderChips(makeTask({ skippedDates: ["2026-12-10", "2026-12-14"] }))
    fireEvent.click(screen.getByRole("button", { name: "Bring back Thursday, Dec 10" }))

    expect(updateCalls).toEqual([
      {
        updateRequest: {
          id: TEST_TASK_ID_1,
          dueDate: new Date(2026, 11, 7),
          skippedDates: ["2026-12-14"],
        },
      },
    ])
  })

  it("skipping the current date moves the task to the next non-skipped date", () => {
    renderChips(makeTask({ skippedDates: ["2026-12-10"] }))
    fireEvent.click(screen.getByRole("button", { name: "Skip Monday, Dec 7" }))

    expect(updateCalls).toEqual([
      {
        updateRequest: {
          id: TEST_TASK_ID_1,
          dueDate: new Date(2026, 11, 14),
          skippedDates: [],
        },
      },
    ])
  })

  it("names the month for dates outside the current month", () => {
    vi.setSystemTime(new Date(2026, 11, 28, 9, 0))
    renderChips(makeTask({ dueDate: new Date(2026, 11, 28) }))

    const chips = screen.getAllByRole("button")
    expect(chips.map((chip) => chip.textContent)).toEqual(["Today", "Thu 31", "Jan 4", "Jan 7"])
  })

  it("follows an overdue date with dates from today on, marking it overdue", () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9, 0))
    renderChips(makeTask({ dueDate: new Date(2026, 10, 30) }))

    const chips = screen.getAllByRole("button")
    expect(chips.map((chip) => chip.textContent)).toEqual(["Nov 30", "Tmrw", "Thu 24", "Mon 28"])
    expect(chips[0]).toHaveClass("text-destructive")
  })

  it("labels today and tomorrow", () => {
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0))
    renderChips(makeTask({ recurring: "RRULE:FREQ=DAILY", dueDate: new Date(2026, 11, 6) }))

    const chips = screen.getAllByRole("button")
    expect(chips.map((chip) => chip.textContent)).toEqual(["Today", "Tmrw", "Tue 8", "Wed 9"])
  })

  it("starts auto-rollover tasks at their rolled-forward date", () => {
    vi.setSystemTime(new Date(2026, 11, 9, 9, 0))
    renderChips(
      makeTask({
        recurring: "RRULE:FREQ=DAILY",
        recurringMode: "autoRollover",
        dueDate: new Date(2026, 11, 2),
      }),
    )

    expect(screen.getAllByRole("button")[0]).toHaveTextContent("Today")
  })

  it("renders nothing for tasks without a schedule", () => {
    const { container } = renderChips(makeTask({ recurring: undefined }))
    expect(container).toBeEmptyDOMElement()
  })
})
