CREATE INDEX "idx_transactions_created_id" ON "transactions" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "idx_transactions_provider_tx" ON "transactions" USING btree ("provider_tx_number");--> statement-breakpoint
CREATE INDEX "idx_refunds_order_id" ON "refunds" USING btree ("order_id");