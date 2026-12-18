"use client";

import { useId, useState, type InputHTMLAttributes } from "react";

import { EyeIcon, EyeOffIcon } from "../ui/icons";
import { messages } from "@/lib/messages";

interface FormFieldProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "id" | "aria-invalid" | "aria-describedby"
  > {
  label: string;
  error?: string;
  hint?: string;
}

export function FormField({
  label,
  error,
  hint,
  className,
  ...inputProps
}: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null]
      .filter((value): value is string => value !== null)
      .join(" ") || undefined;

  const stateClasses = error
    ? "border-danger-400 focus-visible:border-danger-500 focus-visible:ring-danger-500/15"
    : "";

  const isPassword = inputProps.type === "password";
  const [showPassword, setShowPassword] = useState(false);
  const resolvedType = isPassword
    ? showPassword
      ? "text"
      : "password"
    : inputProps.type;

  return (
    <div className="@container space-y-2">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {isPassword ? (
        <div className="relative" dir="ltr">
          <input
            {...inputProps}
            type={resolvedType}
            id={id}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={`input-surface pe-11 ${stateClasses} ${className ?? ""}`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? messages.hidePassword : messages.showPassword}
            aria-pressed={showPassword}
            disabled={inputProps.disabled}
            className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted transition hover:text-ink"
          >
            {showPassword ? (
              <EyeOffIcon className="h-5 w-5" />
            ) : (
              <EyeIcon className="h-5 w-5" />
            )}
          </button>
        </div>
      ) : (
        <input
          {...inputProps}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`input-surface ${stateClasses} ${className ?? ""}`}
        />
      )}
      {hint ? (
        <p id={hintId} className="text-xs leading-6 text-muted">
          {hint}
        </p>
      ) : null}
      {/*
        The error slot is always mounted with a reserved line height: showing
        or clearing an error must never reflow the form (issue #155). The
        persistent live region also announces the message when it is set.
      */}
      <p
        id={errorId}
        role="alert"
        className="min-h-[2.5rem] text-sm font-medium text-danger-700 @min-[32rem]:min-h-[1.25rem]"
      >
        {error ?? ""}
      </p>
    </div>
  );
}
