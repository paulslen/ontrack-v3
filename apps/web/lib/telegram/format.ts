/** Telegram rejects messages over 4096 characters; leave room for HTML tags */
const MAX_CHUNK_LENGTH = 3500

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

/**
 * Converts the light markdown Claude writes into Telegram's HTML subset:
 * headings and **bold** become <b>, `code` becomes <code>, list markers become bullets.
 */
export function markdownToTelegramHtml(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) =>
      escapeHtml(line)
        .replace(/^#{1,6}\s+(.*)$/, "<b>$1</b>")
        .replace(/^(\s*)[-*]\s+/, "$1• ")
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
        .replace(/`([^`\n]+)`/g, "<code>$1</code>"),
    )
    .join("\n")
}

/** Splits text into pieces Telegram accepts, breaking between lines where possible */
export function splitIntoChunks(text: string, maxLength: number = MAX_CHUNK_LENGTH): string[] {
  const chunks: string[] = []
  let current = ""
  for (const line of text.split("\n")) {
    const candidate = current ? `${current}\n${line}` : line
    if (candidate.length <= maxLength) {
      current = candidate
      continue
    }
    if (current) chunks.push(current)
    let rest = line
    while (rest.length > maxLength) {
      chunks.push(rest.slice(0, maxLength))
      rest = rest.slice(maxLength)
    }
    current = rest
  }
  if (current.trim()) chunks.push(current)
  return chunks
}
