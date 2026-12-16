"use client";

import { useEffect, useId, useRef, useState } from "react";
import { messages } from "@/lib/messages";
import { Modal } from "./modal";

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
  confirmLabel = messages.confirm,
  cancelLabel = messages.cancel,
  tone = "danger",
  requireReason = false,
  reasonLabel = messages.reason,
  reasonPlaceholder = messages.reasonPlaceholder,
  error,
  busy = false,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const reasonId = useId();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);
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
      setValidationError(messages.reasonRequired);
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
      ? "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-danger-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-danger-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      : "btn-primary px-5 py-2.5 text-sm";

  const isDanger = tone === "danger";

  return (
    <Modal
      open={open}
      title={title}
      description={description}
      initialFocusRef={requireReason ? reasonRef : confirmRef}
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
            ref={confirmRef}
            type="button"
            onClick={() => {
              void handleConfirm();
            }}
            disabled={isBusy}
            aria-busy={isBusy}
            className={confirmClasses}
          >
            {isBusy ? messages.operationInProgress : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div
          aria-hidden="true"
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
            isDanger
              ? "border-danger-200 bg-danger-50/70"
              : "border-mint-200 bg-mint-50"
          }`}
        >
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg font-black text-white ${
              isDanger ? "bg-danger-600" : "bg-mint-600"
            }`}
          >
            {isDanger ? "!" : "✓"}
          </span>
          <p className="text-body leading-6 text-ink-soft">
            {description ?? messages.details}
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
              ref={reasonRef}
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
                className="flex items-center gap-1.5 text-xs font-bold text-danger-700"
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
            className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-body font-medium leading-7 text-danger-800"
          >
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-600" />
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
