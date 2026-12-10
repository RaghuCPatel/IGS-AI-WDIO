// Excel round trip for the test-suite list: export writes a sheet with a Suite drop-down; import
// reads only the Zephyr key and Suite columns back, so the JSON stays the source of truth and edits to
// any other column in the sheet are ignored.
import ExcelJS from "exceljs";
import { NO_SUITE } from "./list.mjs";

const SHEET = "Test suites";
const COLUMNS = [
  { header: "Zephyr key", key: "id", width: 16 },
  { header: "Suite", key: "suite", width: 14 },
  { header: "Priority", key: "priority", width: 9 },
  { header: "Description", key: "description", width: 80 },
  { header: "Case ID", key: "caseId", width: 20 },
  { header: "App", key: "app", width: 18 },
  { header: "Spec", key: "spec", width: 60 },
];

/**
 * Write the list to an .xlsx file: one row per test, a drop-down on Suite (the list's suites and
 * "None"), the header frozen and filterable. Only Suite is read back by `importExcel`.
 * @param {import("./list.mjs").SuiteList} list
 * @param {string} file
 */
export async function exportExcel(list, file) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS;
  for (const t of list.tests) ws.addRow(t);
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: "A1", to: { row: 1, column: COLUMNS.length } };
  const choices = `"${[...list.suites, NO_SUITE].join(",")}"`;
  for (let r = 2; r <= list.tests.length + 1; r++) {
    ws.getCell(r, 2).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: [choices],
      showErrorMessage: true,
      errorTitle: "Suite",
      error: `Pick one of: ${[...list.suites, NO_SUITE].join(", ")}`,
    };
  }
  const help = wb.addWorksheet("How to use");
  help.getColumn(1).width = 110;
  for (const line of [
    "Change only the Suite column, then import the sheet: npx igs-test-suites import <file>.",
    `Suites nest in this order: ${list.suites.join(" → ")}. A test in ${list.suites[0]} also runs in every later suite.`,
    `"${NO_SUITE}" leaves a test out of every suite.`,
    "Other columns come from the test code and are refreshed by `npx igs-test-suites sync`; edits to them here are ignored.",
    "Do not add or delete rows here: new tests are added by sync.",
  ]) {
    help.addRow([line]);
  }
  await wb.xlsx.writeFile(file);
}

/** A cell's text ("" when empty), whatever Excel stored (string, rich text, formula result). */
function cellText(cell) {
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if ("richText" in v)
      return v.richText
        .map((p) => p.text)
        .join("")
        .trim();
    if ("result" in v) return String(v.result ?? "").trim();
    if ("text" in v) return String(v.text).trim();
  }
  return String(v).trim();
}

/**
 * Read the Suite choices from an exported sheet: a map of Zephyr key → suite text as typed. Columns are
 * found by their header, so a reordered sheet still reads.
 * @param {string} file
 * @returns {Promise<Map<string, string>>}
 */
export async function readExcelChoices(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet(SHEET) ?? wb.worksheets[0];
  if (!ws) throw new Error(`${file}: no worksheet`);
  const header = ws.getRow(1);
  let idCol = 0;
  let suiteCol = 0;
  header.eachCell((cell, col) => {
    const h = cellText(cell).toLowerCase();
    if (h === "zephyr key" || h === "id") idCol = col;
    if (h === "suite") suiteCol = col;
  });
  if (!idCol || !suiteCol)
    throw new Error(`${file}: the first row needs "Zephyr key" and "Suite" headers`);
  const choices = new Map();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const id = cellText(row.getCell(idCol));
    if (id) choices.set(id, cellText(row.getCell(suiteCol)));
  }
  return choices;
}
