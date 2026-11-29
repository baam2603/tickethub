import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  NotFoundException,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { access } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import {
  CurrentUser,
  AuthenticatedUser,
} from "../../identity/interface/decorators/current-user.decorator";
import { parseInput } from "./operations.controller";
import {
  ExportSchema,
  PageSchema,
  ReportPeriodSchema,
  ReportListSchema,
  paginated,
} from "../domain/operations.schemas";
import { ReportsService } from "../application/reports.service";
import { mapOperationsErrors } from "./operations-http";
function downloadUrl(
  eventId: string,
  job: { id: string; status: string; expiresAt: Date | null },
) {
  return job.status === "COMPLETED" && job.expiresAt
    ? `/api/v1/organizer/events/${eventId}/reports/exports/${job.id}/download`
    : null;
}
@Controller("api/v1/organizer/events")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ORGANIZER")
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly service: ReportsService,
  ) {}
  @Get(":eventId/reports") async report(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.report(
          u.userId,
          id,
          parseInput(ReportPeriodSchema, query),
        ),
      ),
    };
  }
  @Get(":eventId/reports/vouchers") async vouchers(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    const filter = parseInput(ReportListSchema, query);
    return {
      success: true,
      ...paginated(
        await mapOperationsErrors(() =>
          this.service.vouchers(u.userId, id, filter),
        ),
        filter,
      ),
    };
  }
  @Get(":eventId/checkins/summary") async checkinSummary(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
  ) {
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.checkinSummary(u.userId, id),
      ),
    };
  }
  @Get(":eventId/checkins") async history(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    const page = parseInput(PageSchema, query);
    return {
      success: true,
      ...paginated(
        await mapOperationsErrors(() =>
          this.service.history(u.userId, id, page),
        ),
        page,
      ),
    };
  }
  @Post(":eventId/reports/exports") @HttpCode(202) async create(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    const input = parseInput(ExportSchema, body);
    return {
      success: true,
      data: await mapOperationsErrors(() =>
        this.service.createExport(u.userId, id, input.format, input),
      ),
    };
  }
  @Get(":eventId/reports/exports") async list(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Query() query: unknown,
  ) {
    const page = parseInput(PageSchema, query);
    const jobs = await mapOperationsErrors(() =>
      this.service.listExports(u.userId, id, page),
    );
    return {
      success: true,
      ...paginated(
        jobs.map((job) => ({
          id: job.id,
          status: job.status,
          format: job.format,
          createdAt: job.createdAt,
          expiresAt: job.expiresAt,
          errorMessage: job.errorMessage,
          ticketTypeId: job.ticketTypeId,
          voucherCode: job.voucherCode,
          fromDate: job.fromDate,
          toDate: job.toDate,
          downloadUrl: downloadUrl(id, job),
        })),
        page,
      ),
    };
  }
  @Get(":eventId/reports/exports/:exportId") async status(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Param("exportId", new ParseUUIDPipe()) jobId: string,
  ) {
    const job = await mapOperationsErrors(() =>
      this.service.exportStatus(u.userId, id, jobId),
    );
    return {
      success: true,
      data: {
        id: job.id,
        status: job.status,
        format: job.format,
        createdAt: job.createdAt,
        expiresAt: job.expiresAt,
        ticketTypeId: job.ticketTypeId,
        voucherCode: job.voucherCode,
        fromDate: job.fromDate,
        toDate: job.toDate,
        errorMessage: job.errorMessage,
        downloadUrl: downloadUrl(id, job),
      },
    };
  }
  @Get(":eventId/reports/exports/:exportId/download") async download(
    @CurrentUser() u: AuthenticatedUser,
    @Param("eventId", new ParseUUIDPipe()) id: string,
    @Param("exportId", new ParseUUIDPipe()) jobId: string,
    @Res() reply: FastifyReply,
  ) {
    const job = await mapOperationsErrors(() =>
      this.service.download(u.userId, id, jobId),
    );
    const file = job.filePath;
    try {
      await access(file);
    } catch {
      throw new NotFoundException("EXPORT_FILE_NOT_FOUND");
    }
    reply
      .header(
        "Content-Disposition",
        `attachment; filename="event-report-${job.id}.${job.format}"`,
      )
      .header("Cache-Control", "private, no-store")
      .type(
        job.format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
    return reply.send(createReadStream(file));
  }
}
