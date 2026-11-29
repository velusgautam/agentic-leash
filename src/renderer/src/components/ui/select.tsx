"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { cva, type VariantProps } from "class-variance-authority";
import { Check, ChevronDown } from "lucide-react";
import type * as React from "react";

import { cn } from "~/lib/utils";
import { useNativeTitlebarHeight } from "~/lib/windowControlsOverlay";

export type SelectDot = "emerald" | "sky" | "amber" | "red" | "muted";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  dot?: SelectDot;
  disabled?: boolean;
}

const DOT_CLASS: Record<SelectDot, string> = {
  emerald: "bg-emerald-500",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  muted: "bg-muted-foreground/50",
};

const selectTriggerVariants = cva(
  "group relative inline-flex items-center justify-between gap-2 rounded-lg border border-input bg-background text-foreground shadow-xs/5 transition-[color,background-color,border-color,box-shadow] not-dark:bg-clip-padding dark:bg-input/32 hover:bg-accent/50 dark:hover:bg-input/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer",
  {
    variants: {
      size: {
        sm: "h-7 px-2.5 text-xs",
        default: "h-8 px-2.5 text-xs",
        md: "h-8 px-3 text-sm",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

export interface SelectProps<T extends string = string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  ariaLabel?: string;
  size?: NonNullable<VariantProps<typeof selectTriggerVariants>["size"]>;
  leadingIcon?: React.ReactNode;
  className?: string;
  popupClassName?: string;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  title?: string;
}

/** Tactile rounded-rectangle select menu built on Base UI Select with glass popup styling. */
export function Select<T extends string = string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = "default",
  leadingIcon,
  className,
  popupClassName,
  disabled,
  placeholder,
  id,
  title,
}: SelectProps<T>) {
  const titlebarHeight = useNativeTitlebarHeight();
  const selected = options.find((opt) => opt.value === value);

  return (
    <BaseSelect.Root
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next as T);
      }}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        title={title}
        data-slot="select-trigger"
        data-size={size}
        className={cn(selectTriggerVariants({ size }), className)}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {leadingIcon}
          {selected?.dot ? (
            <span
              aria-hidden
              className={cn("size-1.5 shrink-0 rounded-full", DOT_CLASS[selected.dot])}
            />
          ) : null}
          <span className={cn("truncate", !selected && placeholder ? "text-muted-foreground" : undefined)}>
            {selected ? selected.label : (placeholder ?? value)}
          </span>
        </span>
        <BaseSelect.Icon className="flex shrink-0 items-center text-muted-foreground/80 transition-transform duration-150 group-data-[popup-open]:rotate-180">
          <ChevronDown className="size-3.5" aria-hidden />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={5}
          align="start"
          alignItemWithTrigger={false}
          collisionPadding={{
            top: titlebarHeight + 8,
            right: 8,
            bottom: 8,
            left: 8,
          }}
          className="z-[120] outline-none"
        >
          <BaseSelect.Popup
            data-slot="select-popup"
            className={cn(
              "dropdown-glass min-w-[var(--anchor-width)] max-h-64 overflow-y-auto rounded-lg p-1 text-popover-foreground shadow-lg origin-[var(--transform-origin)] transition-[transform,opacity] duration-120 data-[starting-style]:scale-97 data-[starting-style]:opacity-0 data-[ending-style]:scale-97 data-[ending-style]:opacity-0",
              popupClassName,
            )}
          >
            {options.map((option) => (
              <BaseSelect.Item
                key={option.value}
                value={option.value}
                label={option.label}
                disabled={option.disabled}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {option.dot ? (
                    <span
                      aria-hidden
                      className={cn("size-1.5 shrink-0 rounded-full", DOT_CLASS[option.dot])}
                    />
                  ) : null}
                  <BaseSelect.ItemText className="truncate">{option.label}</BaseSelect.ItemText>
                </span>
                <BaseSelect.ItemIndicator className="flex shrink-0 items-center">
                  <Check className="size-3.5 text-foreground/80" aria-hidden />
                </BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
