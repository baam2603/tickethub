import { EventStatus, OrganizerStatus } from "@tickethub/shared";
import { eventErrors } from "./event.errors";
import type {
  CreateEventRequest,
  EventRecord,
  EventUpdatePatch,
  EventWithTicketTypes,
  GenerateSeatsDto,
  InventoryItem,
  InventoryTicketType,
  OrganizerProfileRef,
  SeatMap,
  SeatPlan,
  SeatRow,
  SeatStatusCounts,
  TicketTypeRecord,
  UpdateEventDto,
} from "./event.models";

import type { VenueZoneRule } from "./event.ports";

const MIN_EVENT_DURATION_MS = 30 * 60 * 1000;
const MAX_EVENT_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
const DEFAULT_EXTRA_ZONE_MAX_CAPACITY = 1000;

/** Kiem tra lich su kien hop le truoc khi tao moi. */
export function assertValidCreateEventSchedule(
  dto: Pick<CreateEventRequest, "startTime" | "endTime">,
  now: Date,
  options: { allowPastStart?: boolean } = {},
): void {
  const startMs = new Date(dto.startTime).getTime();
  const endMs = new Date(dto.endTime).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw eventErrors.invalidSchedule(
      "Thời gian bắt đầu hoặc kết thúc không hợp lệ",
    );
  }
  if (!options.allowPastStart && startMs <= now.getTime()) {
    throw eventErrors.invalidSchedule("Thời gian bắt đầu phải ở tương lai");
  }
  if (endMs <= startMs) {
    throw eventErrors.invalidSchedule(
      "Thời gian kết thúc phải sau thời gian bắt đầu",
    );
  }
  const durationMs = endMs - startMs;
  if (durationMs < MIN_EVENT_DURATION_MS) {
    throw eventErrors.invalidSchedule(
      "Thời lượng sự kiện phải tối thiểu 30 phút",
    );
  }
  if (durationMs > MAX_EVENT_DURATION_MS) {
    throw eventErrors.invalidSchedule("Thời lượng sự kiện tối đa 14 ngày");
  }
}

/** Kiem tra ten hang ve duy nhat, tran suc chua va ap dung loai ghe ngoi/ve dung tu DB. */
export function resolveAndValidateTicketTypes(
  ticketTypes: CreateEventRequest["ticketTypes"],
  zoneRules: Map<string, VenueZoneRule> | null,
): CreateEventRequest["ticketTypes"] {
  const seen = new Set<string>();
  return ticketTypes.map((tt) => {
    const key = tt.name.trim().toLowerCase();
    if (seen.has(key)) {
      throw eventErrors.duplicateTicketTypeName(tt.name.trim());
    }
    seen.add(key);

    if (tt.mapZone && zoneRules) {
      const rule = zoneRules.get(tt.mapZone);
      const cap = rule?.maxCapacity ?? DEFAULT_EXTRA_ZONE_MAX_CAPACITY;
      if (tt.capacity > cap) {
        throw eventErrors.zoneCapacityExceeded(tt.name.trim(), cap);
      }
      if (rule && typeof rule.isSeated === "boolean") {
        return { ...tt, isSeated: rule.isSeated };
      }
    }
    return tt;
  });
}

/** Ban to chuc phai co ho so va da duoc quan tri vien phe duyet. */
export function assertVerifiedOrganizer(
  profile: OrganizerProfileRef | null,
): OrganizerProfileRef {
  if (!profile) throw eventErrors.organizerProfileRequired();
  if (profile.status !== OrganizerStatus.VERIFIED) {
    throw eventErrors.organizerNotVerified();
  }
  return profile;
}

export function assertEditable(event: Pick<EventRecord, "status">): void {
  if (event.status !== EventStatus.DRAFT) {
    throw eventErrors.cannotEdit(event.status);
  }
}

/** Khoa lac quan: version gui len phai trung voi version hien tai. */
export function assertVersionMatches(
  event: Pick<EventRecord, "version">,
  expected: number,
): void {
  if (event.version !== expected) throw eventErrors.concurrentModification();
}

/** Chi cac truong co gia tri moi duoc cap nhat; version tang them 1. */
export function buildUpdatePatch(
  event: Pick<EventRecord, "version">,
  dto: UpdateEventDto,
  now: Date,
): EventUpdatePatch {
  const patch: EventUpdatePatch = {
    version: event.version + 1,
    updatedAt: now,
  };
  if (dto.title) patch.title = dto.title;
  if (dto.description) patch.description = dto.description;
  if (dto.category) patch.category = dto.category;
  if (dto.bannerUrl) patch.bannerUrl = dto.bannerUrl;
  if (dto.venueName) patch.venueName = dto.venueName;
  if (dto.venueAddress) patch.venueAddress = dto.venueAddress;
  if (dto.city) patch.city = dto.city;
  if (dto.startTime) patch.startTime = new Date(dto.startTime);
  if (dto.endTime) patch.endTime = new Date(dto.endTime);
  if (dto.gateOpeningTime)
    patch.gateOpeningTime = new Date(dto.gateOpeningTime);
  return patch;
}

export function assertCanGenerateSeats(
  event: Pick<EventRecord, "status">,
): void {
  if (event.status !== EventStatus.DRAFT)
    throw eventErrors.cannotGenerateSeats();
}

