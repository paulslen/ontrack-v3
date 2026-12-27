/**
 * Short, human summary of an RRULE ("Every Mon, Thu", "Monthly on the 15th") for compact UI.
 */

import { parseRRule } from "./recurring-task-processor";

const WEEKDAY_ORDER = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
const WEEKDAY_SHORT: Record<string, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function monthDayText(day: number): string {
  if (day === -1) return "last day";
  if (day < 0) return `${ordinal(-day)} last day`;
  return ordinal(day);
}

function setPosText(pos: number): string {
  return pos === -1 ? "last" : pos < 0 ? `${ordinal(-pos)} last` : ordinal(pos);
}

/** "MO", "1MO", "-1FR" → weekday code and optional position */
function splitWeekday(value: string): { code: string; pos: number | null } {
  const match = value.match(/^([+-]?\d+)?([A-Z]{2})$/);
  if (!match) return { code: value, pos: null };
  return { code: match[2] ?? value, pos: match[1] ? Number(match[1]) : null };
}

function weekdayList(codes: string[]): string {
  const unique = WEEKDAY_ORDER.filter((code) => codes.includes(code));
  const set = unique.join(",");
  if (set === "MO,TU,WE,TH,FR") return "weekday";
  if (set === "SA,SU") return "weekend day";
  if (unique.length === 7) return "day";
  return unique.map((code) => WEEKDAY_SHORT[code] ?? code).join(", ");
}

function summarizeSingle(rrule: string): string | null {
  const parsed = parseRRule(rrule);
  if (!parsed) return null;
  const interval = parsed.interval && parsed.interval > 1 ? parsed.interval : 1;
  const byday = parsed.byday ?? [];

  switch (parsed.freq) {
    case "DAILY":
      return interval === 1 ? "Every day" : `Every ${interval} days`;

    case "WEEKLY": {
      if (byday.length === 0) {
        return interval === 1 ? "Every week" : `Every ${interval} weeks`;
      }
      const days = weekdayList(byday.map((d) => splitWeekday(d).code));
      return interval === 1
        ? `Every ${days}`
        : `Every ${interval} weeks on ${days}`;
    }

    case "MONTHLY": {
      const prefix = interval === 1 ? "Monthly" : `Every ${interval} months`;
      if (parsed.bymonthday && parsed.bymonthday.length > 0) {
        const days = [...parsed.bymonthday]
          .sort((a, b) => a - b)
          .map(monthDayText);
        return `${prefix} on the ${days.join(", ")}`;
      }
      if (byday.length > 0) {
        const parts = byday.map(splitWeekday);
        const pos = parts[0]?.pos ?? parsed.bysetpos?.[0] ?? null;
        const days = weekdayList(parts.map((p) => p.code));
        return pos !== null
          ? `${prefix} on the ${setPosText(pos)} ${days}`
          : `${prefix} on ${days}`;
      }
      return prefix;
    }

    case "YEARLY": {
      const prefix = interval === 1 ? "Yearly" : `Every ${interval} years`;
      const months = (parsed.bymonth ?? []).map(
        (m) => MONTH_SHORT[m - 1] ?? String(m),
      );
      const day = parsed.bymonthday?.[0];
      if (months.length > 0 && day !== undefined) {
        return `${prefix} on ${months.join(", ")} ${day}`;
      }
      if (months.length > 0) return `${prefix} in ${months.join(", ")}`;
      return prefix;
    }

    default:
      return null;
  }
}

/** Short summary of a (possibly multi-line) RRULE; null when it can't be described */
export function summarizeRecurrence(rrule: string): string | null {
  const lines = rrule
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  if (lines.length > 1) return "Custom schedule";

  const base = summarizeSingle(rrule);
  if (!base) return null;

  const parsed = parseRRule(rrule);
  if (parsed?.count !== undefined) {
    return `${base}, ${parsed.count} more`;
  }
  if (parsed?.until) {
    const until = parsed.until;
    const month = MONTH_SHORT[Number(until.slice(4, 6)) - 1] ?? "";
    return `${base} until ${month} ${Number(until.slice(6, 8))}, ${until.slice(0, 4)}`;
  }
  return base;
}
