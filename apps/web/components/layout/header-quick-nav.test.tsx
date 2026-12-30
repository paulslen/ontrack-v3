import React from "react"
import { afterEach, describe, it, expect, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { atom, Provider } from "jotai"

interface MockLabel {
  id: string
  name: string
  slug: string
  color: string
}

const LABEL_ID_1 = "11111111-1111-4111-8111-111111111111"
const LABEL_ID_2 = "22222222-2222-4222-8222-222222222222"

const mockAtoms = vi.hoisted(() => {
  const labels: MockLabel[] = []
  return { labels, pathname: "/today" }
})

vi.mock("@tasktrove/atoms/data/base/atoms", () => ({
  labelsAtom: atom(() => mockAtoms.labels),
}))

vi.mock("@tasktrove/atoms/ui/task-counts", () => ({
  taskCountsAtom: atom(() => ({ today: 4, thisWeek: 7 })),
  labelTaskCountsAtom: atom(() => ({ "11111111-1111-4111-8111-111111111111": 2 })),
}))

vi.mock("@tasktrove/atoms/ui/navigation", () => ({
  pathnameAtom: atom(() => mockAtoms.pathname),
}))

vi.mock("@tasktrove/utils/routing", () => ({
  createLabelSlug: (label: { slug: string }) => label.slug,
}))

vi.mock("@tasktrove/i18n", () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string) => fallback,
  }),
}))

import { HeaderQuickNav } from "./header-quick-nav"

// Fresh store per render so the mocked atoms re-read the current mock values
const renderNav = (variant?: "pills" | "dots") =>
  render(
    <Provider>
      <HeaderQuickNav variant={variant} />
    </Provider>,
  )

afterEach(cleanup)

describe("HeaderQuickNav", () => {
  it("always shows Today, This week and every label, with counts", () => {
    mockAtoms.labels = [
      { id: LABEL_ID_1, name: "Work", slug: "work", color: "#ff0000" },
      { id: LABEL_ID_2, name: "Home", slug: "home", color: "#00ff00" },
    ]
    mockAtoms.pathname = "/today"
    renderNav()

    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/today",
      "/this-week",
      "/labels/work",
      "/labels/home",
    ])
    expect(screen.getByRole("link", { name: /Today/ })).toHaveTextContent("4")
    expect(screen.getByRole("link", { name: /This week/ })).toHaveTextContent("7")
    expect(screen.getByRole("link", { name: /Work/ })).toHaveTextContent("2")
    // Labels without open tasks show no count
    expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument()
  })

  it("highlights the current page instead of hiding it", () => {
    mockAtoms.labels = [{ id: LABEL_ID_1, name: "Work", slug: "work", color: "#ff0000" }]
    mockAtoms.pathname = "/this-week"
    renderNav()

    const thisWeek = screen.getByRole("link", { name: /This week/ })
    expect(thisWeek).toHaveAttribute("aria-current", "page")
    expect(thisWeek.className).toContain("bg-foreground")
    expect(screen.getByRole("link", { name: /Today/ })).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: /Work/ })).not.toHaveAttribute("aria-current")
  })

  it("highlights nothing on a page outside the nav", () => {
    mockAtoms.labels = []
    mockAtoms.pathname = "/inbox"
    renderNav()

    expect(screen.getAllByRole("link")).toHaveLength(2)
    expect(screen.queryByRole("link", { current: "page" })).not.toBeInTheDocument()
  })

  describe("dots variant (mobile)", () => {
    it("shows Today and every label, including the current page, named for screen readers", () => {
      mockAtoms.labels = [
        { id: LABEL_ID_1, name: "Work", slug: "work", color: "#ff0000" },
        { id: LABEL_ID_2, name: "Home", slug: "home", color: "#00ff00" },
      ]
      mockAtoms.pathname = "/today"
      renderNav("dots")

      expect(screen.getByRole("link", { name: "Today" })).toHaveAttribute("href", "/today")
      expect(screen.getByRole("link", { name: "This week" })).toHaveAttribute("href", "/this-week")
      expect(screen.getByRole("link", { name: "Work" })).toHaveAttribute("href", "/labels/work")
      expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/labels/home")
    })

    it("marks the current page", () => {
      mockAtoms.labels = [{ id: LABEL_ID_1, name: "Work", slug: "work", color: "#ff0000" }]
      mockAtoms.pathname = "/labels/work"
      renderNav("dots")

      const current = screen.getByRole("link", { name: "Work" })
      expect(current).toHaveAttribute("aria-current", "page")
      // The current page shows its name, the others are just dots
      expect(current).toHaveTextContent("Work")
      expect(screen.getByRole("link", { name: "Today" })).not.toHaveAttribute("aria-current")
      expect(screen.getByRole("link", { name: "Today" })).toHaveTextContent("")
    })
  })
})
