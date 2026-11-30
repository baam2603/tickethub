"use client";
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { ZodType } from "zod";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  organizerOperationsApi as api,
  operationsError,
} from "../api/organizer-operations-api";
import {
  CreateStaffSchema,
  CreateGateSchema,
  type Staff,
} from "../domain/operations";
import { Field, OperationsDialog } from "./operations-shared";

type Done = { onClose: () => void; onDone: (notice: string) => void };

function useSubmit<T>(schema: ZodType<T>, send: (input: T) => void) {
  const [validation, setValidation] = useState("");
  return {
    validation,
    submit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const result = schema.safeParse(
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      setValidation(result.success ? "" : result.error.issues[0]!.message);
      if (result.success) send(result.data);
    },
  };
}

function ErrorText({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[15px] text-destructive">
      {message}
    </p>
  );
}

export function CreateStaffDialog({ onClose, onDone }: Done) {
  const create = useMutation({
    mutationFn: api.createStaff,
    onSuccess: () =>
      onDone(
        "Đã tạo tài khoản. Chọn cổng ở danh sách để phân công vào sự kiện.",
      ),
  });
  const form = useSubmit(CreateStaffSchema, create.mutate);
  return (
    <OperationsDialog
      title="Tạo tài khoản soát vé"
      description="Mật khẩu ít nhất 12 ký tự. Chuyển thông tin đăng nhập qua kênh riêng an toàn."
      busy={create.isPending}
      onClose={onClose}
    >
      <form onSubmit={form.submit} className="grid gap-4">
        <Field label="Họ tên">
          <Input name="fullName" required maxLength={150} autoComplete="off" />
        </Field>
        <Field label="Email">
          <Input
            name="email"
            type="email"
            required
            maxLength={255}
            autoComplete="off"
          />
        </Field>
        <Field label="Mật khẩu ban đầu">
          <Input
            name="password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Số điện thoại (không bắt buộc)">
          <Input name="phone" type="tel" maxLength={20} />
        </Field>
        <ErrorText
          message={
            form.validation ||
            (create.error ? operationsError(create.error) : "")
          }
        />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? "Đang tạo..." : "Tạo tài khoản"}
        </Button>
      </form>
    </OperationsDialog>
  );
}

export function CreateGateDialog({
  eventId,
  onClose,
  onDone,
}: Done & { eventId: string }) {
  const create = useMutation({
    mutationFn: (input: { name: string; locationDesc?: string }) =>
      api.createGate(eventId, input),
    onSuccess: () => onDone("Đã tạo cổng vào."),
  });
  const form = useSubmit(CreateGateSchema, create.mutate);
  return (
    <OperationsDialog
      title="Tạo cổng vào"
      busy={create.isPending}
      onClose={onClose}
    >
      <form onSubmit={form.submit} className="grid gap-4">
        <Field label="Tên cổng">
          <Input name="name" required maxLength={100} />
        </Field>
        <Field label="Vị trí cổng">
          <Input name="locationDesc" maxLength={255} />
        </Field>
        <ErrorText
          message={
            form.validation ||
            (create.error ? operationsError(create.error) : "")
          }
        />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? "Đang tạo..." : "Tạo cổng"}
        </Button>
      </form>
    </OperationsDialog>
  );
}

export function StaffAccountDialog({
  staff,
  onClose,
  onDone,
}: Done & { staff: Staff }) {
  const locking = staff.status === "ACTIVE";
  const update = useMutation({
    mutationFn: () =>
      api.updateStaff(staff.id, { status: locking ? "LOCKED" : "ACTIVE" }),
    onSuccess: () => onDone("Đã cập nhật trạng thái tài khoản."),
  });
  return (
    <OperationsDialog
      title={staff.fullName}
      description="Khóa hoặc mở khóa áp dụng cho tài khoản trên mọi sự kiện, không chỉ sự kiện đang xem."
      busy={update.isPending}
      onClose={onClose}
    >
      <p className="wrap-anywhere">
        {staff.email}
        {staff.phone ? ` · ${staff.phone}` : ""}
      </p>
      <ErrorText message={update.error ? operationsError(update.error) : ""} />
      <Button disabled={update.isPending} onClick={() => update.mutate()}>
        {update.isPending
          ? "Đang lưu..."
          : locking
            ? "Khóa tài khoản"
            : "Mở khóa"}
      </Button>
    </OperationsDialog>
  );
}
