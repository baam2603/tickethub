"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import {
  Search,
  CheckCircle2,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Calendar,
  Eye,
  Edit,
  RefreshCw,
  Layers,
  BarChart3,
  Sparkles,
  X,
} from "lucide-react";
import { EventStatus } from "@tickethub/shared";
import {
  formatVndCurrency as formatVnd,
  formatDateTimeVi,
  formatNumberVi,
} from "@/shared/lib/format-vi";
import { Button } from "@/shared/ui/button";
import { ImagePlaceholder } from "@/shared/ui/image-placeholder";
import { getDisplayStatus } from "../domain/display-status";
import type { OrganizerEventsScreen } from "./use-organizer-events-screen";
import { getStatusIcon } from "./organizer-events-content-helpers";

interface MenuPosition {
  top: number;
  right: number;
  openUpward: boolean;
}

const MENU_ITEM =
  "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 text-left text-[15px] text-foreground transition-colors hover:bg-fill focus-visible:bg-fill motion-reduce:transition-none";

/** Khoi giao dien: table-views. */
export function EventsTableViews({ vm }: { vm: OrganizerEventsScreen }) {
  const {
    router,
    isLoading,
    isError,
    errorMessage,
    refetch,
    actionError,
    setActionError,
    currentPage,
    setCurrentPage,
    activeMenuId,
    setActiveMenuId,
    menuContainerRef,
    updateUrlParams,
    filteredEvents,
    pageSize,
    totalItems,
    totalPages,
    paginatedEvents,
    handleClearFilters,
    handleSubmitForApproval,
    setPromotingEvent,
    hasActiveFilters,
  } = vm;

  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  useEffect(() => {
    if (!activeMenuId) return;
    const close = () => {
      setActiveMenuId(null);
      setMenuPos(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeMenuId, setActiveMenuId]);

  const activeEvent = activeMenuId
    ? (paginatedEvents.find((ev) => ev.id === activeMenuId) ?? null)
    : null;

  const toggleMenu = (eventId: string, trigger: HTMLButtonElement) => {
    if (activeMenuId === eventId) {
      setActiveMenuId(null);
      setMenuPos(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = 260;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward =
      spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
    setMenuPos({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpward,
    });
    setActiveMenuId(eventId);
  };

  return (
    <div className="overflow-hidden rounded-3xl bg-background shadow-sheet">
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-destructive/20 bg-destructive/10 px-5 py-3 text-[13px] font-semibold text-destructive"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="cursor-pointer rounded-full p-1 hover:bg-destructive/15"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Loading Skeleton State */}
      {isLoading && (
        <div
          className="space-y-3 p-6"
          role="status"
          aria-label="Đang tải dữ liệu sự kiện"
        >
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex animate-pulse items-center justify-between gap-4 border-t border-checkout-border py-3 first:border-t-0 motion-reduce:animate-none"
            >
              <div className="flex w-1/3 items-center gap-3">
                <div className="size-11 shrink-0 rounded-2xl bg-fill" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-3/4 rounded-full bg-fill" />
                  <div className="h-3 w-1/2 rounded-full bg-fill" />
                </div>
              </div>
              <div className="h-4 w-1/5 rounded-full bg-fill" />
              <div className="h-4 w-1/6 rounded-full bg-fill" />
              <div className="h-4 w-1/8 rounded-full bg-fill" />
            </div>
          ))}
        </div>
      )}

      {/* API Error State */}
      {!isLoading && isError && (
        <div className="space-y-4 p-10 text-center" role="alert">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1">
            <h2 className="text-[17px] font-semibold text-foreground">
              Không thể tải danh sách sự kiện
            </h2>
            <p className="text-[13px] text-muted-foreground">
              {errorMessage ||
                "Vui lòng kiểm tra kết nối mạng hoặc thử lại sau giây lát."}
            </p>
          </div>
          <Button type="button" onClick={refetch} className="gap-2">
            <RefreshCw className="size-4" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      )}

      {/* Empty List State */}
      {!isLoading &&
        !isError &&
        filteredEvents.length === 0 &&
        !hasActiveFilters && (
          <div className="space-y-4 p-10 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-fill text-foreground">
              <Calendar className="size-6" aria-hidden="true" />
            </div>
            <div className="mx-auto max-w-sm space-y-1">
              <h2 className="text-[17px] font-semibold text-foreground">
                Chưa có sự kiện nào
              </h2>
              <p className="text-[13px] text-muted-foreground">
                Bắt đầu bằng cách tạo sự kiện đầu tiên của bạn.
              </p>
            </div>
            <Button asChild>
              <Link href="/organizer/events/new">Tạo sự kiện ngay</Link>
            </Button>
          </div>
        )}

      {/* No Results State */}
      {!isLoading &&
        !isError &&
        filteredEvents.length === 0 &&
        hasActiveFilters && (
          <div className="space-y-4 p-10 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-fill text-foreground">
              <Search className="size-6" aria-hidden="true" />
            </div>
            <div className="mx-auto max-w-sm space-y-1">
              <h2 className="text-[17px] font-semibold text-foreground">
                Không tìm thấy sự kiện phù hợp
              </h2>
              <p className="text-[13px] text-muted-foreground">
                Thử từ khóa khác hoặc xóa các bộ lọc hiện tại.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={handleClearFilters}
            >
              Xóa tất cả bộ lọc
            </Button>
          </div>
        )}

      {/* Data Table */}
      {!isLoading && !isError && paginatedEvents.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-[33%] min-w-[240px]" />
              <col className="w-[19%] min-w-[155px]" />
              <col className="w-[17%] min-w-[145px]" />
              <col className="w-[13%] min-w-[115px]" />
              <col className="w-[12%] min-w-[115px]" />
              <col className="w-[6%] min-w-[64px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-checkout-border bg-muted text-[13px] font-semibold text-foreground/75">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-muted px-5 py-3 lg:static lg:bg-transparent"
                >
                  Sự kiện
                </th>
                <th scope="col" className="px-4 py-3">
                  Địa điểm
                </th>
                <th scope="col" className="px-4 py-3">
                  Vé đã bán
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Doanh thu
                </th>
                <th scope="col" className="px-4 py-3 whitespace-nowrap">
                  Trạng thái
                </th>
                <th
                  scope="col"
                  className="sticky right-0 z-10 bg-muted px-4 py-3 text-right lg:static lg:bg-transparent"
                >
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-checkout-border">
              {paginatedEvents.map((event) => {
                const displayStatus = getDisplayStatus(event);
                const StatusIcon = getStatusIcon(displayStatus.key);
                const soldPercent =
                  event.ticketsTotal > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (event.ticketsSold / event.ticketsTotal) * 100,
                        ),
                      )
                    : 0;
                const isLocalImage = event.bannerUrl.startsWith("/");

                return (
                  <tr
                    key={event.id}
                    onClick={() => router.push(`/events/${event.slug}`)}
                    className="group cursor-pointer transition-colors hover:bg-muted/80 motion-reduce:transition-none"
                  >
                    {/* Sự kiện */}
                    <td className="sticky left-0 z-10 bg-background px-5 py-3 transition-colors group-hover:bg-muted/80 lg:static lg:bg-transparent motion-reduce:transition-none">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="relative size-11 shrink-0 overflow-hidden rounded-2xl bg-fill">
                          {event.bannerUrl ? (
                            isLocalImage ? (
                              <Image
                                src={event.bannerUrl}
                                alt=""
                                fill
                                sizes="44px"
                                className="object-cover"
                              />
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={event.bannerUrl}
                                alt=""
                                className="size-full object-cover"
                              />
                            )
                          ) : (
                            <ImagePlaceholder
                              type="event"
                              category={event.category}
                              className="size-full"
                              iconClassName="size-4"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2
                            className="truncate text-[15px] font-semibold text-foreground transition-colors group-hover:text-primary motion-reduce:transition-none"
                            title={event.title}
                          >
                            {event.title}
                          </h2>
                          <p className="truncate text-[13px] text-foreground/70 tabular-nums">
                            {formatDateTimeVi(event.startTime)}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Địa điểm */}
                    <td className="px-4 py-3">
                      <p
                        className="truncate text-[15px] text-foreground"
                        title={event.venueName}
                      >
                        {event.venueName}
                      </p>
                      <p className="truncate text-[13px] text-foreground/70">
                        {event.city}
                      </p>
                    </td>

                    {/* Vé đã bán */}
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <div className="text-[13px] font-semibold whitespace-nowrap text-foreground tabular-nums">
                          {formatNumberVi(event.ticketsSold)} /{" "}
                          {formatNumberVi(event.ticketsTotal)}
                        </div>
                        <div className="flex items-center gap-2">
                          <div
                            className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill"
                            role="progressbar"
                            aria-valuenow={soldPercent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <div
                              className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                              style={{ width: `${soldPercent}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-[13px] text-foreground/70 tabular-nums">
                            {soldPercent}%
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Doanh thu */}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <span className="text-[15px] font-semibold text-foreground tabular-nums">
                        {formatVnd(event.revenue)}
                      </span>
                    </td>

                    {/* Trạng thái */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] leading-[normal] font-semibold ${displayStatus.badgeClass}`}
                      >
                        <StatusIcon
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{displayStatus.label}</span>
                      </span>
                    </td>

                    {/* Menu 3 chấm */}
                    <td
                      className="sticky right-0 z-10 bg-background px-4 py-3 text-right transition-colors group-hover:bg-muted/80 lg:static lg:bg-transparent motion-reduce:transition-none"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={`Tùy chọn cho sự kiện ${event.title}`}
                        aria-haspopup="menu"
                        aria-expanded={activeMenuId === event.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMenu(event.id, e.currentTarget);
                        }}
                        className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-fill motion-reduce:transition-none"
                      >
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Portal Popup Menu: không bao giờ bị cắt bởi overflow của bảng */}
      {activeEvent &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuContainerRef}
            role="menu"
            style={{
              position: "fixed",
              right: `${menuPos.right}px`,
              top: menuPos.openUpward ? undefined : `${menuPos.top}px`,
              bottom: menuPos.openUpward
                ? `${window.innerHeight - menuPos.top}px`
                : undefined,
            }}
            onClick={(e) => e.stopPropagation()}
            className="z-50 w-56 space-y-1 rounded-3xl bg-popover p-2 text-left text-[15px] text-popover-foreground shadow-sheet ring-1 ring-foreground/10"
          >
            {activeEvent.status === EventStatus.DRAFT && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveMenuId(null);
                  setMenuPos(null);
                  void handleSubmitForApproval(activeEvent.id);
                }}
                className={`${MENU_ITEM} font-semibold text-primary`}
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>Gửi duyệt mở bán</span>
              </button>
            )}

            {activeEvent.status === EventStatus.PUBLISHED && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActiveMenuId(null);
                    setMenuPos(null);
                    setPromotingEvent(activeEvent);
                  }}
                  className={`${MENU_ITEM} font-semibold text-primary`}
                >
                  <Sparkles
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  <span>Quảng bá sự kiện</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActiveMenuId(null);
                    setMenuPos(null);
                    router.push(`/organizer/events/${activeEvent.id}/stats`);
                  }}
                  className={MENU_ITEM}
                >
                  <BarChart3
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>Xem thống kê</span>
                </button>
              </>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveMenuId(null);
                setMenuPos(null);
                router.push(`/events/${activeEvent.slug}`);
              }}
              className={MENU_ITEM}
            >
              <Eye
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Xem chi tiết</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setActiveMenuId(null);
                setMenuPos(null);
                router.push(`/events/${activeEvent.slug}/booking`);
              }}
              className={MENU_ITEM}
            >
              <Layers
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Xem sơ đồ chỗ ngồi</span>
            </button>

            {(activeEvent.status === EventStatus.DRAFT ||
              activeEvent.status === EventStatus.PENDING_APPROVAL ||
              activeEvent.status === EventStatus.PUBLISHED) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveMenuId(null);
                  setMenuPos(null);
                  router.push(`/organizer/events/new?edit=${activeEvent.id}`);
                }}
                className={MENU_ITEM}
              >
                <Edit
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>Chỉnh sửa</span>
              </button>
            )}
          </div>,
          document.body,
        )}

      {/* Pagination Bar */}
      {!isLoading && !isError && filteredEvents.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-checkout-border px-5 py-3.5 text-[13px] text-foreground/75 sm:flex-row">
          <p>
            Hiển thị{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {(currentPage - 1) * pageSize + 1}
            </strong>{" "}
            -{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {Math.min(currentPage * pageSize, totalItems)}
            </strong>{" "}
            /{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {totalItems}
            </strong>{" "}
            sự kiện
          </p>

          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={currentPage <= 1}
                onClick={() => {
                  const p = Math.max(1, currentPage - 1);
                  setCurrentPage(p);
                  updateUrlParams({ page: p });
                }}
                className="gap-1 px-4"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span>Trước</span>
              </Button>

              <span className="px-2 font-semibold text-foreground tabular-nums">
                {currentPage} / {totalPages}
              </span>

              <Button
                type="button"
                variant="secondary"
                disabled={currentPage >= totalPages}
                onClick={() => {
                  const p = Math.min(totalPages, currentPage + 1);
                  setCurrentPage(p);
                  updateUrlParams({ page: p });
                }}
                className="gap-1 px-4"
              >
                <span>Sau</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
