import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import {
  CurrentUser,
  AuthenticatedUser,
} from "../../identity/interface/decorators/current-user.decorator";
import { StaffService } from "../application/staff.service";
import { mapOperationsErrors } from "./operations-http";
import {
  AssignmentSchema,
  GateSchema,
  GatePageSchema,
  paginated,
  PageSchema,
  StaffCreateSchema,
  StaffUpdateSchema,
} from "../domain/operations.schemas";
export function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      details: result.error.flatten(),
    });
  return result.data;
}
@Controller("api/v1/organizer")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ORGANIZER")
export class OperationsController {
  constructor(@Inject(StaffService) private readonly service: StaffService) {}
  @Post("staff") async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.create(user.userId, parseInput(StaffCreateSchema, body)),
      ),
    };
  }
  @Get("staff") async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ) {
    const page = parseInput(PageSchema, query);
    return {
      success: true,
      ...paginated(
        await mapOperationsErrors(() => this.service.list(user.userId, page)),
        page,
      ),
    };
  }
  @Patch("staff/:staffId") async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("staffId", new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.update(
          user.userId,
          id,
          parseInput(StaffUpdateSchema, body),
        ),
      ),
    };
  }
  @Post("events/:eventId/gates") async gate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.createGate(user.userId, id, parseInput(GateSchema, body)),
      ),
    };
  }
  @Get("events/:eventId/gates") async gates(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    const page = parseInput(GatePageSchema, query);
    return {
      success: true,
      ...paginated(
        await mapOperationsErrors(() =>
          this.service.listGates(user.userId, id, page),
        ),
        page,
      ),
    };
  }
  @Post("events/:eventId/staff") async assign(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.assign(
          user.userId,
          id,
          parseInput(AssignmentSchema, body),
        ),
      ),
    };
  }
  @Get("events/:eventId/staff") async assignments(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    const page = parseInput(GatePageSchema, query);
    return {
      success: true,
      ...paginated(
        await mapOperationsErrors(() =>
          this.service.assignments(user.userId, id, page),
        ),
        page,
      ),
    };
  }
  @Delete("events/:eventId/staff/:staffId") @HttpCode(200) async unassign(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Param("staffId", new ParseUUIDPipe()) staff: string,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.unassign(user.userId, id, staff),
      ),
    };
  }
}
