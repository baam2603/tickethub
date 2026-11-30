import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException } from "@nestjs/common";
import { RefundsController } from "../src/contexts/refund/interface/refunds.controller";
import type { PreviewRefundUseCase } from "../src/contexts/refund/application/preview-refund.use-case";
import type { RequestRefundUseCase } from "../src/contexts/refund/application/request-refund.use-case";
import type { AuthenticatedUser } from "../src/contexts/identity/interface/decorators/current-user.decorator";
import type {
  RefundPreviewRequest,
  RefundPreviewResponse,
  RefundExecuteRequest,
  RefundExecuteResponse,
} from "@tickethub/shared";

describe("RefundsController Unit Tests", () => {
  const mockUser: AuthenticatedUser = {
    userId: "user-123",
    email: "test@tickethub.vn",
    role: "BUYER",
  };

  const mockPreview = {
    execute: async (
      _actor: { userId: string; role: string },
      dto: RefundPreviewRequest,
    ): Promise<RefundPreviewResponse> => {
      return {
        orderId: dto.orderId,
        policyType: "FLEXIBLE",
        daysUntilEvent: 10,
        refundPercentage: 100,
        items: [],
        totalRefundAmount: 2500000,
        totalFeeDeducted: 0,
      };
    },
  } as unknown as PreviewRefundUseCase;

  const mockRequest = {
    execute: async (
      _actor: { userId: string; role: string },
      dto: RefundExecuteRequest,
      _idempotencyKey: string,
    ): Promise<RefundExecuteResponse> => {
      return {
        refundId: "ref-123",
        refundIds: ["ref-123"],
        orderId: dto.orderId,
        status: "PROCESSING",
        refundAmount: 2500000,
        cancelledTicketCount: 1,
        orderStatus: "PAID",
      };
    },
  } as unknown as RequestRefundUseCase;

  const controller = new RefundsController(mockPreview, mockRequest);

  const orderId = "00000000-0000-4000-8000-000000000001";
  const ticketId = "00000000-0000-4000-8000-000000000002";

  it("successfully previews refund", async () => {
    const res = await controller.preview(mockUser, {
      orderId,
      ticketIds: [ticketId],
    });

    assert.equal(res.orderId, orderId);
    assert.equal(res.totalRefundAmount, 2500000);
  });

  it("throws BadRequestException when Idempotency-Key header is missing", async () => {
    await assert.rejects(
      async () => {
        await controller.request(mockUser, "", {
          orderId,
          ticketIds: [ticketId],
          reason: "Bận việc đột xuất",
        });
      },
      (err: unknown) => {
        assert.ok(err instanceof BadRequestException);
        assert.match(err.message, /Idempotency-Key/i);
        return true;
      },
    );
  });

  it("successfully executes refund when Idempotency-Key header is present", async () => {
    const res = await controller.request(mockUser, "idem-key-123", {
      orderId,
      ticketIds: [ticketId],
      reason: "Bận việc đột xuất",
    });

    assert.equal(res.refundId, "ref-123");
    assert.equal(res.refundAmount, 2500000);
  });
});
