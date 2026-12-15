"use client";

import { useEffect, useId, useState } from "react";
import { Modal } from "@/components/admin/modal";
import { adminMessages } from "@/lib/admin-messages";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  error?: string | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = adminMessages.confirm,
  cancelLabel = adminMessages.cancel,
  tone = "danger",
  requireReason = false,
  reasonLabel = adminMessages.reason,
  reasonPlaceholder = adminMessages.reasonPlaceholder,
  error,
  busy = false,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [internalBusy, setInternalBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReason("");
    setValidationError(null);
  }, [open]);

  const isBusy = busy || internalBusy;

  async function handleConfirm() {
    if (isBusy) {
      return;
    }

    if (requireReason && reason.trim().length === 0) {
      setValidationError(adminMessages.reasonRequired);
      return;
    }

    setValidationError(null);
    setInternalBusy(true);

    try {
      await onConfirm(reason.trim());
    } catch {
      // The parent displays the request error and decides whether to close.
    } finally {
      setInternalBusy(false);
    }
  }

  const confirmClasses =
    tone === "danger"
      ? "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      : "btn-primary px-5 py-2.5 text-sm";

  const isDanger = tone === "danger";

  return (
    <Modal
      open={open}
      title={title}
      description={description}
      onClose={() => {
        if (!isBusy) {
          onClose();
        }
      }}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="btn-secondary w-full px-5 py-2.5 text-sm sm:w-auto"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              void handleConfirm();
            }}
            disabled={isBusy}
            aria-busy={isBusy}
            className={confirmClasses}
          >
            {isBusy ? adminMessages.operationInProgress : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div
          aria-hidden="true"
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
            isDanger
              ? "border-red-200 bg-red-50/70"
              : "border-mint-200 bg-mint-50"
          }`}
        >
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg font-black text-white ${
              isDanger ? "bg-red-600" : "bg-mint-600"
            }`}
          >
            {isDanger ? "!" : "✓"}
          </span>
          <p className="text-[13px] leading-6 text-ink-soft">
            {description ?? adminMessages.details}
          </p>
        </div>

        {requireReason ? (
          <div className="space-y-2 rounded-2xl border border-line bg-canvas/40 p-4">
            <label
              htmlFor={reasonId}
              className="block text-sm font-bold text-ink"
            >
              {reasonLabel}
            </label>
            <textarea
              id={reasonId}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder={reasonPlaceholder}
              rows={4}
              required
              aria-required="true"
              aria-invalid={validationError ? "true" : undefined}
              aria-describedby={
                validationError ? `${reasonId}-error` : undefined
              }
              disabled={isBusy}
              className="input-surface min-h-28 resize-y text-sm leading-7"
            />
            {validationError ? (
              <p
                id={`${reasonId}-error`}
                role="alert"
                className="flex items-center gap-1.5 text-xs font-bold text-red-700"
              >
                <span aria-hidden="true">⚠</span>
                {validationError}
              </p>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] font-medium leading-7 text-red-800"
          >
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
