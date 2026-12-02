import type { GateLookupRequest, GateScanRequest } from "@tickethub/shared";

export type ScanVerdict = "VALID" | "DUPLICATE" | "EXPIRED" | "INVALID";

export interface ScanFeedback {
  verdict: ScanVerdict;
  headline: string;
  detail: string;
  ticketCode?: string | undefined;
  buyerName?: string | undefined;
  zoneLabel?: string | undefined;
  checkedInAt?: string | undefined;
  latencyMs?: number | undefined;
  needsGateId?: boolean | undefined;
}

export interface ScanHistoryItem extends ScanFeedback {
  id: string;
  scannedAt: string;
  mode: "QR" | "MANUAL";
}

export const BARCODE_DETECTOR_UNSUPPORTED_NOTICE =
  "Trình duyệt này chưa hỗ trợ đọc mã QR trực tiếp từ camera. Hãy dùng Chrome/Edge trên điện thoại, máy quét cầm tay hoặc dán chuỗi mã QR vào ô bên dưới.";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEADING_CODE_RE = /^([A-Z][A-Z0-9_]{2,})(?:\s*:|$)/;

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function isValidLast4(value: string): boolean {
  return /^[0-9A-Za-z]{4}$/.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Boc tach chuoi QR JWT tu du lieu quet (ho tro ca chuoi JSON hoac JWT thuan). */
export function extractQrToken(raw: string): {
  qrToken: string;
  ticketCode?: string | undefined;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { qrToken: "" };
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        token?: unknown;
        qrToken?: unknown;
        ticketCode?: unknown;
      };
      const rawToken =
        typeof parsed.qrToken === "string"
          ? parsed.qrToken
          : typeof parsed.token === "string"
            ? parsed.token
            : "";
      const ticketCode =
        typeof parsed.ticketCode === "string"
          ? parsed.ticketCode.trim()
          : undefined;
      return { qrToken: rawToken.trim() || trimmed, ticketCode };
    } catch {
      return { qrToken: trimmed };
    }
  }
  return { qrToken: trimmed };
}

/** Lay ma loi on dinh tu `err.code` hoac tien to `CODE: mo ta` cua NestJS. */
export function parseGateErrorCode(
  errorCode?: string,
  message?: string,
): string {
  const direct = (errorCode || "").trim().toUpperCase();
  if (direct && direct !== "UNKNOWN_ERROR") return direct;
  const match = (message || "").trim().match(LEADING_CODE_RE);
  return match?.[1]?.toUpperCase() || direct || "UNKNOWN_ERROR";
}

const ERROR_COPY: Record<
  string,
  { verdict: ScanVerdict; headline: string; detail: string; needsGateId?: true }
