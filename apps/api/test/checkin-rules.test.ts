import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EventStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from "@tickethub/shared";
import {
  assertAdmissible,
  assertCheckInWindow,
  assertEventActive,
  assertQrIssuable,
  assertQrMatchesTicket,
  assertStaffActive,
  assignedGate,
  matchesBuyerContact,
  requiresStaffAssignment,
  seatLabelFor,
} from "../src/contexts/ticketing/domain/checkin-rules";
import { TicketingDomainError } from "../src/contexts/ticketing/domain/ticketing.errors";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof TicketingDomainError);
    return err.code;
  }
  return "NONE";
}

const ticket = (overrides = {}) => ({
  id: "t1",
  userId: "u1",
  orderId: "o1",
  eventId: "e1",
  status: TicketStatus.SOLD,
  eventStatus: EventStatus.PUBLISHED,
  ...overrides,
});

describe("QR issuance rules", () => {
  it("allows the owner (or an admin) of an active ticket", () => {
    assert.equal(
      codeOf(() => assertQrIssuable(ticket(), "u1", UserRole.BUYER)),
      "NONE",
    );
    assert.equal(
      codeOf(() => assertQrIssuable(ticket(), "x", UserRole.ADMIN)),
      "NONE",
    );
  });

  it("rejects missing, foreign, used, inactive tickets and suspended events", () => {
    assert.equal(
      codeOf(() => assertQrIssuable(null, "u1", UserRole.BUYER)),
      "TICKET_NOT_FOUND",
    );
    assert.equal(
      codeOf(() => assertQrIssuable(ticket(), "other", UserRole.BUYER)),
      "ACCESS_DENIED",
    );
    assert.equal(
      codeOf(() =>
        assertQrIssuable(
          ticket({ status: TicketStatus.CHECKED_IN }),
          "u1",
          UserRole.BUYER,
        ),
      ),
      "TICKET_ALREADY_USED",
    );
    assert.equal(
      codeOf(() =>
        assertQrIssuable(
          ticket({ status: TicketStatus.CANCELLED }),
          "u1",
          UserRole.BUYER,
        ),
      ),
      "TICKET_NOT_ACTIVE",
    );
    assert.equal(
      codeOf(() =>
        assertQrIssuable(
          ticket({ eventStatus: EventStatus.SUSPENDED }),
          "u1",
          UserRole.BUYER,
        ),
      ),
      "EVENT_NOT_ACTIVE",
    );
  });
});

