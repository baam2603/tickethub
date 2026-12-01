import { z } from "zod";
import {
  OrderStatus,
  RefundStatus,
  TransactionStatus,
} from "../constants/enums";

export const AdminTransactionQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(TransactionStatus).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminTransactionQuery = z.infer<typeof AdminTransactionQuerySchema>;

export interface AdminTransactionPage {
  items: Array<{
    id: string;
    orderCode: string;
    orderStatus: OrderStatus;
    eventTitle: string;
    transactionRef: string;
    providerTxNumber: string | null;
    amount: number;
    status: TransactionStatus;
    createdAt: string;
    payDate: string | null;
    refundAmounts: Record<RefundStatus, number | null>;
  }>;
  meta: { page: number; limit: number; hasMore: boolean };
}
