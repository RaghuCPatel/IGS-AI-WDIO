/**
 * Generated dates and times, and the current day and time for pickers.
 * Part of `@igs/mobile-core/generateAndStore` (split out of it for CW-020; import from there).
 */
import { addDays, format } from "date-fns";
import { log } from "../log";

/**
 * Generates a date string in 'DD/MM/YYYY' format.
 * @param offsetDays - Number of days from today (0 = today, 1 = tomorrow, etc.)
 * @returns formatted date string (e.g., '21/07/2025')
 */
export function generateFutureDate(offsetDays: number = 0): string {
  const date = addDays(new Date(), offsetDays);
  return format(date, "dd/MM/yyyy");
}

/**
 * Returns a date string in 'YYYY-MM-DD' format for given relative keyword or offset.
 *
 * @param type - 'today' | 'tomorrow' | 'past' | 'future'
 * @param daysAhead - Number of days ahead (for 'future' type)
 */
export function getDateString(
  type: "today" | "tomorrow" | "past" | "future" = "today",
  daysAhead: number = 0,
): string {
  const date = new Date();

  switch (type) {
    case "tomorrow":
      date.setDate(date.getDate() + 1);
      break;
    case "past":
      date.setDate(date.getDate() - daysAhead);
      break;
    case "future":
      date.setDate(date.getDate() + daysAhead);
      break;
    // 'today' case does nothing
  }

  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0"); // months are 0-indexed
  const day = `${date.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/**
 * Generates a random future date in DD/MM/YYYY format.
 * The date will be between 1-2 years from now.
 */
export function generatingRandomDate(): string {
  const currentYear = new Date().getFullYear();
  const minYear = currentYear + 1;
  const maxYear = currentYear + 2;
  const randomYear = Math.floor(Math.random() * (maxYear - minYear + 1)) + minYear;
  const randomMonth = Math.floor(Math.random() * 12);
  const daysInMonth = new Date(randomYear, randomMonth + 1, 0).getDate();
  const randomDay = Math.floor(Math.random() * daysInMonth) + 1;
  const randomDate = new Date(randomYear, randomMonth, randomDay);
  const dd = String(randomDate.getDate()).padStart(2, "0");
  const mm = String(randomDate.getMonth() + 1).padStart(2, "0");
  const yyyy = String(randomDate.getFullYear());
  const selectDate = `${dd}/${mm}/${yyyy}`;
  return selectDate;
}

/**
 * Generate future date string in 'DD MMM YYYY' format
 * @param daysOffset - Number of days to add to current date
 * @returns Future date in DD MMM YYYY format
 */
export function generateFutureDateDDMMYYYY(daysOffset: number): string {
  const currentDate = new Date();
  currentDate.setDate(currentDate.getDate() + daysOffset);

  // Format using date-fns to get proper month name format like "12 Feb 2025"
  const formattedDate = format(currentDate, "dd MMM yyyy");
  log.debug(`Generated future date: ${formattedDate}`);

  return formattedDate;
}

/**
 * Generate date string based on type (future, past, or current) in 'DD MMM YYYY' format
 * @param dateType - Type of date: 'future', 'past', or 'current'
 * @param daysOffset - Number of days to offset from current date
 * @returns Generated date in DD MMM YYYY format
 */
export function generateDateDDMMYYYY(
  dateType: "future" | "past" | "current",
  daysOffset: number,
): string {
  const currentDate = new Date();

  if (dateType === "future") {
    currentDate.setDate(currentDate.getDate() + daysOffset);
  } else if (dateType === "past") {
    currentDate.setDate(currentDate.getDate() - daysOffset);
  }
  // For 'current', we don't modify the date

  // Format using date-fns to get proper month name format like "12 Feb 2025"
  const formattedDate = format(currentDate, "dd MMM yyyy");
  log.debug(`Generated ${dateType} date (offset: ${daysOffset}): ${formattedDate}`);

  return formattedDate;
}

/**
 * Convert MM/DD/YYYY to DD Mon YYYY format
 * @param dateString - Date in MM/DD/YYYY format
 * @returns Date in DD Mon YYYY format
 */
export function convertDateFormat(dateString: string): string {
  try {
    const months = [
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

    const [month, day, year] = dateString.split("/");
    const monthIndex = parseInt(month) - 1;
    const monthName = months[monthIndex];

    return `${day.padStart(2, "0")} ${monthName} ${year}`;
  } catch (_error) {
    log.warn(`Date conversion failed, using original: ${dateString}`);
    return dateString;
  }
}

/**
 * Generates a random time in HH:MM format.
 * @param key - Key to save the generated time
 * @param format - Time format ('24h' | '12h')
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateTime(
  _key: string,
  format: "24h" | "12h" = "24h",
  _jsonFilePath?: string,
): Promise<string> {
  const hour = Math.floor(Math.random() * (format === "24h" ? 24 : 12));
  const minute = Math.floor(Math.random() * 60);

  let value: string;
  if (format === "12h") {
    const period = Math.random() < 0.5 ? "AM" : "PM";
    const displayHour = hour === 0 ? 12 : hour;
    value = `${displayHour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")} ${period}`;
  } else {
    value = `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`;
  }

  return value;
}

/**
 * Gets the current day of the month as a string (1-31)
 * Useful for date picker interactions where you need to click on a specific day cell
 * @returns Current day as string (e.g., '15', '3', '28')
 */
export function getCurrentDay(): string {
  return new Date().getDate().toString();
}

/**
 * Gets current time components formatted for UI time pickers
 * @returns Object containing 12-hour format hour, formatted minute label, and rounded minute value
 */
export function getCurrentTimeComponents() {
  const now = new Date();
  const hour24 = now.getHours();

  // Clock UI often uses 12-hour labels; convert 24->12 with 12 instead of 0
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  // Round minutes to nearest 5 (UI likely shows 5-minute increments)
  const rawMin = now.getMinutes();
  const roundedMin = Math.round(rawMin / 5) * 5;
  const minuteLabel = String(roundedMin).padStart(2, "0");

  return { hour12, minuteLabel, roundedMin };
}