describe("gate rules", () => {
  const staff = {
    fullName: "S",
    status: UserStatus.ACTIVE,
    role: UserRole.GATE_STAFF,
  };
  const event = {
    id: "e",
    title: "E",
    status: EventStatus.PUBLISHED,
    gateOpeningTime: new Date("2026-11-11T10:00:00Z"),
    endTime: new Date("2026-11-11T14:00:00Z"),
  };

  it("requires assignment for everyone except admins", () => {
    assert.equal(requiresStaffAssignment(UserRole.GATE_STAFF), true);
    assert.equal(requiresStaffAssignment(UserRole.ADMIN), false);
  });

  it("rejects missing, locked, re-roled and non gate accounts", () => {
    assert.equal(
      codeOf(() => assertStaffActive(staff, UserRole.GATE_STAFF)),
      "NONE",
    );
    for (const [actor, claimed] of [
      [null, UserRole.GATE_STAFF],
      [{ ...staff, status: UserStatus.LOCKED }, UserRole.GATE_STAFF],
      [staff, UserRole.ADMIN],
      [{ ...staff, role: UserRole.BUYER }, UserRole.BUYER],
    ] as const)
      assert.equal(
        codeOf(() => assertStaffActive(actor, claimed)),
        "STAFF_INACTIVE",
      );
  });

  it("keeps assigned staff at their own gate", () => {
    assert.equal(assignedGate({ gateId: "a" }, undefined), "a");
    assert.equal(assignedGate({ gateId: null }, "b"), null);
    assert.equal(
      codeOf(() => assignedGate(null, "a")),
      "STAFF_NOT_ASSIGNED_TO_EVENT",
    );
    assert.equal(
      codeOf(() => assignedGate({ gateId: "a" }, "b")),
      "STAFF_NOT_ASSIGNED_TO_GATE",
    );
  });

  it("blocks scanning when the event is missing, suspended or outside its window", () => {
    assert.equal(
      codeOf(() => assertEventActive(null)),
      "EVENT_NOT_ACTIVE",
    );
    assert.equal(
      codeOf(() =>
        assertEventActive({ ...event, status: EventStatus.SUSPENDED }),
      ),
      "EVENT_NOT_ACTIVE",
    );
    assert.equal(
      codeOf(() => assertEventActive(event)),
      "NONE",
    );
    for (const [at, code] of [
      ["2026-11-11T09:59:59Z", "CHECKIN_OUTSIDE_EVENT_WINDOW"],
      ["2026-11-11T10:00:00Z", "NONE"],
      ["2026-11-11T14:00:00Z", "NONE"],
      ["2026-11-11T14:00:01Z", "CHECKIN_OUTSIDE_EVENT_WINDOW"],
    ] as const)
      assert.equal(
        codeOf(() => assertCheckInWindow(event, new Date(at))),
        code,
      );
  });

  it("rejects a signed QR whose order or owner differs", () => {
    const real = { orderId: "o", userId: "u" };
    assert.equal(
      codeOf(() => assertQrMatchesTicket(real, real)),
      "NONE",
    );
    for (const qr of [
      { ...real, orderId: "x" },
      { ...real, userId: "x" },
    ])
      assert.equal(
        codeOf(() => assertQrMatchesTicket(qr, real)),
        "QR_TICKET_MISMATCH",
      );
  });

  it("only admits SOLD tickets and reports the earlier check-in", () => {
    const state = {
      status: TicketStatus.SOLD,
      checkedInAt: null,
      gateId: null,
      checkedInBy: null,
    };
    assert.equal(
      codeOf(() => assertAdmissible(state, false)),
      "NONE",
    );
    assert.equal(
      codeOf(() =>
        assertAdmissible({ ...state, status: TicketStatus.CANCELLED }, false),
      ),
      "TICKET_NOT_ACTIVE",
    );
    assert.equal(
      codeOf(() =>
        assertAdmissible({ ...state, status: TicketStatus.CANCELLED }, true),
      ),
      "TICKET_NOT_ELIGIBLE",
    );
    try {
      assertAdmissible(
        {
          status: TicketStatus.CHECKED_IN,
          checkedInAt: new Date("2026-11-11T10:00:00Z"),
          gateId: "g",
          checkedInBy: "staff-1",
        },
        false,
      );
      assert.fail("expected a conflict");
    } catch (err) {
      assert.ok(err instanceof TicketingDomainError);
      assert.deepEqual(err.details, {
        checkedInAt: "2026-11-11T10:00:00.000Z",
        gateId: "g",
        staffId: "staff-1",
      });
    }
  });
});

describe("manual lookup verification", () => {
  const buyer = { phone: "+84 90-123-4567", email: "Nguyen.Van@Example.com" };

  it("matches the last 4 digits of the phone, ignoring formatting", () => {
    assert.equal(
      matchesBuyerContact(buyer, { phoneOrEmailLast4: "4567" }),
      true,
    );
    assert.equal(
      matchesBuyerContact(buyer, { phoneOrEmailLast4: "0000" }),
      false,
    );
  });

  it("matches the full email or the end of the mailbox name, never the domain", () => {
    assert.equal(
      matchesBuyerContact(buyer, { email: " nguyen.van@example.com " }),
      true,
    );
    assert.equal(
      matchesBuyerContact(
        { phone: null, email: "an1234@x.vn" },
        { phoneOrEmailLast4: "1234" },
      ),
      true,
    );
    assert.equal(
      matchesBuyerContact(buyer, { phoneOrEmailLast4: ".com" }),
      false,
    );
    assert.equal(matchesBuyerContact(buyer, {}), false);
  });
});

describe("seat label", () => {
  it("shows row and seat for seated tickets and a standing label otherwise", () => {
    assert.equal(
      seatLabelFor({
        isSeated: true,
        zoneName: "A",
        rowLabel: "B",
        seatNumber: "07",
      }),
      "Hàng B - Ghế 07",
    );
    assert.equal(
      seatLabelFor({
        isSeated: false,
        zoneName: null,
        rowLabel: null,
        seatNumber: null,
      }),
      "GA - Fanzone (Vé đứng)",
    );
    assert.equal(seatLabelFor(null), "GA - Fanzone (Vé đứng)");
  });
});
