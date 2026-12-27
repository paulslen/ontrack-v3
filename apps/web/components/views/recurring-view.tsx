"use client"

import { useMemo } from "react"
import { useAtomValue } from "jotai"
import { Pencil, Repeat } from "lucide-react"
import { filteredTasksAtom } from "@tasktrove/atoms/ui/filtered-tasks"
import { useTranslation } from "@tasktrove/i18n"
import type { Task } from "@tasktrove/types/core"
import { getEffectiveDueDate, summarizeRecurrence } from "@tasktrove/utils"
import { TaskItem } from "@/components/task/task-item"
import { TaskSchedulePopover } from "@/components/task/task-schedule-popover"
import { UpcomingOccurrences } from "@/components/task/upcoming-occurrences"
import { ProjectViewToolbar } from "@/components/task/project-view-toolbar"
import { SelectionToolbar } from "@/components/task/selection-toolbar"
import { ViewEmptyState } from "@/components/task/view-empty-state"

/** Sort key: next date first, tasks without a date last */
function nextDateTime(task: Task): number {
  const date = getEffectiveDueDate(task)
  return date ? date.getTime() : Number.POSITIVE_INFINITY
}

/**
 * Recurring view (route /habits): every repeating task with its schedule and next dates.
 * Each row is the regular task row plus a strip to edit the schedule and skip dates.
 */
export function RecurringView() {
  const tasks = useAtomValue(filteredTasksAtom)

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => nextDateTime(a) - nextDateTime(b)),
    [tasks],
  )

  return (
    <div className="flex justify-center">
      <div className="w-full max-w-screen-2xl">
        <SelectionToolbar />
        <ProjectViewToolbar className="bg-primary-soft" />

        {sortedTasks.length === 0 ? (
          <ViewEmptyState viewId="habits" className="py-16" />
        ) : (
          <ul className="mx-2" data-testid="recurring-task-list">
            {sortedTasks.map((task) => (
              <RecurringTaskRow key={task.id} task={task} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function RecurringTaskRow({ task }: { task: Task }) {
  const { t } = useTranslation("task")
  const summary = task.recurring
    ? (summarizeRecurrence(task.recurring) ?? t("recurring.repeats", "Repeats"))
    : t("recurring.noSchedule", "No schedule")

  return (
    <li className="border-b border-border/60" data-testid="recurring-task-row">
      <TaskItem taskId={task.id} showSchedule={false} className="cursor-pointer border-b-0 pb-2" />
      {/* Indented to line up with the task title (row padding + check circle + gap) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-3.5 pl-12 pr-2 sm:pl-14 sm:pr-3">
        <TaskSchedulePopover taskId={task.id}>
          <button
            type="button"
            className="group/schedule inline-flex h-8 items-center gap-1.5 rounded-full text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            aria-label={t("recurring.editSchedule", "Edit schedule: {{schedule}}", {
              schedule: summary,
            })}
          >
            <Repeat className="size-4" />
            <span>{summary}</span>
            <Pencil className="size-3.5 opacity-50 transition-opacity group-hover/schedule:opacity-100" />
          </button>
        </TaskSchedulePopover>
        <UpcomingOccurrences task={task} />
      </div>
    </li>
  )
}
