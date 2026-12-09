import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "@tanstack/react-router";
import {
  CheckCircle2,
  FileText,
  FolderOpen,
  Globe,
  Link2,
  Lock,
  Plug,
  Save,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Unlink,
  type LucideIcon,
} from "lucide-react";
import { isHookAgent } from "../../../shared/setup";
import { revokeDue, type RevokePreset } from "../../../shared/revokeWhen";
import type { AgentId, AgentSnapshot, CoreInstructionItem, Enforcement, ScheduledRevoke } from "../../../shared/types";
import { ConfirmAction, TRUST_EFFECTS } from "~/components/ConfirmAction";
import { FullDiskControl } from "~/components/FullDiskControl";
import { AGENT_LABELS, AgentIcon } from "~/components/Icons";
import { PageContainer, PageHeader, SettingsSection } from "~/components/settings";
import { SetupButton } from "~/components/SetupButton";
import { useSetup } from "~/components/useSetup";
import { Button } from "~/components/ui/button";
import { accessTone, Pill, type PillTone } from "~/components/ui/pill";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";

const ENFORCEMENT: Record<Enforcement, { label: string; tone: PillTone; hint: string }> = {
  hook: { label: "Hooks enforce", hint: "Agentic Leash asks before each tool call.", tone: "emerald" },
  rules: { label: "Rules mode", hint: "Hooks are blocked here, so Agentic Leash writes the agent's own allow rules instead.", tone: "amber" },
  "monitor-only": { label: "Monitor only", hint: "Activity is recorded but nothing is blocked.", tone: "muted" },
};

function Row({ icon, locked, children, action }: { icon: ReactNode; locked: boolean; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 text-sm">
      <span className="text-muted-foreground">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {locked ? (
        <span title="Set by your organization's managed policy. Can't be changed locally.">
          <Pill><Lock className="size-3" />Org locked</Pill>
        </span>
      ) : action}
    </div>
  );
}

const MCP_FILES: Record<string, string> = { "claude-code": "~/.claude.json", cursor: "~/.cursor/mcp.json", gemini: "~/.gemini/settings.json", antigravity: "~/.gemini/config/mcp_config.json" };

const PRESETS: { preset: RevokePreset; label: string }[] = [
  { preset: "hour", label: "In 1 hour" },
  { preset: "tonight", label: "Tonight" },
  { preset: "tomorrow", label: "Tomorrow" },
];

