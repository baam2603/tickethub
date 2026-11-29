import type {
  Page,
  ReportPeriod,
  StaffCreate,
  StaffUpdate,
} from "./operations.schemas";
import type {
  ExportJob,
  NewExportJob,
  NotificationEvent,
  ReportEmail,
  ReportRow,
  ReportSnapshot,
  StoredExportJob,
} from "./report.models";

export interface OrganizerAccess {
  /** Hồ sơ của tài khoản BTC đang hoạt động và đã xác minh. */
  findVerifiedOrganizerId(userId: string): Promise<string | null>;
  ownsEvent(organizerId: string, eventId: string): Promise<boolean>;
  eventHasTicketType(eventId: string, ticketTypeId: string): Promise<boolean>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
}

export interface StaffRepository {
  /** null khi email đã tồn tại. */
  create(
    actorId: string,
    organizerId: string,
    input: Omit<StaffCreate, "password"> & { passwordHash: string },
  ): Promise<ReportRow | null>;
  list(organizerId: string, page: Page): Promise<ReportRow[]>;
  /** null khi nhân viên không thuộc BTC. */
  update(
    actorId: string,
    organizerId: string,
    staffId: string,
    input: StaffUpdate,
  ): Promise<ReportRow | null>;
  createGate(
    actorId: string,
    eventId: string,
    input: { name: string; locationDesc?: string | undefined },
  ): Promise<ReportRow>;
  listGates(eventId: string, page: Page): Promise<ReportRow[]>;
  assign(
    actorId: string,
    organizerId: string,
    eventId: string,
    input: { userId: string; gateId: string },
  ): Promise<ReportRow | "STAFF_NOT_FOUND" | "GATE_NOT_FOUND">;
  assignments(eventId: string, page: Page): Promise<ReportRow[]>;
  unassign(actorId: string, eventId: string, staffId: string): Promise<boolean>;
}

export interface ReportReader {
  read(
    eventId: string,
    organizerId: string,
    period: ReportPeriod,
    maxRows: number,
  ): Promise<ReportSnapshot>;
  vouchers(
    eventId: string,
    organizerId: string,
    filter: Page & ReportPeriod,
  ): Promise<ReportRow[]>;
  checkinSummary(eventId: string): Promise<ReportRow>;
  checkinHistory(eventId: string, page: Page): Promise<ReportRow[]>;
  /** false khi tiến trình khác đang làm mới. */
  refresh(): Promise<boolean>;
}

/** Bộ nhớ đệm không được làm hỏng báo cáo: lỗi được coi là không có. */
export interface ReportCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface ExportRepository {
  /** null khi người yêu cầu đã đủ số tác vụ đang chờ. */
  create(job: NewExportJob, queueLimit: number): Promise<ReportRow | null>;
  list(
    requestedBy: string,
    organizerId: string,
    eventId: string,
    page: Page,
  ): Promise<StoredExportJob[]>;
  find(exportId: string): Promise<StoredExportJob | null>;
  /** Nhận một tác vụ đến hạn hoặc đã quá hạn giữ. */
  claim(exportId?: string): Promise<ExportJob | null>;
  /** Hoàn tất và ghi sự kiện thông báo; false khi đã mất quyền giữ. */
  complete(job: ExportJob, fileName: string): Promise<boolean>;
  fail(
    job: ExportJob,
    state: {
      status: "FAILED" | "PENDING";
      retryCount: number;
      errorCode: string;
      delayMs: number;
    },
  ): Promise<void>;
  listExpired(): Promise<ExportJob[]>;
  markExpired(exportId: string): Promise<void>;
}

export interface ExportFiles {
  write(name: string, data: Buffer): Promise<void>;
  remove(name: string): Promise<void>;
  path(name: string): string;
}

export interface SpreadsheetWriter {
  xlsx(rows: unknown[][]): Promise<Buffer>;
}

export interface NotificationOutbox {
  claim(): Promise<NotificationEvent | null>;
  complete(event: NotificationEvent): Promise<void>;
  fail(
    event: NotificationEvent,
    state: {
      status: "FAILED" | "PENDING";
      retryCount: number;
      delayMs: number;
    },
  ): Promise<void>;
  findRecipientEmail(userId: string): Promise<string | null>;
}

export interface ReportMailer {
  /** null khi gửi email chưa được bật. */
  webOrigin(): string | null;
  send(email: ReportEmail): Promise<void>;
}
