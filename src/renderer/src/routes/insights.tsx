import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, Clock, FolderLock, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { AgentIcon, AGENT_LABELS } from "~/components/Icons";
import { PageContainer, PageHeader, SettingsSection } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { Pill } from "~/components/ui/pill";
import { toast } from "~/components/ui/toast";
import { useLeashData } from "~/hooks/useLeash";
import { cn } from "~/lib/utils";
import type { DayStat, Insights } from "../../../shared/insights";
import type { RuleSuggestion } from "../../../shared/types";

const RANGES = [7, 30] as const;
const NO_SUGGESTIONS: RuleSuggestion[] = [];

const subscribe = (refresh: () => void) => {
  const offGrants = window.leash.onGrantStatus(refresh);
  const offPending = window.leash.onPending(refresh);
  return () => {
    offGrants();
    offPending();
  };
};

const agentName = (agent: string) => (agent === "*" ? "All agents" : AGENT_LABELS[agent] ?? agent);
const tilde = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, "~");
const dayLabel = (ts: number, long = false) => new Date(ts).toLocaleDateString(undefined, long ? { weekday: "short", month: "short", day: "numeric" } : { month: "numeric", day: "numeric" });

function wait(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function since(ts: number): string {
  const hours = Math.round((Date.now() - ts) / 3_600_000);
  if (hours < 1) return "under an hour ago";
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function Tile({
  label,
  value,
  note,
  icon,
  tone = "accent",
}: {
  label: string;
  value: string;
  note?: string;
  icon?: ReactNode;
  tone?: "accent" | "allow" | "warn" | "block" | "neutral";
}) {
  return (
    <div className="neu-card rounded-2xl px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        {icon ? (
          <span className={`icon-medallion icon-medallion-sm icon-medallion-${tone}`} aria-hidden>
            {icon}
          </span>
        ) : null}
      </div>
      <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</div>
      {note ? <div className="mt-1 text-xs text-muted-foreground">{note}</div> : null}
    </div>
  );
}

const PROMPTED_PATTERN = {
  backgroundImage:
    "repeating-linear-gradient(-45deg, transparent, transparent 3px, rgba(15, 23, 42, 0.25) 3px, rgba(15, 23, 42, 0.25) 5px)",
} as const;

const BLOCKED_PATTERN = {
  backgroundImage: "radial-gradient(rgba(15, 23, 42, 0.4) 1.25px, transparent 1.25px)",
  backgroundSize: "5px 5px",
} as const;

