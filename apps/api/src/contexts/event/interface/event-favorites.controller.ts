import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@tickethub/shared";
import { EventFavoriteService } from "../application/event-favorite.service";
import { mapEventErrors } from "./event-http";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "../../identity/interface/decorators/current-user.decorator";

@Controller("api/v1/buyer/favorites")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BUYER)
export class BuyerFavoritesController {
  constructor(
    @Inject(EventFavoriteService)
    private readonly favorites: EventFavoriteService,
  ) {}

  @Get()
  async listFavorites(@CurrentUser() user: AuthenticatedUser) {
    const data = await mapEventErrors(() =>
      this.favorites.listFavoriteIds(user.userId),
    );
    return {
      success: true,
      data,
    };
  }

  @Post(":eventId")
  @HttpCode(HttpStatus.OK)
  async addFavorite(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", ParseUUIDPipe) eventId: string,
  ) {
    const data = await mapEventErrors(() =>
      this.favorites.addFavorite(user.userId, eventId),
    );
    return {
      success: true,
      data,
    };
  }

  @Delete(":eventId")
  @HttpCode(HttpStatus.OK)
  async removeFavorite(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", ParseUUIDPipe) eventId: string,
  ) {
    const data = await mapEventErrors(() =>
      this.favorites.removeFavorite(user.userId, eventId),
    );
    return {
      success: true,
      data,
    };
  }
}
