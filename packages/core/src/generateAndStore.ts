import fs from "fs";
import path from "path";
import { addDays, format } from "date-fns";

// Folder holding generated-value JSON files. In the consumer repos this was resolved from the
// module's own location (`<utilities>/web/../data`); a package can't do that, so the consumer's
// re-export shim sets it once: setGeneratedDataDir(path.join(__dirname, "..", "data")).
// Kept on a process-wide key, not a module variable: the CJS build bundles each entry point
// separately and a process may load both the CJS and ESM builds — every copy must see one value.
const DATA_DIR_KEY = Symbol.for("@igs-mobile/core/generatedDataDir");
const sharedState = globalThis as unknown as Record<symbol, string | undefined>;

/**
 * Sets the folder that the default generated-data paths resolve under
 * (`<dir>/generated/generate.json`, `<dir>/<module>/<module>-generate.json`).
 * Calls that pass an explicit `jsonFilePath` do not need it.
 * @param dir - Absolute path, e.g. the consumer's `<utilities>/data`
 */
export function setGeneratedDataDir(dir: string): void {
  sharedState[DATA_DIR_KEY] = dir;
}

function requireGeneratedDataDir(): string {
  const generatedDataDir = sharedState[DATA_DIR_KEY];
  if (!generatedDataDir) {
    throw new Error(
      "@igs/mobile-core: no generated-data folder set — call setGeneratedDataDir(<utilities>/data) " +
        "before using a default generated-data path, or pass jsonFilePath explicitly.",
    );
  }
  return generatedDataDir;
}

const defaultBasePath = (): string =>
  path.join(requireGeneratedDataDir(), "generated", "generate.json");

/**
 * Saves a key-value pair into the specified JSON file.
 * @param key - The key to save
 * @param value - The value to save
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export function saveToJson(key: string, value: string, jsonFilePath?: string): void {
  const basePath = jsonFilePath || defaultBasePath();

  // Ensure the directory exists
  fs.mkdirSync(path.dirname(basePath), { recursive: true });

  let data: Record<string, string> = {};
  if (fs.existsSync(basePath)) {
    try {
      data = JSON.parse(fs.readFileSync(basePath, "utf-8"));
    } catch {
      data = {};
    }
  }
  data[key] = value;
  fs.writeFileSync(basePath, JSON.stringify(data, null, 2));
  console.log(`[GEN] ${key}: ${value} -> ${basePath}`);
}

/**
 * Generates a random string from the given character pool.
 */
function generateRandom(length: number, charPool: string): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += charPool.charAt(Math.floor(Math.random() * charPool.length));
  }
  return result;
}

//  1. Letters + Numbers + Special Characters (with Auto prefix)
export async function generateAutoMixed(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*_-+=~";
  const value = "Auto" + generateRandom(length, pool);
  return value;
}

//  2. Letters + Special Characters (with Auto prefix)
export async function generateAutoLetterSpecial(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*_-+=~";
  const value = "Auto" + generateRandom(length, pool);
  return value;
}

//  3. Only Alphabets + Numbers (no prefix)
export async function generateOnlyAlphanumeric(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const value = generateRandom(length, pool);
  return value;
}

//  3. Only Special Characters (no prefix)
export async function generateOnlySpecial(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "!@#$%^&*_-+=~";
  const value = generateRandom(length, pool);
  return value;
}

//  4. Only Numbers (no prefix)
export async function generateOnlyNumbers(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "0123456789";
  const value = generateRandom(length, pool);
  return value;
}

//  5. Only Letters (no prefix)
export async function generateOnlyLetters(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const value = generateRandom(length, pool);
  return value;
}

//  6. Only Lowercase Letters and Numbers (no prefix)
export async function generateLowercaseAlphanumeric(
  _key: string,
  length: number,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyz0123456789";
  const value = generateRandom(length, pool);
  return value;
}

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
  console.log("🔍 DEBUG: Generated future date:", formattedDate);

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
  console.log(`🔍 DEBUG: Generated ${dateType} date (offset: ${daysOffset}):`, formattedDate);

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
    console.log(`⚠️ Date conversion failed, using original: ${dateString}`);
    return dateString;
  }
}

