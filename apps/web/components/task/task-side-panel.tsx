"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { useSetAtom, useAtomValue } from "jotai"
import { useTranslation } from "@tasktrove/i18n"
import {
  X,
  Flag,
  Folder,
  Users,
  Crosshair,
  GripVertical,
  ChevronRight,
  Sparkles,
  MoreHorizontal,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { TaskCheckbox } from "@/components/ui/custom/task-checkbox"
import { EditableDiv } from "@/components/ui/custom/editable-div"
import { MarkdownEditableDiv } from "@/components/ui/custom/markdown-editable-div"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/custom/drawer"
import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { useTaskMetadataFlash } from "@/hooks/use-flash-on-change"
import { isPro } from "@/lib/utils/env"
import { TaskSchedulePopover } from "./task-schedule-popover"
import { TaskScheduleTrigger } from "./task-schedule-trigger"
import { PriorityPopover } from "./priority-popover"
import { ProjectPopover } from "./project-popover"
import { AssigneeManagementPopover } from "@/components/task/assignee-management-popover"
import { AssigneeBadges } from "@/components/task/assignee-badges"
import { SubtaskContent } from "./subtask-content"
import { LabelContent } from "./label-content"
import { CommentContent } from "./comment-content"
import { TaskActionsMenu } from "./task-actions-menu"
import { TaskCompletionHistory } from "@/components/task/task-completion-history"
import { TaskDebugBadge } from "@/components/debug"
import { MobileTaskAiChat } from "./mobile-task-ai-chat"
import { MobileTaskPanelContent } from "./mobile-task-panel-content"
import { useDebouncedCallback } from "@/hooks/use-debounced-callback"
import { updateTaskAtom, deleteTaskAtom, toggleTaskAtom } from "@tasktrove/atoms/core/tasks"
import { projectsAtom } from "@tasktrove/atoms/data/base/atoms"
import { selectedTaskAtom } from "@tasktrove/atoms/ui/selection"
import { draggingTaskIdsAtom } from "@tasktrove/atoms/ui/drag"
import { focusTaskActionAtom } from "@tasktrove/atoms/ui/task-focus"
import { addCommentAtom } from "@tasktrove/atoms/core/tasks"
import { log } from "@/lib/utils/logger"
import { labelsAtom, settingsAtom } from "@tasktrove/atoms/data/base/atoms"
import { addLabelAndWaitForRealIdAtom } from "@tasktrove/atoms/core/labels"
import type { Task } from "@tasktrove/types/core"
import type { LabelId } from "@tasktrove/types/id"
import { getPriorityTextColor } from "@/lib/color-utils"
import { DEFAULT_COLOR_PALETTE } from "@tasktrove/constants"
import { CurrencyRewardPopover } from "@/components/task/currency-reward-popover"
import { CurrencyRewardBadge } from "@/components/task/currency-reward-badge"
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter"
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview"
import { useResetSortOnDrag } from "@/hooks/use-reset-sort-on-drag"

// Constants
const SIDE_PANEL_WIDTH = 320 // 320px = w-80 in Tailwind

// Custom draggable component for side panel task dragging
function SidePanelDragHandle({
  taskId,
  taskTitle,
  children,
}: {
  taskId: Task["id"]
  taskTitle: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { applyDefaultSort, restorePreviousSort } = useResetSortOnDrag()
  const setDraggingTaskIds = useSetAtom(draggingTaskIdsAtom)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    return draggable({
      element,
      getInitialData: () => ({
        type: "list-item",
        id: taskId,
        ids: [taskId],
        index: 0,
        rect: element.getBoundingClientRect(),
      }),
      onGenerateDragPreview: ({ nativeSetDragImage }) => {
        setCustomNativeDragPreview({
          nativeSetDragImage,
          render: ({ container }) => {
            // Create a custom task-like preview
            const preview = document.createElement("div")
            preview.className =
              "bg-background border border-border rounded-lg shadow-lg p-3 flex items-center gap-2 min-w-[200px] max-w-[300px]"
            preview.style.transform = "rotate(2deg)"

            // Add grip icon using textContent for safety
            const grip = document.createElement("div")
            grip.textContent = "⋮⋮"
            grip.className = "text-muted-foreground flex-shrink-0 text-xs"

            // Add task title
            const title = document.createElement("div")
            title.textContent = taskTitle
            title.className = "text-sm font-medium text-foreground truncate flex-1"

            preview.appendChild(grip)
            preview.appendChild(title)

            container.appendChild(preview)
          },
        })
      },
      onDragStart: () => {
        applyDefaultSort()
        setDraggingTaskIds([taskId])
      },
      onDrop: () => {
        restorePreviousSort()
        setDraggingTaskIds([])
      },
    })
  }, [applyDefaultSort, restorePreviousSort, setDraggingTaskIds, taskId, taskTitle])

  return <div ref={ref}>{children}</div>
}

