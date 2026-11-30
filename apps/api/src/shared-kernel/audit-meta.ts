export interface AuditRequestLike {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
}

export function extractAuditMeta(req: AuditRequestLike) {
  const forwarded = req.headers["x-forwarded-for"];
  const ipAddress =
    typeof forwarded === "string"
      ? forwarded.split(",")[0]?.trim() || null
      : req.ip || null;
  const userAgent =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"].slice(0, 255)
      : null;

  return { ipAddress, userAgent };
}