/**
 * Generates a random email address with specified domain.
 * @param key - Key to save the generated email
 * @param domain - Email domain (default: 'example.com')
 * @param length - Length of the username part (default: 8)
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateEmail(
  _key: string,
  domain: string = "example.com",
  length: number = 8,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "abcdefghijklmnopqrstuvwxyz0123456789";
  const username = generateRandom(length, pool);
  const value = `${username}@${domain}`;
  return value;
}

/**
 * Generates a random phone number in specified format.
 * @param key - Key to save the generated phone number
 * @param format - Phone format ('us' | 'international' | 'simple' | 'indian')
 *                 - us: (200) 555-1234 format
 *                 - international: +1-555-555-1234 format
 *                 - simple: 5555551234 format
 *                 - indian: 91 + 10 random digits format (e.g., 919876543210)
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generatePhoneNumber(
  _key: string,
  format: "us" | "international" | "simple" | "indian" = "us",
  _jsonFilePath?: string,
): Promise<string> {
  let value: string;

  switch (format) {
    case "indian": {
      // Generate Indian phone number: 91 + 10 random digits
      const indianNumber = Math.floor(Math.random() * 9000000000) + 1000000000; // Ensures 10 digits
      value = `91${indianNumber}`;
      break;
    }
    case "international": {
      const areaCode1 = Math.floor(Math.random() * 800) + 200; // 200-999
      const exchange1 = Math.floor(Math.random() * 800) + 200; // 200-999
      const number1 = Math.floor(Math.random() * 10000)
        .toString()
        .padStart(4, "0"); // 0000-9999
      value = `+1-${areaCode1}-${exchange1}-${number1}`;
      break;
    }
    case "simple": {
      const areaCode2 = Math.floor(Math.random() * 800) + 200; // 200-999
      const exchange2 = Math.floor(Math.random() * 800) + 200; // 200-999
      const number2 = Math.floor(Math.random() * 10000)
        .toString()
        .padStart(4, "0"); // 0000-9999
      value = `${areaCode2}${exchange2}${number2}`;
      break;
    }
    case "us":
    default: {
      const areaCode3 = Math.floor(Math.random() * 800) + 200; // 200-999
      const exchange3 = Math.floor(Math.random() * 800) + 200; // 200-999
      const number3 = Math.floor(Math.random() * 10000)
        .toString()
        .padStart(4, "0"); // 0000-9999
      value = `(${areaCode3}) ${exchange3}-${number3}`;
      break;
    }
  }

  return value;
}

/**
 * Generates a random alphanumeric ID.
 * @param key - Key to save the generated ID
 * @param length - Length of the ID (default: 10)
 * @param prefix - Optional prefix for the ID
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateId(
  _key: string,
  length: number = 10,
  prefix?: string,
  _jsonFilePath?: string,
): Promise<string> {
  const pool = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const randomPart = generateRandom(length, pool);
  const value = prefix ? `${prefix}${randomPart}` : randomPart;
  return value;
}

/**
 * Generates a random name from predefined lists.
 * @param key - Key to save the generated name
 * @param type - Type of name ('first' | 'last' | 'full')
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateName(
  _key: string,
  type: "first" | "last" | "full" = "full",
  _jsonFilePath?: string,
): Promise<string> {
  const firstNames = [
    "John",
    "Jane",
    "Michael",
    "Sarah",
    "David",
    "Emily",
    "Robert",
    "Jessica",
    "William",
    "Ashley",
    "James",
    "Amanda",
    "Christopher",
    "Stephanie",
    "Daniel",
    "Melissa",
  ];
  const lastNames = [
    "Smith",
    "Johnson",
    "Williams",
    "Brown",
    "Jones",
    "Garcia",
    "Miller",
    "Davis",
    "Rodriguez",
    "Martinez",
    "Hernandez",
    "Lopez",
    "Gonzalez",
    "Wilson",
    "Anderson",
    "Thomas",
  ];

  let value: string;
  switch (type) {
    case "first":
      value = firstNames[Math.floor(Math.random() * firstNames.length)];
      break;
    case "last":
      value = lastNames[Math.floor(Math.random() * lastNames.length)];
      break;
    case "full":
    default: {
      const firstName = firstNames[Math.floor(Math.random() * firstNames.length)];
      const lastName = lastNames[Math.floor(Math.random() * lastNames.length)];
      value = `${firstName} ${lastName}`;
      break;
    }
  }

  return value;
}

/**
 * Generates a random address.
 * @param key - Key to save the generated address
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateAddress(_key: string, _jsonFilePath?: string): Promise<string> {
  const streetNumbers = Math.floor(Math.random() * 9999) + 1;
  const streetNames = [
    "Main St",
    "Oak Ave",
    "First St",
    "Second St",
    "Park Rd",
    "Church St",
    "Maple Ave",
    "Washington St",
    "Lake St",
    "Hill St",
  ];
  const streetName = streetNames[Math.floor(Math.random() * streetNames.length)];
  const value = `${streetNumbers} ${streetName}`;
  return value;
}

/**
 * Generates a random city name.
 * @param key - Key to save the generated city
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateCity(_key: string, _jsonFilePath?: string): Promise<string> {
  const cities = [
    "New York",
    "Los Angeles",
    "Chicago",
    "Houston",
    "Phoenix",
    "Philadelphia",
    "San Antonio",
    "San Diego",
    "Dallas",
    "San Jose",
    "Austin",
    "Jacksonville",
    "Fort Worth",
    "Columbus",
    "Charlotte",
    "Indianapolis",
  ];
  const value = cities[Math.floor(Math.random() * cities.length)];
  return value;
}

/**
 * Generates a random ZIP code.
 * @param key - Key to save the generated ZIP code
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateZipCode(_key: string, _jsonFilePath?: string): Promise<string> {
  const zip = Math.floor(Math.random() * 90000) + 10000; // 10000-99999
  const value = zip.toString();
  return value;
}

/**
 * Generates a random currency amount.
 * @param key - Key to save the generated amount
 * @param min - Minimum amount (default: 1)
 * @param max - Maximum amount (default: 1000)
 * @param decimals - Number of decimal places (default: 2)
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateCurrencyAmount(
  _key: string,
  min: number = 1,
  max: number = 1000,
  decimals: number = 2,
  _jsonFilePath?: string,
): Promise<string> {
  const amount = Math.random() * (max - min) + min;
  const value = amount.toFixed(decimals);
  return value;
}

/**
 * Generates a random percentage.
 * @param key - Key to save the generated percentage
 * @param min - Minimum percentage (default: 0)
 * @param max - Maximum percentage (default: 100)
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generatePercentage(
  _key: string,
  min: number = 0,
  max: number = 100,
  _jsonFilePath?: string,
): Promise<string> {
  const percentage = Math.floor(Math.random() * (max - min + 1)) + min;
  const value = `${percentage}%`;
  return value;
}

/**
 * Generates a random boolean value.
 * @param key - Key to save the generated boolean
 * @param returnType - Return type ('string' | 'boolean')
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export async function generateBoolean(
  _key: string,
  returnType: "string" | "boolean" = "string",
  _jsonFilePath?: string,
): Promise<string | boolean> {
  const boolValue = Math.random() < 0.5;
  const value = returnType === "string" ? boolValue.toString() : boolValue;
  return value;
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
 * Retrieves a previously generated value from the JSON file.
 * @param key - Key to retrieve
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 * @returns The stored value or null if not found
 */
