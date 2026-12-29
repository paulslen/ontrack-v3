/**
 * Task mutation atoms
 *
 * Contains mutation atoms for task operations:
 * - Creating tasks
 * - Updating tasks
 * - Deleting tasks
 */

import { atom } from "jotai";
import { v4 as uuidv4 } from "uuid";
import type { Project, Task } from "@tasktrove/types/core";
import {
  type CreateTaskRequest,
  type DeleteTaskRequest,
  type TaskUpdateUnion,
  TaskUpdateArraySerializationSchema,
  TaskDeleteSerializationSchema,
} from "@tasktrove/types/api-requests";
import {
  type CreateTaskResponse,
  CreateTaskResponseSchema,
  type UpdateTaskResponse,
  UpdateTaskResponseSchema,
  type DeleteTaskResponse,
  DeleteTaskResponseSchema,
} from "@tasktrove/types/api-responses";
import { createTaskId } from "@tasktrove/types/id";
import { TASKS_QUERY_KEY, PROJECTS_QUERY_KEY } from "@tasktrove/constants";
import { clearNullValues } from "@tasktrove/utils";
import {
  buildProjectSectionUpdates,
  buildTaskCreatePayload,
  buildTaskUpdatePayloads,
  TaskCreatePayloadSchema,
  type NullableUpdateField,
  type PreparedTaskUpdates,
  type TaskCreatePayload,
} from "./task-payloads";
import { queryClientAtom } from "@tasktrove/atoms/data/base/query";
import { updateProjectsMutationAtom } from "@tasktrove/atoms/mutations/projects";
import { createMutation } from "./factory";
import { createEntityMutation } from "./entity-factory";

export {
  buildProjectSectionUpdates,
  buildTaskCreatePayload,
  buildTaskUpdatePayloads,
  DEFAULT_NULLABLE_UPDATE_FIELDS,
  preserveExplicitNulls,
  TaskCreatePayloadSchema,
  type TaskCreatePayload,
} from "./task-payloads";

// =============================================================================
// TASK MUTATION ATOMS
// =============================================================================

/**
 * Mutation atom for creating new tasks with optimistic updates
 *
 * Creates a new task and optimistically adds it to the task list.
 * The temporary ID will be replaced with the server-generated ID on success.
 */
export const createTaskMutationAtomBase = createMutation<
  CreateTaskResponse,
  TaskCreatePayload,
  Task[],
  Task
>({
  method: "POST",
  operationName: "Created task",
  resourceQueryKey: TASKS_QUERY_KEY,
  defaultResourceValue: [],
  responseSchema: CreateTaskResponseSchema,
  serializationSchema: TaskCreatePayloadSchema,
  testResponseFactory: () => {
    const taskId = createTaskId(uuidv4());
    return {
      success: true,
      taskIds: [taskId],
      message: "Task created successfully (test mode)",
    };
  },
  optimisticDataFactory: (taskPayload: TaskCreatePayload) => {
    const { sectionId, ...task } = taskPayload;
    void sectionId; // section placement handled client-side
    return task;
  },
  optimisticUpdateFn: (
    _taskData: TaskCreatePayload,
    oldTasks: Task[],
    optimisticTask?: Task,
  ) => {
    if (!optimisticTask) throw new Error("Optimistic task not provided");
    return [...oldTasks, optimisticTask];
  },
});

export const createTaskMutationAtom = atom((get) => {
  const baseMutation = get(createTaskMutationAtomBase);

  return {
    ...baseMutation,
    mutateAsync: async (taskData: CreateTaskRequest) => {
      const payload = buildTaskCreatePayload(taskData);
      return baseMutation.mutateAsync(payload);
    },
    mutate: (
      taskData: CreateTaskRequest,
      options?: Parameters<typeof baseMutation.mutate>[1],
    ) => baseMutation.mutate(buildTaskCreatePayload(taskData), options),
  };
});
createTaskMutationAtom.debugLabel = "createTaskMutationAtom";

/**
 * Mutation atom for updating tasks with optimistic updates
 *
 * Updates one or more tasks and optimistically applies changes.
 * Supports both single task and bulk updates.
 *
 * Note: Uses custom optimistic update to handle task-specific logic:
 * - Predicts completedAt changes based on completion status
 * - Converts null to undefined to match API behavior
 * - Invalidates projects cache when tasks move between projects/sections
 */
const updateTasksMutationAtomBase = createEntityMutation<
  Task, // TEntity (individual entity type)
  TaskUpdateUnion, // TRequest (variables)
  UpdateTaskResponse // TResponse
