import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../../config/env.config";
import type {
  QuoteSigner,
  SignedPromotionQuotePayload,
} from "../domain/promotion.ports";

export class HmacQuoteSigner implements QuoteSigner {
  sign(payload: SignedPromotionQuotePayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
      "base64url",
    );
    const sig = createHmac("sha256", env.JWT_SECRET)
      .update(encoded, "utf8")
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  verify(token: string): SignedPromotionQuotePayload | null {
    const dot = token.indexOf(".");
    if (dot <= 0) return null;
    const encoded = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = createHmac("sha256", env.JWT_SECRET)
      .update(encoded, "utf8")
      .digest("base64url");

    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    try {
      return JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      ) as SignedPromotionQuotePayload;
    } catch {
      return null;
    }
  }
}