export function getStoredValue(key: string, jsonFilePath?: string): string | null {
  const basePath = jsonFilePath || defaultBasePath();

  if (!fs.existsSync(basePath)) {
    return null;
  }

  try {
    const data = JSON.parse(fs.readFileSync(basePath, "utf-8"));
    return data[key] || null;
  } catch {
    return null;
  }
}

/**
 * Clears all stored values in the JSON file.
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export function clearStoredValues(jsonFilePath?: string): void {
  const basePath = jsonFilePath || defaultBasePath();

  if (fs.existsSync(basePath)) {
    fs.writeFileSync(basePath, "{}");
    console.log(`[GEN] All stored values cleared from ${basePath}`);
  }
}

/**
 * Gets all stored values from the JSON file.
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 * @returns Object containing all stored key-value pairs
 */
export function getAllStoredValues(jsonFilePath?: string): Record<string, string> {
  const basePath = jsonFilePath || defaultBasePath();

  if (!fs.existsSync(basePath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(basePath, "utf-8"));
  } catch {
    return {};
  }
}

/**
 * Creates a custom JSON file path for specific test modules.
 * @param module - Module name (e.g., 'visits', 'users', 'studies')
 * @param subModule - Optional sub-module (e.g., 'create', 'edit', 'delete')
 * @returns Formatted JSON file path
 */
