import {
  addMonths,
  endOfWeek,
  isAfter,
  nextSunday,
  startOfDay,
} from "date-fns";
import type { Task } from "@tasktrove/types/core";
import { getEffectiveDueDate } from "./effective-due-date";

/**
 * Due date given to a new task created without one: the coming Sunday, or the
 * Sunday after when created on a Sunday. It forces every task to be scheduled
 * or dealt with by the end of the week.
 */
export function getDefaultNewTaskDueDate(now: Date = new Date()): Date {
  return startOfDay(nextSunday(now));
}

/** The last moment of this week (weeks run Monday to Sunday) */
export function getEndOfThisWeek(now: Date = new Date()): Date {
  return endOfWeek(now, { weekStartsOn: 1 });
}

/** True for tasks due by the end of this Sunday, including overdue ones */
export function isDueThroughThisWeek(
  task: Task,
  now: Date = new Date(),
): boolean {
  const dueDate = getEffectiveDueDate(task);
  return dueDate !== null && !isAfter(dueDate, getEndOfThisWeek(now));
}

/**
 * True for tasks due more than a month from today. Inbox and label views hide
 * these so they only show what needs attention soon; tasks with no due date stay.
 */
export function isDueMoreThanAMonthAway(
  task: Task,
  now: Date = new Date(),
): boolean {
  const dueDate = getEffectiveDueDate(task);
  return (
    dueDate !== null &&
    isAfter(startOfDay(dueDate), addMonths(startOfDay(now), 1))
  );
}
