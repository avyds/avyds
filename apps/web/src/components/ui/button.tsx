import type { ComponentProps } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

/**
 * Shared button primitive.
 *
 * All sizes keep the project's 44px minimum interactive height (`min-h-11`)
 * so touch targets stay consistent regardless of the visual density.
 */
const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-ink text-paper hover:bg-mint-400 hover:text-ink",
  secondary:
    "border border-line-strong bg-paper text-ink-soft hover:border-ink/25 hover:bg-canvas hover:text-ink",
  danger: "bg-danger-700 text-white shadow-sm hover:bg-danger-800",
  ghost: "bg-transparent text-ink-soft hover:bg-canvas hover:text-ink",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-11 px-3.5 py-2 text-xs",
  md: "min-h-11 px-4 py-2.5 text-sm",
  lg: "min-h-11 px-5 py-3 text-sm",
};

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-bold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  );
}
