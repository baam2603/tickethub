"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { EventStatus } from "@tickethub/shared";
import type { OrganizerEventItem } from "../domain/organizer.types";
import {
  fetchOrganizerEvents,
  submitOrganizerEventForApproval,
} from "../api/organizer-events-api";

/** Trang thai va hanh dong cua man hinh danh sach su kien Ban to chuc. */
export function useOrganizerEventsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const querySearch = searchParams.get("search") || "";
  const queryStatus = searchParams.get("status") || "ALL";
  const queryCity = searchParams.get("city") || "ALL";
  const querySort = searchParams.get("sort") || "date_asc";
  const queryFrom = searchParams.get("from") || "";
  const queryTo = searchParams.get("to") || "";
  const queryPage = parseInt(searchParams.get("page") || "1", 10);

  const [searchInput, setSearchInput] = useState(querySearch);
  const [selectedStatus, setSelectedStatus] = useState<string>(queryStatus);
  const [selectedCity, setSelectedCity] = useState<string>(queryCity);
  const [selectedSort, setSelectedSort] = useState<string>(querySort);
  const [fromDate, setFromDate] = useState<string>(queryFrom);
  const [toDate, setToDate] = useState<string>(queryTo);
  const [currentPage, setCurrentPage] = useState<number>(
    Number.isFinite(queryPage) && queryPage > 0 ? queryPage : 1,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [promotingEvent, setPromotingEvent] =
    useState<OrganizerEventItem | null>(null);

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const eventsQuery = useQuery({
    queryKey: ["organizer-events"],
    queryFn: ({ signal }) => fetchOrganizerEvents(signal),
    retry: false,
  });

  const allEvents = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);

  const updateUrlParams = useCallback(
    (updates: Record<string, string | number | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null || value === "" || value === "ALL") {
          params.delete(key);
        } else {
          params.set(key, String(value));
        }
      });
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [searchParams, router, pathname],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== querySearch) {
        setCurrentPage(1);
        updateUrlParams({ search: searchInput, page: 1 });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, querySearch, updateUrlParams]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setActiveMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [nowMs] = useState(() => Date.now());

  const metrics = useMemo(() => {
    const totalSold = allEvents.reduce((sum, e) => sum + e.ticketsSold, 0);
    const totalRevenue = allEvents.reduce((sum, e) => sum + e.revenue, 0);
    const upcomingCount = allEvents.filter(
      (e) =>
        e.status === EventStatus.PUBLISHED &&
        new Date(e.startTime).getTime() >= nowMs,
    ).length;
    const actionRequiredCount = allEvents.filter(
      (e) =>
        e.status === EventStatus.DRAFT ||
        e.status === EventStatus.PENDING_APPROVAL ||
        e.status === EventStatus.SUSPENDED,
    ).length;

    return {
      totalSold,
      totalRevenue,
      upcomingCount,
      actionRequiredCount,
    };
  }, [allEvents, nowMs]);

  const filteredEvents = useMemo(() => {
    let list = [...allEvents];

    if (searchInput.trim()) {
      const q = searchInput.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.venueName.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q),
      );
    }

    if (selectedStatus === "ACTION_REQUIRED") {
      list = list.filter(
        (e) =>
          e.status === EventStatus.DRAFT ||
          e.status === EventStatus.PENDING_APPROVAL ||
          e.status === EventStatus.SUSPENDED,
      );
    } else if (selectedStatus !== "ALL") {
      list = list.filter((e) => e.status === selectedStatus);
    }

    if (selectedCity !== "ALL") {
      list = list.filter((e) => e.city === selectedCity);
    }

    if (fromDate) {
      const t = new Date(fromDate).getTime();
      list = list.filter((e) => new Date(e.startTime).getTime() >= t);
    }
    if (toDate) {
      const t = new Date(toDate).getTime();
      list = list.filter((e) => new Date(e.startTime).getTime() <= t);
    }

    list.sort((a, b) => {
      switch (selectedSort) {
        case "date_asc": {
          const aIsEndedOrPast =
            a.status === EventStatus.ENDED ||
            a.status === EventStatus.CANCELLED ||
            new Date(a.startTime).getTime() < nowMs;
          const bIsEndedOrPast =
            b.status === EventStatus.ENDED ||
            b.status === EventStatus.CANCELLED ||
            new Date(b.startTime).getTime() < nowMs;

          if (aIsEndedOrPast !== bIsEndedOrPast) {
            return aIsEndedOrPast ? 1 : -1;
          }
          return (
            new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
          );
        }
        case "date_desc":
          return (
            new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
          );
        case "title_asc":
          return a.title.localeCompare(b.title, "vi");
        case "revenue_desc":
          return b.revenue - a.revenue;
        case "sold_desc":
          return b.ticketsSold - a.ticketsSold;
        default:
          return 0;
      }
    });

    return list;
  }, [
    allEvents,
    searchInput,
    selectedStatus,
    selectedCity,
    selectedSort,
    fromDate,
    toDate,
    nowMs,
  ]);

  const pageSize = 20;
  const totalItems = filteredEvents.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEvents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEvents.slice(start, start + pageSize);
  }, [filteredEvents, safePage]);

  const handleSummaryStripClick = (
    type: "SOLD" | "REVENUE" | "UPCOMING" | "ACTION",
  ) => {
    setCurrentPage(1);
    switch (type) {
      case "SOLD":
        setSelectedStatus("PUBLISHED");
        updateUrlParams({ status: "PUBLISHED", page: 1 });
        break;
      case "REVENUE":
        setSelectedSort("revenue_desc");
        updateUrlParams({ sort: "revenue_desc", page: 1 });
        break;
      case "UPCOMING":
        setSelectedStatus("PUBLISHED");
        setSelectedSort("date_asc");
        updateUrlParams({ status: "PUBLISHED", sort: "date_asc", page: 1 });
        break;
      case "ACTION":
        setSelectedStatus("ACTION_REQUIRED");
        updateUrlParams({ status: "ACTION_REQUIRED", page: 1 });
        break;
    }
  };

  const handleClearFilters = () => {
    setSearchInput("");
    setSelectedStatus("ALL");
    setSelectedCity("ALL");
    setSelectedSort("date_asc");
    setFromDate("");
    setToDate("");
    setCurrentPage(1);
    router.replace(pathname, { scroll: false });
  };

  const handleSubmitForApproval = async (eventId: string) => {
    setActionError(null);
    try {
      await submitOrganizerEventForApproval(eventId);
      await eventsQuery.refetch();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Không thể gửi duyệt sự kiện lúc này.",
      );
    }
  };

  const hasActiveFilters =
    Boolean(searchInput) ||
    selectedStatus !== "ALL" ||
    selectedCity !== "ALL" ||
    Boolean(fromDate) ||
    Boolean(toDate);

  return {
    router,
    isLoading: eventsQuery.isPending,
    isError: eventsQuery.isError,
    errorMessage:
      eventsQuery.error instanceof Error ? eventsQuery.error.message : null,
    refetch: () => void eventsQuery.refetch(),
    actionError,
    setActionError,
    promotingEvent,
    setPromotingEvent,
    searchInput,
    setSearchInput,
    selectedStatus,
    setSelectedStatus,
    selectedCity,
    setSelectedCity,
    selectedSort,
    setSelectedSort,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    currentPage: safePage,
    setCurrentPage,
    activeMenuId,
    setActiveMenuId,
    menuContainerRef,
    updateUrlParams,
    metrics,
    filteredEvents,
    pageSize,
    totalItems,
    totalPages,
    paginatedEvents,
    handleSummaryStripClick,
    handleClearFilters,
    handleSubmitForApproval,
    hasActiveFilters,
  };
}

export type OrganizerEventsScreen = ReturnType<typeof useOrganizerEventsScreen>;
