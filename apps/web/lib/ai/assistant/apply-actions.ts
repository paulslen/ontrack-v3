import type { Task } from "@tasktrove/types/core"
import type { DataFile } from "@tasktrove/types/data-file"
import { getDefaultSectionId } from "@tasktrove/types/defaults"
import type {
  ActionResult,
  CreateTaskToolInput,
  UpdateTaskToolInput,
  AssistantAction,
} from "@tasktrove/types/assistant"
import {
  buildProjectSectionUpdates,
  buildTaskCreatePayload,
  buildTaskUpdatePayloads,
  normalizeAutoRolloverCompletion,
} from "@tasktrove/atoms/mutations/task-payloads"
import { addTaskToSection } from "@tasktrove/atoms/data/tasks/ordering"
import { clearNullValues } from "@tasktrove/utils"
import { safeReadDataFile, safeWriteDataFile } from "@/lib/utils/safe-file-operations"
import { withDataFileLock } from "@/lib/utils/api-mutex"
import { toCreateTaskRequest, toUpdateTaskRequest } from "./action-requests"

/** A proposal the user approved, identified by its tool call */
export interface ApprovedAction {
  toolUseId: string
  action: AssistantAction
}

type ApplyOutcome = { ok: true; data: DataFile; message: string } | { ok: false; message: string }

function applyCreate(data: DataFile, input: CreateTaskToolInput): ApplyOutcome {
  const { sectionId, ...task } = buildTaskCreatePayload(toCreateTaskRequest(input))
  void sectionId // always placed in the project's default section, as in the app

  const project = data.projects.find((p) => p.id === task.projectId)
  const targetSectionId = project ? getDefaultSectionId(project) : null
  const projects =
    project && targetSectionId
      ? data.projects.map((p) =>
          p.id === project.id
            ? { ...p, sections: addTaskToSection(task.id, targetSectionId, undefined, p.sections) }
            : p,
        )
      : data.projects

  return {
    ok: true,
    data: { ...data, tasks: [...data.tasks, task], projects },
    message: `Created task with id ${task.id}.`,
  }
}

function applyUpdate(data: DataFile, input: UpdateTaskToolInput): ApplyOutcome {
  const existing = data.tasks.find((t) => t.id === input.taskId)
  if (!existing) return { ok: false, message: "The task no longer exists." }
  if (existing.archived) {
    return { ok: false, message: "Archived tasks must be unarchived before editing." }
  }

  const request = normalizeAutoRolloverCompletion(toUpdateTaskRequest(input), existing)
  const { updates, historyTasks } = buildTaskUpdatePayloads([request], data.tasks, data.projects)
  const projectUpdates = buildProjectSectionUpdates(
    updates,
    historyTasks,
    data.tasks,
    data.projects,
  )

  const updatesById = new Map(updates.map((update) => [update.id, update]))
  const tasks: Task[] = data.tasks.map((task) => {
    const update = updatesById.get(task.id)
    if (!update) return task
    const { sectionId, ...changes } = update
    void sectionId // section membership lives on the project, updated below
    return clearNullValues({ ...task, ...changes })
  })
  for (const { sectionId, ...historyTask } of historyTasks) {
    void sectionId
    tasks.push(historyTask)
  }

  const sectionsByProject = new Map(projectUpdates.map((update) => [update.id, update.sections]))
  const projects = data.projects.map((project) => {
    const sections = sectionsByProject.get(project.id)
    return sections ? { ...project, sections } : project
  })

  return { ok: true, data: { ...data, tasks, projects }, message: "Task updated." }
}

/**
 * Applies approved proposals to the data, one after another, the way the app
 * would: default section placement, recurring completion and history tasks.
 */
export function applyActionsToData(
  data: DataFile,
  approved: readonly ApprovedAction[],
): { data: DataFile; results: ActionResult[] } {
  let current = data
  const results: ActionResult[] = []
  for (const { toolUseId, action } of approved) {
    const outcome =
      action.name === "create_task"
        ? applyCreate(current, action.input)
        : applyUpdate(current, action.input)
    if (outcome.ok) {
      current = outcome.data
      results.push({ toolUseId, status: "approved", message: outcome.message })
    } else {
      results.push({ toolUseId, status: "failed", message: outcome.message })
    }
  }
  return { data: current, results }
}

/** Applies approved proposals on the server (for channels with no app open, like Telegram) */
export async function applyApprovedActions(
  approved: readonly ApprovedAction[],
): Promise<ActionResult[]> {
  const failAll = (message: string): ActionResult[] =>
    approved.map(({ toolUseId }) => ({ toolUseId, status: "failed", message }))

  return withDataFileLock(async () => {
    const fileData = await safeReadDataFile()
    if (!fileData) return failAll("Couldn't read the task data.")
    const { data, results } = applyActionsToData(fileData, approved)
    if (!results.some((result) => result.status === "approved")) return results
    const saved = await safeWriteDataFile({ data })
    return saved ? results : failAll("Couldn't save the changes.")
  })
}
