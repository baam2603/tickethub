import { eventErrors } from "../domain/event.errors";
import type {
  EventFavoriteRepository,
  EventReadRepository,
} from "../domain/event.ports";

/** Quan ly danh sach su kien yeu thich cua nguoi mua. */
export class EventFavoriteService {
  constructor(
    private readonly favorites: EventFavoriteRepository,
    private readonly reader: EventReadRepository,
    private readonly onChanged?: () => Promise<void>,
  ) {}

  async listFavoriteIds(userId: string): Promise<{ eventIds: string[] }> {
    return { eventIds: await this.favorites.listEventIdsByUser(userId) };
  }

  async addFavorite(
    userId: string,
    eventId: string,
  ): Promise<{ eventId: string; isFavorite: true }> {
    const exists = await this.reader.publishedEventExists(eventId);
    if (!exists) throw eventErrors.publicEventNotFound();
    await this.favorites.add(userId, eventId);
    await this.onChanged?.();
    return { eventId, isFavorite: true };
  }

  async removeFavorite(
    userId: string,
    eventId: string,
  ): Promise<{ eventId: string; isFavorite: false }> {
    await this.favorites.remove(userId, eventId);
    await this.onChanged?.();
    return { eventId, isFavorite: false };
  }
}
