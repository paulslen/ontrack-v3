"use client"

import { useAtomValue } from "jotai"
import { Check, X, Plus, Pencil, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { labelsAtom, projectsAtom, taskByIdAtom } from "@tasktrove/atoms/data/base/atoms"
import type { AssistantAction, AssistantTranscriptItem } from "@tasktrove/types/assistant"
import { summarizeAction, type ActionSummary } from "@/lib/ai/assistant/action-summary"
import type { ActionDecision } from "@/hooks/use-master-assistant"

type ActionItem = Extract<AssistantTranscriptItem, { kind: "action" }>

function useActionSummary(action: AssistantAction): ActionSummary {
  const taskById = useAtomValue(taskByIdAtom)
  const projects = useAtomValue(projectsAtom)
  const labels = useAtomValue(labelsAtom)
  return summarizeAction(action, {
    taskTitle: (id) => taskById.get(id)?.title,
    projectName: (id) => projects.find((p) => p.id === id)?.name,
    labelName: (id) => labels.find((l) => l.id === id)?.name,
  })
}

const STATUS_LABELS: Record<Exclude<ActionItem["status"], "pending">, string> = {
  approved: "Applied",
  rejected: "Rejected",
  failed: "Failed",
}

interface ActionProposalCardProps {
  item: ActionItem
  decision?: ActionDecision
  disabled: boolean
  onDecide: (decision: ActionDecision) => void
}

export function ActionProposalCard({
  item,
  decision,
  disabled,
  onDecide,
}: ActionProposalCardProps) {
  const { title, details } = useActionSummary(item.action)
  const isCreate = item.action.name === "create_task"
  const Icon = isCreate ? Plus : Pencil

  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-4 space-y-3 transition-all animate-in fade-in slide-in-from-bottom-1 duration-200",
        item.status === "pending" ? "border-foreground/15 shadow-sm" : "border-border/60",
      )}
      data-testid="assistant-action-card"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-8 flex-shrink-0 items-center justify-center rounded-full",
            item.status === "approved"
              ? "bg-green-600/10 text-green-600 dark:text-green-500"
              : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {isCreate ? "Create task" : "Update task"}
          </p>
          <p className="text-[0.9375rem] font-semibold leading-snug text-foreground break-words">
            {title}
          </p>
        </div>
        {item.status !== "pending" && (
          <span
            className={cn(
              "flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium flex-shrink-0",
              item.status === "approved" && "bg-green-600/10 text-green-700 dark:text-green-500",
              item.status === "rejected" && "bg-muted text-muted-foreground",
              item.status === "failed" && "bg-destructive/10 text-destructive",
            )}
          >
            {item.status === "approved" && <Check className="size-3" />}
            {item.status === "failed" && <AlertCircle className="size-3" />}
            {STATUS_LABELS[item.status]}
          </span>
        )}
      </div>

      {details.length > 0 && (
        <ul className="space-y-1 pl-11 text-sm text-muted-foreground">
          {details.map((detail) => (
            <li key={detail} className="break-words line-clamp-3">
              {detail}
            </li>
          ))}
        </ul>
      )}

      {item.status === "pending" && (
        <div className="flex gap-2 pl-11">
          <Button
            className={cn(
              "h-10 gap-1.5 rounded-full px-5",
              decision === "rejected" && "opacity-60",
            )}
            disabled={disabled}
            onClick={() => onDecide("approved")}
          >
            <Check className="size-4" />
            Approve
          </Button>
          <Button
            variant={decision === "rejected" ? "secondary" : "ghost"}
            className="h-10 gap-1.5 rounded-full px-5"
            disabled={disabled}
            onClick={() => onDecide("rejected")}
          >
            <X className="size-4" />
            Reject
          </Button>
        </div>
      )}
    </div>
  )
}