/** Moi khu phai tro toi hang ve co ghe ngoi thuoc su kien. */
export function assertZonesMatchTicketTypes(
  ticketTypes: TicketTypeRecord[],
  zones: GenerateSeatsDto["zones"],
): void {
  const byId = new Map(ticketTypes.map((tt) => [tt.id, tt]));
  for (const zone of zones) {
    const tt = byId.get(zone.ticketTypeId);
    if (!tt) throw eventErrors.invalidTicketType(zone.ticketTypeId);
    if (!tt.isSeated) throw eventErrors.ticketTypeNotSeated(tt.name);
  }
}

export function formatSeatNumber(index: number): string {
  return index < 10 ? `0${index}` : `${index}`;
}

/** Sinh danh sach ghe theo hang va tong suc chua moi hang ve. */
export function planSeats(zones: GenerateSeatsDto["zones"]): SeatPlan {
  const seats: SeatPlan["seats"] = [];
  const capacityByTicketType = new Map<string, number>();

  for (const zone of zones) {
    let countForZone = 0;
    for (const rowLabel of zone.rows) {
      for (let i = 1; i <= zone.seatsPerRow; i++) {
        seats.push({
          zoneName: zone.zoneName,
          ticketTypeId: zone.ticketTypeId,
          rowLabel,
          seatNumber: formatSeatNumber(i),
        });
        countForZone++;
      }
    }
    capacityByTicketType.set(
      zone.ticketTypeId,
      (capacityByTicketType.get(zone.ticketTypeId) ?? 0) + countForZone,
    );
  }
  return { seats, capacityByTicketType };
}

export function assertSubmittableStatus(
  event: Pick<EventRecord, "status">,
): void {
  if (event.status !== EventStatus.DRAFT) {
    throw eventErrors.cannotSubmit(event.status);
  }
}

export function assertHasTicketTypes(ticketTypes: TicketTypeRecord[]): void {
  if (ticketTypes.length === 0) throw eventErrors.noTicketTypes();
}

export function assertSeatsGenerated(
  ticketType: Pick<TicketTypeRecord, "name">,
  seatCount: number,
): void {
  if (seatCount === 0) throw eventErrors.seatsNotGenerated(ticketType.name);
}

/** Gom ghe theo khu va hang de ve so do ghe. */
export function groupSeatMap(eventId: string, seats: SeatRow[]): SeatMap {
  const zones = new Map<
    string,
    {
      zoneName: string;
      ticketTypeId: string;
      rows: Map<
        string,
        Array<{ id: string; seatNumber: string; status: string }>
      >;
    }
  >();

  for (const seat of seats) {
    let zone = zones.get(seat.zoneName);
    if (!zone) {
      zone = {
        zoneName: seat.zoneName,
        ticketTypeId: seat.ticketTypeId,
        rows: new Map(),
      };
      zones.set(seat.zoneName, zone);
    }
    let row = zone.rows.get(seat.rowLabel);
    if (!row) {
      row = [];
      zone.rows.set(seat.rowLabel, row);
    }
    row.push({ id: seat.id, seatNumber: seat.seatNumber, status: seat.status });
  }

  return {
    eventId,
    zones: Array.from(zones.values()).map((zone) => ({
      zoneName: zone.zoneName,
      ticketTypeId: zone.ticketTypeId,
      isSeated: true,
      rows: Array.from(zone.rows.entries()).map(([rowLabel, list]) => ({
        rowLabel,
        seats: list,
      })),
    })),
  };
}

/**
 * Ton kho: ve dung dung bo dem (capacity - held - sold), ve ngoi dem tu bang
 * ghe da duoc gom theo trang thai.
 */
export function buildInventoryItems(
  types: InventoryTicketType[],
  seatCounts: SeatStatusCounts[],
): InventoryItem[] {
  const byType = new Map(seatCounts.map((c) => [c.ticketTypeId, c]));
  return types.map((tt) => {
    if (!tt.isSeated) {
      return {
        ticketTypeId: tt.id,
        name: tt.name,
        price: tt.price,
        isSeated: false,
        capacity: tt.capacity,
        available: Math.max(0, tt.capacity - tt.heldCount - tt.soldCount),
        held: tt.heldCount,
        sold: tt.soldCount,
        blocked: 0,
      };
    }
    const count = byType.get(tt.id);
    return {
      ticketTypeId: tt.id,
      name: tt.name,
      price: tt.price,
      isSeated: true,
      capacity: tt.capacity,
      available: count?.available ?? 0,
      held: count?.held ?? 0,
      sold: count?.sold ?? 0,
      blocked: count?.blocked ?? 0,
    };
  });
}

/**
 * Bo dem heldCount/soldCount chi duoc cap nhat cho ve dung. Voi hang ngoi, suy
 * ra tu trang thai ghe that: moi ghe khong con ban duoc tinh la dang bi chiem.
 */
export function withSeatAvailability(
  event: EventWithTicketTypes,
  seatCounts: SeatStatusCounts[],
): EventWithTicketTypes {
  const byType = new Map(seatCounts.map((c) => [c.ticketTypeId, c]));
  return {
    ...event,
    ticketTypes: event.ticketTypes.map((type) => {
      if (!type.isSeated) return type;
      const counts = byType.get(type.id);
      const sold = Number(counts?.sold ?? 0);
      const free = Number(counts?.available ?? 0);
      return {
        ...type,
        soldCount: sold,
        heldCount: Math.max(0, Number(type.capacity) - sold - free),
      };
    }),
  };
}
