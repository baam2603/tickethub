import ExcelJS from "exceljs";
import type { SpreadsheetWriter } from "../domain/operations.ports";

export class ExcelJsSpreadsheetWriter implements SpreadsheetWriter {
  async xlsx(rows: unknown[][]) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("UC09");
    // Mọi ô ghi dạng chữ nên không ô nào được hiểu là công thức.
    for (const row of rows)
      sheet.addRow(
        row.map((value) =>
          value instanceof Date
            ? value.toISOString()
            : value == null
              ? ""
              : String(value),
        ),
      );
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
