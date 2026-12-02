import {
  GateScanResponseSchema,
  type GateLookupRequest,
  type GateScanRequest,
  type GateScanResponse,
} from "@tickethub/shared";
import { apiClient, ApiError } from "@/shared/api/client";
import { describeGateError, type ScanFeedback } from "../domain/gate-rules";

function toSuccessFeedback(
  data: GateScanResponse,
  latencyMs: number,
  fallbackTicketCode?: string,
): ScanFeedback {
  return {
    verdict: "VALID",
    headline: "Vé hợp lệ - Mời vào cổng",
    detail: `${data.eventTitle} - ${data.ticketTypeName}`,
    ticketCode: data.ticketCode || fallbackTicketCode,
    buyerName: data.buyerName,
    zoneLabel: data.seatLabel || data.zoneName || data.ticketTypeName,
    checkedInAt: data.checkedInAt,
    latencyMs,
  };
}

function toErrorFeedback(
  err: unknown,
  latencyMs: number,
  fallbackTicketCode?: string,
): ScanFeedback {
  if (err instanceof ApiError) {
    return {
      ...describeGateError(err.code, err.message, err.status),
      ticketCode: fallbackTicketCode,
      latencyMs,
    };
  }
  return {
    ...describeGateError("NETWORK_ERROR"),
    ticketCode: fallbackTicketCode,
    latencyMs,
  };
}

export async function scanGateTicket(
  payload: GateScanRequest,
  fallbackTicketCode?: string,
): Promise<ScanFeedback> {
  const startedAt = performance.now();
  try {
    const raw = await apiClient<unknown>("/gate/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const parsed = GateScanResponseSchema.parse(raw);
    return toSuccessFeedback(
      parsed,
      Math.round(performance.now() - startedAt),
      fallbackTicketCode,
    );
  } catch (err) {
    return toErrorFeedback(
      err,
      Math.round(performance.now() - startedAt),
      fallbackTicketCode,
    );
  }
}

export async function lookupGateTicket(
  payload: GateLookupRequest,
): Promise<ScanFeedback> {
  const startedAt = performance.now();
  try {
    const raw = await apiClient<unknown>("/gate/lookup", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const parsed = GateScanResponseSchema.parse(raw);
    return toSuccessFeedback(
      parsed,
      Math.round(performance.now() - startedAt),
      payload.ticketCode,
    );
  } catch (err) {
    return toErrorFeedback(
      err,
      Math.round(performance.now() - startedAt),
      payload.ticketCode,
    );
  }
}
