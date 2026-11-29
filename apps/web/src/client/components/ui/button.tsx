import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/utils";

type ButtonStyle = {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "standard" | "compact" | "icon";
};

type ButtonProps = ComponentPropsWithRef<"button"> & ButtonStyle;

export function buttonClassName(
  { variant = "primary", size = "standard" }: ButtonStyle = {},
  className?: string,
) {
  return cn(
    "ui-button ui-focus",
    `ui-button--${variant}`,
    size !== "standard" && `ui-button--${size}`,
    className,
  );
}

export function Button({
  variant,
  size,
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={buttonClassName({ variant, size }, className)}
    />
  );
}
