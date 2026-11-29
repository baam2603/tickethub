import ExcelJS from "exceljs";
import type { SpreadsheetWriter } from "../domain/payout.ports";

export class ExcelJsSpreadsheetWriter implements SpreadsheetWriter {
  async xlsx(sheetName: string, rows: string[][]) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(sheetName);
    // Chuỗi được ghi thành ô văn bản, giữ nguyên độ chính xác của số tiền.
    for (const row of rows) sheet.addRow(row);
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