function PromptChart({ days }: { days: DayStat[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const rawMax = Math.max(1, ...days.map((day) => day.auto + Math.max(day.prompted, day.blocked)));
  const yMax = Math.max(4, Math.ceil(rawMax / 4) * 4);
  const ticks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];
  const shown = hover === null ? null : days[hover];
  const hasAny = days.some((day) => day.auto + Math.max(day.prompted, day.blocked) > 0);
  const step = days.length > 10 ? Math.ceil(days.length / 6) : 1;

  return (
    <div className="px-4 py-4 sm:px-5">
      <p className="mb-2 text-xs text-muted-foreground">Prompts you answered per day</p>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-1.5 text-foreground">
            <span className="size-3 rounded-xs bg-emerald-500/90 border border-border/50" aria-hidden />
            Auto-accepted
          </span>
          <span className="inline-flex items-center gap-1.5 text-foreground">
            <span className="size-3 rounded-xs bg-sky-500/90 border border-border/50" style={PROMPTED_PATTERN} aria-hidden />
            Prompted
          </span>
          <span className="inline-flex items-center gap-1.5 text-foreground">
            <span className="size-3 rounded-xs bg-red-500/90 border border-border/50" style={BLOCKED_PATTERN} aria-hidden />
            Blocked
          </span>
        </div>
        <span className="neu-well rounded-lg px-2.5 py-1 text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {shown
            ? `${dayLabel(shown.day, true)} · ${shown.auto} auto-accepted · ${shown.prompted} prompted · ${shown.blocked} blocked`
            : hasAny
              ? `Peak day: ${rawMax} total requests`
              : "No tool calls in this range"}
        </span>
      </div>

      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-2 pt-2" onMouseLeave={() => setHover(null)}>
        <div className="flex h-44 flex-col justify-between items-end pr-1 text-xs text-muted-foreground tabular-nums leading-none" aria-hidden>
          {ticks.map((tick, idx) => (
            <span key={idx}>{tick}</span>
          ))}
        </div>

        <div className="relative h-44">
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden>
            {ticks.map((_, idx) => (
              <div
                key={idx}
                className={cn(
                  "w-full",
                  idx === ticks.length - 1 ? "border-t border-border/80" : "border-t border-dashed border-border/45",
                )}
              />
            ))}
          </div>

          {hasAny ? null : (
            <p className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
              No tool activity in this range.
            </p>
          )}

          <div
            className="relative z-10 flex h-full items-end gap-1"
            role="group"
            aria-label={`Daily tool decisions, peak ${rawMax} total requests`}
          >
            {days.map((day, index) => {
              const approvedPrompts = Math.max(0, day.prompted - day.blocked);
              const total = day.auto + approvedPrompts + day.blocked;
              const totalPct = total > 0 ? Math.max(3, (total / yMax) * 100) : 0;
              const autoPct = total > 0 ? (day.auto / total) * 100 : 0;
              const promptedPct = total > 0 ? (approvedPrompts / total) * 100 : 0;
              const blockedPct = total > 0 ? (day.blocked / total) * 100 : 0;
              const isFocused = hover === index;
              return (
                <div
                  key={day.day}
                  tabIndex={0}
                  role="button"
                  onMouseEnter={() => setHover(index)}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover((prev) => (prev === index ? null : prev))}
                  aria-label={`${dayLabel(day.day, true)}: ${day.auto} auto-accepted, ${day.prompted} prompted, ${day.blocked} blocked`}
                  className={cn(
                    "flex h-full flex-1 cursor-pointer items-end rounded-t px-0.5 transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    hover !== null && !isFocused && "opacity-45",
                  )}
                >
                  <div
                    className="flex w-full max-w-9 mx-auto flex-col justify-end overflow-hidden rounded-t-md border border-border/40 border-b-0"
                    style={{ height: total > 0 ? `${totalPct}%` : 0 }}
                  >
                    {day.blocked > 0 ? (
                      <div className="w-full bg-red-500/90" style={{ height: `${blockedPct}%`, ...BLOCKED_PATTERN }} />
                    ) : null}
                    {approvedPrompts > 0 ? (
                      <div className="w-full bg-sky-500/90" style={{ height: `${promptedPct}%`, ...PROMPTED_PATTERN }} />
                    ) : null}
                    {day.auto > 0 ? (
                      <div className="w-full bg-emerald-500/90" style={{ height: `${autoPct}%` }} />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {shown && hover !== null ? (
            <div
              role="status"
              className="pointer-events-none absolute top-1 z-20 w-52 -translate-x-1/2 rounded-xl border border-border bg-popover/95 p-2.5 text-xs text-popover-foreground shadow-lg backdrop-blur-md"
              style={{
                left: `${Math.min(82, Math.max(18, ((hover + 0.5) / Math.max(1, days.length)) * 100))}%`,
              }}
            >
              <div className="mb-1.5 border-b border-border/60 pb-1 font-semibold">{dayLabel(shown.day, true)}</div>
              <div className="flex items-center justify-between py-0.5 tabular-nums">
                <span className="text-muted-foreground">Auto-accepted</span>
                <span className="font-medium">{shown.auto}</span>
              </div>
              <div className="flex items-center justify-between py-0.5 tabular-nums">
                <span className="text-muted-foreground">Prompted</span>
                <span className="font-medium">{shown.prompted}</span>
              </div>
              <div className="flex items-center justify-between py-0.5 tabular-nums">
                <span className="text-muted-foreground">Blocked</span>
                <span className="font-medium">{shown.blocked}</span>
              </div>
            </div>
          ) : null}
        </div>

        <div />
        <div className="mt-1 flex gap-1 text-xs text-muted-foreground tabular-nums" aria-hidden>
          {days.map((day, index) => (
            <span key={day.day} className="flex-1 text-center truncate">
              {index % step === 0 || index === days.length - 1 ? dayLabel(day.day) : ""}
            </span>
          ))}
        </div>
      </div>

      <table className="sr-only">
        <caption>Daily permission decisions</caption>
        <thead>
          <tr>
            <th>Day</th>
            <th>Auto-accepted</th>
            <th>Prompted</th>
            <th>Blocked</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.day}>
              <td>{dayLabel(day.day, true)}</td>
              <td>{day.auto}</td>
              <td>{day.prompted}</td>
              <td>{day.blocked}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function InsightsPage() {
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  return (
    <PageContainer>
      <PageHeader
        title="Insights"
        actions={
          <div className="flex gap-1" role="group" aria-label="Range">
            {RANGES.map((days) => (
              <Button
                key={days}
                size="sm"
                variant={range === days ? "default" : "outline"}
                className={cn("h-8 rounded-lg px-2.5 text-xs", range !== days && "border-border/70 bg-card/60")}
                aria-pressed={range === days}
                onClick={() => setRange(days)}
              >
                {days} days
              </Button>
            ))}
          </div>
        }
      />
      {/* Keyed so a new range reloads; useLeashData loads once per mount. */}
      <InsightsBody key={range} range={range} />
    </PageContainer>
  );
}

function InsightsBody({ range }: { range: number }) {
  const data = useLeashData<Insights | null>(() => window.leash.insights(range), subscribe, null, 30_000);
  const suggestions = useLeashData(() => window.leash.listSuggestions(), subscribe, NO_SUGGESTIONS, 60_000);
  const revoke = (id: number) =>
    void window.leash.revokeGrant(id).then(
      () => toast({ title: "Revoked" }),
      (error: unknown) => toast({ title: "Could not revoke", description: error instanceof Error ? error.message : String(error), tone: "destructive" }),
    );

  return (
    <>
      {!data ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile
              label="Prompts per day"
              value={String(data.promptsPerDay)}
              note={`${data.promptsToday} today`}
              icon={<BarChart3 className="size-4" />}
              tone="accent"
            />
            <Tile
              label="Allowed without asking"
              value={data.autoShare === null ? "—" : `${Math.round(data.autoShare * 100)}%`}
              note="covered by a grant or rule"
              icon={<ShieldCheck className="size-4" />}
              tone="allow"
            />
            <Tile
              label="Median wait on a prompt"
              value={wait(data.medianWaitMs)}
              note="time an agent sat waiting"
              icon={<Clock className="size-4" />}
              tone="warn"
            />
            <Tile
              label="Blocked"
              value={String(data.blocked)}
              note={`${data.secretTouches} secret ${data.secretTouches === 1 ? "request" : "requests"}`}
              icon={<ShieldAlert className="size-4" />}
              tone="block"
            />
          </div>

          <SettingsSection title="Prompts">
            <PromptChart days={data.days} />
            {suggestions.length ? (
              <div className="flex items-center gap-3 px-3 py-3 text-xs sm:px-4">
                <p className="flex-1 text-muted-foreground">
                  You approved {suggestions.length === 1 ? "one thing" : `${suggestions.length} things`} three or more times. Making {suggestions.length === 1 ? "it" : "them"} Always would cut these prompts.
                </p>
                <Button size="sm" variant="outline" render={<Link to="/grants" />}>See suggestions</Button>
              </div>
            ) : null}
          </SettingsSection>

          <SettingsSection title="By agent">
            {data.agents.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted-foreground">No agent tool calls in this range.</p>
            ) : (
              data.agents.map((agent) => (
                <div key={agent.agent} className="flex flex-col gap-2 px-3 py-3 text-sm sm:px-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <AgentIcon agent={agent.agent} className="size-4" />
                    <span className="font-medium">{agentName(agent.agent)}</span>
                    <span className="ml-auto flex flex-wrap gap-1.5">
                      <Pill tone="emerald">{agent.auto} allowed</Pill>
                      <Pill tone="sky">{agent.prompted} asked</Pill>
                      {agent.denied ? <Pill tone="red">{agent.denied} denied</Pill> : null}
                      {agent.timedOut ? <Pill tone="muted">{agent.timedOut} timed out</Pill> : null}
                      {agent.secret ? <Pill tone="red"><ShieldAlert className="size-3" aria-hidden />{agent.secret} secret</Pill> : null}
                    </span>
                  </div>
                  {agent.folders.length ? (
                    <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={`Top folders for ${agentName(agent.agent)}`}>
                      {agent.folders.map((folder) => (
                        <li key={folder.path} className="neu-well rounded-lg px-2 py-0.5 font-mono">
                          {folder.path} <span className="text-muted-foreground tabular-nums">{folder.count}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))
            )}
          </SettingsSection>

          <SettingsSection title="Grants nobody is using">
            {data.unused.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted-foreground">Every live grant has been used recently.</p>
            ) : (
              data.unused.map((item) => (
                <div key={item.id} className="flex items-center gap-3 px-3 py-2.5 text-sm sm:px-4">
                  {item.command ? <Terminal className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <FolderLock className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs font-medium">{item.command ? item.target : tilde(item.target)}</div>
                    <div className="text-xs text-muted-foreground">
                      {agentName(item.agent)} · {item.lastUsedAt ? `last used ${since(item.lastUsedAt)}` : `no use recorded since approval ${since(item.createdAt)}`} · {item.expiresAt === null ? "forever" : `expires ${new Date(item.expiresAt).toLocaleString(undefined, { timeStyle: "short", dateStyle: "short" })}`}
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => revoke(item.id)}>Revoke</Button>
                </div>
              ))
            )}
          </SettingsSection>

          <SettingsSection title="Secret and startup file activity">
            {data.alerts.length === 0 ? (
              <Empty className="py-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><BarChart3 aria-hidden /></EmptyMedia>
                  <EmptyTitle className="text-sm">Nothing flagged</EmptyTitle>
                  <EmptyDescription>Reads of keys and tokens, and changes to shell or login startup files, show up here.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                {data.alerts.map((row) => (
                  <div key={row.id} className="flex items-center gap-3 px-3 py-2 text-xs sm:px-4">
                    <ShieldAlert className="size-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                    <span className="w-24 shrink-0 text-muted-foreground tabular-nums">{new Date(row.ts).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</span>
                    <span className="shrink-0">{agentName(row.agent)}</span>
                    <span className="shrink-0 text-muted-foreground">{row.kind}</span>
                    <span className="min-w-0 truncate font-mono">{tilde(row.path)}</span>
                  </div>
                ))}
                <div className="px-3 py-2 sm:px-4">
                  <Button size="sm" variant="ghost" render={<Link to="/history" />}>Open History</Button>
                </div>
              </>
            )}
          </SettingsSection>
        </>
      )}
    </>
  );
}
