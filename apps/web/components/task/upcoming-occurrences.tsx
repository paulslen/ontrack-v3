"use client"

import { useSetAtom } from "jotai"
import { format, isBefore, isSameMonth, isToday, isTomorrow, startOfDay } from "date-fns"
import { updateTaskAtom } from "@tasktrove/atoms/core/tasks"
import { useTranslation } from "@tasktrove/i18n"
import type { Task } from "@tasktrove/types/core"
import {
  getEffectiveDueDate,
  getUpcomingOccurrences,
  toggleSkippedOccurrence,
} from "@tasktrove/utils"
import { cn } from "@/lib/utils"

interface UpcomingOccurrencesProps {
  task: Task
  /** Number of dates to show, starting with the current due date */
  count?: number
  className?: string
}

/**
 * The next few dates of a recurring task as chips. Tapping a chip skips that date (tap again to
 * bring it back); skipping the current due date moves the task to its next occurrence.
 */
export function UpcomingOccurrences({ task, count = 5, className }: UpcomingOccurrencesProps) {
  const { t } = useTranslation("task")
  const updateTask = useSetAtom(updateTaskAtom)

  // Auto-rollover tasks are shown at their rolled-forward date, so start the list there
  const effectiveDueDate = getEffectiveDueDate(task)
  const schedule: Task = effectiveDueDate ? { ...task, dueDate: effectiveDueDate } : task
  const occurrences = getUpcomingOccurrences(schedule, count)

  if (occurrences.length === 0) return null

  const today = startOfDay(new Date())

  const handleToggle = (date: Date) => {
    const update = toggleSkippedOccurrence(schedule, date)
    if (!update) return
    updateTask({
      updateRequest: { id: task.id, dueDate: update.dueDate, skippedDates: update.skippedDates },
    })
  }

  const chipLabel = (date: Date): string => {
    if (isToday(date)) return t("actions.today", "Today")
    if (isTomorrow(date)) return t("actions.tomorrowShort", "Tmrw")
    // Weekday for this month, month name once it's another month ("Sat 12", "Jan 2")
    return isSameMonth(date, today) ? format(date, "EEE d") : format(date, "MMM d")
  }

  return (
    <div
      className={cn("flex flex-wrap items-center gap-1.5", className)}
      role="group"
      aria-label={t("recurring.upcoming", "Upcoming dates")}
      data-testid="upcoming-occurrences"
    >
      {occurrences.map(({ date, skipped }, index) => {
        const fullDate = format(date, "EEEE, MMM d")
        const isCurrent = index === 0
        const overdue = isCurrent && isBefore(date, today)
        return (
          <button
            key={date.getTime()}
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              handleToggle(date)
            }}
            aria-pressed={skipped}
            aria-label={
              skipped
                ? t("recurring.unskipDate", "Bring back {{date}}", { date: fullDate })
                : t("recurring.skipDate", "Skip {{date}}", { date: fullDate })
            }
            title={
              skipped
                ? t("recurring.unskipHint", "Skipped - tap to bring back")
                : isCurrent
                  ? t("recurring.skipCurrentHint", "Tap to skip to the next date")
                  : t("recurring.skipHint", "Tap to skip")
            }
            className={cn(
              "h-8 rounded-full px-3 text-xs font-medium tabular-nums whitespace-nowrap transition-all active:scale-95",
              skipped
                ? "text-muted-foreground/60 line-through decoration-2 border border-dashed border-border hover:text-muted-foreground"
                : isCurrent
                  ? overdue
                    ? "bg-destructive/10 text-destructive hover:bg-destructive/15"
                    : "bg-foreground text-background hover:bg-foreground/85"
                  : "bg-muted text-foreground/80 hover:bg-foreground/10",
            )}
          >
            {chipLabel(date)}
          </button>
        )
      })}
    </div>
  )
}
