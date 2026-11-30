"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { CustomSelect } from "@/shared/ui/custom-select";
import { DatePicker } from "@/shared/ui/date-picker";
import { validatePeriod, type ReportPeriod } from "../domain/operations";
import { Field, PickerField, OperationsDialog } from "./operations-shared";

type Props = {
  period: ReportPeriod;
  ticketTypes: { id: string; name: string }[] | undefined;
  typesFailed: boolean;
  retryTypes: () => void;
  onApply: (period: ReportPeriod) => void;
  onClose: () => void;
};

/** Gắn khi mở nên bản nháp luôn bắt đầu từ kỳ đang xem. */
export function ReportFilterDialog({
  period,
  ticketTypes,
  typesFailed,
  retryTypes,
  onApply,
  onClose,
}: Props) {
  const [draft, setDraft] = useState(period);
  const [error, setError] = useState("");
  function apply(e: FormEvent) {
    e.preventDefault();
    const issue = validatePeriod(draft);
    if (issue) return setError(issue);
    onApply({ ...draft, voucherCode: draft.voucherCode?.trim().toUpperCase() });
  }
  return (
    <OperationsDialog title="Lọc báo cáo" onClose={onClose}>
      <form onSubmit={apply} className="grid gap-4">
        <PickerField label="Từ ngày">
          <DatePicker
            ariaLabel="Từ ngày"
            value={draft.from}
            onChange={(from) => setDraft({ ...draft, from })}
          />
        </PickerField>
        <PickerField label="Đến ngày">
          <DatePicker
            ariaLabel="Đến ngày"
            value={draft.to}
            minDate={draft.from}
            onChange={(to) => setDraft({ ...draft, to })}
          />
        </PickerField>
        <PickerField label="Hạng vé">
          <CustomSelect
            ariaLabel="Hạng vé"
            disabled={!ticketTypes}
            value={draft.ticketTypeId || ""}
            onChange={(ticketTypeId) => setDraft({ ...draft, ticketTypeId })}
            options={[
              { value: "", label: "Tất cả hạng vé" },
              ...(ticketTypes ?? []).map(({ id, name }) => ({
                value: id,
                label: name,
              })),
            ]}
            className="w-full"
          />
        </PickerField>
        {typesFailed && (
          <p className="text-[13px] text-destructive">
            Chưa tải được danh sách hạng vé.{" "}
            <Button type="button" variant="link" onClick={retryTypes}>
              Thử lại
            </Button>
          </p>
        )}
        <Field label="Mã voucher">
          <Input
            maxLength={50}
            value={draft.voucherCode || ""}
            onChange={(e) =>
              setDraft({ ...draft, voucherCode: e.target.value })
            }
            placeholder="Tất cả voucher"
          />
        </Field>
        {error && (
          <p role="alert" className="text-[15px] text-destructive">
            {error}
          </p>
        )}
        <Button type="submit">Áp dụng</Button>
      </form>
    </OperationsDialog>
  );
}