> = {
  QR_TOKEN_EXPIRED: {
    verdict: "EXPIRED",
    headline: "Mã QR đã hết hạn",
    detail:
      "Yêu cầu khách mở lại vé trên TicketHub để lấy mã QR mới (đổi mỗi 30 giây).",
  },
  TICKET_ALREADY_USED: {
    verdict: "DUPLICATE",
    headline: "Vé đã được soát trước đó",
    detail: "Vé này đã vào cổng trước đó và không thể dùng lại.",
  },
  MALFORMED_QR_TOKEN: {
    verdict: "INVALID",
    headline: "Mã QR không hợp lệ",
    detail: "Chuỗi QR không đúng định dạng hệ thống phát hành.",
  },
  INVALID_QR_SIGNATURE: {
    verdict: "INVALID",
    headline: "Chữ ký mã QR không hợp lệ",
    detail: "Mã QR không khớp khóa bảo mật của TicketHub.",
  },
  QR_TICKET_MISMATCH: {
    verdict: "INVALID",
    headline: "Mã QR không khớp vé",
    detail: "Dữ liệu vé trong mã QR không đồng nhất với hệ thống.",
  },
  TICKET_NOT_FOUND: {
    verdict: "INVALID",
    headline: "Không tìm thấy vé",
    detail: "Mã vé không tồn tại trong sự kiện đã chọn.",
  },
  TICKET_NOT_ACTIVE: {
    verdict: "INVALID",
    headline: "Vé không còn hiệu lực",
    detail: "Vé đã bị hủy, hoàn tiền hoặc chưa hoàn tất thanh toán.",
  },
  TICKET_NOT_ELIGIBLE: {
    verdict: "INVALID",
    headline: "Vé không đủ điều kiện vào cổng",
    detail: "Trạng thái hiện tại của vé không cho phép check-in.",
  },
  VERIFICATION_FAILED: {
    verdict: "INVALID",
    headline: "Thông tin đối chiếu chưa khớp",
    detail: "4 ký tự cuối SĐT hoặc email không khớp với chủ sở hữu vé.",
  },
  EVENT_NOT_ACTIVE: {
    verdict: "INVALID",
    headline: "Sự kiện chưa mở soát vé",
    detail: "Sự kiện chưa phát hành hoặc đang bị tạm dừng khẩn cấp.",
  },
  CHECKIN_OUTSIDE_EVENT_WINDOW: {
    verdict: "INVALID",
    headline: "Ngoài khung giờ soát vé",
    detail: "Chưa đến giờ mở cổng hoặc sự kiện đã kết thúc.",
  },
  STAFF_NOT_ASSIGNED_TO_EVENT: {
    verdict: "INVALID",
    headline: "Chưa được phân công vào sự kiện",
    detail: "Tài khoản của bạn không có ca trực cho sự kiện này.",
  },
  STAFF_NOT_ASSIGNED_TO_GATE: {
    verdict: "INVALID",
    headline: "Không đúng cổng được phân công",
    detail:
      "Để trống mã cổng để dùng cổng được giao, hoặc nhập đúng cổng phụ trách.",
    needsGateId: true,
  },
  INVALID_GATE_ID: {
    verdict: "INVALID",
    headline: "Mã cổng không hợp lệ",
    detail: "Mã cổng không thuộc sự kiện đang kiểm tra.",
    needsGateId: true,
  },
  GATE_REQUIRED: {
    verdict: "INVALID",
    headline: "Cần chỉ định mã cổng",
    detail:
      "Tài khoản chưa gắn cổng mặc định. Mở mục Tùy chọn nâng cao để nhập mã cổng của sự kiện.",
    needsGateId: true,
  },
  STAFF_INACTIVE: {
    verdict: "INVALID",
    headline: "Tài khoản soát vé đang bị khóa",
    detail: "Liên hệ Ban tổ chức để kích hoạt lại quyền soát vé.",
  },
  VALIDATION_ERROR: {
    verdict: "INVALID",
    headline: "Thông tin nhập chưa hợp lệ",
    detail: "Kiểm tra lại mã vé, mã cổng hoặc thông tin đối chiếu rồi thử lại.",
  },
  NETWORK_ERROR: {
    verdict: "INVALID",
    headline: "Không thể kết nối máy chủ soát vé",
    detail: "Kiểm tra kết nối mạng tại cổng rồi thử lại.",
  },
};

export function describeGateError(
  errorCode?: string,
  rawMessage?: string,
  httpStatus?: number,
): Omit<ScanFeedback, "ticketCode" | "latencyMs"> {
  const code = parseGateErrorCode(errorCode, rawMessage);
  const matched = ERROR_COPY[code];
  if (matched) return matched;

  if (httpStatus === 401) {
    return {
      verdict: "INVALID",
      headline: "Phiên đăng nhập đã hết hạn",
      detail:
        "Đăng nhập lại bằng tài khoản Nhân viên soát vé hoặc Quản trị viên.",
    };
  }
  if (httpStatus === 403) {
    return {
      verdict: "INVALID",
      headline: "Không có quyền soát vé",
      detail: "Tài khoản hiện tại không có quyền thao tác cổng soát vé.",
    };
  }

  const cleaned = (rawMessage || "").replace(LEADING_CODE_RE, "").trim();
  return {
    verdict: "INVALID",
    headline: "Không thể xác thực vé",
    detail: cleaned || "Vui lòng kiểm tra lại thông tin và thử lại.",
  };
}

/** Tao payload quet QR: chi gui gateId khi nguoi dung nhap UUID hop le. */
export function buildScanPayload(
  qrToken: string,
  optionalGateId?: string,
): GateScanRequest {
  const payload: GateScanRequest = { qrToken: qrToken.trim() };
  const gate = optionalGateId?.trim();
  if (gate && isValidUuid(gate)) payload.gateId = gate;
  return payload;
}

/** Tao payload tra cuu thu cong: ho tro 4 ky tu cuoi hoac email day du. */
export function buildLookupPayload(input: {
  eventId: string;
  ticketCode: string;
  contact: string;
  reason: string;
  optionalGateId?: string;
}): GateLookupRequest {
  const contact = input.contact.trim();
  const payload: GateLookupRequest = {
    eventId: input.eventId.trim(),
    ticketCode: input.ticketCode.trim().toUpperCase(),
    reason: input.reason.trim(),
  };
  if (contact.includes("@")) {
    payload.email = contact;
  } else {
    payload.phoneOrEmailLast4 = contact;
  }
  const gate = input.optionalGateId?.trim();
  if (gate && isValidUuid(gate)) payload.gateId = gate;
  return payload;
}
