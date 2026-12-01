// apps/web/src/app/(auth)/forgot-password/page.tsx
"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { Mail, AlertCircle, CheckCircle2, KeyRound } from "lucide-react";
import {
  forgotPasswordSchema,
  ForgotPasswordInput,
} from "../domain/auth-schemas";
import { authApi } from "../api/auth-api";
import { ApiError } from "@/shared/api/client";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

export function ForgotPasswordPage() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: "",
    },
  });

  const onSubmit = async (data: ForgotPasswordInput) => {
    setServerError(null);
    try {
      await authApi.forgotPassword(data.email);
      setSentSuccess(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError(
          "Không thể gửi yêu cầu khôi phục lúc này. Vui lòng thử lại sau.",
        );
      }
    }
  };

  return (
    <div className="flex w-full max-w-[440px] flex-col gap-7">
      <header className="flex flex-col gap-2 text-left">
        <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-accent text-primary">
          <KeyRound className="size-5" aria-hidden="true" />
        </div>
        <h1 className="text-[28px] leading-8 font-semibold tracking-tight text-foreground">
          Khôi phục mật khẩu
        </h1>
        <p className="text-[15px] leading-normal text-foreground/75">
          Nhập email đăng ký để nhận liên kết đặt lại mật khẩu.
        </p>
      </header>

      {sentSuccess ? (
        <div className="flex flex-col gap-5">
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-success-border bg-success-soft p-4 text-[15px] font-semibold text-success"
          >
            <CheckCircle2
              className="mt-0.5 size-5 shrink-0"
              aria-hidden="true"
            />
            <span>
              Chúng tôi đã gửi hướng dẫn đặt lại mật khẩu về email của bạn.
            </span>
          </div>
          <Button asChild size="lg" className="w-full">
            <Link href="/login">Quay lại đăng nhập</Link>
          </Button>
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

          <div className="flex flex-col gap-2">
            <Label
              htmlFor="email"
              className="text-[15px] font-semibold text-foreground"
            >
              Địa chỉ Email
            </Label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-foreground/70"
                aria-hidden="true"
              />
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="ban@email.com"
                className="border border-control-border bg-background pl-11 hover:border-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:border-destructive aria-invalid:outline-none aria-invalid:ring-2 aria-invalid:ring-destructive/20"
                aria-invalid={!!errors.email}
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p
                role="alert"
                className="text-[13px] font-semibold text-destructive"
              >
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <Button
              type="submit"
              size="lg"
              className="w-full cursor-pointer"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Đang gửi..." : "Gửi liên kết khôi phục"}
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
