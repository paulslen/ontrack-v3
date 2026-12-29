import { parse } from "date-fns"
import { INBOX_PROJECT_ID } from "@tasktrove/types/constants"
import type { CreateTaskRequest, UpdateTaskRequest } from "@tasktrove/types/api-requests"
import type { CreateTaskToolInput, UpdateTaskToolInput } from "@tasktrove/types/assistant"

function parseDueDate(value: string): Date {
  return parse(value, "yyyy-MM-dd", new Date())
}

function parseDueTime(value: string): Date {
  return parse(value, "HH:mm", new Date())
}

/** Turns an approved create_task proposal into the app's create request */
export function toCreateTaskRequest(input: CreateTaskToolInput): CreateTaskRequest {
  return {
    title: input.title,
    description: input.description,
    priority: input.priority,
    dueDate: input.dueDate ? parseDueDate(input.dueDate) : undefined,
    dueTime: input.dueTime ? parseDueTime(input.dueTime) : undefined,
    projectId: input.projectId,
    labels: input.labelIds,
    recurring: input.recurring,
  }
}

/** Turns an approved update_task proposal into the app's update request */
export function toUpdateTaskRequest(input: UpdateTaskToolInput): UpdateTaskRequest {
  const { taskId, dueDate, dueTime, projectId, ...rest } = input
  return {
    id: taskId,
    ...rest,
    ...(dueDate !== undefined && { dueDate: dueDate === null ? null : parseDueDate(dueDate) }),
    ...(dueTime !== undefined && { dueTime: dueTime === null ? null : parseDueTime(dueTime) }),
    ...(projectId !== undefined && { projectId: projectId ?? INBOX_PROJECT_ID }),
  }
}
