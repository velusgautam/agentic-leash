import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, CircleHelp, CreditCard, Eye, FilePlus, FileText, Folder, FolderLock, FolderPlus, Globe, KeyRound, Lock, LockOpen, Pencil, ScrollText, Search, ShieldAlert, ShieldCheck, ShieldOff, SquareTerminal, Timer, Trash2, TriangleAlert, UserCheck, Users, X, type LucideIcon } from "lucide-react";
import { decisionTarget } from "../../../shared/decisionView";
import { viewGrants, type GrantSortKey, type SortDir } from "../../../shared/grantView";
import { denyCountdown, pendingSecondsLeft, POPUP_TIMEOUT_S } from "../../../shared/pending";
import { describeRule, SECURE_AREA_GROUP_INFO } from "../../../shared/secureAreas";
import type { ContentGuardLane, ContentGuardSettings, DecisionRow, Grant, GuardSettings, PendingRequest, PresetId, SecureArea, SecureAreaGroup, SecureAreaRule, SessionAllow } from "../../../shared/types";
import { AllowButtons, ApprovalChoices, allowLabel, defaultScope } from "~/components/ApprovalChoices";
import { ConfirmAction, grantEffects, REVOKE_ALL_EFFECTS } from "~/components/ConfirmAction";
import { AGENT_LABELS, AgentIcon } from "~/components/Icons";
import { PageContainer, PageHeader, SettingsRow, SettingsSection } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { accessTone, Pill, verdictTone, type PillTone } from "~/components/ui/pill";
import { Select, type SelectOption } from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "~/components/ui/tabs";
import { toast, toastRevoked } from "~/components/ui/toast";
import { useLeashData, usePending } from "~/hooks/useLeash";
import { cn } from "~/lib/utils";
import { v11Bridge } from "~/lib/v11Bridge";
import type { GrantsTab } from "~/router";
import { BlockedList, ContentFindingsSection } from "./access-parts";

