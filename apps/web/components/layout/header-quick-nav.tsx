"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { useAtomValue } from "jotai"
import { CalendarRange, Sun } from "lucide-react"
import { labelsAtom } from "@tasktrove/atoms/data/base/atoms"
import { taskCountsAtom, labelTaskCountsAtom } from "@tasktrove/atoms/ui/task-counts"
import { pathnameAtom } from "@tasktrove/atoms/ui/navigation"
import { createLabelSlug } from "@tasktrove/utils/routing"
import { useTranslation } from "@tasktrove/i18n"
import { cn } from "@/lib/utils"

interface HeaderQuickNavProps {
  /**
   * "pills": named pills for every destination, the current one highlighted (desktop, beside the title).
   * "dots": compact round buttons - Today, This week, then one color dot per label, current one
   * ringed (mobile).
   */
  variant?: "pills" | "dots"
}

/**
 * Quick navigation between the most-used destinations (Today, This week + every label), shown in the page
 * header so switching views doesn't require opening the sidebar.
 */
export function HeaderQuickNav({ variant = "pills" }: HeaderQuickNavProps) {
  const { t } = useTranslation("layout")
  const labels = useAtomValue(labelsAtom)
  const taskCounts = useAtomValue(taskCountsAtom)
  const labelTaskCounts = useAtomValue(labelTaskCountsAtom)
  const pathname = useAtomValue(pathnameAtom)

  const todayLabel = t("header.today", "Today")
  const thisWeekLabel = t("header.thisWeek", "This week")
  const destinations = labels.map((label) => ({
    id: label.id,
    href: `/labels/${createLabelSlug(label)}`,
    name: label.name,
    color: label.color,
    count: labelTaskCounts[label.id],
  }))

  if (variant === "dots") {
    return (
      <nav
        aria-label={t("header.quickNav", "Quick navigation")}
        className="-ml-1.5 mt-2 flex items-center overflow-x-auto [scrollbar-width:none]"
        data-testid="header-quick-nav"
      >
        <QuickNavDot href="/today" name={todayLabel} isActive={pathname === "/today"}>
          <Sun className="size-[18px]" />
        </QuickNavDot>
        <QuickNavDot href="/this-week" name={thisWeekLabel} isActive={pathname === "/this-week"}>
          <CalendarRange className="size-[18px]" />
        </QuickNavDot>
        {destinations.map((destination) => (
          <QuickNavDot
            key={destination.id}
            href={destination.href}
            name={destination.name}
            isActive={pathname === destination.href}
          >
            <span
              className="size-4 rounded-full"
              style={{ backgroundColor: destination.color }}
              aria-hidden
            />
          </QuickNavDot>
        ))}
      </nav>
    )
  }

  return (
    <nav
      aria-label={t("header.quickNav", "Quick navigation")}
      className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
      data-testid="header-quick-nav"
    >
      <QuickNavPill href="/today" count={taskCounts.today} isActive={pathname === "/today"}>
        {todayLabel}
      </QuickNavPill>
      <QuickNavPill
        href="/this-week"
        count={taskCounts.thisWeek}
        isActive={pathname === "/this-week"}
      >
        {thisWeekLabel}
      </QuickNavPill>
      {destinations.map((destination) => (
        <QuickNavPill
          key={destination.id}
          href={destination.href}
          count={destination.count}
          dotColor={destination.color}
          isActive={pathname === destination.href}
        >
          {destination.name}
        </QuickNavPill>
      ))}
    </nav>
  )
}

interface QuickNavPillProps {
  href: string
  count: number | undefined
  dotColor?: string
  isActive: boolean
  children: ReactNode
}

/** Named pill; the current page's pill is filled so it reads as selected */
function QuickNavPill({ href, count, dotColor, isActive, children }: QuickNavPillProps) {
  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-colors",
        isActive
          ? "bg-foreground text-background"
          : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      {dotColor && (
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: dotColor }}
          aria-hidden
        />
      )}
      <span className="whitespace-nowrap">{children}</span>
      {count !== undefined && count > 0 && (
        <span className="text-xs tabular-nums opacity-60">{count}</span>
      )}
    </Link>
  )
}

interface QuickNavDotProps {
  href: string
  /** Accessible name; the dot itself is purely visual */
  name: string
  isActive: boolean
  children: ReactNode
}

/**
 * 44px tap target holding a small icon or color dot. The current page widens into a ringed
 * pill with its name, since the page header shows no title for these pages.
 */
function QuickNavDot({ href, name, isActive, children }: QuickNavDotProps) {
  return (
    <Link
      href={href}
      aria-label={name}
      title={name}
      aria-current={isActive ? "page" : undefined}
      className={cn("flex h-11 shrink-0 items-center justify-center", isActive ? "px-1" : "w-11")}
    >
      <span
        className={cn(
          "flex h-8 items-center justify-center rounded-full transition-all active:scale-90",
          isActive
            ? "gap-1.5 bg-background pl-2 pr-3 text-sm font-semibold shadow-sm ring-2 ring-foreground"
            : "w-8 text-muted-foreground",
        )}
      >
        {children}
        {isActive && (
          <span className="whitespace-nowrap" aria-hidden>
            {name}
          </span>
        )}
      </span>
    </Link>
  )
}
