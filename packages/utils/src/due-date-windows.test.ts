import { describe, it, expect } from "vitest";
import type { Task } from "@tasktrove/types/core";
import { createTaskId } from "@tasktrove/types/id";
import {
  getDefaultNewTaskDueDate,
  getEndOfThisWeek,
  isDueMoreThanAMonthAway,
  isDueThroughThisWeek,
} from "./due-date-windows";

// Local dates: 2026-12-30 is a Wednesday, 2027-01-03 a Sunday
const WEDNESDAY = new Date(2026, 11, 30, 10, 0);
const SATURDAY_NIGHT = new Date(2027, 0, 2, 23, 30);
const SUNDAY = new Date(2027, 0, 3, 9, 0);

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: createTaskId("12345678-1234-4234-8234-123456789abc"),
    title: "Task",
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

describe("getDefaultNewTaskDueDate", () => {
  it("is the coming Sunday at the start of the day", () => {
    expect(getDefaultNewTaskDueDate(WEDNESDAY)).toEqual(new Date(2027, 0, 3));
    expect(getDefaultNewTaskDueDate(SATURDAY_NIGHT)).toEqual(
      new Date(2027, 0, 3),
    );
  });

  it("is the following Sunday when today is Sunday", () => {
    expect(getDefaultNewTaskDueDate(SUNDAY)).toEqual(new Date(2027, 0, 10));
  });
});

describe("getEndOfThisWeek", () => {
  it("ends on Sunday night, counting Sunday as part of the current week", () => {
    expect(getEndOfThisWeek(WEDNESDAY)).toEqual(
      new Date(2027, 0, 3, 23, 59, 59, 999),
    );
    expect(getEndOfThisWeek(SUNDAY)).toEqual(
      new Date(2027, 0, 3, 23, 59, 59, 999),
    );
  });
});

describe("isDueThroughThisWeek", () => {
  it("includes overdue tasks and tasks due by Sunday", () => {
    expect(
      isDueThroughThisWeek(
        makeTask({ dueDate: new Date(2026, 10, 1) }),
        WEDNESDAY,
      ),
    ).toBe(true);
    expect(
      isDueThroughThisWeek(
        makeTask({ dueDate: new Date(2026, 11, 30) }),
        WEDNESDAY,
      ),
    ).toBe(true);
    expect(
      isDueThroughThisWeek(
        makeTask({ dueDate: new Date(2027, 0, 3) }),
        WEDNESDAY,
      ),
    ).toBe(true);
  });

  it("excludes next week and undated tasks", () => {
    expect(
      isDueThroughThisWeek(
        makeTask({ dueDate: new Date(2027, 0, 4) }),
        WEDNESDAY,
      ),
    ).toBe(false);
    expect(isDueThroughThisWeek(makeTask(), WEDNESDAY)).toBe(false);
  });
});

describe("isDueMoreThanAMonthAway", () => {
  it("is true only for tasks due after the same date next month", () => {
    expect(
      isDueMoreThanAMonthAway(
        makeTask({ dueDate: new Date(2027, 0, 30) }),
        WEDNESDAY,
      ),
    ).toBe(false);
    expect(
      isDueMoreThanAMonthAway(
        makeTask({ dueDate: new Date(2027, 0, 31) }),
        WEDNESDAY,
      ),
    ).toBe(true);
  });

  it("is false for undated, overdue and near tasks", () => {
    expect(isDueMoreThanAMonthAway(makeTask(), WEDNESDAY)).toBe(false);
    expect(
      isDueMoreThanAMonthAway(
        makeTask({ dueDate: new Date(2026, 0, 1) }),
        WEDNESDAY,
      ),
    ).toBe(false);
    expect(
      isDueMoreThanAMonthAway(
        makeTask({ dueDate: new Date(2027, 0, 3) }),
        WEDNESDAY,
      ),
    ).toBe(false);
  });
});
