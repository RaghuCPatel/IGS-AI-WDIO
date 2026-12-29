/**
 * Generated people and contact details: email, phone, ID, name, address, city, ZIP code.
 * Part of `@igs/mobile-core/generateAndStore` (split out of it for CW-020; import from there).
 */
import { generateRandom } from "./random";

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
