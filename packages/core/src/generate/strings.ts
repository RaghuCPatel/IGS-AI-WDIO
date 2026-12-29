/**
 * Random strings from fixed character pools.
 * Part of `@igs/mobile-core/generateAndStore` (split out of it for CW-020; import from there).
 */
import { generateRandom } from "./random";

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
