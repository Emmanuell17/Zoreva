export type WorkforceRow = {
  row: number;
  values: Record<string, string>;
};

export type WorkforceTable = {
  headers: string[];
  rows: WorkforceRow[];
  filename: string;
};

// The whole file goes to Gemini, so its size decides what one analysis costs.
const MAX_BYTES = 500 * 1024;
const MAX_ROWS = 2000;

export function isAllowedWorkforceFile(file: { name: string; size: number }): string | null {
  if (file.size <= 0) return "The file is empty.";
  if (file.size > MAX_BYTES) return "Use a CSV file of 500 KB or less.";
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return "Upload a CSV file. In Excel or Google Sheets, save or download the sheet as CSV.";
  }
  return null;
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let current: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === ",") {
      current.push(field.trim());
      field = "";
      continue;
    }
    if (char === "\n") {
      current.push(field.trim());
      if (current.some((item) => item)) rows.push(current);
      current = [];
      field = "";
      continue;
    }
    if (char !== "\r") field += char;
  }

  current.push(field.trim());
  if (current.some((item) => item)) rows.push(current);
  return rows;
}

function tableFromMatrix(matrix: string[][], filename: string): WorkforceTable {
  if (matrix.length < 2) {
    throw new Error("The file needs a header row and at least one data row.");
  }
  const headers = matrix[0].map((header, index) => normalizeHeader(header) || `column_${index + 1}`);
  const rows: WorkforceRow[] = [];
  for (const [index, cells] of matrix.slice(1, MAX_ROWS + 1).entries()) {
    const values: Record<string, string> = {};
    headers.forEach((header, headerIndex) => {
      values[header] = (cells[headerIndex] ?? "").trim();
    });
    if (Object.values(values).some(Boolean)) {
      rows.push({ row: index + 2, values });
    }
  }
  if (rows.length === 0) {
    throw new Error("The file has no data rows.");
  }
  return { headers, rows, filename };
}

export function parseWorkforceFile(
  bytes: Uint8Array,
  filename: string,
): WorkforceTable {
  const text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("\0")) throw new Error("That is not a CSV file. Save the sheet as CSV first.");
  return tableFromMatrix(parseCsv(text), filename);
}

export function firstValue(row: WorkforceRow, keys: string[]): string {
  for (const key of keys) {
    const value = row.values[key];
    if (value) return value;
  }
  return "";
}
