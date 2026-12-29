/** Internal: the random-string helper the generators share. Not part of the public API. */

/**
 * Generates a random string from the given character pool.
 */
export function generateRandom(length: number, charPool: string): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += charPool.charAt(Math.floor(Math.random() * charPool.length));
  }
  return result;
}
