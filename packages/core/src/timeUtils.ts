/**
 * Regular expression used to validate and parse supported time formats.
 *
 * Supported formats:
 * - 06:00 PM
 * - 06:00:00 PM
 * - 18:00
 * - 18:00:00
 */
const TIME_REGEX = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i;

/**
 * Converts a time string to 24-hour hh:mm:ss format.
 *
 * Supported formats:
 * - 06:00 PM
 * - 06:00:00 PM
 * - 18:00
 * - 18:00:00
 *
 * Examples:
 * 06:00 PM      -> 18:00:00
 * 08:00:00 PM  -> 20:00:00
 * 12:00 AM     -> 00:00:00
 * 12:00 PM     -> 12:00:00
 *
 * Throws:
 * - Unsupported format
 * - Invalid hour value
 * - Invalid minute value
 * - Invalid second value
 */
export function convertTo24HourFormat(timeValue: string): string {
  const normalizedTime = timeValue.trim();

  const match = TIME_REGEX.exec(normalizedTime);

  if (!match) {
    throw new Error(
      `[TIME] Unsupported time format: "${normalizedTime}". ` +
        `Expected formats: HH:mm, HH:mm:ss, HH:mm AM/PM, or HH:mm:ss AM/PM.`,
    );
  }

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? "00");
  const meridiem = (match[4] ?? "").toUpperCase();

  // Validate minutes
  if (minutes > 59) {
    throw new Error(`[TIME] Invalid minutes value in "${normalizedTime}"`);
  }

  // Validate seconds
  if (seconds > 59) {
    throw new Error(`[TIME] Invalid seconds value in "${normalizedTime}"`);
  }

  if (meridiem) {
    // 12-hour format validation
    if (hours < 1 || hours > 12) {
      throw new Error(`[TIME] Hour must be between 1 and 12 for AM/PM format: "${normalizedTime}"`);
    }

    if (meridiem === "AM" && hours === 12) {
      hours = 0;
    }

    if (meridiem === "PM" && hours !== 12) {
      hours += 12;
    }
  } else {
    // 24-hour format validation
    if (hours > 23) {
      throw new Error(
        `[TIME] Hour must be between 0 and 23 for 24-hour format: "${normalizedTime}"`,
      );
    }
  }

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Formats day, month, and year integers into a DD-MM-YYYY string.
 *
 * This is the format expected by CRF masked date input fields when typed
 * sequentially (e.g., via UICommands.genericTypeSequentially).
 *
 * Examples:
 *  formatDateDDMMYYYY(5, 3, 2024)   -> "05-03-2024"
 *  formatDateDDMMYYYY(15, 11, 2025) -> "15-11-2025"
 *
 * Throws:
 * - Day out of range (1–31)
 * - Month out of range (1–12)
 * - Year not a positive integer
 */
export function formatDateDDMMYYYY(day: number, month: number, year: number): string {
  if (day < 1 || day > 31) {
    throw new Error(`[DATE] Day must be between 1 and 31, got: ${day}`);
  }
  if (month < 1 || month > 12) {
    throw new Error(`[DATE] Month must be between 1 and 12, got: ${month}`);
  }
  if (!Number.isInteger(year) || year < 1) {
    throw new Error(`[DATE] Year must be a positive integer, got: ${year}`);
  }
  return `${String(day).padStart(2, "0")}-${String(month).padStart(2, "0")}-${year}`;
}
