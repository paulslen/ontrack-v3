/**
 * Recurrence must follow the user's calendar in every timezone: due dates are stored as local
 * "yyyy-MM-dd" days, so a weekday or day-of-month rule may never land a day early or late.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Task } from "@tasktrove/types/core";
import { createTaskId } from "@tasktrove/types/id";
import {
  calculateNextDueDate,
  generateNextTaskInstance,
  getUpcomingOccurrences,
  toDateKey,
  toggleSkippedOccurrence,
} from "./recurring-task-processor";
import { getEffectiveDueDate } from "./effective-due-date";

const TIMEZONES = [
  "Europe/Berlin",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
] as const;

function day(key: string): Date {
  const [year, month, date] = key.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1);
}

function nextKey(rrule: string, from: string): string | null {
  const next = calculateNextDueDate(rrule, day(from));
  return next ? toDateKey(next) : null;
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: createTaskId("550e8400-e29b-41d4-a716-446655440000"),
    title: "Recurring",
    completed: false,
    priority: 4,
    labels: [],
    subtasks: [],
    comments: [],
    createdAt: new Date(2026, 0, 1),
    recurringMode: "dueDate",
    ...overrides,
  };
}

describe.each(TIMEZONES)("recurrence in %s", (timezone) => {
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = timezone;
  });
  afterAll(() => {
    process.env.TZ = originalTz;
  });

  it("keeps weekly BYDAY rules on the same weekday", () => {
    // 2026-12-07 is a Monday
    expect(nextKey("RRULE:FREQ=WEEKLY;BYDAY=MO", "2026-12-07")).toBe(
      "2026-12-14",
    );
    expect(nextKey("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR", "2026-12-07")).toBe(
      "2026-12-09",
    );
    expect(nextKey("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR", "2026-12-11")).toBe(
      "2026-12-14",
    );
    expect(nextKey("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", "2026-12-06")).toBe(
      "2026-12-20",
    );
  });

  it("keeps monthly dates across DST changes", () => {
    expect(nextKey("RRULE:FREQ=MONTHLY", "2026-10-15")).toBe("2026-11-15");
    expect(nextKey("RRULE:FREQ=MONTHLY", "2026-03-15")).toBe("2026-04-15");
    expect(nextKey("RRULE:FREQ=MONTHLY;BYMONTHDAY=1", "2026-10-01")).toBe(
      "2026-11-01",
    );
    expect(
      nextKey("RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1", "2026-10-05"),
    ).toBe("2026-11-02");
  });

  it("keeps daily rules on consecutive days across DST changes", () => {
    expect(nextKey("RRULE:FREQ=DAILY", "2026-03-28")).toBe("2026-03-29");
    expect(nextKey("RRULE:FREQ=DAILY", "2026-10-24")).toBe("2026-10-25");
    expect(nextKey("RRULE:FREQ=DAILY", "2026-04-04")).toBe("2026-04-05");
  });

  it("does not drift off the 31st after a short month", () => {
    let task = makeTask({
      dueDate: day("2026-01-31"),
      recurring: "RRULE:FREQ=MONTHLY",
    });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const next = generateNextTaskInstance({
        ...task,
        completedAt: task.dueDate,
      });
      if (!next?.dueDate) throw new Error("expected a next instance");
      seen.push(toDateKey(next.dueDate));
      task = next;
    }
    expect(seen).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("does not create an already-overdue next instance", () => {
    const next = generateNextTaskInstance(
      makeTask({
        dueDate: day("2026-12-01"),
        completedAt: new Date(2026, 11, 6, 15, 30),
        recurring: "RRULE:FREQ=DAILY",
      }),
    );
    expect(next?.dueDate && toDateKey(next.dueDate)).toBe("2026-12-07");

    // Weekly schedules stay on their weekday (Tue Dec 1 → next Tue after Sun Dec 6)
    const weekly = generateNextTaskInstance(
      makeTask({
        dueDate: day("2026-12-01"),
        completedAt: new Date(2026, 11, 6, 9, 0),
        recurring: "RRULE:FREQ=WEEKLY;BYDAY=TU",
      }),
    );
    expect(weekly?.dueDate && toDateKey(weekly.dueDate)).toBe("2026-12-08");
  });

  it("skips skipped dates when generating the next instance and prunes them", () => {
    const next = generateNextTaskInstance(
      makeTask({
        dueDate: day("2026-12-07"),
        completedAt: day("2026-12-07"),
        recurring: "RRULE:FREQ=WEEKLY;BYDAY=MO",
        skippedDates: ["2026-12-14", "2026-12-28"],
      }),
    );
    expect(next?.dueDate && toDateKey(next.dueDate)).toBe("2026-12-21");
    expect(next?.skippedDates).toEqual(["2026-12-28"]);
  });

  it("lists upcoming occurrences with skipped flags", () => {
    const task = makeTask({
      dueDate: day("2026-12-07"),
      recurring: "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
      skippedDates: ["2026-12-14"],
    });
    expect(
      getUpcomingOccurrences(task, 4, day("2026-12-01")).map(
        (o) => `${toDateKey(o.date)}${o.skipped ? " skipped" : ""}`,
      ),
    ).toEqual(["2026-12-07", "2026-12-10", "2026-12-14 skipped", "2026-12-17"]);
  });

  it("follows an overdue due date with dates from today on", () => {
    const task = makeTask({
      dueDate: day("2026-10-31"),
      recurring: "RRULE:FREQ=WEEKLY;BYDAY=SA",
    });
    expect(
      getUpcomingOccurrences(task, 3, day("2026-12-11")).map((o) =>
        toDateKey(o.date),
      ),
    ).toEqual(["2026-10-31", "2026-12-12", "2026-12-19"]);
  });

  it("toggles skipped dates and moves the task when its due date is skipped", () => {
    const task = makeTask({
      dueDate: day("2026-12-07"),
      recurring: "RRULE:FREQ=WEEKLY;BYDAY=MO",
      skippedDates: ["2026-12-14"],
    });

    expect(
      toggleSkippedOccurrence(task, day("2026-12-21"))?.skippedDates,
    ).toEqual(["2026-12-14", "2026-12-21"]);
    expect(
      toggleSkippedOccurrence(task, day("2026-12-14"))?.skippedDates,
    ).toEqual([]);

    const moved = toggleSkippedOccurrence(task, day("2026-12-07"));
    expect(moved?.dueDate && toDateKey(moved.dueDate)).toBe("2026-12-21");
    expect(moved?.skippedDates).toEqual([]);
  });
});

describe("getEffectiveDueDate with skipped dates", () => {
  it("rolls past skipped occurrences", () => {
    const today = new Date();
    const yesterday = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - 1,
    );
    const todayKey = toDateKey(today);
    const result = getEffectiveDueDate(
      makeTask({
        dueDate: yesterday,
        recurring: "RRULE:FREQ=DAILY",
        recurringMode: "autoRollover",
        skippedDates: [todayKey],
      }),
    );
    const tomorrow = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
    );
    expect(result && toDateKey(result)).toBe(toDateKey(tomorrow));
  });
});