function remaining(expiresAt: number | null): string {
  if (expiresAt === null) return "Forever";
  const seconds = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${seconds}s`;
}

const VERDICT_ICON: Record<string, LucideIcon> = {
  allow: Check,
  pass: Check,
  deny: X,
  block: ShieldOff,
  timeout: Timer,
  ask: CircleHelp,
  warn: TriangleAlert,
  monitor: Eye,
};

const VERDICT_LABEL: Record<string, string> = {
  allow: "Allowed",
  pass: "Allowed",
  deny: "Denied",
  block: "Blocked",
  timeout: "Timed out",
  ask: "Ask",
  warn: "Warned",
  monitor: "Monitored",
};

function AccessPill({ access }: { access: string }) {
  const Icon = access === "write" ? Pencil : Eye;
  return <Pill tone={accessTone(access)}><Icon className="size-3" aria-hidden />{access}</Pill>;
}

function VerdictPill({ verdict }: { verdict: string }) {
  const Icon = VERDICT_ICON[verdict] ?? CircleHelp;
  const label = VERDICT_LABEL[verdict] ?? verdict;
  return <Pill tone={verdictTone(verdict)} className="shrink-0"><Icon className="size-3" aria-hidden />{label}</Pill>;
}

const agentName = (agent: string) => (agent === "*" ? "All agents" : AGENT_LABELS[agent] ?? agent);
const SOURCE_LABELS: Record<string, string> = { leash: "Agentic Leash", config: "Agent config" };

function when(ts: number): string {
  return new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Agent({ agent }: { agent: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs">
      {agent === "*" ? <Users className="size-3.5 text-muted-foreground" aria-hidden /> : <AgentIcon agent={agent} className="size-3.5" />}
      {agentName(agent)}
    </span>
  );
}

const RULE_OPTIONS: SelectOption<SecureAreaRule>[] = [
  { value: "allow", label: "Allow", dot: "emerald" },
  { value: "monitor", label: "Monitor", dot: "sky" },
  { value: "warn", label: "Warn", dot: "amber" },
  { value: "ask", label: "Ask", dot: "amber" },
  { value: "block", label: "Block", dot: "red" },
];

const CONTENT_LANE_OPTIONS: SelectOption<ContentGuardLane>[] = [
  { value: "off", label: "Off", dot: "muted" },
  { value: "monitor", label: "Monitor", dot: "sky" },
  { value: "warn", label: "Warn", dot: "amber" },
  { value: "ask", label: "Ask", dot: "amber" },
  { value: "block", label: "Block", dot: "red" },
];

const CONTENT_CATEGORIES: {
  key: "secrets" | "pci" | "pii" | "phi";
  title: string;
  description: string;
  icon: LucideIcon;
  medallionClass: string;
}[] = [
  {
    key: "secrets",
    title: "Secrets",
    description: "API keys, tokens, private keys, JWTs, and database credentials in tool inputs and file reads.",
    icon: KeyRound,
    medallionClass: "icon-medallion-accent",
  },
  {
    key: "pci",
    title: "PCI (Cards/IBAN)",
    description: "Luhn-validated payment card numbers and ISO 13616 IBAN bank accounts.",
    icon: CreditCard,
    medallionClass: "icon-medallion-warn",
  },
  {
    key: "pii",
    title: "PII (SSN/Phone)",
    description: "US Social Security Numbers and explicitly labeled phone numbers.",
    icon: UserCheck,
    medallionClass: "icon-medallion-neutral",
  },
  {
    key: "phi",
    title: "PHI (Medical)",
    description: "Medical Record Numbers (MRN) and labeled ICD-10 diagnosis codes.",
    icon: Activity,
    medallionClass: "icon-medallion-allow",
  },
];

function normalizeHostInput(raw: string): string {
  let cleaned = raw.trim().toLowerCase();
  cleaned = cleaned.replace(/^[a-z]+:\/\//, "");
  const slashIdx = cleaned.indexOf("/");
  if (slashIdx >= 0) cleaned = cleaned.slice(0, slashIdx);
  if (!cleaned.startsWith("[")) {
    const colonIdx = cleaned.indexOf(":");
    if (colonIdx >= 0) cleaned = cleaned.slice(0, colonIdx);
  }
  return cleaned.trim();
}

export function GuardToggles({ onChanged }: { onChanged?: () => void }) {
  const [guards, setGuards] = useState<GuardSettings | null>(null);
  const [trustedHosts, setTrustedHosts] = useState<string[] | null>(null);
  const [contentGuards, setContentGuards] = useState<ContentGuardSettings | null>(null);
  const [hostInput, setHostInput] = useState("");
  const [hostError, setHostError] = useState<string | null>(null);

  const loadExtra = useCallback(() => {
    void v11Bridge.getTrustedHosts().then(setTrustedHosts).catch(() => {});
    void v11Bridge.getContentGuardSettings().then(setContentGuards).catch(() => {});
  }, []);

  useEffect(() => {
    void window.leash.getGuardSettings().then(setGuards);
    loadExtra();
    return window.leash.onGrantStatus(loadExtra);
  }, [loadExtra]);

  const toggle = (key: keyof GuardSettings, value: boolean) => {
    void window.leash.setGuardSettings({ [key]: value }).then((next) => {
      setGuards(next);
      onChanged?.();
    });
  };

  const updateContentGuard = (patch: Partial<ContentGuardSettings>) => {
    void v11Bridge.setContentGuardSettings(patch).then((next) => {
      setContentGuards(next);
      onChanged?.();
    });
  };

  const handleAddHost = (event: React.FormEvent) => {
    event.preventDefault();
    const host = normalizeHostInput(hostInput);
    if (!host || /\s/.test(host)) {
      setHostError("Enter a hostname or wildcard such as api.example.com or *.example.com.");
      return;
    }
    const current = trustedHosts ?? [];
    if (current.includes(host)) {
      setHostError(`${host} is already trusted.`);
      return;
    }
    setHostError(null);
    void v11Bridge.setTrustedHosts([...current, host]).then((next) => {
      setTrustedHosts(next);
      setHostInput("");
      toast({ title: "Trusted host added", description: host });
      onChanged?.();
    });
  };

  const handleRemoveHost = (host: string) => {
    const current = trustedHosts ?? [];
    void v11Bridge.setTrustedHosts(current.filter((item) => item !== host)).then((next) => {
      setTrustedHosts(next);
      toast({ title: "Trusted host removed", description: host });
      onChanged?.();
    });
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">Automatic guards (always active outside Secure Areas)</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="neu-card flex flex-col justify-between gap-3 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="icon-medallion icon-medallion-block" aria-hidden>
                  <SquareTerminal className="size-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium text-foreground">Destructive commands</h3>
                  <p className="text-xs leading-normal text-muted-foreground">
                    Ask before running rm -rf, sudo, git push --force, git reset --hard, or git clean -f.
                  </p>
                </div>
              </div>
              <Switch
                aria-label="Destructive commands guard"
                checked={guards?.destructiveCommands ?? true}
                disabled={!guards}
                onCheckedChange={(checked) => toggle("destructiveCommands", checked)}
              />
            </div>
            {guards && !guards.destructiveCommands ? (
              <span className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                Warning: Destructive command guard is off. Agents can run destructive shell and git commands without asking.
              </span>
            ) : null}
          </div>

          <div className="neu-card flex flex-col justify-between gap-3 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="icon-medallion icon-medallion-block" aria-hidden>
                  <ShieldAlert className="size-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium text-foreground">Pipe-to-Shell Guard</h3>
                  <p className="text-xs leading-normal text-muted-foreground">
                    Ask before running piped remote execution or decoded shell patterns such as curl | sh or base64 -d | bash.
                  </p>
                </div>
              </div>
              <Switch
                aria-label="Pipe-to-Shell Guard"
                checked={contentGuards?.pipeToShell ?? true}
                disabled={!contentGuards}
                onCheckedChange={(checked) => updateContentGuard({ pipeToShell: checked })}
              />
            </div>
          </div>

          <div className="neu-card space-y-4 p-5 md:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="icon-medallion icon-medallion-warn" aria-hidden>
                  <Globe className="size-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium text-foreground">Network after a secret</h3>
                  <p className="max-w-2xl text-xs leading-normal text-muted-foreground">
                    Ask before any network call shortly after an agent reads a Secure Area or a file containing an API key or private key.
                  </p>
                </div>
              </div>
              <Switch
                aria-label="Network after a secret guard"
                checked={guards?.egressAfterSecret ?? true}
                disabled={!guards}
                onCheckedChange={(checked) => toggle("egressAfterSecret", checked)}
              />
            </div>
            {guards && !guards.egressAfterSecret ? (
              <span className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                Warning: Network-after-secret guard is off. Agents can make network calls after reading secrets without asking.
              </span>
            ) : null}
            <div className="neu-well space-y-3 p-3.5">
              <div className="space-y-1">
                <h4 className="text-xs font-semibold text-foreground">Trusted egress hosts</h4>
                <p className="max-w-xl text-xs leading-normal text-muted-foreground">
                  Network calls to these hosts pass without prompting after a secret read unless sensitive content is detected in the request. Supports wildcards like <code className="font-mono">*.domain.com</code>.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(trustedHosts ?? []).length === 0 ? (
                  <span className="text-xs text-muted-foreground">No trusted hosts configured.</span>
                ) : (
                  (trustedHosts ?? []).map((host) => (
                    <Pill key={host} tone="subtle" className="gap-1 py-0.5 pr-0.5 pl-2.5 font-mono">
                      <span>{host}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${host}`}
                        onClick={() => handleRemoveHost(host)}
                        className="inline-flex size-8 min-h-8 min-w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </Pill>
                  ))
                )}
              </div>
              <form className="flex flex-wrap items-center gap-2" onSubmit={handleAddHost}>
                <input
                  aria-label="Trusted egress host"
                  placeholder="e.g. api.openai.com or *.domain.com"
                  className="neu-well h-8 min-w-48 flex-1 px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  value={hostInput}
                  onChange={(e) => {
                    setHostInput(e.target.value);
                    if (hostError) setHostError(null);
                  }}
                />
                <Button size="sm" type="submit" variant="outline" className="min-h-8" disabled={!trustedHosts}>
                  Add host
                </Button>
              </form>
              {hostError ? <p className="text-xs text-destructive">{hostError}</p> : null}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">Content Guardrails</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {CONTENT_CATEGORIES.map(({ key, title, description, icon: CategoryIcon, medallionClass }) => (
            <div key={key} className="neu-card flex items-start justify-between gap-3 p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className={cn("icon-medallion", medallionClass)} aria-hidden>
                  <CategoryIcon className="size-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium text-foreground">{title}</h3>
                  <p className="text-xs leading-normal text-muted-foreground">{description}</p>
                </div>
              </div>
              <Select
                ariaLabel={`${title} guardrail`}
                size="default"
                value={contentGuards?.[key] ?? "ask"}
                disabled={!contentGuards}
                onValueChange={(next) => updateContentGuard({ [key]: next })}
                options={CONTENT_LANE_OPTIONS}
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const RULE_LABEL: Record<SecureAreaRule, string> = {
  allow: "Allow",
  monitor: "Monitor",
  warn: "Warn",
  ask: "Ask",
  block: "Block",
};

