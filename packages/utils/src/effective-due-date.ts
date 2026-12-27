/**
 * Effective Due Date Calculation for Auto-Rollover Tasks
 *
 * Simple implementation that calculates the "effective" due date for auto-rollover tasks.
 * For auto-rollover tasks, we find the next occurrence that is today or in the future.
 */

import { startOfDay, isToday, isFuture } from "date-fns";
import type { Task } from "@tasktrove/types/core";
import { calculateNextDueDate, toDateKey } from "./recurring-task-processor";

/**
 * Get the effective due date for a task.
 *
 * For auto-rollover tasks, this finds the next occurrence that is today or in the future.
 * For other tasks, this returns the original due date.
 *
 * @param task - The task to calculate effective due date for
 * @returns The effective due date or null if no due date
 */
export function getEffectiveDueDate(task: Task): Date | null {
  // For non-auto-rollover tasks, return original due date
  if (task.recurringMode !== "autoRollover") {
    return task.dueDate ? new Date(task.dueDate) : null;
  }

  // For auto-rollover tasks without due date or recurring pattern, return null
  if (!task.dueDate || !task.recurring) {
    return task.dueDate ? new Date(task.dueDate) : null;
  }

  const today = startOfDay(new Date());
  const originalDate = new Date(task.dueDate);

  // If original date is today or future, return it
  if (isToday(originalDate) || isFuture(originalDate)) {
    return originalDate;
  }

  // If original date is past, step forward through occurrences (skipping skipped dates)
  // until we reach today or a future date
  const skippedDates = task.skippedDates ?? [];
  let nextDate = originalDate;
  while (
    startOfDay(nextDate) < today ||
    (nextDate !== originalDate && skippedDates.includes(toDateKey(nextDate)))
  ) {
    const calculated = calculateNextDueDate(task.recurring, nextDate, false);
    if (!calculated || calculated <= nextDate) {
      return originalDate;
    }
    nextDate = calculated;

    // Prevent infinite loops - return original if we've gone too far
    if (nextDate.getFullYear() > today.getFullYear() + 10) {
      return originalDate;
    }
  }

  return nextDate;
}
