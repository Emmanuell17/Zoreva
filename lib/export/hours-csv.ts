export type HoursRow = {
  name: string;
  email: string;
  date: string;
  area: string;
  plannedStart: string;
  plannedEnd: string;
  workedStart: string;
  workedEnd: string;
  hours: number;
  note: string;
};

const HEADERS = ["Name", "Email", "Date", "Area", "Planned start", "Planned end", "Worked start", "Worked end", "Hours", "Note"];

/** Spreadsheets run cells that start with these, and names and notes are typed by staff. */
function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function cell(value: string, separator: string): string {
  return value.includes(separator) || /["\r\n]/.test(value)
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

/**
 * Excel in countries that write 7,5 instead of 7.5 expects semicolons between
 * columns, so the separator follows the decimal mark.
 */
export function hoursCsv(rows: HoursRow[], decimalMark: "," | "."): string {
  const separator = decimalMark === "," ? ";" : ",";
  const lines = rows.map((row) => [
    safeText(row.name),
    safeText(row.email),
    row.date,
    safeText(row.area),
    row.plannedStart,
    row.plannedEnd,
    row.workedStart,
    row.workedEnd,
    row.hours.toFixed(2).replace(".", decimalMark),
    safeText(row.note),
  ]);
  return [HEADERS, ...lines]
    .map((line) => line.map((value) => cell(value, separator)).join(separator))
    .join("\r\n");
}