export function createCustomJsonPath(module: string, subModule?: string): string {
  const fileName = subModule ? `${module}-${subModule}-generate.json` : `${module}-generate.json`;
  return path.join(requireGeneratedDataDir(), module, fileName);
}

/**
 * Generates a random locale code in standard format (e.g., en-US, fr-FR, es-ES)
 * @param key - Key to save the generated locale
 * @param jsonFilePath - Optional custom JSON file path
 * @returns Promise<string> - Generated locale code
 */
export async function generateRandomLocale(key: string, jsonFilePath?: string): Promise<string> {
  const commonLocales = [
    "en-US",
    "en-GB",
    "en-CA",
    "en-AU",
    "en-NZ",
    "fr-FR",
    "fr-CA",
    "fr-BE",
    "fr-CH",
    "de-DE",
    "de-AT",
    "de-CH",
    "es-ES",
    "es-MX",
    "es-AR",
    "es-CL",
    "it-IT",
    "it-CH",
    "pt-BR",
    "pt-PT",
    "zh-CN",
    "zh-TW",
    "zh-HK",
    "ja-JP",
    "ko-KR",
    "nl-NL",
    "nl-BE",
    "sv-SE",
    "no-NO",
    "da-DK",
    "fi-FI",
    "pl-PL",
    "cs-CZ",
    "sk-SK",
    "hu-HU",
    "ru-RU",
    "uk-UA",
    "ar-SA",
    "he-IL",
    "tr-TR",
    "th-TH",
    "vi-VN",
    "hi-IN",
    "bn-BD",
    "ur-PK",
  ];

  const randomIndex = Math.floor(Math.random() * commonLocales.length);
  const locale = commonLocales[randomIndex];
  saveToJson(key, locale, jsonFilePath);
  return locale;
}

/**
 * Generates a simple locale code (2-letter language + 2-letter random suffix)
 * @param key - Key to save the generated locale
 * @param jsonFilePath - Optional custom JSON file path
 * @returns Promise<string> - Generated simple locale code
 */
export async function generateSimpleLocale(key: string, jsonFilePath?: string): Promise<string> {
  const languages = [
    "en",
    "fr",
    "de",
    "es",
    "it",
    "pt",
    "zh",
    "ja",
    "ko",
    "ar",
    "hi",
    "ru",
    "tr",
    "nl",
    "sv",
    "pl",
  ];
  const randomLanguage = languages[Math.floor(Math.random() * languages.length)];
  const randomSuffix = generateRandom(2, "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  const locale = `${randomLanguage}-${randomSuffix}`;
  saveToJson(key, locale, jsonFilePath);
  return locale;
}

/**
 * Generates a valid participant ID based on format W[0-4]{4}
 * @param key - Key to save the generated participant ID
 * @param jsonFilePath - Optional custom JSON file path
 * @returns Promise<string> - Generated participant ID in W[0-4]{4} format
 */
export async function generateValidParticipantId(
  key: string,
  jsonFilePath?: string,
): Promise<string> {
  const generateValidDigit = () => Math.floor(Math.random() * 5); // 0-4
  const participantId = `W${generateValidDigit()}${generateValidDigit()}${generateValidDigit()}${generateValidDigit()}`;
  saveToJson(key, participantId, jsonFilePath);
  return participantId;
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
