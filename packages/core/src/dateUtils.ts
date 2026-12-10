/** Standalone date-formatting helpers (runner-neutral). */

/**
 * Reformat a `DDMMMYYYY`-style date string with U+200E marks inserted between segments.
 * Note: both branches currently produce identical output regardless of `format` — the
 * parameter doesn't actually change the result. Flagging, not changing, since that's
 * outside this pass's scope.
 */
export function getDateInSpecifiedFormat(date: string, format: string = "dd MMM yyyy"): string {
  if (format === "ddMMMyyyy") {
    return date.slice(0, 2) + "‎" + date.slice(2, 5) + "‎" + date.slice(5);
  } else {
    return date.slice(0, 2) + "‎" + date.slice(2, 5) + "‎" + date.slice(5);
  }
}

/** Today's date formatted as "DD MMM YYYY" (e.g. "17 Sep 2026"). */
export function getCurrentDateFormatted(): string {
  const date = new Date();
  const formatter = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const parts = formatter.formatToParts(date);

  // Extract values from parts array
  const day = parts.find((p) => p.type === "day")?.value;
  const month = parts.find((p) => p.type === "month")?.value.substring(0, 3); // Force 3 chars
  const year = parts.find((p) => p.type === "year")?.value;

  return `${day} ${month} ${year}`;
}

/** Today's date plus `daysToAdd` days, rendered into a custom `format` template (tokens: `yyyy`, `MMM`, `dd`, `HH`, `mm`, `ss`). */
export function getFormattedDateInFormat(
  daysToAdd: number,
  format: string = "dd MMM yyyy",
): string {
  const date = new Date();
  date.setDate(date.getDate() + daysToAdd);

  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {
    dd: parts.find((p) => p.type === "day")?.value || "",
    // Forces the month to be exactly 3 characters (e.g., Sept -> Sep)
    MMM: (parts.find((p) => p.type === "month")?.value || "").substring(0, 3),
    yyyy: parts.find((p) => p.type === "year")?.value || "",
    HH: parts.find((p) => p.type === "hour")?.value || "",
    mm: parts.find((p) => p.type === "minute")?.value || "",
    ss: parts.find((p) => p.type === "second")?.value || "",
  };

  return format.replace(/yyyy|MMM|dd|HH|mm|ss/g, (matched) => map[matched]);
}

/** Today's date plus `daysToAdd` days, formatted as "DD MMM YYYY" (`_format` is currently unused). */
export function getFormattedDate(daysToAdd: number, _format: string): string {
  const date = new Date();

  // Safely add days; setDate handles month/year roll-overs automatically
  date.setDate(date.getDate() + daysToAdd);

  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).formatToParts(date);

  const day = parts.find((p) => p.type === "day")?.value;
  const month = parts.find((p) => p.type === "month")?.value.substring(0, 3);
  const year = parts.find((p) => p.type === "year")?.value;

  return `${day} ${month} ${year}`;
}

/**
 * Converts a "DD/MM/YYYY" date string (as commonly used in test data JSON) into the
 * "DD MMM YYYY" display format shown in UI grids (e.g. an audit-history table), so that
 * literal string assertions against displayed date values succeed.
 */
export function convertSlashDateToDisplayFormat(dateStr: string): string {
  const monthNames = [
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
  ];
  const [day, month, year] = dateStr.split("/");
  const monthIndex = parseInt(month, 10) - 1;
  return `${day} ${monthNames[monthIndex]} ${year}`;
}

/** Current time minus `minutesToSubtract`, as "HH:mm" — clamped to never go below 00:01 or roll back a day. */
export function getAdjustedTime(minutesToSubtract: number): string {
  const now = new Date();
  const currentHours = now.getHours();
  const currentMinutes = now.getMinutes();

  let finalMinutesToSubtract = minutesToSubtract;

  // RULE 1: If current time is between 00:00 and 00:30,
  // force subtraction of only 5 minutes.
  if (currentHours === 0 && currentMinutes <= 30) {
    finalMinutesToSubtract = -5;
  }

  // Apply the subtraction
  // Note: setMinutes automatically handles rolling back hours/days if needed.
  now.setMinutes(currentMinutes + finalMinutesToSubtract);

  // RULE 2: Ensure the time is never less than 00:01.
  // If the date rolled back to a previous day (hour < 0) or is exactly 00:00, reset to 00:01.
  if (now.getHours() < currentHours || (now.getHours() === 0 && now.getMinutes() === 0)) {
    // This handles cases where subtracting minutes would cross midnight into yesterday
    if (
      now.getDate() !== new Date().getDate() ||
      now.getHours() < 0 ||
      (now.getHours() === 0 && now.getMinutes() === 0)
    ) {
      now.setHours(0, 1, 0, 0);
    }
  }

  // Format to "HH:mm"
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");

  return `${hh}:${mm}`;
}
