"use client";

import { useState, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { PublicEvent } from "@tickethub/shared";
import {
  eventMapKey,
  toTicketListings,
  type TicketListing,
  buildZoneInfoMap,
  filterListingsByZone,
} from "@/features/event";
import { useSession } from "@/features/identity";

import {
  getHoldErrorInfo,
  listingBlockReason,
  nowMs,
  parseHoldSession,
} from "../domain/booking-rules";
import { requestHold } from "../api/booking-client";

/** Trang thai va hanh dong cua man hinh dat ve cho mot su kien. */
export function useBookingScreen(
  event: PublicEvent,
  updatedAt: number,
  refresh: () => void,
) {
  const { user } = useSession();
  const isAdmin = user?.role === "ADMIN";
  const isOrganizer = user?.role === "ORGANIZER";
  const cannotBuyTickets = isAdmin || isOrganizer;

  const mapKey = eventMapKey(event);
  // Moc thoi gian la lan tai du lieu gan nhat (cap nhat moi 10 giay).
  const allListings = useMemo(
    () => toTicketListings(event, updatedAt),
    [event, updatedAt],
  );
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Selected filters & state
  const [ticketQuantity, setTicketQuantity] = useState<number>(2);
  // Modal automatically pops up on initial load unless disabled via query param
  const [showQtyModal, setShowQtyModal] = useState<boolean>(
    searchParams.get("modal") !== "false",
  );
  const [activeZoneId, setActiveZoneId] = useState<string | null>(
    searchParams.get("zone") || null,
  );
  const [hoveredZoneId, setHoveredZoneId] = useState<string | null>(null);
  const [selectedListing, setSelectedListing] = useState<TicketListing | null>(
    null,
  );
  const [isHoldingTicket, setIsHoldingTicket] = useState<boolean>(false);
  const [holdErrorMessage, setHoldErrorMessage] = useState<string | null>(null);

  // Filter listings based on activeZoneId
  const filteredListings = useMemo(
    () => filterListingsByZone(allListings, activeZoneId),
    [allListings, activeZoneId],
  );

  // Thong tin tung khu cho tooltip so do (gia thap nhat, tong ve con lai)
  const zoneInfoMap = useMemo(
    () => buildZoneInfoMap(allListings),
    [allListings],
  );

  // Chi mo hop thoai xac nhan; chua giu cho cho toi khi nguoi mua bam chuyen sang thanh toan.
  const handleSelectListing = (listing: TicketListing) => {
    const blocked = listingBlockReason(listing, ticketQuantity);
    if (blocked) {
      setHoldErrorMessage(blocked);
      return;
    }
    setHoldErrorMessage(null);
    setSelectedListing(listing);
  };

  const handleCloseConfirmation = () => {
    if (isHoldingTicket) return;
    setSelectedListing(null);
    setHoldErrorMessage(null);
  };

  const handleConfirmHold = async () => {
    if (!selectedListing || isHoldingTicket || cannotBuyTickets) return;

    const blocked = listingBlockReason(selectedListing, ticketQuantity);
    if (blocked) {
      setHoldErrorMessage(blocked);
      return;
    }

    setIsHoldingTicket(true);
    setHoldErrorMessage(null);

    try {
      const outcome = await requestHold({
        eventId: event.id,
        items: [{ ticketTypeId: selectedListing.id, quantity: ticketQuantity }],
      });

      if (outcome.kind === "http-error") {
        const info = getHoldErrorInfo(
          outcome.status,
          outcome.code,
          outcome.message,
        );
        setHoldErrorMessage(info.message);
        if (info.action === "REFRESH") refresh();
        if (info.action === "LOGIN") {
          router.push(`/auth?redirect=${encodeURIComponent(pathname)}`);
        }
        return;
      }

      const session = parseHoldSession(outcome.data, nowMs());
      router.push(`/checkout?orderId=${session.orderId}`);
    } catch (err: unknown) {
      setHoldErrorMessage(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi kết nối tới máy chủ giữ chỗ.",
      );
    } finally {
      setIsHoldingTicket(false);
    }
  };

  return {
    event,
    isAdmin,
    cannotBuyTickets,
    mapKey,
    ticketQuantity,
    setTicketQuantity,
    showQtyModal,
    setShowQtyModal,
    activeZoneId,
    setActiveZoneId,
    hoveredZoneId,
    setHoveredZoneId,
    selectedListing,
    isHoldingTicket,
    holdErrorMessage,
    setHoldErrorMessage,
    filteredListings,
    zoneInfoMap,
    handleSelectListing,
    handleCloseConfirmation,
    handleConfirmHold,
  };
}

export type BookingScreen = ReturnType<typeof useBookingScreen>;
