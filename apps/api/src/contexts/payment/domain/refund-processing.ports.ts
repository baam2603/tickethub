import type { RefundRequestedPayload } from "./refund-processing";

export interface RefundOutboxEvent {
  id: string;
  payload: unknown;
  retryCount: number;
  verifying?: boolean;
}

export interface RefundOrderContext {
  order: { id: string; orderCode: string; status: string };
  transaction: {
    transactionRef: string;
    providerTxNumber: string | null;
    createdAt: Date;
    rawCallback: unknown;
  };
  /** Cac ban ghi hoan tien o trang thai PENDING thuoc su kien. */
  /** Khi xác minh, `updatedAt` là lúc khoản hoàn được gửi sang VNPay. */
  pendingRefunds: Array<{ id: string; amount: string; updatedAt: Date }>;
}

/**
 * Kho xu ly hoan tien. Moi thao tac chuyen trang thai la cap nhat co dieu kien de nhieu tien trinh
 * khong xu ly trung; viec hoan tat (refund, outbox, don hang) nam trong mot transaction.
 */
export interface RefundProcessingStore {
  findPending(limit: number, now: Date): Promise<RefundOutboxEvent[]>;
  /** PENDING -> PROCESSING; false neu tien trinh khac da nhan. */
  claim(eventId: string, now: Date): Promise<boolean>;
  loadContext(
    payload: RefundRequestedPayload,
    verifying?: boolean,
  ): Promise<RefundOrderContext | null>;
  /**
   * PENDING -> PROCESSING cho các bản ghi hoàn tiền. BLOCKED khi đơn còn khoản
   * khác chưa có kết quả; INVALID khi số dòng hoặc tổng tiền không hợp lệ.
   */
  markRefundsProcessing(
    refundIds: string[],
    now: Date,
  ): Promise<"MARKED" | "BLOCKED" | "INVALID">;
  /** Trả sự kiện về hàng đợi để thử lại sau, không tính là một lần thử. */
  defer(eventId: string, nextRetryAt: Date): Promise<void>;
  /** Hoan tat trong mot transaction: refunds COMPLETED, outbox COMPLETED, don -> REFUNDED neu can. */
  complete(input: {
    eventId: string;
    refundIds: string[];
    orderId: string;
    providerRefundRef: string;
    orderBecomesRefunded: boolean;
    now: Date;
  }): Promise<void>;
  /** Tu choi ro rang: refunds FAILED, outbox FAILED (can xu ly thu cong). */
  reject(input: {
    eventId: string;
    refundIds: string[];
    message: string;
    now: Date;
  }): Promise<void>;
  /**
   * Chua gui toi VNPay: tra refunds ve PENDING. Neu con luot thu thi hen thu lai outbox,
   * neu `giveUp` thi dat refunds va outbox FAILED de doi soat thu cong.
   */
  releaseForRetry(input: {
    eventId: string;
    refundIds: string[];
    retryCount: number;
    nextRetryAt: Date;
    giveUp: boolean;
    message: string;
    now: Date;
  }): Promise<void>;
  /** Chỉ đặt khoản hoàn FAILED nếu đã xác định lệnh chưa gửi tới VNPay. */
  failEvent(
    eventId: string,
    message: string,
    now: Date,
    unsent?: RefundRequestedPayload,
  ): Promise<void>;
  scheduleVerification(
    eventId: string,
    attempts: number,
    nextRetryAt: Date,
  ): Promise<void>;
  /** Ket qua khong chac chan: chi ghi chu loi, giu PROCESSING de doi soat thu cong. */
  annotateUncertain(eventId: string, message: string, now: Date): Promise<void>;
}
