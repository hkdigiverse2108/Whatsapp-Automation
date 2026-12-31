import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(y: number, m: number, d: number): string {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function parseIso(val: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val || "");
  if (!match) return null;
  return {
    y: Number(match[1]),
    m: Number(match[2]) - 1,
    d: Number(match[3]),
  };
}

function formatDisplay(val: string): string {
  const parsed = parseIso(val);
  if (!parsed) return "";
  return `${MONTHS[parsed.m].slice(0, 3)} ${parsed.d}, ${parsed.y}`;
}

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  allowClear?: boolean;
}

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  min,
  max,
  placeholder = "Select date",
  className = "",
  "aria-label": ariaLabel,
  allowClear = false,
}) => {
  const now = new Date();
  const todayIso = toIso(now.getFullYear(), now.getMonth(), now.getDate());
  const parsed = parseIso(value);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"days" | "months" | "years">("days");
  const [viewYear, setViewYear] = useState(parsed?.y ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.m ?? now.getMonth());
  const [pos, setPos] = useState({ top: 0, left: 0, width: 296 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setMode("days");
      const p = parseIso(value);
      if (p) {
        setViewYear(p.y);
        setViewMonth(p.m);
      } else {
        setViewYear(now.getFullYear());
        setViewMonth(now.getMonth());
      }
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = 296;
      const popHeight = 336;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < popHeight && rect.top > popHeight
          ? rect.top - popHeight - 6
          : rect.bottom + 6;
      const left = Math.min(
        Math.max(8, rect.left),
        window.innerWidth - popWidth - 8,
      );
      setPos({ top, left, width: popWidth });
    };

    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

  const cells: { iso: string; day: number; outside: boolean }[] = [];
  for (let i = firstDayOfMonth - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const pm = viewMonth === 0 ? 11 : viewMonth - 1;
    const py = viewMonth === 0 ? viewYear - 1 : viewYear;
    cells.push({ iso: toIso(py, pm, d), day: d, outside: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ iso: toIso(viewYear, viewMonth, d), day: d, outside: false });
  }
  let nextDay = 1;
  while (cells.length < 42) {
    const nm = viewMonth === 11 ? 0 : viewMonth + 1;
    const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
    cells.push({ iso: toIso(ny, nm, nextDay), day: nextDay, outside: true });
    nextDay++;
  }

  const isDisabled = (iso: string) =>
    Boolean((min && iso < min) || (max && iso > max));

  const stepMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const yearStart = Math.floor(viewYear / 12) * 12;
  const yearGrid = Array.from({ length: 12 }, (_, i) => yearStart + i);

  const handlePrev = () => {
    if (mode === "days") stepMonth(-1);
    else if (mode === "months") setViewYear((y) => y - 1);
    else setViewYear((y) => y - 12);
  };

  const handleNext = () => {
    if (mode === "days") stepMonth(1);
    else if (mode === "months") setViewYear((y) => y + 1);
    else setViewYear((y) => y + 12);
  };

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="hk-input w-full flex items-center justify-between gap-2 text-left"
      >
        <span className={value ? "truncate" : "muted truncate"}>
          {value ? formatDisplay(value) : placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {allowClear && value && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X size={13} />
            </span>
          )}
          <Calendar size={15} className="muted" />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: pos.width,
              zIndex: 9999,
            }}
            className="hk-card p-3 shadow-xl border border-slate-200 dark:border-slate-700 bg-[var(--paper)] text-[var(--ink)] select-none"
          >
            <div className="flex items-center justify-between gap-1 mb-2.5">
              <button
                type="button"
                aria-label="Previous"
                onClick={handlePrev}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <ChevronLeft size={16} />
              </button>

              <div className="flex items-center gap-1 flex-1 justify-center">
                {mode === "years" ? (
                  <span className="text-xs font-semibold px-2 py-1">
                    {yearStart} – {yearStart + 11}
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setMode((m) => (m === "months" ? "days" : "months"))
                      }
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg transition ${
                        mode === "months"
                          ? "bg-emerald-50 text-[var(--brand)] dark:bg-emerald-950/60"
                          : "hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {MONTHS[viewMonth]}
                      <ChevronDown size={13} className="opacity-60" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMode((m) => (m === "years" ? "days" : "years"))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      {viewYear}
                      <ChevronDown size={13} className="opacity-60" />
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                aria-label="Next"
                onClick={handleNext}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {mode === "months" && (
              <div className="grid grid-cols-3 gap-1.5 py-2">
                {MONTHS.map((m, idx) => {
                  const active = idx === viewMonth;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setViewMonth(idx);
                        setMode("days");
                      }}
                      className={`py-2.5 rounded-lg text-xs font-medium transition ${
                        active
                          ? "bg-[var(--brand)] text-white font-semibold shadow-sm"
                          : "hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {m.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            )}

            {mode === "years" && (
              <div className="grid grid-cols-3 gap-1.5 py-2">
                {yearGrid.map((y) => {
                  const active = y === viewYear;
                  return (
                    <button
                      key={y}
                      type="button"
                      onClick={() => {
                        setViewYear(y);
                        setMode("months");
                      }}
                      className={`py-2.5 rounded-lg text-xs font-medium transition ${
                        active
                          ? "bg-[var(--brand)] text-white font-semibold shadow-sm"
                          : "hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {y}
                    </button>
                  );
                })}
              </div>
            )}

            {mode === "days" && (
              <>
                <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-semibold text-slate-400 mb-1">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="py-1">
                      {w}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
                  {cells.map((c) => {
                    const disabled = isDisabled(c.iso);
                    const selected = value === c.iso;
                    const isToday = todayIso === c.iso;
                    return (
                      <button
                        key={c.iso}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          onChange(c.iso);
                          setOpen(false);
                        }}
                        className={`h-8 w-full rounded-lg flex items-center justify-center transition ${
                          selected
                            ? "bg-[var(--brand)] text-white font-semibold shadow-sm"
                            : disabled
                              ? "opacity-30 cursor-not-allowed"
                              : c.outside
                                ? "text-slate-400 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                : "hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                        } ${isToday && !selected ? "ring-1 ring-emerald-500/70 text-emerald-700 dark:text-emerald-300" : ""}`}
                      >
                        {c.day}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              {allowClear ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className="px-2 py-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                >
                  Clear
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={isDisabled(todayIso)}
                onClick={() => {
                  onChange(todayIso);
                  setOpen(false);
                }}
                className="px-2.5 py-1 rounded-md text-[var(--brand)] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 font-semibold disabled:opacity-40"
              >
                Today
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
