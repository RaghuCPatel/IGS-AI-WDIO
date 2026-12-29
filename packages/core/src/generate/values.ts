/**
 * Other generated values: amounts, percentages, booleans, locales, participant IDs.
 * Part of `@igs/mobile-core/generateAndStore` (split out of it for CW-020; import from there).
 */
import { generateRandom } from "./random";
import { saveToJson } from "./store";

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
