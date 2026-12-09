import { useEffect, useMemo, useState } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import {
  Check,
  Edit2,
  Globe,
  Plus,
  Search,
  Server,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { AgentId, McpServerConfig } from "../../../shared/types";
import { ConfirmAction } from "~/components/ConfirmAction";
import { AgentIcon } from "~/components/Icons";
import { PageContainer, PageHeader } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";

export const CAPABILITY_AGENTS: { id: AgentId; label: string }[] = [
  { id: "claude-code", label: "Claude Code" },
  { id: "antigravity", label: "Antigravity" },
  { id: "cursor", label: "Cursor" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
];

export function AgentFilterBar({
  selectedAgent,
  onSelectAgent,
  totalCount,
  countsByAgent,
}: {
  selectedAgent: AgentId | "all";
  onSelectAgent: (agent: AgentId | "all") => void;
  totalCount?: number;
  countsByAgent?: Partial<Record<AgentId, number>>;
}) {
  return (
    <div
      role="tablist"
      aria-label="Filter by agent"
      className="segmented-track inline-flex flex-wrap items-center gap-0.5 p-1 min-h-9"
    >
      <button
        type="button"
        role="tab"
        aria-selected={selectedAgent === "all"}
        onClick={() => onSelectAgent("all")}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
          selectedAgent === "all"
            ? "bg-accent font-medium text-foreground shadow-2xs"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <span>All agents</span>
        {typeof totalCount === "number" ? (
          <span className={cn("text-xs tabular-nums", selectedAgent === "all" ? "text-muted-foreground" : "text-muted-foreground/80")}>
            ({totalCount})
          </span>
        ) : null}
      </button>
      {CAPABILITY_AGENTS.map((agent) => {
        const active = selectedAgent === agent.id;
        const count = countsByAgent?.[agent.id];
        return (
          <button
            key={agent.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectAgent(agent.id)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
              active
                ? "bg-accent font-medium text-foreground shadow-2xs"
                : count === 0
                  ? "text-muted-foreground/60 hover:text-foreground"
                  : "text-muted-foreground hover:text-foreground",
            )}
          >
            <AgentIcon agent={agent.id} className="size-3.5 shrink-0" />
            <span>{agent.label}</span>
            {typeof count === "number" ? (
              <span className={cn("text-xs tabular-nums", active ? "text-muted-foreground" : "text-muted-foreground/80")}>
                ({count})
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function formatArgsInput(args: string[]): string {
  return args
    .map((arg) => (/\s|"/.test(arg) ? JSON.stringify(arg) : arg))
    .join(" ");
}

function parseArgsInput(input: string): string[] {
  const result: string[] = [];
  const regex = /"(?:[^"\\]|\\.)*"|'[^']*'|\S+/g;
  for (const match of input.matchAll(regex)) {
    const token = match[0];
    if (token.startsWith('"') && token.endsWith('"')) {
      try {
        result.push(JSON.parse(token) as string);
        continue;
      } catch {
        /* fall through */
      }
    }
    if (token.startsWith("'") && token.endsWith("'")) {
      result.push(token.slice(1, -1));
    } else {
      result.push(token);
    }
  }
  return result;
}

interface ServerFormState {
  name: string;
  type: "command" | "url";
  command: string;
  args: string;
  env: string;
  url: string;
  enabledAgents: AgentId[];
}

const EMPTY_FORM: ServerFormState = {
  name: "",
  type: "command",
  command: "",
  args: "",
  env: "{}",
  url: "",
  enabledAgents: ["claude-code", "antigravity", "cursor"],
};

export function McpPage() {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedAgent, setSelectedAgent] = useState<AgentId | "all">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<string | null>(null);
  const [form, setForm] = useState<ServerFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; command?: string; url?: string; env?: string }>({});
  const [saving, setSaving] = useState(false);
  const [deletingServer, setDeletingServer] = useState<string | null>(null);

  const loadServers = async () => {
    try {
      const data = await window.leash.listMcpServers();
      setServers(data ?? []);
    } catch (err) {
      toast({
        title: "Failed to load MCP servers",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadServers();
  }, []);

  const openAddModal = () => {
    setEditingServer(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (server: McpServerConfig) => {
    setEditingServer(server.name);
    setForm({
      name: server.name,
      type: server.url ? "url" : "command",
      command: server.command ?? "",
      args: formatArgsInput(server.args ?? []),
      env: server.env ? JSON.stringify(server.env, null, 2) : "{}",
      url: server.url ?? "",
      enabledAgents: server.enabledAgents ?? [],
    });
    setFormError("");
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSaveServer = async () => {
    const nextErrors: { name?: string; command?: string; url?: string; env?: string } = {};
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      nextErrors.name = "Server name is required";
    }

    let parsedEnv: Record<string, string> | undefined = undefined;
    if (form.type === "command" && form.env.trim()) {
      try {
        const parsed = JSON.parse(form.env);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          nextErrors.env = "Env must be a valid JSON object of key-value string pairs";
        } else {
          parsedEnv = parsed as Record<string, string>;
        }
      } catch {
        nextErrors.env = "Invalid JSON in Environment variables";
      }
    }

    if (form.type === "url") {
      if (!form.url.trim()) {
        nextErrors.url = "URL is required for remote server";
      }
    } else if (!form.command.trim()) {
      nextErrors.command = "Command is required for stdio server";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError("");
      return;
    }

    setFieldErrors({});
    setFormError("");

    const payload: McpServerConfig = {
      name: trimmedName,
      enabledAgents: form.enabledAgents,
    };

    if (form.type === "url") {
      payload.url = form.url.trim();
    } else {
      payload.command = form.command.trim();
      const splitArgs = parseArgsInput(form.args);
      if (splitArgs.length > 0) {
        payload.args = splitArgs;
      }
      if (parsedEnv && Object.keys(parsedEnv).length > 0) {
        payload.env = parsedEnv;
      }
    }

    setSaving(true);
    try {
      await window.leash.saveMcpServer(payload);
      toast({
        title: editingServer ? "MCP Server updated" : "MCP Server added",
        description: `Successfully configured ${payload.name}`,
      });
      setModalOpen(false);
      await loadServers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteServer = async (serverName: string) => {
    setDeletingServer(serverName);
    try {
      await window.leash.deleteMcpServer(serverName);
      toast({
        title: "MCP Server deleted",
        description: `Removed ${serverName} configuration`,
      });
      await loadServers();
    } catch (err) {
      toast({
        title: "Error deleting server",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDeletingServer(null);
    }
  };

  const handleToggleAgent = async (serverName: string, agentId: AgentId, currentEnabled: boolean) => {
    try {
      // Optimistic update
      setServers((prev) =>
        prev.map((s) => {
          if (s.name !== serverName) return s;
          const agents = s.enabledAgents.filter((a) => a !== agentId);
          if (!currentEnabled) agents.push(agentId);
          return { ...s, enabledAgents: agents };
        }),
      );
      await window.leash.toggleMcpForAgent(serverName, agentId, !currentEnabled);
    } catch (err) {
      await loadServers();
      toast({
        title: "Failed to toggle agent",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const countsByAgent = useMemo(() => {
    const counts: Partial<Record<AgentId, number>> = {};
    for (const agent of CAPABILITY_AGENTS) {
      counts[agent.id] = servers.filter((s) => s.enabledAgents.includes(agent.id)).length;
    }
    return counts;
  }, [servers]);

  const filteredServers = useMemo(() => {
    let result = servers;
    if (selectedAgent !== "all") {
      result = result.filter((s) => s.enabledAgents.includes(selectedAgent));
    }
    const q = search.toLowerCase().trim();
    if (!q) return result;
    return result.filter((s) => {
      return (
        s.name.toLowerCase().includes(q) ||
        (s.command && s.command.toLowerCase().includes(q)) ||
        (s.url && s.url.toLowerCase().includes(q)) ||
        s.enabledAgents.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [servers, selectedAgent, search]);

  const hasFilter = Boolean(search.trim()) || selectedAgent !== "all";
  const selectedAgentLabel = CAPABILITY_AGENTS.find((a) => a.id === selectedAgent)?.label ?? selectedAgent;

  return (
    <PageContainer>
      {/* Header */}
      <PageHeader
        title="MCP Servers"
        subtitle="Configure Model Context Protocol servers and control which agents can use them."
        actions={
          <Button size="sm" onClick={openAddModal} className="gap-1.5 h-8 rounded-lg text-xs font-medium">
            <Plus className="size-3.5" />
            Add Server
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <AgentFilterBar
          selectedAgent={selectedAgent}
          onSelectAgent={setSelectedAgent}
          totalCount={servers.length}
          countsByAgent={countsByAgent}
        />
        <div className="relative w-56">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <input
            type="text"
            aria-label="Search MCP servers"
            placeholder="Search servers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full rounded-lg border border-border/70 bg-card/60 pl-8 pr-7 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch("")}
              className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Grid of Servers */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Loading MCP servers">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-44 animate-pulse rounded-2xl border border-border/60 bg-card/50 p-5" />
          ))}
        </div>
      ) : filteredServers.length === 0 ? (
        <Empty className="rounded-xl border border-dashed border-border/80 p-8">
          <EmptyHeader>
            <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Server className="size-6" />
            </div>
            <EmptyTitle>{hasFilter ? "No matching MCP servers" : "No MCP servers configured"}</EmptyTitle>
            <EmptyDescription>
              {hasFilter
                ? selectedAgent !== "all" && !search.trim()
                  ? `No MCP servers are currently enabled for ${selectedAgentLabel}.`
                  : `No servers matched your current filter. Clear the search or agent filter to see all servers.`
                : "Add an MCP server to provide external context, tools, and resources to your AI agents."}
            </EmptyDescription>
          </EmptyHeader>
          {hasFilter ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedAgent("all");
                setSearch("");
              }}
              className="mt-4"
            >
              Show all agents
            </Button>
          ) : (
            <Button size="sm" onClick={openAddModal} className="mt-4 gap-1.5">
              <Plus className="size-4" />
              Add your first MCP server
            </Button>
          )}
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredServers.map((server) => (
            <div
              key={server.name}
              className="neu-card flex flex-col justify-between rounded-2xl p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className={cn("icon-medallion shrink-0", server.url ? "icon-medallion-allow" : "icon-medallion-accent")}>
                      {server.url ? <Globe className="size-4.5" /> : <Terminal className="size-4.5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-foreground tracking-tight truncate">{server.name}</h3>
                      <p className="neu-well mt-1 rounded-lg px-2 py-0.5 font-mono text-xs text-muted-foreground break-all line-clamp-2">
                        {server.url || `${server.command} ${(server.args || []).join(" ")}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="size-8"
                      onClick={() => openEditModal(server)}
                      aria-label={`Edit ${server.name}`}
                      title="Edit MCP Server"
                    >
                      <Edit2 className="size-3.5 text-muted-foreground" />
                    </Button>
                    <ConfirmAction
                      trigger={
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="size-8"
                          disabled={deletingServer === server.name}
                          aria-label={`Delete ${server.name}`}
                          title="Delete MCP Server"
                        >
                          <Trash2 className="size-3.5 text-destructive/80 hover:text-destructive" />
                        </Button>
                      }
                      title={`Delete MCP Server "${server.name}"?`}
                      description="This will remove the server from all AI agent configurations."
                      effects={[
                        "Deletes the server configuration from agent config files.",
                        "Connected agents will no longer load this server's tools and prompts.",
                      ]}
                      confirmLabel="Delete"
                      onConfirm={() => void handleDeleteServer(server.name)}
                    />
                  </div>
                </div>

                {server.env && Object.keys(server.env).length > 0 && (
                  <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground/80">Env vars:</span>
                    <span className="font-mono break-all">{Object.keys(server.env).join(", ")}</span>
                  </div>
                )}
              </div>

              {/* Agent Toggles */}
              <div className="mt-4 pt-3.5 border-t border-border/50">
                <div className="text-xs font-medium text-muted-foreground mb-2">Agent Access:</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CAPABILITY_AGENTS.map((agent) => {
                    const isEnabled = server.enabledAgents.includes(agent.id);
                    return (
                      <button
                        key={agent.id}
                        type="button"
                        aria-pressed={isEnabled}
                        onClick={() => void handleToggleAgent(server.name, agent.id, isEnabled)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors duration-150 cursor-pointer",
                          isEnabled
                            ? "bg-primary/15 text-foreground border-primary hover:bg-primary/25 shadow-xs/5"
                            : "bg-muted/40 text-muted-foreground border-border/60 hover:bg-muted/70 hover:text-foreground",
                        )}
                        title={isEnabled ? `Enabled for ${agent.label}. Click to disable.` : `Disabled for ${agent.label}. Click to enable.`}
                      >
                        <AgentIcon agent={agent.id} className="size-3.5" />
                        <span>{agent.label}</span>
                        {isEnabled ? <Check className="size-3 text-primary ml-0.5" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Server Modal */}
      <AlertDialog.Root open={modalOpen} onOpenChange={setModalOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] transition-opacity duration-150" />
          <AlertDialog.Viewport className="fixed inset-0 z-50 grid place-items-center p-4 overflow-y-auto">
            <AlertDialog.Popup className="dialog-glass w-full max-w-lg overflow-hidden rounded-2xl border border-border text-popover-foreground shadow-2xl transition-[opacity,transform] duration-150">
              <div className="p-6">
                <AlertDialog.Title className="text-base font-semibold tracking-tight">
                  {editingServer ? `Edit MCP Server: ${editingServer}` : "Add MCP Server"}
                </AlertDialog.Title>
                <AlertDialog.Description className="text-xs text-muted-foreground mt-1">
                  Configure command or SSE/HTTP transport settings and enable agents.
                </AlertDialog.Description>

                {formError && (
                  <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {formError}
                  </div>
                )}

                <div className="mt-4 space-y-3.5 text-xs">
                  <div>
                    <label htmlFor="mcp-server-name" className="block font-medium text-foreground mb-1">Server Name</label>
                    <input
                      id="mcp-server-name"
                      type="text"
                      placeholder="e.g. filesystem or github"
                      value={form.name}
                      disabled={!!editingServer || saving}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? "mcp-server-name-error" : undefined}
                      onChange={(e) => {
                        setForm((prev) => ({ ...prev, name: e.target.value }));
                        if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }}
                      className="w-full rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                    />
                    {fieldErrors.name ? (
                      <p id="mcp-server-name-error" className="mt-1 text-xs text-destructive">{fieldErrors.name}</p>
                    ) : null}
                  </div>

                  <div>
                    <span className="block font-medium text-foreground mb-1">Transport Type</span>
                    <div className="flex gap-2" role="group" aria-label="Transport Type">
                      <Button
                        type="button"
                        size="sm"
                        aria-pressed={form.type === "command"}
                        variant={form.type === "command" ? "default" : "outline"}
                        onClick={() => {
                          setForm((prev) => ({ ...prev, type: "command" }));
                          setFieldErrors({});
                        }}
                        className="gap-1.5 flex-1"
                      >
                        <Terminal className="size-3.5" />
                        Stdio Command
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        aria-pressed={form.type === "url"}
                        variant={form.type === "url" ? "default" : "outline"}
                        onClick={() => {
                          setForm((prev) => ({ ...prev, type: "url" }));
                          setFieldErrors({});
                        }}
                        className="gap-1.5 flex-1"
                      >
                        <Globe className="size-3.5" />
                        Remote URL (SSE / HTTP)
                      </Button>
                    </div>
                  </div>

                  {form.type === "command" ? (
                    <>
                      <div>
                        <label htmlFor="mcp-server-command" className="block font-medium text-foreground mb-1">Command</label>
                        <input
                          id="mcp-server-command"
                          type="text"
                          placeholder="e.g. npx or uvx or python3"
                          value={form.command}
                          disabled={saving}
                          aria-invalid={Boolean(fieldErrors.command)}
                          aria-describedby={fieldErrors.command ? "mcp-server-command-error" : undefined}
                          onChange={(e) => {
                            setForm((prev) => ({ ...prev, command: e.target.value }));
                            if (fieldErrors.command) setFieldErrors((prev) => ({ ...prev, command: undefined }));
                          }}
                          className="w-full font-mono rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        {fieldErrors.command ? (
                          <p id="mcp-server-command-error" className="mt-1 text-xs text-destructive">{fieldErrors.command}</p>
                        ) : null}
                      </div>
                      <div>
                        <label htmlFor="mcp-server-args" className="block font-medium text-foreground mb-1">Arguments</label>
                        <input
                          id="mcp-server-args"
                          type="text"
                          placeholder="e.g. -y @modelcontextprotocol/server-filesystem /path/to/dir"
                          value={form.args}
                          disabled={saving}
                          onChange={(e) => setForm((prev) => ({ ...prev, args: e.target.value }))}
                          className="w-full font-mono rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label htmlFor="mcp-server-env" className="block font-medium text-foreground mb-1">Environment JSON</label>
                        <textarea
                          id="mcp-server-env"
                          rows={3}
                          placeholder='{ "API_KEY": "secret" }'
                          value={form.env}
                          disabled={saving}
                          aria-invalid={Boolean(fieldErrors.env)}
                          aria-describedby={fieldErrors.env ? "mcp-server-env-error" : undefined}
                          onChange={(e) => {
                            setForm((prev) => ({ ...prev, env: e.target.value }));
                            if (fieldErrors.env) setFieldErrors((prev) => ({ ...prev, env: undefined }));
                          }}
                          className="w-full font-mono rounded-lg border border-border bg-card/60 p-2.5 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        {fieldErrors.env ? (
                          <p id="mcp-server-env-error" className="mt-1 text-xs text-destructive">{fieldErrors.env}</p>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <div>
                      <label htmlFor="mcp-server-url" className="block font-medium text-foreground mb-1">Server URL</label>
                      <input
                        id="mcp-server-url"
                        type="url"
                        placeholder="e.g. http://localhost:8000/sse"
                        value={form.url}
                        disabled={saving}
                        aria-invalid={Boolean(fieldErrors.url)}
                        aria-describedby={fieldErrors.url ? "mcp-server-url-error" : undefined}
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, url: e.target.value }));
                          if (fieldErrors.url) setFieldErrors((prev) => ({ ...prev, url: undefined }));
                        }}
                        className="w-full font-mono rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {fieldErrors.url ? (
                        <p id="mcp-server-url-error" className="mt-1 text-xs text-destructive">{fieldErrors.url}</p>
                      ) : null}
                    </div>
                  )}

                  <div>
                    <span className="block font-medium text-foreground mb-1.5">Enabled on Agents</span>
                    <div className="flex flex-wrap gap-1.5">
                      {CAPABILITY_AGENTS.map((agent) => {
                        const checked = form.enabledAgents.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => {
                              setForm((prev) => ({
                                ...prev,
                                enabledAgents: checked
                                  ? prev.enabledAgents.filter((a) => a !== agent.id)
                                  : [...prev.enabledAgents, agent.id],
                              }));
                            }}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border cursor-pointer transition-colors duration-150",
                              checked
                                ? "bg-primary/15 text-foreground border-primary"
                                : "bg-muted text-muted-foreground border-border/60 hover:bg-muted/80",
                            )}
                          >
                            <AgentIcon agent={agent.id} className="size-3.5" />
                            <span>{agent.label}</span>
                            {checked ? <Check className="size-3 text-primary" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border/60 bg-muted/30 px-6 py-4">
                <AlertDialog.Close render={<Button size="sm" variant="ghost" disabled={saving} />}>Cancel</AlertDialog.Close>
                <Button size="sm" disabled={saving} onClick={() => void handleSaveServer()}>
                  {saving ? "Saving..." : editingServer ? "Save Changes" : "Add Server"}
                </Button>
              </div>
            </AlertDialog.Popup>
          </AlertDialog.Viewport>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </PageContainer>
  );
}