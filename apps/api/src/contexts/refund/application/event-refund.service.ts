import type {
  EventRefundChange,
  EventRefundStore,
} from "../domain/event-refund";
import type { RefundNotifier } from "../domain/refund.ports";
import type { RefundActor } from "../domain/refund-rules";

export class EventRefundService {
  constructor(
    private readonly store: EventRefundStore,
    private readonly notifier: RefundNotifier,
  ) {}

  async request(
    eventId: string,
    actor: RefundActor,
    change: EventRefundChange,
  ) {
    const result = await this.store.request(eventId, actor, change, new Date());
    await this.notifier.ticketsReleased({ eventId, seatIdsByEvent: new Map() });
    return result;
  }

  status(eventId: string, actor: RefundActor, batchId: string) {
    return this.store.status(eventId, actor, batchId);
  }

  recheckFailedOrders(eventId: string, batchId: string, actor: RefundActor) {
    return this.store.recheckFailedOrders(eventId, batchId, actor);
  }

  async processQueue() {
    for (let i = 0; i < 25; i++) {
      const staged = await this.store.stageBatch();
      const processed = await this.store.processOrder();
      if (!staged && !processed) break;
    }
  }
}
