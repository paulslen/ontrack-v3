import { describe, expect, it } from "vitest";
import { summarizeRecurrence } from "./recurrence-summary";

describe("summarizeRecurrence", () => {
  it.each([
    ["RRULE:FREQ=DAILY", "Every day"],
    ["RRULE:FREQ=DAILY;INTERVAL=3", "Every 3 days"],
    ["RRULE:FREQ=WEEKLY", "Every week"],
    ["RRULE:FREQ=WEEKLY;BYDAY=TH,MO", "Every Mon, Thu"],
    ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Every weekday"],
    ["RRULE:FREQ=WEEKLY;BYDAY=SA,SU", "Every weekend day"],
    ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR", "Every 2 weeks on Fri"],
    ["RRULE:FREQ=MONTHLY", "Monthly"],
    ["RRULE:FREQ=MONTHLY;BYMONTHDAY=15", "Monthly on the 15th"],
    ["RRULE:FREQ=MONTHLY;BYMONTHDAY=-1", "Monthly on the last day"],
    ["RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1", "Every 3 months on the 1st"],
    ["RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1", "Monthly on the 1st Mon"],
    ["RRULE:FREQ=MONTHLY;BYDAY=-1FR", "Monthly on the last Fri"],
    ["RRULE:FREQ=YEARLY", "Yearly"],
    ["RRULE:FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=22", "Yearly on Mar 22"],
    ["RRULE:FREQ=DAILY;COUNT=5", "Every day, 5 more"],
    [
      "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270115",
      "Every Mon until Jan 15, 2027",
    ],
    ["RRULE:FREQ=DAILY\nRRULE:FREQ=WEEKLY;BYDAY=MO", "Custom schedule"],
  ])("%s → %s", (rrule, expected) => {
    expect(summarizeRecurrence(rrule)).toBe(expected);
  });

  it("returns null for invalid rules", () => {
    expect(summarizeRecurrence("nonsense")).toBeNull();
    expect(summarizeRecurrence("")).toBeNull();
  });
});
