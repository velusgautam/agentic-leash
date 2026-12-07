import type { ReactNode } from "react";
import { ArrowRightLeft, Eye, EyeOff, FilePlus2, Globe, Lock, Pencil, ShieldAlert, SquareTerminal, Trash2, type LucideIcon } from "lucide-react";
import { claudeSurface } from "../../../shared/setup";
import type { HistoryRow } from "../../../shared/types";
import { AGENT_LABELS, AgentIcon } from "~/components/Icons";
import { Button } from "~/components/ui/button";
import { Pill, type PillTone } from "~/components/ui/pill";
import { cn } from "~/lib/utils";

const KINDS: Record<string, { icon: LucideIcon; tone: PillTone }> = {
  read: { icon: Eye, tone: "sky" },
  write: { icon: Pencil, tone: "amber" },
  create: { icon: FilePlus2, tone: "emerald" },
  delete: { icon: Trash2, tone: "red" },
  rename: { icon: ArrowRightLeft, tone: "violet" },
  exec: { icon: SquareTerminal, tone: "fuchsia" },
  net: { icon: Globe, tone: "cyan" },
};

export const EVENT_KINDS = Object.keys(KINDS);

export function KindBadge({ kind }: { kind: string }) {
  const { icon: Icon, tone } = KINDS[kind] ?? { icon: Eye, tone: "muted" as PillTone };
  return (
    <Pill tone={tone}>
      <Icon className="size-3" aria-hidden />
      {kind}
    </Pill>
  );
}

const KIND_MEDALLION: Record<string, string> = {
  read: "icon-medallion-accent",
  write: "icon-medallion-warn",
  create: "icon-medallion-allow",
  delete: "icon-medallion-block",
  rename: "icon-medallion-accent",
  exec: "icon-medallion-accent",
  net: "icon-medallion-accent",
};

export function KindMedallion({ kind, sensitive }: { kind: string; sensitive?: boolean }) {
  const { icon: Icon } = KINDS[kind] ?? { icon: Eye };
  const tone = sensitive ? "icon-medallion-block" : (KIND_MEDALLION[kind] ?? "icon-medallion-neutral");
  return (
    <span className={cn("icon-medallion icon-medallion-sm", tone)} aria-hidden>
      <Icon className="size-3.5" />
    </span>
  );
}

export function EventList({ children }: { children: ReactNode }) {
  return (
    <div className="@container/list table-frame neu-card min-h-0 flex-1 overflow-y-auto">
      <ul className="divide-y divide-border/50">{children}</ul>
    </div>
  );
}

export function EventRow({
  row,
  showDate,
  selected,
  onSelect,
  onIgnore,
  onProtect,
}: {
  row: HistoryRow;
  showDate?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onIgnore?: (row: HistoryRow) => void;
  onProtect?: (row: HistoryRow) => void;
}) {
  const time = showDate
    ? new Date(row.ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : new Date(row.ts).toLocaleTimeString();
  const infoContent = (
    <>
      <span className="flex items-center gap-2.5 whitespace-nowrap">
        <KindMedallion kind={row.kind} sensitive={row.sensitive} />
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{time}</span>
      </span>
      <span className="flex items-center gap-2 whitespace-nowrap" title={AGENT_LABELS[row.agent] ?? row.agent}>
        <AgentIcon agent={row.agent} />
        <span className="hidden @2xl/list:inline">{AGENT_LABELS[row.agent] ?? row.agent}</span>
        {claudeSurface(row.exe) ? <span className="hidden text-xs text-muted-foreground @2xl/list:inline">{claudeSurface(row.exe)}</span> : null}
      </span>
      <KindBadge kind={row.kind} />
      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={`${row.path}${row.destPath ? ` → ${row.destPath}` : ""}`}>
        {row.sensitive ? <ShieldAlert className="mr-1 inline size-3.5 shrink-0 text-destructive align-text-bottom" aria-label="Sensitive" /> : null}
        <span className={row.sensitive ? "text-destructive" : undefined}>{row.path}</span>
        {row.destPath ? <span className="text-muted-foreground"> → {row.destPath}</span> : null}
      </span>
    </>
  );
  const gridCols = showDate
    ? "grid-cols-[10.5rem_1rem_5.5rem_minmax(0,1fr)] @2xl/list:grid-cols-[10.5rem_8rem_5.5rem_minmax(0,1fr)]"
    : "grid-cols-[7.5rem_1rem_5.5rem_minmax(0,1fr)] @2xl/list:grid-cols-[7.5rem_8rem_5.5rem_minmax(0,1fr)]";
  const rowClass = cn(
    "group flex w-full min-h-11 items-center gap-2 px-3 py-1.5 rounded-xl transition-colors",
    row.sensitive && "bg-destructive/6 shadow-[inset_3px_0_0_var(--color-destructive)]",
    selected && "bg-accent",
    onSelect && !selected && "hover:bg-accent/60",
  );
  return (
    <li className="list-none px-1 py-0.5">
      <div className={rowClass}>
        {onSelect ? (
          <button
            type="button"
            aria-pressed={selected}
            onClick={onSelect}
            className={cn(
              "grid min-w-0 flex-1 items-center gap-4 rounded-lg px-1.5 py-1 text-left text-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              gridCols,
            )}
          >
            {infoContent}
          </button>
        ) : (
          <div className={cn("grid min-w-0 flex-1 items-center gap-4 px-1.5 py-1 text-left text-sm", gridCols)}>
            {infoContent}
          </div>
        )}
        {onIgnore || onProtect ? (
          <div className="flex shrink-0 items-center gap-1">
            {onIgnore ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Ignore ${row.path}`}
                className="h-8 min-w-8 px-2.5 text-xs text-muted-foreground/80 opacity-80 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                onClick={() => onIgnore(row)}
              >
                <EyeOff className="size-3.5" aria-hidden />
                <span>Ignore</span>
              </Button>
            ) : null}
            {onProtect ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Protect ${row.path}`}
                className="h-8 min-w-8 px-2.5 text-xs text-muted-foreground/80 opacity-80 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:text-foreground"
                onClick={() => onProtect(row)}
              >
                <Lock className="size-3.5" aria-hidden />
                <span>Protect</span>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