const RULE_TONE: Record<SecureAreaRule | "mixed", PillTone> = {
  allow: "emerald",
  monitor: "sky",
  warn: "amber",
  ask: "amber",
  block: "red",
  mixed: "muted",
};

function predominantRule(items: SecureArea[], field: "readRule" | "writeRule"): SecureAreaRule | "mixed" {
  const pool = items.filter((item) => item.enabled);
  const source = pool.length > 0 ? pool : items;
  const first = source[0]?.[field];
  if (!first) return "ask";
  return source.every((item) => item[field] === first) ? first : "mixed";
}

function pathBasename(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  if (cleaned === "~") return "Home";
  return cleaned.split("/").filter(Boolean).pop() ?? cleaned;
}

export function SecureAreasManager({ compact = false }: { compact?: boolean }) {
  const [areas, setAreas] = useState<SecureArea[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [pickedKind, setPickedKind] = useState<"folder" | "file" | null>(null);
  const [pattern, setPattern] = useState("");
  const [label, setLabel] = useState("");
  const [readRule, setReadRule] = useState<SecureAreaRule>("ask");
  const [writeRule, setWriteRule] = useState<SecureAreaRule>("allow");
  const [error, setError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Partial<Record<SecureAreaGroup, boolean>>>({});
  const [filterQuery, setFilterQuery] = useState("");
  const patternInputRef = useRef<HTMLInputElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const autoLabelRef = useRef<string | null>(null);

  useEffect(() => {
    void window.leash.listSecureAreas().then(setAreas);
  }, []);

  const resetForm = () => {
    setShowAdd(false);
    setPickedKind(null);
    setPattern("");
    setLabel("");
    autoLabelRef.current = null;
    setReadRule("ask");
    setWriteRule("allow");
    setError(null);
  };

  const handlePick = async (kind: "folder" | "file") => {
    setError(null);
    const picked = await window.leash.pickSecureAreaPath?.(kind);
    if (picked) {
      setPattern(picked);
      const base = pathBasename(picked);
      setLabel((prev) => {
        if (!prev.trim() || prev === autoLabelRef.current) {
          autoLabelRef.current = base;
          return base;
        }
        return prev;
      });
      setPickedKind(kind);
      setShowAdd(true);
      window.setTimeout(() => submitButtonRef.current?.focus(), 0);
    } else if (!showAdd) {
      setPickedKind(kind);
      setShowAdd(true);
      window.setTimeout(() => patternInputRef.current?.focus(), 0);
    }
  };

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = pattern.trim();
    if (!cleaned) {
      setError("Choose a folder or file, or enter a path or pattern (e.g. ~/Secrets or *.key).");
      return;
    }
    setError(null);
    void window.leash
      .addSecureArea({
        pattern: cleaned,
        label: label.trim() || undefined,
        group: "custom",
        readRule,
        writeRule,
        enabled: true,
      })
      .then((next) => {
        setAreas(next);
        resetForm();
        setOpenGroups((prev) => ({ ...prev, custom: true }));
        toast({ title: "Secure Area added", description: cleaned });
      });
  };

  const groups = (Object.keys(SECURE_AREA_GROUP_INFO) as SecureAreaGroup[]).sort(
    (a, b) => SECURE_AREA_GROUP_INFO[a].order - SECURE_AREA_GROUP_INFO[b].order,
  );
  const query = filterQuery.trim().toLowerCase();
  const visibleGroups = groups
    .map((groupKey) => {
      let items = areas.filter((a) => a.group === groupKey);
      if (groupKey === "custom") {
        items = [...items].sort((a, b) => (b.createdAt - a.createdAt) || (b.id - a.id));
      }
      if (query) {
        items = items.filter(
          (a) =>
            a.label.toLowerCase().includes(query) ||
            a.pattern.toLowerCase().includes(query) ||
            SECURE_AREA_GROUP_INFO[groupKey].title.toLowerCase().includes(query),
        );
      }
      return { groupKey, items };
    })
    .filter(({ items }) => items.length > 0);

  const allExpanded = visibleGroups.length > 0 && visibleGroups.every(({ groupKey }) => Boolean(openGroups[groupKey]));
  const toggleAllGroups = () => {
    if (allExpanded) {
      setOpenGroups({});
    } else {
      const next: Partial<Record<SecureAreaGroup, boolean>> = {};
      for (const { groupKey } of visibleGroups) next[groupKey] = true;
      setOpenGroups(next);
    }
  };

  return (
    <div className="space-y-4">
      <SettingsSection title="Secure Areas">
        <SettingsRow
          title="Protected folders and files"
          description="Requests outside Secure Areas are auto-accepted. Choose what happens when an agent reads or writes inside each area."
          control={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => void handlePick("folder")}>
                <FolderPlus className="size-3.5" aria-hidden />
                Add folder
              </Button>
              <Button size="sm" variant="outline" onClick={() => void handlePick("file")}>
                <FilePlus className="size-3.5" aria-hidden />
                Add file
              </Button>
              {visibleGroups.length > 0 && !query ? (
                <Button size="sm" variant="ghost" onClick={toggleAllGroups}>
                  {allExpanded ? "Collapse all" : "Expand all"}
                </Button>
              ) : null}
            </div>
          }
        />
        <div className="flex items-center gap-2 px-3 py-2 sm:px-4">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              aria-label="Filter Secure Areas"
              placeholder="Filter Secure Areas by name or path…"
              className="h-8 w-full rounded-lg border border-border/70 bg-card/60 pr-7 pl-8 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
            />
            {filterQuery ? (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setFilterQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </SettingsSection>

      {showAdd ? (
        <SettingsSection title="Add Secure Area">
          <form
            className="space-y-3 px-4 py-3"
            onSubmit={handleAdd}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                resetForm();
              }
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              {pattern.trim() || pickedKind ? (
                <Pill tone="subtle" className="max-w-full font-mono">
                  {pickedKind === "file" ? <FileText className="size-3 shrink-0" aria-hidden /> : <Folder className="size-3 shrink-0" aria-hidden />}
                  <span className="truncate">{pattern.trim() || (pickedKind === "file" ? "File" : "Folder")}</span>
                </Pill>
              ) : (
                <span className="text-xs text-muted-foreground">Choose a folder or file, or enter a path or pattern below.</span>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => void handlePick("folder")}>
                  <FolderPlus className="size-3.5" aria-hidden />
                  Browse folder…
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void handlePick("file")}>
                  <FilePlus className="size-3.5" aria-hidden />
                  Browse file…
                </Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs text-muted-foreground">
                Folder, file, or pattern
                <input
                  ref={patternInputRef}
                  aria-label="Secure Area path or pattern"
                  placeholder="~/Work/secrets or *.pem"
                  className="neu-well h-8 w-full px-2.5 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Label (optional)
                <input
                  aria-label="Secure Area label"
                  placeholder="Work API keys"
                  className="neu-well h-8 w-full px-2.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={label}
                  onChange={(e) => {
                    autoLabelRef.current = null;
                    setLabel(e.target.value);
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 text-muted-foreground">
                Read
                <Select
                  ariaLabel="New Secure Area read rule"
                  size="default"
                  value={readRule}
                  onValueChange={setReadRule}
                  options={RULE_OPTIONS}
                />
              </label>
              <label className="flex items-center gap-2 text-muted-foreground">
                Write
                <Select
                  ariaLabel="New Secure Area write rule"
                  size="default"
                  value={writeRule}
                  onValueChange={setWriteRule}
                  options={RULE_OPTIONS}
                />
              </label>
              <span className="text-muted-foreground">{describeRule(readRule, "read")}</span>
            </div>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <div className="flex gap-2">
              <Button ref={submitButtonRef} size="sm" type="submit">Add Secure Area</Button>
              <Button size="sm" type="button" variant="ghost" onClick={resetForm}>Cancel</Button>
            </div>
          </form>
        </SettingsSection>
      ) : null}

      {query && visibleGroups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
          No Secure Areas match “{filterQuery}”.
        </div>
      ) : null}

      <div className="space-y-2.5">
        {visibleGroups.map(({ groupKey, items }) => {
          const info = SECURE_AREA_GROUP_INFO[groupKey];
          const isOpen = query ? true : Boolean(openGroups[groupKey]);
          const enabledCount = items.filter((a) => a.enabled).length;
          const readSummary = predominantRule(items, "readRule");
          const writeSummary = predominantRule(items, "writeRule");
          const Chevron = isOpen ? ChevronDown : ChevronRight;
          return (
            <div
              key={groupKey}
              className="neu-card overflow-hidden text-foreground"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  setOpenGroups((prev) => ({
                    ...prev,
                    [groupKey]: !prev[groupKey],
                  }))
                }
                className={cn(
                  "flex w-full items-center justify-between gap-3 px-4 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  compact ? "py-2.5" : "py-3.5",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Chevron className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span
                    className={cn(
                      "icon-medallion icon-medallion-sm",
                      groupKey === "custom"
                        ? "icon-medallion-allow"
                        : groupKey === "blocked"
                          ? "icon-medallion-block"
                          : groupKey === "secrets" || groupKey === "project_secrets"
                            ? "icon-medallion-warn"
                            : "icon-medallion-accent",
                    )}
                    aria-hidden
                  >
                    <FolderLock className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{info.title}</span>
                      {groupKey === "custom" ? <Pill tone="subtle">User-added</Pill> : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{info.description}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  <Pill tone={enabledCount > 0 ? "subtle" : "muted"} className="tabular-nums">
                    {enabledCount}/{items.length} active
                  </Pill>
                  <Pill tone={RULE_TONE[readSummary]}>
                    Read: {readSummary === "mixed" ? "Mixed" : RULE_LABEL[readSummary]}
                  </Pill>
                  <Pill tone={RULE_TONE[writeSummary]}>
                    Write: {writeSummary === "mixed" ? "Mixed" : RULE_LABEL[writeSummary]}
                  </Pill>
                </div>
              </button>
              {isOpen ? (
                <div className="divide-y divide-border/50 border-t border-border/50">
                  {items.map((area) => (
                    <div key={area.id} className={cn("flex flex-wrap items-center gap-3 px-4 text-sm", compact ? "py-2" : "py-2.5")}>
                      <div className="min-w-0 flex-1 space-y-0.5 pl-6">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium sm:text-sm">{area.label}</span>
                          {!area.builtin || area.group === "custom" ? <Pill tone="subtle">Custom</Pill> : null}
                        </div>
                        <code className="neu-well inline-block max-w-full truncate px-2 py-0.5 font-mono text-xs text-muted-foreground" title={area.pattern}>{area.pattern}</code>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-xs text-muted-foreground">
                          <span>Read</span>
                          <Select
                            ariaLabel={`${area.label} read rule`}
                            size="sm"
                            className="min-w-[104px]"
                            title={describeRule(area.readRule, "read")}
                            value={area.readRule}
                            onValueChange={(next) =>
                              void window.leash
                                .updateSecureArea(area.id, { readRule: next })
                                .then(setAreas)
                            }
                            options={RULE_OPTIONS}
                          />
                        </label>
                        <label className="flex items-center gap-1 text-xs text-muted-foreground">
                          <span>Write</span>
                          <Select
                            ariaLabel={`${area.label} write rule`}
                            size="sm"
                            className="min-w-[104px]"
                            title={describeRule(area.writeRule, "write")}
                            value={area.writeRule}
                            onValueChange={(next) =>
                              void window.leash
                                .updateSecureArea(area.id, { writeRule: next })
                                .then(setAreas)
                            }
                            options={RULE_OPTIONS}
                          />
                        </label>
                        <Switch
                          aria-label={`Enable ${area.label}`}
                          checked={area.enabled}
                          onCheckedChange={(enabled) =>
                            void window.leash.updateSecureArea(area.id, { enabled }).then(setAreas)
                          }
                        />
                        {!area.builtin || area.group === "custom" ? (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Delete ${area.label}`}
                            onClick={() =>
                              void window.leash.deleteSecureArea(area.id).then((next) => {
                                setAreas(next);
                                toast({ title: "Secure Area removed", description: area.pattern });
                              })
                            }
                          >
                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PendingRow({ item, now }: { item: PendingRequest; now: number }) {
  const request = item.request;
  const [scope, setScope] = useState<string | null>(() => defaultScope(request, item.policy, item.matchedSecureArea));
  useEffect(() => {
    setScope(defaultScope(request, item.policy, item.matchedSecureArea));
  }, [item.id]);
  const allow = (choice: PresetId) =>
    void window.leash.decidePending(item.id, "allow", null, scope ?? undefined, choice).then(() => {
      toast({ title: "Allowed", description: allowLabel(scope, choice, item.policy?.repo ?? null) });
    });
  const deny = () =>
    void window.leash.decidePending(item.id, "deny", null).then(() => {
      toast({
        title: "Denied",
        action: {
          label: "Undo",
          onClick: () =>
            void window.leash.undoDeny(item.id).then(() => {
              toast({ title: "Undone", description: "The agent's next try asks again." });
            }),
        },
      });
    });
  return (
    <div className="flex flex-col gap-3 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Agent agent={request.agent} />
        <AccessPill access={request.access} />
        <span className="font-mono text-xs">{request.tool}</span>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{denyCountdown(pendingSecondsLeft(item.askedAt, now, POPUP_TIMEOUT_S))}</span>
      </div>
      <ApprovalChoices
        request={request}
        policy={item.policy}
        matchedSecureArea={item.matchedSecureArea}
        scope={scope}
        onScope={setScope}
      />
      <AllowButtons
        request={request}
        policy={item.policy}
        matchedSecureArea={item.matchedSecureArea}
        scope={scope}
        onAllow={allow}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={deny}>Deny</Button>
        </span>
      </div>
    </div>
  );
}

function GrantRow({ grant, mono, Icon, onRevoke }: { grant: Grant; mono: string; Icon: typeof FolderLock; onRevoke: (grant: Grant) => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="overflow-x-auto pb-1 font-mono text-xs font-medium whitespace-nowrap">{mono}</div>
        <div className="flex flex-wrap items-center gap-2">
          <Agent agent={grant.agent} />
          <AccessPill access={grant.access} />
          <span className="text-xs text-muted-foreground tabular-nums" title={when(grant.createdAt)}>Approved {when(grant.createdAt)}</span>
          <Pill tone="subtle" title={grant.expiresAt === null ? "Forever" : when(grant.expiresAt)}><Timer className="size-3" aria-hidden />{remaining(grant.expiresAt)}</Pill>
          {grant.idleSeconds ? <Pill tone="subtle" title="Stays alive while the agent keeps using it.">This session</Pill> : null}
          <span className="text-xs text-muted-foreground">{SOURCE_LABELS[grant.source] ?? grant.source}</span>
        </div>
      </div>
      <ConfirmAction
        trigger={
          <Button
            size="sm"
            variant="destructive-outline"
            className="group h-8 gap-1.5 px-2.5 text-xs hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-[color,background-color,border-color] duration-200"
          >
            <ShieldOff className="size-3.5 text-muted-foreground group-hover:text-rose-500 group-hover:scale-110 transition-[color,transform] duration-200" aria-hidden />
            <span>Revoke</span>
          </Button>
        }
        title="Revoke this grant?"
        description={mono}
        effects={grantEffects(grant)}
        confirmLabel="Revoke"
        onConfirm={() => onRevoke(grant)}
      />
    </div>
  );
}

function GrantList({ grants, agent, sort, dir, onAgent, onSort, onRevoke }: { grants: Grant[]; agent: string; sort: GrantSortKey; dir: SortDir; onAgent: (agent: string) => void; onSort: (sort: GrantSortKey) => void; onRevoke: (grant: Grant) => void }) {
  const agents = [...new Set(grants.map((grant) => grant.agent))].sort((a, b) => agentName(a).localeCompare(agentName(b)));
  const folders = viewGrants(grants.filter((grant) => grant.command == null), { agent, sort, dir });
  const commands = viewGrants(grants.filter((grant) => grant.command != null), { agent, sort, dir });
  const sorts = [
    { key: "approved" as const, label: "Approved", asc: "oldest first", desc: "newest first" },
    { key: "expires" as const, label: "Expires", asc: "soon first", desc: "last first" },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border/70 bg-card/60 p-0.5 min-h-8">
          {["all", ...agents].map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={agent === id}
              onClick={() => onAgent(id)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors",
                agent === id ? "bg-accent font-medium text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {id === "all" ? "All" : id === "*" ? "Shared" : agentName(id)}
            </button>
          ))}
        </div>
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border/70 bg-card/60 p-0.5 min-h-8">
          {sorts.map((item) => {
            const active = sort === item.key;
            const Icon = dir === "desc" ? ArrowDown : ArrowUp;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                aria-label={active ? `${item.label}, ${dir === "desc" ? item.desc : item.asc}` : item.label}
                onClick={() => onSort(item.key)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors",
                  active ? "bg-accent font-medium text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                {active ? <Icon className="size-3" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      </div>
      {folders.length === 0 && commands.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">No grants for {agentName(agent)}.</p> : null}
      {folders.length > 0 ? (
        <SettingsSection title="Live grants">
          {folders.map((grant) => <GrantRow key={grant.id} grant={grant} mono={grant.path} Icon={FolderLock} onRevoke={onRevoke} />)}
        </SettingsSection>
      ) : null}
      {commands.length > 0 ? (
        <SettingsSection title="Commands">
          {commands.map((grant) => <GrantRow key={grant.id} grant={grant} mono={grant.command!} Icon={SquareTerminal} onRevoke={onRevoke} />)}
        </SettingsSection>
      ) : null}
    </>
  );
}

const subscribeGrants = (refresh: () => void) => window.leash.onGrantStatus(refresh);
const subscribeLog = (refresh: () => void) => {
  const offPending = window.leash.onPending(refresh);
  const offGrants = window.leash.onGrantStatus(refresh);
  return () => {
    offPending();
    offGrants();
  };
};
const NO_GRANTS = { grants: [] as Grant[], lockdown: false, sessionAllows: [] as SessionAllow[] };
const NO_DECISIONS: DecisionRow[] = [];

export function GrantsPage() {
  const { grants, lockdown, sessionAllows } = useLeashData(async () => {
    const [list, status, allows] = await Promise.all([
      window.leash.listGrants(),
      window.leash.grantStatus(),
      window.leash.listSessionAllows(),
    ]);
    return { grants: list, lockdown: status.lockdown, sessionAllows: allows };
  }, subscribeGrants, NO_GRANTS, 15000);
  const decisions = useLeashData(() => window.leash.listDecisions(), subscribeLog, NO_DECISIONS, 10000);
  const pending = usePending();
  const { tab = "active" } = useSearch({ from: "/grants" });
  const navigate = useNavigate({ from: "/grants" });
  const setTab = (next: string) => {
    const valid: GrantsTab =
      next === "secure-areas" || next === "blocked" || next === "log" ? next : "active";
    void navigate({
      search: valid === "active" ? {} : { tab: valid },
      replace: true,
    });
  };
  const [agent, setAgent] = useState("all");
  const [sort, setSort] = useState<GrantSortKey>("approved");
  const [dir, setDir] = useState<SortDir>("desc");
  const [now, setNow] = useState(() => Date.now());
  const pickSort = (next: GrantSortKey) => {
    if (next === sort) setDir((value) => (value === "desc" ? "asc" : "desc"));
    else {
      setSort(next);
      setDir(next === "approved" ? "desc" : "asc");
    }
  };
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const onRevoke = (grant: Grant) => void window.leash.revokeGrant(grant.id).then(() => { toast({ title: "Grant revoked", description: grant.command ?? grant.path }); });
  const onRevokeSessionAllow = (allow: SessionAllow) =>
    void window.leash.revokeSessionAllow(allow.id).then(() => {
      toast({ title: "Session allow revoked", description: allow.path });
    });

  return (
    <PageContainer>
      <PageHeader
        title="Access"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              title="Requests outside Secure Areas are auto-accepted"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-medium whitespace-nowrap text-emerald-700 dark:text-emerald-300"
            >
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
              <span>Auto-Accept</span>
              <span className="hidden xl:inline">outside Secure Areas</span>
            </span>
            {tab !== "secure-areas" ? (
              <Button size="sm" variant="outline" className="h-8 rounded-lg border-border/70 bg-card/60 px-2.5 text-xs whitespace-nowrap" onClick={() => setTab("secure-areas")}>
                <Lock className="size-3.5 shrink-0" aria-hidden />
                <span className="hidden sm:inline">Configure Secure Areas</span>
                <span className="sm:hidden">Secure Areas</span>
              </Button>
            ) : null}
          </div>
        }
      />
      {pending.length ? (
        <SettingsSection title="Pending">
          {pending.map((item) => <PendingRow key={item.id} item={item} now={now} />)}
        </SettingsSection>
      ) : null}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <TabsList className="segmented-track border-0">
          <TabsTab value="active" className="rounded-full px-3.5 py-1.5 data-active:bg-card data-active:shadow-xs">Active</TabsTab>
          <TabsTab value="secure-areas" className="rounded-full px-3.5 py-1.5 data-active:bg-card data-active:shadow-xs">Secure Areas</TabsTab>
          <TabsTab value="blocked" className="rounded-full px-3.5 py-1.5 data-active:bg-card data-active:shadow-xs">Blocked</TabsTab>
          <TabsTab value="log" className="rounded-full px-3.5 py-1.5 data-active:bg-card data-active:shadow-xs">Log</TabsTab>
        </TabsList>
        <TabsPanel value="active" className="space-y-4">
          <SettingsSection title="Active session allows">
            {sessionAllows.length === 0 ? (
              <p className="px-4 py-3 text-xs text-muted-foreground">
                No temporary Secure Area allows active. When you choose “Allow this session” or “Allow today” on a Secure Area prompt, it appears here.
              </p>
            ) : (
              sessionAllows.map((allow) => (
                <div key={allow.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <ShieldAlert className="size-4 shrink-0 text-amber-500" aria-hidden />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="overflow-x-auto pb-0.5 font-mono text-xs font-medium whitespace-nowrap">{allow.path}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Agent agent={allow.agent} />
                      <AccessPill access={allow.access} />
                      <Pill tone="subtle">
                        <Timer className="size-3" aria-hidden />
                        {allow.sessionId ? "This session" : remaining(allow.expiresAt)}
                      </Pill>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="destructive-outline"
                    className="group h-8 gap-1.5 px-2.5 text-xs hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-[color,background-color,border-color] duration-200"
                    onClick={() => onRevokeSessionAllow(allow)}
                  >
                    <ShieldOff className="size-3.5 text-muted-foreground group-hover:text-rose-500 group-hover:scale-110 transition-[color,transform] duration-200" aria-hidden />
                    <span>Revoke</span>
                  </Button>
                </div>
              ))
            )}
          </SettingsSection>

          <GuardToggles />

          {grants.length === 0 ? (
            <Empty className="rounded-xl border border-dashed border-border/70">
              <EmptyHeader>
                <EmptyMedia variant="icon"><KeyRound aria-hidden /></EmptyMedia>
                <EmptyTitle className="text-sm font-normal text-muted-foreground">No grants yet</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <GrantList grants={grants} agent={agent} sort={sort} dir={dir} onAgent={setAgent} onSort={pickSort} onRevoke={onRevoke} />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <ConfirmAction
              trigger={
                <Button
                  variant="outline"
                  size="sm"
                  className="group h-8 rounded-lg gap-1.5 px-2.5 text-xs border-border/70 bg-card/60 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 transition-[color,background-color,border-color] duration-200"
                  disabled={grants.length === 0 && sessionAllows.length === 0}
                >
                  <ShieldOff className="size-3.5" />
                  <span>{grants.length === 0 && sessionAllows.length === 0 ? "Nothing to revoke" : "Revoke all"}</span>
                </Button>
              }
              title={`Revoke all ${grants.length + sessionAllows.length} grants?`}
              description="Every agent permanently loses the folder access it has now."
              effects={REVOKE_ALL_EFFECTS}
              confirmLabel="Revoke all"
              onConfirm={() => void window.leash.revokeGrantsOnly().then((result) => { toastRevoked(result.revoked); })}
            />
            <Button
              variant={lockdown ? "destructive" : "outline"}
              size="sm"
              aria-pressed={lockdown}
              className={cn(
                "group h-8 rounded-lg gap-1.5 px-2.5 text-xs transition-[color,background-color,border-color] duration-200",
                lockdown ? "" : "border-border/70 bg-card/60 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10",
              )}
              onClick={() => {
                if (lockdown) {
                  void window.leash.unlock().then(() => { toast({ title: "Lockdown ended", description: "Paused grants are active again." }); });
                } else {
                  void window.leash.lockdown().then(() => {
                    toast({ title: "Lockdown enabled", description: "All agent calls are blocked. Grants will restore when lockdown ends." });
                  });
                }
              }}
            >
              {lockdown ? (
                <Lock className="size-3.5 text-white animate-pulse motion-reduce:animate-none group-hover:scale-110 transition-transform duration-200" />
              ) : (
                <LockOpen className="size-3.5 text-muted-foreground group-hover:text-rose-500 group-hover:scale-110 transition-[color,transform] duration-200" />
              )}
              <span>{lockdown ? "End lockdown" : "Lockdown"}</span>
            </Button>
            <ConfirmAction
              trigger={
                <Button
                  variant="destructive"
                  size="sm"
                  className="group h-8 rounded-lg gap-1.5 px-2.5 text-xs transition-[color,background-color,border-color] duration-200"
                  disabled={grants.length === 0 && sessionAllows.length === 0 && lockdown}
                >
                  <ShieldOff className="size-3.5" />
                  <span>Revoke &amp; lockdown</span>
                </Button>
              }
              title={`Revoke all ${grants.length + sessionAllows.length} grants and lock down?`}
              description="Permanently deletes all active grants and blocks every agent until you click End lockdown."
              effects={[
                ...REVOKE_ALL_EFFECTS,
                "Turns lockdown on: agent tool calls are blocked until you click End lockdown.",
              ]}
              confirmLabel="Revoke & lockdown"
              onConfirm={() => void window.leash.revokeAll().then((result) => { toastRevoked(result.revoked); })}
            />
          </div>
        </TabsPanel>
        <TabsPanel value="secure-areas" className="space-y-5">
          <SecureAreasManager />
          <GuardToggles />
        </TabsPanel>
        <TabsPanel value="blocked"><BlockedList /></TabsPanel>
        <TabsPanel value="log" className="space-y-6">
          <SettingsSection title="Decisions, last 30 days">
            {decisions.length === 0 ? <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><ScrollText className="size-4" aria-hidden />No decisions yet</p> : (
              <div className="overflow-x-auto">
                <div className="min-w-max divide-y divide-border/50">
                  {decisions.map((row) => (
                    <div key={row.id} className="flex items-center gap-3 px-4 py-2.5 text-sm whitespace-nowrap">
                      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{new Date(row.ts).toLocaleString()}</span>
                      <span className="shrink-0"><Agent agent={row.agent} /></span>
                      <span className="shrink-0 font-mono text-xs">{row.tool}</span>
                      <VerdictPill verdict={row.verdict} />
                      <span className="min-w-48 max-w-md flex-1 truncate font-mono text-xs" title={decisionTarget(row)}>{decisionTarget(row)}</span>
                      {row.reason ? <span className="max-w-xs shrink-0 truncate text-xs text-muted-foreground" title={row.reason}>{row.reason}</span> : null}
                      {row.durationMs !== null ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{row.durationMs} ms</span> : null}
                      {row.verdict === "deny" || row.verdict === "timeout" ? (
                        <Button size="sm" variant="ghost" className="h-8 min-h-8 shrink-0 px-2.5 text-xs" title="Remove blocks that match this, so the next try opens the popup" onClick={() => void window.leash.releaseDecision(row.id).then((count) => { toast({ title: count ? "It will ask again" : "Nothing is blocking this", description: count ? "Tell the agent to retry." : "The next try already opens the popup." }); })}>Ask again</Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SettingsSection>
          <ContentFindingsSection />
        </TabsPanel>
      </Tabs>
    </PageContainer>
  );
}
