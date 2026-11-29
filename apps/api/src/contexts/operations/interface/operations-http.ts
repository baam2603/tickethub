import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { OperationsDomainError } from "../domain/operations.errors";

const EXCEPTIONS = {
  BAD_REQUEST: BadRequestException,
  FORBIDDEN: ForbiddenException,
  NOT_FOUND: NotFoundException,
  CONFLICT: ConflictException,
  GONE: GoneException,
  UNPROCESSABLE: UnprocessableEntityException,
} as const;

export async function mapOperationsErrors<T>(
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof OperationsDomainError)) throw error;
    const Exception = EXCEPTIONS[error.kind];
    throw new Exception(
      error.detail ? { code: error.code, message: error.detail } : error.code,
    );
  }
}
