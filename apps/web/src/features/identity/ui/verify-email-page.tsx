// apps/web/src/app/(auth)/verify-email/page.tsx
"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { MailCheck, CheckCircle2, AlertCircle } from "lucide-react";
import { verifyEmailSchema, VerifyEmailInput } from "../domain/auth-schemas";
import { authApi } from "../api/auth-api";
import { ApiError } from "@/shared/api/client";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const email = searchParams.get("email") || "email của bạn";
  const initialToken = searchParams.get("token") || "";

  const [verified, setVerified] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(60);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VerifyEmailInput>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: {
      token: initialToken,
    },
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const submitToken = useCallback(
    async (tokenValue: string) => {
      try {
        await authApi.verifyEmail({ token: tokenValue });
        setServerError(null);
        setVerified(true);
        setTimeout(() => router.push("/login"), 1800);
      } catch (err) {
        if (err instanceof ApiError) {
          setServerError(err.message);
        } else {
          setServerError(
            "Không thể kiểm tra mã xác thực lúc này. Vui lòng thử lại sau.",
          );
        }
      }
    },
    [router],
  );

  useEffect(() => {
    const cleanToken = initialToken.trim();
    if (!cleanToken) return;
    let cancelled = false;
    authApi
      .verifyEmail({ token: cleanToken })
      .then(() => {
        if (cancelled) return;
        setServerError(null);
        setVerified(true);
        setTimeout(() => router.push("/login"), 1800);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError) {
          setServerError(err.message);
        } else {
          setServerError(
            "Không thể kiểm tra mã xác thực lúc này. Vui lòng thử lại sau.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialToken, router]);

  const onSubmit = async (data: VerifyEmailInput) => {
    setServerError(null);
    await submitToken(data.token);
  };

  const handleResend = () => {
    if (cooldown > 0) return;
    setCooldown(60);
    setResendMessage("Đã gửi lại mã xác thực mới tới hộp thư của bạn.");
  };

  return (
    <div className="flex w-full max-w-[440px] flex-col gap-7">
      <header className="flex flex-col gap-2 text-left">
        <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-accent text-primary">
          <MailCheck className="size-5" aria-hidden="true" />
        </div>
        <h1 className="text-[28px] leading-8 font-semibold tracking-tight text-foreground">
          Xác thực địa chỉ Email
        </h1>
        <p className="text-[15px] leading-normal text-foreground/75">
          Chúng tôi đã gửi mã kích hoạt tới{" "}
          <strong className="font-semibold text-foreground">{email}</strong>.
        </p>
      </header>

      {verified ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-success-border bg-success-soft p-4 text-[15px] font-semibold text-success"
        >
          <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span>
            Tài khoản đã kích hoạt thành công! Đang chuyển về trang đăng nhập...
          </span>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-6"
        >
          {serverError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 p-3.5 text-[13px] font-semibold text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{serverError}</span>
            </div>
          )}

          {resendMessage && (
            <div
              role="status"
              className="rounded-2xl border border-success-border bg-success-soft p-3.5 text-[13px] font-semibold text-success"
            >
              {resendMessage}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label
              htmlFor="token"
              className="text-[15px] font-semibold text-foreground"
            >
              Mã kích hoạt
            </Label>
            <Input
              id="token"
              placeholder="Nhập mã xác thực từ email..."
              className="border border-control-border bg-background text-center tabular-nums hover:border-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:border-destructive aria-invalid:outline-none aria-invalid:ring-2 aria-invalid:ring-destructive/20"
              aria-invalid={!!errors.token}
              {...register("token")}
            />
            {errors.token && (
              <p
                role="alert"
                className="text-[13px] font-semibold text-destructive"
              >
                {errors.token.message}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-[13px] text-foreground/75">
            <span>Chưa nhận được thư?</span>
            <button
              type="button"
              onClick={handleResend}
              disabled={cooldown > 0}
              className="cursor-pointer font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
            >
              {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : "Gửi lại mã"}
            </button>
          </div>

          <div className="flex flex-col gap-3">
            <Button
              type="submit"
              size="lg"
              className="w-full cursor-pointer"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Đang kiểm tra..." : "Xác nhận kích hoạt"}
            </Button>
            <Link
              href="/login"
              className="flex min-h-11 items-center justify-center rounded-full text-[15px] leading-[normal] font-semibold text-foreground/80 transition-colors hover:bg-fill hover:text-foreground motion-reduce:transition-none"
            >
              Quay lại đăng nhập
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}

export function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="text-center text-[15px] text-muted-foreground">
          Đang tải...
        </div>
      }
    >
      <VerifyEmailForm />
    </Suspense>
  );
}
