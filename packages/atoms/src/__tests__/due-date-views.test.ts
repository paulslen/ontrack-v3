/**
 * Inbox/label horizon, the This week view, and the Sunday default for new tasks
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Task } from "@tasktrove/types/core";
import {
  createLabelId,
  createTaskId,
  type ProjectId,
} from "@tasktrove/types/id";
import type { RouteContext } from "../ui/navigation";
import { INBOX_PROJECT_ID } from "@tasktrove/types/constants";
import { filterTasksForLabelView } from "../data/tasks/filters";
import { routeContainsTaskBase } from "../ui/task-focus";
import { buildTaskCreatePayload } from "../mutations/task-payloads";

const LABEL_ID = createLabelId("12345678-1234-4234-8234-123456789abc");

function makeTask(id: string, dueDate?: Date): Task {
  return {
    id: createTaskId(id),
    title: "Task",
    completed: false,
    priority: 4,
    projectId: INBOX_PROJECT_ID,
    labels: [LABEL_ID],
    subtasks: [],
    comments: [],
    createdAt: new Date(2026, 0, 1),
    recurringMode: "dueDate",
    dueDate,
  };
}

// Wednesday 2026-12-30, local time
const NOW = new Date(2026, 11, 30, 10, 0);

const undated = makeTask("12345678-1234-4234-8234-000000000001");
const thisSunday = makeTask(
  "12345678-1234-4234-8234-000000000002",
  new Date(2027, 0, 3),
);
const nextWeek = makeTask(
  "12345678-1234-4234-8234-000000000003",
  new Date(2027, 0, 5),
);
const farOff = makeTask(
  "12345678-1234-4234-8234-000000000004",
  new Date(2027, 2, 1),
);

describe("due date windows in views", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("label views hide tasks due more than a month away", () => {
    expect(
      filterTasksForLabelView([undated, thisSunday, farOff], LABEL_ID),
    ).toEqual([undated, thisSunday]);
  });

  it("inbox and label routes don't claim far-off tasks", () => {
    const projectIds = new Set<ProjectId>();
    const inbox: RouteContext = {
      pathname: "/inbox",
      viewId: "inbox",
      routeType: "standard",
    };
    const label: RouteContext = {
      pathname: "/label/x",
      viewId: LABEL_ID,
      routeType: "label",
    };
    expect(routeContainsTaskBase(nextWeek, inbox, projectIds)).toBe(true);
    expect(routeContainsTaskBase(farOff, inbox, projectIds)).toBe(false);
    expect(routeContainsTaskBase(farOff, label, projectIds)).toBe(false);
  });

  it("the This week route holds tasks due through Sunday", () => {
    const thisWeek: RouteContext = {
      pathname: "/this-week",
      viewId: "this-week",
      routeType: "standard",
    };
    const projectIds = new Set<ProjectId>();
    expect(routeContainsTaskBase(thisSunday, thisWeek, projectIds)).toBe(true);
    expect(routeContainsTaskBase(nextWeek, thisWeek, projectIds)).toBe(false);
    expect(routeContainsTaskBase(undated, thisWeek, projectIds)).toBe(false);
  });

  it("new tasks without a due date are due the coming Sunday", () => {
    expect(buildTaskCreatePayload({ title: "Undated" }).dueDate).toEqual(
      new Date(2027, 0, 3),
    );
  });

  it("new tasks keep a due date they were given", () => {
    const dueDate = new Date(2027, 1, 14);
    expect(buildTaskCreatePayload({ title: "Dated", dueDate }).dueDate).toEqual(
      dueDate,
    );
  });
});