function TrustActions({ path, dueAt, onChange }: { path: string; dueAt?: number; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const popoverRef = useRef<HTMLSpanElement | null>(null);
  const done = () => {
    setOpen(false);
    onChange();
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (dueAt) {
    return (
      <span className="flex items-center gap-2">
        <span className="text-xs whitespace-nowrap text-muted-foreground">Revokes {new Date(dueAt).toLocaleString()}</span>
        <Button size="sm" variant="outline" onClick={() => void window.leash.cancelTrust(path).then(onChange)}>Cancel</Button>
      </span>
    );
  }
  return (
    <span ref={popoverRef} className="relative flex items-center gap-2">
      <ConfirmAction
        trigger={<Button size="sm" variant="destructive-outline">Revoke</Button>}
        title="Revoke Claude's trust for this folder?"
        description={path}
        effects={TRUST_EFFECTS}
        confirmLabel="Revoke"
        onConfirm={() => void window.leash.revokeTrust(path).then(done)}
      />
      <Button
        size="sm"
        variant="outline"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Revoke later…
      </Button>
      {open ? (
        <span
          role="dialog"
          aria-label="Schedule trust revocation"
          className="dropdown-glass absolute top-9 right-0 z-20 flex w-56 flex-col gap-1 rounded-xl border border-border p-1.5 text-popover-foreground shadow-md"
        >
          {PRESETS.map((item) => (
            <Button key={item.preset} size="sm" variant="ghost" className="justify-start" onClick={() => void window.leash.scheduleTrust(path, revokeDue(item.preset)).then(done)}>
              {item.label}
            </Button>
          ))}
          <label className="px-2 py-1 text-xs text-muted-foreground">
            Custom
            <input aria-label="Revoke at" className="mt-1 w-full bg-transparent text-sm text-foreground" type="datetime-local" value={custom} onChange={(event) => setCustom(event.target.value)} />
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={!custom || new Date(custom).getTime() <= Date.now()}
            onClick={() => void window.leash.scheduleTrust(path, new Date(custom).getTime()).then(done)}
          >
            Set
          </Button>
        </span>
      ) : null}
    </span>
  );
}

function Empty({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><Icon className="size-4" aria-hidden />{children}</p>;
}

function CoreInstructionsSection({ agentId }: { agentId: AgentId }) {
  const [instructions, setInstructions] = useState<CoreInstructionItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<CoreInstructionItem | null>(null);
  const [content, setContent] = useState("");
  const [originalContent, setOriginalContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const list = await window.leash.listCoreInstructions();
      const all = list ?? [];
      setInstructions(all);
      // Pick matching item for this agent, or "all", or first
      const match = all.find((item) => item.agentId === agentId) || all.find((item) => item.agentId === "all") || all[0] || null;
      setSelectedItem(match);
      if (match) {
        setContent(match.content);
        setOriginalContent(match.content);
      }
    } catch (err) {
      toast({
        title: "Could not load core instructions",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [agentId]);

  const handleSelectItem = (item: CoreInstructionItem) => {
    setSelectedItem(item);
    setContent(item.content);
    setOriginalContent(item.content);
  };

  const handleSave = async () => {
    if (!selectedItem) return;
    setSaving(true);
    try {
      await window.leash.saveCoreInstruction({
        ...selectedItem,
        content,
      });
      setOriginalContent(content);
      toast({
        title: "Instructions saved",
        description: `Successfully updated ${selectedItem.path}`,
      });
      await load();
    } catch (err) {
      toast({
        title: "Error saving instructions",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUnify = async () => {
    try {
      const scope = selectedItem?.scope ?? "global";
      await window.leash.unifyCoreInstructions(scope);
      toast({
        title: "Core instructions unified",
        description: "Symlinked AGENTS.md / CLAUDE.md across all agents to a single unified file.",
      });
      await load();
    } catch (err) {
      toast({
        title: "Error unifying instructions",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const hasChanges = content !== originalContent;

  return (
    <SettingsSection title="Core Instructions (AGENTS.md / CLAUDE.md)">
      <div className="p-4 space-y-4">
        {loading ? (
          <div className="h-36 animate-pulse rounded-xl border border-border/60 bg-card/50 p-4" aria-label="Loading core instructions" />
        ) : !selectedItem ? (
          <div className="flex items-center justify-between py-2 text-xs text-muted-foreground">
            <span>No instructions file configured for {AGENT_LABELS[agentId] ?? agentId}.</span>
            <Button size="sm" variant="outline" onClick={handleUnify} className="gap-1.5 h-7 text-xs">
              <Sparkles className="size-3" />
              Unify / Symlink with all agents
            </Button>
          </div>
        ) : (
          <>
            {/* File header and status */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-foreground break-all">{selectedItem.path}</span>
                  {selectedItem.isSymlink ? (
                    <Pill tone="emerald" className="gap-1 text-xs shrink-0">
                      <Link2 className="size-3" />
                      Symlinked to unified
                    </Pill>
                  ) : (
                    <Pill tone="amber" className="gap-1 text-xs shrink-0">
                      <Unlink className="size-3" />
                      Independent file
                    </Pill>
                  )}
                  <Pill tone="subtle" className="text-xs shrink-0">
                    Scope: {selectedItem.scope}
                  </Pill>
                </div>
                {selectedItem.isSymlink && selectedItem.target && (
                  <p className="font-mono text-xs text-muted-foreground break-all">
                    Target: {selectedItem.target}
                  </p>
                )}
              </div>

              {/* Unify button */}
              <div className="flex shrink-0 items-center gap-2">
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="outline" className="h-8 rounded-lg text-xs gap-1.5 font-medium whitespace-nowrap">
                      <Sparkles className="size-3.5 text-primary shrink-0" />
                      Unify / Symlink with all agents
                    </Button>
                  }
                  title="Unify core instructions across all agents?"
                  description="All AI agents (Claude, Antigravity, Cursor, Codex, Gemini) will share a single AGENTS.md document via symlinks."
                  effects={[
                    "Creates a unified central instructions file if not already present.",
                    "Replaces agent-specific files with symlinks so any edit synchronizes to all agents automatically.",
                    "A backup of existing files is created before replacing.",
                  ]}
                  confirmLabel="Unify All Agents"
                  onConfirm={() => void handleUnify()}
                />
              </div>
            </div>

            {/* If multiple instruction files exist (e.g. project vs global), show tabs */}
            {instructions.length > 1 && (
              <div role="tablist" aria-label="Instruction files" className="segmented-track inline-flex flex-wrap gap-1 p-1">
                {instructions.map((item) => {
                  const parts = item.path.split("/").filter(Boolean);
                  const fileName = parts[parts.length - 1] ?? item.path;
                  const parentName = parts[parts.length - 2] ?? "";
                  const shortLocation =
                    item.scope === "project"
                      ? `Project · ${fileName}`
                      : parentName === "config" && parts[parts.length - 3]
                        ? `${parts[parts.length - 3]}/config · ${fileName}`
                        : parentName
                          ? `${parentName} · ${fileName}`
                          : fileName;
                  const isSelected = selectedItem.path === item.path;
                  return (
                    <button
                      key={`${item.scope}:${item.path}`}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      title={item.path}
                      onClick={() => handleSelectItem(item)}
                      className={cn(
                        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
                        isSelected
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )}
                    >
                      {shortLocation}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Instruction Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <label htmlFor="core-instructions-textarea" className="flex items-center gap-1.5 font-medium text-foreground">
                  <FileText className="size-3.5 text-muted-foreground" />
                  System Instructions Content
                </label>
                {hasChanges && (
                  <span className="text-amber-500 font-medium text-xs">Unsaved modifications</span>
                )}
              </div>
              <textarea
                id="core-instructions-textarea"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={10}
                placeholder="# Enter agent instructions..."
                className="neu-well w-full font-mono text-xs rounded-xl p-3.5 leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                spellCheck={false}
              />
              <div className="flex justify-end gap-2 pt-1">
                {hasChanges && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setContent(originalContent)}
                    className="h-7 text-xs"
                  >
                    Discard Changes
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => void handleSave()}
                  disabled={saving || !hasChanges}
                  className="gap-1.5 h-7 text-xs font-medium"
                >
                  <Save className="size-3.5" />
                  {saving ? "Saving..." : "Save Instructions"}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </SettingsSection>
  );
}

export function AgentPage() {
  const { agentId } = useParams({ from: "/agents/$agentId" });
  const [agent, setAgent] = useState<AgentSnapshot | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledRevoke[]>([]);
  const load = () => {
    void window.leash.listAgents().then((agents) => setAgent(agents.find((item) => item.id === agentId) ?? null));
    void window.leash.scheduledRevokes().then(setScheduled);
  };
  useEffect(() => {
    load();
    const off = window.leash.onAgents(load);
    const timer = window.setInterval(load, 10000);
    return () => {
      off();
      window.clearInterval(timer);
    };
  }, [agentId]);
  const { status } = useSetup();
  const hook = status?.agents.find((item) => item.id === agentId);
  const name = agent?.name ?? AGENT_LABELS[agentId] ?? agentId;
  const enforcement = agent ? ENFORCEMENT[agent.enforcement] : null;
  return (
    <PageContainer>
      <PageHeader
        title={
          <>
            <span className="icon-medallion icon-medallion-sm icon-medallion-accent" aria-hidden>
              <AgentIcon agent={agentId} className="size-4 shrink-0" />
            </span>
            <span>{name}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {agent?.installed ? <Pill tone="emerald"><CheckCircle2 className="size-3" aria-hidden />Installed</Pill> : <Pill>Not installed</Pill>}
            {agent?.installed && enforcement ? <Pill tone={enforcement.tone} title={enforcement.hint}>{enforcement.label}</Pill> : null}
            {agent?.children.map((id) => (
              <Pill key={id} tone="subtle"><AgentIcon agent={id} className="size-3" />{AGENT_LABELS[id] ?? id}</Pill>
            ))}
          </div>
        }
        subtitle={
          agent?.installed && agent.note
            ? agent.note
            : agent && !agent.installed
              ? "Not installed on this Mac."
              : undefined
        }
      />
      {hook && hook.hooks === false && hook.installed ? (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          <span>Install hooks so this agent is asked before it reads or writes.</span>
          {isHookAgent(agentId) ? <SetupButton kind="hook" actionKey={agentId} done={false} onClick={() => window.leash.installHooks(agentId)} /> : null}
        </div>
      ) : null}
      <SettingsSection title="Folders">
        {agent?.folders.length ? agent.folders.map((folder) => (
          <Row
            key={`${folder.source}:${folder.path}`}
            icon={<FolderOpen className="size-4" />}
            locked={folder.locked}
            action={folder.source === "~/.claude.json" ? <TrustActions path={folder.path} dueAt={scheduled.find((item) => item.path === folder.path)?.dueAt} onChange={load} /> : undefined}
          >
            <span className="font-mono text-xs">{folder.path}</span>
            <Pill tone={accessTone(folder.access)}>{folder.access}</Pill>
            <span className="text-xs text-muted-foreground">{folder.source}</span>
          </Row>
        )) : <Empty icon={FolderOpen}>No folders</Empty>}
      </SettingsSection>
      <SettingsSection title="MCP servers">
        {agent?.mcpServers.length ? agent.mcpServers.map((server) => (
          <Row
            key={`${server.source}:${server.name}`}
            icon={<Plug className="size-4" />}
            locked={server.locked}
            action={agentId === "codex" ? undefined : (
              <ConfirmAction
                trigger={<Button size="sm" variant="outline">Remove</Button>}
                title={`Remove the ${server.name} MCP server?`}
                description={MCP_FILES[agentId] ?? server.source}
                effects={["Deletes this server entry from the config file. A .bak is written first.", "New sessions no longer load its tools. If the agent is running, you'll be offered a restart."]}
                confirmLabel="Remove"
                onConfirm={() => void window.leash.removeMcp(agentId as AgentId, server.name).then(load)}
              />
            )}
          >
            <span className="font-medium">{server.name}</span>
            <span className="font-mono text-xs text-muted-foreground">{server.command || server.url || "stdio"}</span>
            <span className="text-xs text-muted-foreground">{server.source}</span>
          </Row>
        )) : <Empty icon={Plug}>No MCP servers</Empty>}
      </SettingsSection>
      <CoreInstructionsSection agentId={agentId as AgentId} />
      <SettingsSection title="Network">
        {agent?.network.length ? agent.network.map((rule) => (
          <Row key={`${rule.source}:${rule.rule}`} icon={<Globe className="size-4" />} locked={rule.locked}>
            <Pill tone={rule.effect === "allow" ? "emerald" : "red"}>{rule.effect}</Pill>
            <span className="font-mono text-xs">{rule.rule}</span>
            <span className="text-xs text-muted-foreground">{rule.source}</span>
          </Row>
        )) : <Empty icon={Globe}>No network rules</Empty>}
      </SettingsSection>
      <SettingsSection title="macOS Privacy">
        {agent?.privacy.length ? agent.privacy.map((row) => (
          <Row
            key={`${row.bundleId}:${row.service}`}
            icon={row.authValue ? <ShieldCheck className="size-4 text-emerald-500" /> : <ShieldX className="size-4 text-red-500" />}
            locked={false}
            action={row.bundleId.startsWith("/") ? undefined : (
              <ConfirmAction
                trigger={<Button size="sm" variant="outline">Reset</Button>}
                title={`Reset ${row.service.replace(/^kTCCService/, "")} access?`}
                description={row.via ?? row.bundleId}
                effects={["Runs tccutil reset for this app and service.", "macOS asks for permission again the next time the app needs it."]}
                confirmLabel="Reset"
                onConfirm={() => void window.leash.resetTcc(row.service, row.bundleId).then(load)}
              />
            )}
          >
            <span>{row.service.replace(/^kTCCService/, "")}</span>
            <Pill tone={row.authValue ? "emerald" : "red"}>{row.authValue ? "granted" : "denied"}</Pill>
            {row.via ? <span className="text-xs text-muted-foreground">{row.via}</span> : null}
          </Row>
        )) : (
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4 shrink-0" aria-hidden />Privacy grants show up here once Full Disk Access is on.</p>
            <FullDiskControl />
          </div>
        )}
      </SettingsSection>
    </PageContainer>
  );
}
