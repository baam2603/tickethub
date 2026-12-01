import { EventStatus, OrganizerStatus, UserRole } from "@tickethub/shared";
import type { RefundActor } from "./refund-rules";
import { RefundDomainError, refundErrors } from "./refund.errors";

export type EventRefundChange = {
  reason: string;
  version: number;
} & (
  | { action: "CANCEL" }
  | {
      action: "RESCHEDULE";
      startTime: string;
      endTime: string;
      gateOpeningTime: string;
    }
);

export interface EventRefundBatch {
  eventId: string;
  version: number;
  change: EventRefundChange;
  cursor: string | null;
}

export interface EventRefundResult {
  eventId: string;
  version: number;
  eventStatus: typeof EventStatus.CANCELLED | typeof EventStatus.SUSPENDED;
  batchId: string;
}

export interface EventRefundOrderJob {
  eventId: string;
  batchId: string;
  orderId: string;
  reason: string;
}

export interface EventRefundStore {
  request(
    eventId: string,
    actor: RefundActor,
    change: EventRefundChange,
    now: Date,
  ): Promise<EventRefundResult>;
  status(
    eventId: string,
    actor: RefundActor,
    batchId: string,
  ): Promise<{
    batchStatus: string;
    orderJobs: Record<string, number>;
    paymentJobs: Record<string, number>;
  }>;
  recheckFailedOrders(
    eventId: string,
    batchId: string,
    actor: RefundActor,
  ): Promise<{ requeued: number }>;
  stageBatch(): Promise<boolean>;
  processOrder(): Promise<boolean>;
}

export function assertCanManageEvent(
  actor: RefundActor,
  owner: { userId: string; status: string },
) {
  if (
    actor.role !== UserRole.ADMIN &&
    (actor.role !== UserRole.ORGANIZER ||
      actor.userId !== owner.userId ||
      owner.status !== OrganizerStatus.VERIFIED)
  )
    throw refundErrors.accessDenied();
}

export function validateEventRefundChange(
  event: {
    status: string;
    version: number;
    startTime: Date;
    endTime: Date;
    gateOpeningTime: Date;
  },
  change: EventRefundChange,
  now: Date,
) {
  if (event.version !== change.version)
    throw new RefundDomainError("CONFLICT", "EVENT_VERSION_CONFLICT");
  if (
    ![EventStatus.PUBLISHED, EventStatus.SUSPENDED].some(
      (status) => status === event.status,
    ) ||
    event.endTime <= now
  )
    throw new RefundDomainError("CONFLICT", "EVENT_REFUND_CHANGE_NOT_ALLOWED");

  if (change.action === "CANCEL") return {};
  const startTime = new Date(change.startTime);
  const endTime = new Date(change.endTime);
  const gateOpeningTime = new Date(change.gateOpeningTime);
  const durationMs = endTime.getTime() - startTime.getTime();
  if (
    ![startTime, endTime, gateOpeningTime].every((time) =>
      Number.isFinite(time.getTime()),
    ) ||
    startTime <= now ||
    durationMs < 30 * 60_000 ||
    durationMs > 14 * 24 * 60 * 60_000 ||
    gateOpeningTime < now ||
    gateOpeningTime > startTime ||
    (startTime.getTime() === event.startTime.getTime() &&
      endTime.getTime() === event.endTime.getTime() &&
      gateOpeningTime.getTime() === event.gateOpeningTime.getTime())
  )
    throw new RefundDomainError("BAD_REQUEST", "INVALID_EVENT_REFUND_SCHEDULE");
  return { startTime, endTime, gateOpeningTime };
}

export function matchesEventRefundChange(
  previous: EventRefundChange,
  current: EventRefundChange,
) {
  if (
    previous.action !== current.action ||
    previous.reason !== current.reason ||
    previous.version !== current.version
  )
    return false;
  return (
    previous.action === "CANCEL" ||
    (current.action === "RESCHEDULE" &&
      Date.parse(previous.startTime) === Date.parse(current.startTime) &&
      Date.parse(previous.endTime) === Date.parse(current.endTime) &&
      Date.parse(previous.gateOpeningTime) ===
        Date.parse(current.gateOpeningTime))
  );
}
