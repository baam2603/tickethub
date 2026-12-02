import { z } from "zod";
import type {
  AdminTransactionPage,
  UpdateEventFeeOverrideDto,
  UpdateOrganizerFeeOverrideDto,
  UpdatePlatformFeeSettingsDto,
} from "@tickethub/shared";
import { apiClient } from "@/shared/api/client";
import type {
  EventFeeOverrideRow,
  FeeSettingsOverview,
  OrganizerFeeOverrideRow,
  PayoutRow,
  PlatformFeeSettingsView,
  ReconciliationReport,
  SettlementPage,
} from "../domain/settlement.types";

export function getReconciliations(
  params: URLSearchParams,
  signal: AbortSignal,
) {
  return apiClient<ReconciliationReport>(`/admin/reconciliations?${params}`, {
    cache: "no-store",
    signal,
  });
}

export function getPayouts(params: URLSearchParams, signal: AbortSignal) {
  return apiClient<SettlementPage<PayoutRow>>(`/admin/payouts?${params}`, {
    cache: "no-store",
    signal,
  });
}

export function generatePayout(eventId: string) {
  return apiClient<unknown>("/admin/payouts/generate", {
    method: "POST",
    body: JSON.stringify({ eventId }),
  });
}

export function updatePayout(
  id: string,
  action: "approve" | "hold" | "recalculate",
  reason: string,
) {
  return apiClient<unknown>(`/admin/payouts/${z.uuid().parse(id)}/${action}`, {
    method: "POST",
    body: JSON.stringify(action === "hold" ? { reason } : {}),
  });
}

export function getAdminTransactions(
  params: URLSearchParams,
  signal: AbortSignal,
) {
  return apiClient<AdminTransactionPage>(`/admin/transactions?${params}`, {
    cache: "no-store",
    signal,
  });
}

export function getAdminFeeSettings(signal?: AbortSignal) {
  return apiClient<FeeSettingsOverview>("/admin/fee-settings", {
    cache: "no-store",
    signal,
  });
}

export function updatePlatformFeeSettings(dto: UpdatePlatformFeeSettingsDto) {
  return apiClient<PlatformFeeSettingsView>("/admin/fee-settings", {
    method: "PATCH",
    body: JSON.stringify(dto),
  });
}

export function updateOrganizerFeeRates(
  organizerId: string,
  dto: UpdateOrganizerFeeOverrideDto,
) {
  return apiClient<OrganizerFeeOverrideRow>(
    `/admin/organizers/${z.uuid().parse(organizerId)}/fee-rates`,
    {
      method: "PATCH",
      body: JSON.stringify(dto),
    },
  );
}

export function updateEventFeeRates(
  eventId: string,
  dto: UpdateEventFeeOverrideDto,
) {
  return apiClient<EventFeeOverrideRow>(
    `/admin/events/${z.uuid().parse(eventId)}/fee-rates`,
    {
      method: "PATCH",
      body: JSON.stringify(dto),
    },
  );
}