>({
  entity: "task",
  operation: "update",
  schemas: {
    request: TaskUpdateArraySerializationSchema,
    response: UpdateTaskResponseSchema,
  },
  // Task updates only invalidate tasks; project sections are updated client-side when needed
  invalidateQueryKeys: [TASKS_QUERY_KEY],
  // Custom optimistic update for task-specific behavior
  optimisticUpdateFn: (tasks: TaskUpdateUnion, oldTasks: Task[]) => {
    // Convert TaskUpdateUnion to array of individual task updates
    const taskUpdates = Array.isArray(tasks) ? tasks : [tasks];

    // Create a map of new tasks for efficient lookup
    const newTasksMap = new Map(taskUpdates.map((task) => [task.id, task]));

    // Update the tasks array with optimistic data
    return oldTasks.map((task: Task) => {
      const newTask = newTasksMap.get(task.id);
      if (!newTask) return task;

      const sanitizedNewTask: Partial<Task> = clearNullValues({ ...newTask });

      // Since update payloads are now prepared (including completedAt / recurring handling),
      // we only need to merge and normalize null -> undefined for parity with the API.
      return clearNullValues({ ...task, ...sanitizedNewTask });
    });
  },
});

export const createUpdateTasksMutationAtom = (options?: {
  nullableFields?: readonly NullableUpdateField[];
}) =>
  atom((get) => {
    const baseMutation = get(updateTasksMutationAtomBase);
    const createMutation = get(createTaskMutationAtomBase);
    const queryClient = get(queryClientAtom);
    const updateProjectsMutation = get(updateProjectsMutationAtom);

    const prepareUpdates = (updates: TaskUpdateUnion): PreparedTaskUpdates => {
      const cachedTasks =
        queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
      const cachedProjects =
        queryClient.getQueryData<Project[]>(PROJECTS_QUERY_KEY) ?? [];
      return buildTaskUpdatePayloads(
        updates,
        cachedTasks,
        cachedProjects,
        options,
      );
    };

    return {
      ...baseMutation,
      mutateAsync: async (updates: TaskUpdateUnion) => {
        const { updates: preparedUpdates, historyTasks } =
          prepareUpdates(updates);
        const cachedTasks =
          queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
        const cachedProjects =
          queryClient.getQueryData<Project[]>(PROJECTS_QUERY_KEY) ?? [];
        const projectUpdates = buildProjectSectionUpdates(
          preparedUpdates,
          historyTasks,
          cachedTasks,
          cachedProjects,
        );

        const result = await baseMutation.mutateAsync(preparedUpdates);

        if (historyTasks.length > 0) {
          for (const historyTask of historyTasks) {
            await createMutation.mutateAsync(historyTask);
          }
        }

        if (projectUpdates.length > 0) {
          await updateProjectsMutation.mutateAsync(projectUpdates);
        }

        return result;
      },
      mutate: (
        updates: TaskUpdateUnion,
        options?: Parameters<typeof baseMutation.mutate>[1],
      ) => {
        const { updates: preparedUpdates, historyTasks } =
          prepareUpdates(updates);
        const cachedTasks =
          queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
        const cachedProjects =
          queryClient.getQueryData<Project[]>(PROJECTS_QUERY_KEY) ?? [];
        const projectUpdates = buildProjectSectionUpdates(
          preparedUpdates,
          historyTasks,
          cachedTasks,
          cachedProjects,
        );

        baseMutation.mutate(preparedUpdates, options);

        if (historyTasks.length > 0) {
          historyTasks.forEach((historyTask) => {
            createMutation.mutate(historyTask);
          });
        }

        if (projectUpdates.length > 0) {
          updateProjectsMutation.mutate(projectUpdates);
        }
      },
    };
  });

export const updateTasksMutationAtom = createUpdateTasksMutationAtom();
updateTasksMutationAtom.debugLabel = "updateTasksMutationAtom";

/**
 * Mutation atom for deleting tasks
 *
 * Deletes one or more tasks and optimistically removes them from the task list.
 * Supports bulk deletion.
 *
 * Note: Uses default factory - test response and optimistic update auto-generated.
 */
export const deleteTaskMutationAtom = createEntityMutation<
  Task[],
  DeleteTaskRequest,
  DeleteTaskResponse
>({
  entity: "task",
  operation: "delete",
  schemas: {
    request: TaskDeleteSerializationSchema,
    response: DeleteTaskResponseSchema,
  },
  // Everything else is auto-generated by convention!
});
deleteTaskMutationAtom.debugLabel = "deleteTaskMutationAtom";
