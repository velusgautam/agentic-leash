"use client";

import { Check, ChevronDown } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";

import { cn } from "~/lib/utils";

export type SelectDot =
  | "allow"
  | "monitor"
  | "warn"
  | "ask"
  | "block"
  | "emerald"
  | "sky"
  | "amber"
  | "red"
  | "muted";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  dot?: SelectDot;
}

export interface CustomSelectProps<T extends string = string> {
  id?: string;
  value: T;
  onValueChange: (value: T) => void;
  options: SelectOption<T>[];
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title?: string;
  leadingIcon?: React.ReactNode;
  className?: string;
  disabled?: boolean;
  size?: "sm" | "md" | "default";
}

const DOT_CLASS: Record<SelectDot, string> = {
  allow: "bg-success",
  emerald: "bg-success",
  monitor: "bg-info",
  sky: "bg-info",
  warn: "bg-warning",
  ask: "bg-warning",
  amber: "bg-warning",
  block: "bg-destructive",
  red: "bg-destructive",
  muted: "bg-muted-foreground",
};

export function CustomSelect<T extends string = string>({
  id,
  value,
  onValueChange,
  options,
  ariaLabel,
  ariaLabelledBy,
  title,
  leadingIcon,
  className,
  disabled = false,
  size = "md",
}: CustomSelectProps<T>): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const [focusedIndex, setFocusedIndex] = React.useState(0);
  const [menuPos, setMenuPos] = React.useState<{ top: number; left: number; minWidth: number }>({
    top: 0,
    left: 0,
    minWidth: 160,
  });

  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const listboxId = React.useId();
  const typeAheadRef = React.useRef<{ query: string; timer: ReturnType<typeof setTimeout> | null }>({
    query: "",
    timer: null,
  });

  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const selectedOption = options[selectedIndex];

  const updatePosition = React.useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const minWidth = Math.max(rect.width, 160);
    const estHeight = Math.min(options.length * 36 + 12, 264);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= estHeight || spaceBelow >= rect.top
        ? rect.bottom + 6
        : Math.max(12, rect.top - estHeight - 6);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - minWidth - 12));
    setMenuPos({ top, left, minWidth });
  }, [options.length]);

  const closeMenu = React.useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = React.useCallback(() => {
    if (disabled || options.length === 0) return;
    updatePosition();
    setFocusedIndex(selectedIndex);
    setOpen(true);
  }, [disabled, options.length, selectedIndex, updatePosition]);

  const commitSelection = React.useCallback(
    (index: number) => {
      const opt = options[index];
      if (!opt) return;
      onValueChange(opt.value);
      closeMenu(true);
    },
    [closeMenu, onValueChange, options],
  );

  React.useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        closeMenu(false);
      }
    };

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) {
        closeMenu(false);
        return;
      }
      updatePosition();
    };

    const handleResize = () => updatePosition();

    document.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, [closeMenu, open, updatePosition]);

  React.useEffect(() => {
    if (!open) return;
    const optEl = menuRef.current?.querySelector<HTMLElement>(`[data-option-index="${focusedIndex}"]`);
    optEl?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || options.length === 0) return;

    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === "Tab") {
      closeMenu(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setFocusedIndex((prev) => Math.min(options.length - 1, prev + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setFocusedIndex((prev) => Math.max(0, prev - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setFocusedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setFocusedIndex(options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      commitSelection(focusedIndex);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const ref = typeAheadRef.current;
      ref.query += event.key.toLowerCase();
      if (ref.timer) clearTimeout(ref.timer);
      ref.timer = setTimeout(() => {
        ref.query = "";
      }, 500);
      const matchIndex = options.findIndex((o) =>
        o.label.toLowerCase().startsWith(ref.query),
      );
      if (matchIndex >= 0) {
        setFocusedIndex(matchIndex);
      }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && focusedIndex >= 0 ? `${listboxId}-opt-${focusedIndex}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={title}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          "inline-flex items-center justify-between gap-2.5 rounded-md border border-input bg-background px-3 text-left font-medium text-foreground shadow-[var(--neu-inset)] outline-none transition-[border-color,background-color,box-shadow] duration-150 hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" ? "min-h-8 text-xs" : "min-h-9 text-sm",
          open && "border-primary",
          className,
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2 truncate">
          {leadingIcon ? <span className="inline-flex shrink-0 items-center">{leadingIcon}</span> : null}
          {selectedOption?.dot ? (
            <span
              aria-hidden="true"
              className={cn("size-[7px] shrink-0 rounded-full", DOT_CLASS[selectedOption.dot])}
            />
          ) : null}
          <span className="truncate">{selectedOption?.label ?? value}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180",
          )}
        />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: "fixed",
                top: menuPos.top,
                left: menuPos.left,
                minWidth: menuPos.minWidth,
              }}
              className="z-50 flex max-h-[260px] flex-col gap-0.5 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isFocused = idx === focusedIndex;
                return (
                  <button
                    key={opt.value}
                    id={`${listboxId}-opt-${idx}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    data-option-index={idx}
                    onMouseEnter={() => setFocusedIndex(idx)}
                    onClick={() => commitSelection(idx)}
                    className={cn(
                      "flex min-h-[34px] w-full items-center justify-between gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-xs font-medium text-popover-foreground outline-none transition-[background-color,color] duration-120",
                      isFocused && "bg-muted",
                      isSelected && "bg-primary/12 font-semibold",
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 truncate">
                      {opt.dot ? (
                        <span
                          aria-hidden="true"
                          className={cn("size-[7px] shrink-0 rounded-full", DOT_CLASS[opt.dot])}
                        />
                      ) : null}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {isSelected ? (
                      <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export { CustomSelect as Select };
