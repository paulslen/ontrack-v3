import { format, parse } from "date-fns"
import { getDefaultNewTaskDueDate } from "@tasktrove/utils"
import type { AssistantAction } from "@tasktrove/types/assistant"
import type { LabelId, ProjectId, TaskId } from "@tasktrove/types/id"

const WEEKDAYS: Record<string, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
}

const FREQUENCY_UNITS: Record<string, string> = {
  DAILY: "day",
  WEEKLY: "week",
  MONTHLY: "month",
  YEARLY: "year",
}

/** "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO" -> "every 2 weeks on Mon" */
export function describeRecurrence(rrule: string): string {
  const parts = new Map(
    rrule
      .replace(/^RRULE:/, "")
      .split(";")
      .map((part): [string, string] => {
        const [key = "", value = ""] = part.split("=")
        return [key, value]
      }),
  )
  const unit = FREQUENCY_UNITS[parts.get("FREQ") ?? ""]
  if (!unit) return rrule
  const interval = Number(parts.get("INTERVAL") ?? "1")
  let text = interval > 1 ? `every ${interval} ${unit}s` : `every ${unit}`
  const days = parts.get("BYDAY")
  if (days) {
    text += ` on ${days
      .split(",")
      .map((day) => WEEKDAYS[day.slice(-2)] ?? day)
      .join(", ")}`
  }
  const monthDay = parts.get("BYMONTHDAY")
  if (monthDay) text += ` on day ${monthDay}`
  return text
}

function formatDate(value: string): string {
  return format(parse(value, "yyyy-MM-dd", new Date()), "EEE, MMM d, yyyy")
}

function formatTime(value: string): string {
  return format(parse(value, "HH:mm", new Date()), "h:mm a")
}

/** Resolves ids to the names shown to the user */
export interface ActionNameLookup {
  taskTitle: (id: TaskId) => string | undefined
  projectName: (id: ProjectId) => string | undefined
  labelName: (id: LabelId) => string | undefined
}

export interface ActionSummary {
  /** The new task's title, or the title of the task being changed */
  title: string
  details: string[]
}

/** Describes a proposed change in plain words, for the proposal card and Telegram */
export function summarizeAction(action: AssistantAction, lookup: ActionNameLookup): ActionSummary {
  const projectName = (id: ProjectId): string => lookup.projectName(id) ?? "a project"

  if (action.name === "create_task") {
    const { input } = action
    const details: string[] = []
    if (input.dueDate) {
      details.push(
        `Due ${formatDate(input.dueDate)}${input.dueTime ? ` at ${formatTime(input.dueTime)}` : ""}`,
      )
    } else {
      details.push(`Due ${format(getDefaultNewTaskDueDate(), "EEE, MMM d, yyyy")} (default)`)
    }
    if (input.recurring) details.push(`Repeats ${describeRecurrence(input.recurring)}`)
    if (input.priority && input.priority < 4) details.push(`Priority P${input.priority}`)
    details.push(`In ${input.projectId ? projectName(input.projectId) : "Inbox"}`)
    if (input.labelIds?.length) {
      const names = input.labelIds.map((id) => lookup.labelName(id) ?? "label")
      details.push(`Labels: ${names.join(", ")}`)
    }
    if (input.description) details.push(`Description: ${input.description}`)
    return { title: input.title, details }
  }

  const { input } = action
  const details: string[] = []
  if (input.title !== undefined) details.push(`Rename to "${input.title}"`)
  if (input.completed !== undefined) {
    details.push(input.completed ? "Mark as completed" : "Mark as not completed")
  }
  if (input.priority !== undefined) {
    details.push(input.priority < 4 ? `Priority P${input.priority}` : "Remove priority")
  }
  if (input.dueDate !== undefined) {
    details.push(input.dueDate === null ? "Remove due date" : `Due ${formatDate(input.dueDate)}`)
  }
  if (input.dueTime !== undefined) {
    details.push(input.dueTime === null ? "Remove due time" : `At ${formatTime(input.dueTime)}`)
  }
  if (input.recurring !== undefined) {
    details.push(
      input.recurring === null
        ? "Stop repeating"
        : `Repeats ${describeRecurrence(input.recurring)}`,
    )
  }
  if (input.projectId !== undefined) {
    details.push(`Move to ${input.projectId === null ? "Inbox" : projectName(input.projectId)}`)
  }
  if (input.description !== undefined) details.push(`New description: ${input.description}`)
  return { title: lookup.taskTitle(input.taskId) ?? "a task", details }
}
