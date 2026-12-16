"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface ComboboxOption {
  value: string;
  label: string;
  /* optional coloured note shown on the right of the item */
  rightLabel?: string;
  rightColor?: string;
}

interface ComboboxProps {
  /* what the dropdown is for, read out by screen readers */
  label: string;
  options: ComboboxOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  /* when set, an empty search shows a "create new" action with the typed text */
  onCreateNew?: (searchText: string) => void;
}

/**
 * Plain click-outside dropdown — NO Popover, NO cmdk, NO onBlur.
 * Items select on a normal onClick; the list closes via a document mousedown
 * "click outside" detector. This makes mouse-click selection always work.
 */
export function Combobox({
  label,
  options,
  value,
  onValueChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyMessage = "No results found.",
  disabled = false,
  className,
  onCreateNew,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const rootRef = React.useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value);
  const filtered = React.useMemo(
    () =>
      options.filter((o) =>
        o.label.toLowerCase().includes(search.trim().toLowerCase())
      ),
    [options, search]
  );

  // Close when clicking anywhere outside this component (mousedown, not blur).
  React.useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  const select = (v: string) => {
    onValueChange(v);
    setOpen(false);
    setSearch("");
  };

  const create = () => {
    onCreateNew?.(search.trim());
    setOpen(false);
    setSearch("");
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setSearch("");
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered.length > 0) select(filtered[0].value);
      else if (onCreateNew && search.trim()) create();
    }
  };

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-label={`${label}: ${selectedOption ? selectedOption.label : placeholder}`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-[15px] ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted",
          className
        )}
      >
        <span className={cn("truncate", !selectedOption && "text-muted-foreground")}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-md">
          <input
            autoFocus
            aria-label={`Search ${label}`}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={onSearchKeyDown}
            className="w-full border-b bg-transparent px-3 py-2 text-[15px] outline-none placeholder:text-muted-foreground"
          />

          {filtered.map((option, i) => (
            <div
              key={option.value}
              onClick={() => select(option.value)}
              className="flex cursor-pointer items-center px-3 py-2 text-[15px] hover:bg-accent hover:text-accent-foreground"
              style={{
                ["--item-index" as string]: i,
                animation: "comboItemIn 0.18s ease-out both",
                animationDelay: `calc(var(--item-index, 0) * 0.02s)`,
              } as React.CSSProperties}
            >
              <Check
                className={cn(
                  "mr-2 h-4 w-4 shrink-0",
                  value === option.value ? "opacity-100" : "opacity-0"
                )}
              />
              <span className="flex-1 truncate">{option.label}</span>
              {option.rightLabel && (
                <span
                  className="ml-3 shrink-0 whitespace-nowrap text-[13px] font-semibold text-muted-foreground"
                  style={{ color: option.rightColor }}
                >
                  {option.rightLabel}
                </span>
              )}
            </div>
          ))}

          {filtered.length === 0 &&
            (onCreateNew && search.trim() ? (
              <div
                onClick={create}
                className="cursor-pointer border-t px-3 py-2.5 text-sm font-medium"
                style={{ color: "var(--primary)" }}
              >
                + Create new: &quot;{search.trim()}&quot;
              </div>
            ) : (
              <div className="px-3 py-2.5 text-sm text-muted-foreground">{emptyMessage}</div>
            ))}
        </div>
      )}
    </div>
  );
}
