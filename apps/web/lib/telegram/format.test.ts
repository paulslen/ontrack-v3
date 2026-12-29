import { describe, it, expect } from "vitest"
import { escapeHtml, markdownToTelegramHtml, splitIntoChunks } from "./format"

describe("markdownToTelegramHtml", () => {
  it("escapes HTML and converts bold, code, headings and bullets", () => {
    const markdown = ["## Today", "- **Call Mom** <urgent>", "* Pay `rent` & bills"].join("\n")
    expect(markdownToTelegramHtml(markdown)).toBe(
      [
        "<b>Today</b>",
        "• <b>Call Mom</b> &lt;urgent&gt;",
        "• Pay <code>rent</code> &amp; bills",
      ].join("\n"),
    )
  })

  it("leaves numbered lists alone", () => {
    expect(markdownToTelegramHtml("1. First\n2. Second")).toBe("1. First\n2. Second")
  })
})

describe("escapeHtml", () => {
  it("escapes the characters Telegram HTML reserves", () => {
    expect(escapeHtml("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d")
  })
})

describe("splitIntoChunks", () => {
  it("keeps short text in one chunk", () => {
    expect(splitIntoChunks("one\ntwo", 100)).toEqual(["one\ntwo"])
  })

  it("breaks between lines, and splits a line that is too long by itself", () => {
    expect(splitIntoChunks("aaaa\nbbbb\ncccccccccc", 9)).toEqual(["aaaa\nbbbb", "ccccccccc", "c"])
  })

  it("drops empty output", () => {
    expect(splitIntoChunks("  ", 10)).toEqual([])
  })
})