// Section that starts collapsed; `hint` is shown next to the title when collapsed content exists
function CollapsibleSection({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
      <CollapsibleTrigger className="flex w-full items-center gap-1 rounded-md py-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
        {title}
        {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

const METADATA_BUTTON_CLASS =
  "flex items-center gap-2 px-3 py-2.5 rounded-lg cursor-pointer hover:bg-accent/50 transition-all duration-200 bg-muted/30 border border-transparent hover:border-border/50"

type PanelMode = "main" | "more"

// Shared task panel content component
interface TaskPanelContentProps {
  task: Task
  className?: string
  autoSave: (updates: Partial<Task>) => void
  onAddComment: (content: string) => void
  onAddLabel: (labelName?: string) => void
  onRemoveLabel: (labelId: LabelId) => void
  getTaskProject: () => { id: string; name: string; color: string } | null
  markdownEnabled: boolean
}

/**
 * Two views of a task, switched like an accordion:
 * - main (default): labels and due date, then the AI chat filling the panel
 * - more: project and priority, then the description, then subtasks and comments
 */
function TaskPanelContent({
  task,
  className = "",
  autoSave,
  onAddComment,
  onAddLabel,
  onRemoveLabel,
  getTaskProject,
  markdownEnabled,
}: TaskPanelContentProps) {
  const { t } = useTranslation("task")
  const [mode, setMode] = useState<PanelMode>("main")

  // Visual flash when metadata changes
  const getFlashClass = useTaskMetadataFlash(task)

  const settings = useAtomValue(settingsAtom)
  const aiEnabled = settings.ai.enabled && Boolean(settings.ai.apiKey)

  const project = getTaskProject()
  const completedSubtasks = task.subtasks.filter((subtask) => subtask.completed).length

  const viewTabs: { value: PanelMode; label: string }[] = [
    {
      value: "main",
      label: aiEnabled ? t("sidePanel.view.chat", "Chat") : t("sidePanel.view.main", "Task"),
    },
    { value: "more", label: t("sidePanel.view.more", "More") },
  ]

  const descriptionEditor = (
    <MarkdownEditableDiv
      data-testid="editable-div"
      value={task.description || ""}
      onChange={(value: string) => autoSave({ description: value })}
      className="text-sm leading-relaxed text-muted-foreground rounded-lg min-h-[120px] transition-all duration-200 bg-muted/30 px-3 py-2"
      placeholder={t("sidePanel.description.placeholder", "Add description...")}
      multiline={true}
      markdownEnabled={markdownEnabled}
    />
  )

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <TaskDebugBadge task={task} />

      {/* Chat / More toggle */}
      <div className="flex-shrink-0 px-4 pt-3">
        <div
          role="tablist"
          aria-label={t("sidePanel.views", "Task views")}
          className="grid grid-cols-2 gap-1 rounded-full bg-muted/50 p-1"
        >
          {viewTabs.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-all",
                mode === value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value === "main" && aiEnabled ? (
                <Sparkles className="size-3.5" />
              ) : value === "more" ? (
                <MoreHorizontal className="size-3.5" />
              ) : null}
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === "main" ? (
        <>
          {/* Labels & Due Date */}
          <div className="grid flex-shrink-0 grid-cols-2 gap-2.5 px-4 pt-4">
            <LabelContent
              task={task}
              onAddLabel={onAddLabel}
              onRemoveLabel={onRemoveLabel}
              mode="inline"
              variant="panel"
              className={cn("min-w-0", getFlashClass("labels"))}
            />
            <TaskSchedulePopover taskId={task.id}>
              <TaskScheduleTrigger
                dueDate={task.dueDate}
                dueTime={task.dueTime}
                recurring={task.recurring}
                recurringMode={task.recurringMode}
                completed={task.completed}
                variant="panel"
                className={cn("text-sm font-medium truncate", getFlashClass("schedule"))}
                fallbackLabel={t("sidePanel.dueDate.placeholder", "Due Date")}
              />
            </TaskSchedulePopover>
          </div>

          {/* AI chat fills the rest, composer pinned to the bottom */}
          {aiEnabled ? (
            <MobileTaskAiChat key={task.id} task={task} className="mt-2 flex-1" />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent">
              {descriptionEditor}
            </div>
          )}
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent">
          <div className="flex min-h-full flex-col gap-4 px-4 py-4">
            {/* Project & Priority */}
            <div className="grid grid-cols-2 gap-2.5">
              <ProjectPopover task={task}>
                <div
                  className={cn(
                    METADATA_BUTTON_CLASS,
                    "text-muted-foreground",
                    getFlashClass("project"),
                  )}
                >
                  {project ? (
                    <>
                      <Folder className="size-4" style={{ color: project.color }} />
                      <span className="text-sm font-medium truncate">{project.name}</span>
                    </>
                  ) : (
                    <>
                      <Folder className="h-4 w-4" />
                      <span className="text-sm font-medium">
                        {t("sidePanel.category.project", "Project")}
                      </span>
                    </>
                  )}
                </div>
              </ProjectPopover>

              <PriorityPopover task={task}>
                <div
                  className={cn(
                    METADATA_BUTTON_CLASS,
                    task.priority < 4
                      ? getPriorityTextColor(task.priority)
                      : "text-muted-foreground",
                    getFlashClass("priority"),
                  )}
                >
                  <Flag className="h-4 w-4" />
                  <span className="text-sm font-medium">
                    {task.priority < 4
                      ? `P${task.priority}`
                      : t("sidePanel.category.priority", "Priority")}
                  </span>
                </div>
              </PriorityPopover>

              {isPro() && (
                <AssigneeManagementPopover task={task}>
                  <button
                    type="button"
                    className={cn(
                      METADATA_BUTTON_CLASS,
                      "col-span-2 text-muted-foreground w-full text-left",
                      getFlashClass("assignees"),
                    )}
                  >
                    <Users className="h-4 w-4" />
                    <div className="flex-1 min-w-0">
                      <AssigneeBadges task={task} className="gap-1" />
                    </div>
                  </button>
                </AssigneeManagementPopover>
              )}

              {isPro() && (
                <div className="col-span-2">
                  <CurrencyRewardPopover task={task}>
                    <CurrencyRewardBadge task={task} />
                  </CurrencyRewardPopover>
                </div>
              )}
            </div>

            {/* Description takes the space the chat had (it's already in main without AI) */}
            {aiEnabled && <div className="flex-1">{descriptionEditor}</div>}

            {/* Subtasks and comments where the chat input was - compact, collapsed */}
            <div className={cn("space-y-1", !aiEnabled && "mt-auto")}>
              <TaskCompletionHistory task={task} />
              <CollapsibleSection
                title={t("sidePanel.subtasks.title", "Subtasks")}
                hint={
                  task.subtasks.length > 0
                    ? `${completedSubtasks}/${task.subtasks.length}`
                    : undefined
                }
              >
                <SubtaskContent task={task} mode="inline" scrollToBottomKey={1} />
              </CollapsibleSection>
              <CollapsibleSection
                title={t("sidePanel.comments.title", "Comments")}
                hint={task.comments.length > 0 ? String(task.comments.length) : undefined}
              >
                <CommentContent task={task} onAddComment={onAddComment} mode="inline" />
              </CollapsibleSection>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface TaskSidePanelProps {
  isOpen: boolean
  onClose: () => void
  variant?: "overlay" | "resizable"
}

export function TaskSidePanel({ isOpen, onClose, variant = "overlay" }: TaskSidePanelProps) {
  const isMobile = useIsMobile()
  const [isAutoSaving, setIsAutoSaving] = useState(false)
  const { t } = useTranslation("task")

  // Atom actions
  const updateTask = useSetAtom(updateTaskAtom)
  const toggleTask = useSetAtom(toggleTaskAtom)
  const addComment = useSetAtom(addCommentAtom)
  const addLabelAndWaitForRealId = useSetAtom(addLabelAndWaitForRealIdAtom)
  const deleteTask = useSetAtom(deleteTaskAtom)
  const focusTask = useSetAtom(focusTaskActionAtom)

  // Atom values
  const task = useAtomValue(selectedTaskAtom)
  const allLabels = useAtomValue(labelsAtom)
  const allProjects = useAtomValue(projectsAtom)
  const settings = useAtomValue(settingsAtom)

  // Context menu - always visible in side panel
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false)

  const handleArchiveToggle = useCallback(
    (archived: boolean) => {
      if (!task) return
      updateTask({ updateRequest: { id: task.id, archived } })
    },
    [task, updateTask],
  )

  // clean up states when side panel is closed
  useEffect(() => {
    if (!isOpen) {
      setActionsMenuOpen(false)
    }
  }, [isOpen])

  // Auto-save with debouncing
  const debouncedSave = useDebouncedCallback((updates: Partial<Task>) => {
    if (!task) return
    log.debug({ module: "tasks", taskId: task.id, updates }, "Auto-saving task updates")
    updateTask({ updateRequest: { id: task.id, ...updates } })
    setIsAutoSaving(false)
  }, 500)

  const autoSave = useCallback(
    (updates: Partial<Task>) => {
      setIsAutoSaving(true)
      debouncedSave(updates)
    },
    [debouncedSave],
  )

  // Get project information for this task
  const getTaskProject = useCallback(() => {
    if (!task?.projectId || !allProjects.length) return null
    return allProjects.find((project) => project.id === task.projectId) || null
  }, [task?.projectId, allProjects])

  // Handle adding labels
  const handleAddLabel = useCallback(
    async (labelName?: string) => {
      if (!task) return
      const labelToAdd = labelName?.trim()
      if (labelToAdd) {
        const existingLabel = allLabels.find(
          (label) => label.name.toLowerCase() === labelToAdd.toLowerCase(),
        )

        let labelId: LabelId | undefined
        if (!existingLabel) {
          const randomColor =
            DEFAULT_COLOR_PALETTE[Math.floor(Math.random() * DEFAULT_COLOR_PALETTE.length)]

          // Wait for the real label ID from the server
          labelId = await addLabelAndWaitForRealId({
            name: labelToAdd,
            color: randomColor,
          })
        } else {
          labelId = existingLabel.id
        }

        // Guard against undefined labelId
        if (!labelId) return

        if (!task.labels.includes(labelId)) {
          const updatedLabels = [...task.labels, labelId]
          autoSave({ labels: updatedLabels })
        }
      }
    },
    [task, allLabels, addLabelAndWaitForRealId, autoSave],
  )

  // Handle removing labels
  const handleRemoveLabel = useCallback(
    (labelIdToRemove: LabelId) => {
      if (!task) return
      const updatedLabels = task.labels.filter((labelId) => labelId !== labelIdToRemove)
      autoSave({ labels: updatedLabels })
    },
    [task, autoSave],
  )

  // Handle adding comments
  const handleAddComment = useCallback(
    (content: string) => {
      if (!task) return
      addComment({ taskId: task.id, content })
    },
    [task, addComment],
  )

  // Task panel shortcuts are now handled by the unified keyboard system
  // in main-layout-wrapper.tsx to ensure proper context management

  if (!isOpen || !task) return null

  // Mobile: Bottom drawer
  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={() => onClose()} direction="bottom">
        <DrawerContent
          className={cn(
            "focus:outline-none [&>div:first-child]:cursor-grab [&>div:first-child]:active:cursor-grabbing",
            // Fixed height (no snap points) so the chat fills the drawer and its composer stays on screen
            "!h-[88dvh] !max-h-[88dvh]",
          )}
          thinHandle={isMobile}
        >
          <DrawerHeader className="px-5 pt-1 pb-4">
            <DrawerTitle className="sr-only">
              {t("sidePanel.title", "Task Details: {{- title}}", { title: task.title })}
            </DrawerTitle>
            <div className="flex items-start gap-3 text-left">
              <TaskCheckbox
                checked={task.completed}
                onCheckedChange={() => toggleTask(task.id)}
                className="mt-1 size-7 flex-shrink-0"
              />
              <div className="flex-1 min-w-0">
                <EditableDiv
                  data-testid="editable-div"
                  value={task.title}
                  onChange={(value: string) => autoSave({ title: value })}
                  className={cn(
                    "text-xl font-semibold leading-snug tracking-tight break-words rounded",
                    task.completed ? "text-muted-foreground line-through" : "text-foreground",
                  )}
                  placeholder={t("sidePanel.taskTitle.placeholder", "Task title...")}
                />
              </div>
              <div className="flex items-center gap-0.5 -mr-2">
                <TaskActionsMenu
                  task={task}
                  isVisible={true}
                  onDeleteClick={() => deleteTask(task.id)}
                  onArchiveToggle={handleArchiveToggle}
                  isSubTask={false}
                  open={actionsMenuOpen}
                  onOpenChange={setActionsMenuOpen}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onClose}
                  className="size-10 flex-shrink-0 rounded-full"
                  aria-label={t("sidePanel.close", "Close")}
                >
                  <X className="size-5" />
                </Button>
              </div>
            </div>
          </DrawerHeader>

          {/* Body fills the drawer; the AI chat inside scrolls and keeps its composer pinned */}
          <div className="flex min-h-0 flex-1 flex-col">
            <MobileTaskPanelContent
              task={task}
              autoSave={autoSave}
              onAddComment={handleAddComment}
              onAddLabel={handleAddLabel}
              onRemoveLabel={handleRemoveLabel}
              markdownEnabled={settings.general.markdownEnabled}
            />
          </div>

          {/* Auto-save indicator for mobile */}
          {isAutoSaving && (
            <div className="flex-shrink-0 border-t border-border/50 bg-background/95 backdrop-blur-sm">
              <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground px-4 py-3">
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                <span>{t("sidePanel.autoSave.saving", "Saving...")}</span>
              </div>
            </div>
          )}
        </DrawerContent>
      </Drawer>
    )
  }

  // Desktop: Right side panel (responsive width)
  return (
    <div
      className={cn(
        "bg-background/95 backdrop-blur-sm border-l border-border/50 flex flex-col transition-transform duration-300 ease-in-out",
        variant === "overlay"
          ? "absolute top-0 right-0 z-30 shadow-lg translate-x-0 h-full"
          : "w-full shadow-none h-full",
      )}
      style={variant === "overlay" ? { width: `${SIDE_PANEL_WIDTH}px` } : undefined}
    >
      {/* Fixed Header */}
      <div className="flex-shrink-0 border-b border-border/50 bg-background/95 backdrop-blur-sm">
        <div className="py-4 px-1">
          <div className="flex items-center gap-1">
            {/* Drag handle for desktop */}
            <SidePanelDragHandle taskId={task.id} taskTitle={task.title}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 flex-shrink-0 cursor-grab hover:bg-muted/50"
                title="Drag task"
              >
                <GripVertical className="h-4 w-4" />
              </Button>
            </SidePanelDragHandle>
            <TaskCheckbox
              checked={task.completed}
              onCheckedChange={() => toggleTask(task.id)}
              className="flex-shrink-0"
            />
            <div className="flex-1 flex items-center gap-2 min-w-0 truncate">
              <EditableDiv
                data-testid="editable-div"
                value={task.title}
                onChange={(value: string) => autoSave({ title: value })}
                className={cn(
                  "text-lg font-medium w-fit max-w-xs hover:bg-accent px-2 py-1 rounded min-w-0",
                  task.completed ? "text-muted-foreground" : "text-foreground",
                )}
                placeholder="Task title..."
              />
              {/* Favorite feature removed */}
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => focusTask(task.id)}
                className="h-8 w-8 flex-shrink-0"
                title="Focus on task in list"
              >
                <Crosshair className="h-4 w-4" />
              </Button>
              <TaskActionsMenu
                task={task}
                isVisible={true}
                onDeleteClick={() => deleteTask(task.id)}
                onArchiveToggle={handleArchiveToggle}
                isSubTask={false}
                open={actionsMenuOpen}
                onOpenChange={setActionsMenuOpen}
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8 flex-shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Content fills the panel; each view scrolls its own middle area */}
      <div className="flex min-h-0 flex-1 flex-col">
        <TaskPanelContent
          key={task.id}
          task={task}
          autoSave={autoSave}
          onAddComment={handleAddComment}
          onAddLabel={handleAddLabel}
          onRemoveLabel={handleRemoveLabel}
          getTaskProject={getTaskProject}
          markdownEnabled={settings.general.markdownEnabled}
        />
      </div>

      {/* Fixed Footer - Auto-save indicator */}
      {isAutoSaving && (
        <div className="flex-shrink-0 border-t border-border/50 bg-background/95 backdrop-blur-sm">
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground px-4 py-3">
            <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
            <span>Saving...</span>
          </div>
        </div>
      )}
    </div>
  )
}
