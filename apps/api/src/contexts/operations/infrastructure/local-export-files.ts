import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { ExportFiles } from "../domain/operations.ports";

function directory(): string {
  const configured = process.env.REPORT_EXPORT_DIR;
  if (
    process.env.NODE_ENV === "production" &&
    (!configured || !isAbsolute(configured))
  )
    throw new Error("REPORT_EXPORT_DIR_MUST_BE_ABSOLUTE");
  return resolve(configured ?? "tmp/report-exports");
}

/** Tệp nằm trên đĩa dùng chung giữa API và worker; chỉ nhận tên do hệ thống đặt. */
export class LocalExportFiles implements ExportFiles {
  path(name: string) {
    if (name !== basename(name) || !/^[a-f\d-]{73}\.(csv|xlsx)$/.test(name))
      throw new Error("INVALID_EXPORT_FILE");
    return join(directory(), name);
  }

  async write(name: string, data: Buffer) {
    const target = this.path(name);
    const temp = `${target}.tmp`;
    await mkdir(directory(), { recursive: true, mode: 0o700 });
    try {
      await writeFile(temp, data, { flag: "wx", mode: 0o600 });
      await rename(temp, target);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }

  async remove(name: string) {
    await unlink(this.path(name)).catch((error: unknown) => {
      if (!(
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    });
  }
}
