import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import {
  Activity,
  Check,
  ChevronDown,
  ExternalLink,
  FileCode,
  Layers,
  Package,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { AgentId, SkillItem } from "../../../shared/types";
import { ConfirmAction } from "~/components/ConfirmAction";
import { AgentIcon } from "~/components/Icons";
import { PageContainer, PageHeader } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Pill } from "~/components/ui/pill";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPopup,
  SheetTitle,
} from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { AgentFilterBar, CAPABILITY_AGENTS } from "./mcp";

type SkillFilter = "all" | "standalone" | "bundled";
type SkillSort = "usage" | "name";

let cachedSkills: SkillItem[] | null = null;

function formatUsageTooltip(skill: SkillItem, agent: AgentId | "all", agentLabel: string): string {
  const entries = Object.entries(skill.usageByAgent ?? {}).filter(([, count]) => count > 0);
  if (entries.length === 0) {
    return agent === "all" ? "No recorded skill calls yet" : `No recorded skill calls for ${agentLabel}`;
  }
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([id, count]) => {
      const label = CAPABILITY_AGENTS.find((a) => a.id === id)?.label ?? id;
      return `${label}: ${count}`;
    })
    .join(" · ");
}

interface AddSkillForm {
  id: string;
  name: string;
  description: string;
  content: string;
  enabledAgents: AgentId[];
  idManuallyEdited?: boolean;
}

const DEFAULT_SKILL_TEMPLATE = `---
name: my-new-skill
description: Brief summary of what this skill does and when an agent should use it.
---

# Instructions

1. Describe the steps and context the agent should follow.
2. Provide rules, tips, and examples.
`;

const INITIAL_ADD_FORM: AddSkillForm = {
  id: "",
  name: "",
  description: "",
  content: DEFAULT_SKILL_TEMPLATE,
  enabledAgents: ["claude-code", "antigravity", "cursor", "codex", "gemini"],
  idManuallyEdited: false,
};

export function SkillsPage() {
  const navigate = useNavigate();
  const [skills, setSkills] = useState<SkillItem[]>(() => cachedSkills ?? []);
  const [loading, setLoading] = useState(() => cachedSkills === null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SkillFilter>("all");
  const [selectedAgent, setSelectedAgent] = useState<AgentId | "all">("all");
  const [sortBy, setSortBy] = useState<SkillSort | null>(null);

  // Slide-over right panel state
  const [selectedSkill, setSelectedSkill] = useState<SkillItem | null>(null);
  const [editorAgent, setEditorAgent] = useState<AgentId | "global">("global");
  const [editorContent, setEditorContent] = useState("");
  const [editorOriginalContent, setEditorOriginalContent] = useState("");
  const [editorLoading, setEditorLoading] = useState(false);
  const [savingContent, setSavingContent] = useState(false);
  const [overrideMenuOpen, setOverrideMenuOpen] = useState(false);
  const overrideMenuRef = useRef<HTMLDivElement | null>(null);

  // Add custom skill modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addForm, setAddForm] = useState<AddSkillForm>(INITIAL_ADD_FORM);
  const [addError, setAddError] = useState("");
  const [addFieldErrors, setAddFieldErrors] = useState<{ name?: string; id?: string }>({});
  const [addingSkill, setAddingSkill] = useState(false);

  const loadSkills = async () => {
    try {
      const data = await window.leash.listSkills();
      const list = data ?? [];
      cachedSkills = list;
      setSkills(list);
      // Refresh selectedSkill if panel is open
      setSelectedSkill((prev) => (prev ? (list.find((s) => s.id === prev.id) ?? prev) : null));
    } catch (err) {
      toast({
        title: "Failed to load skills",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  };

  const goToPlugin = (pluginName: string) => {
    if (!pluginName) return;
    setSelectedSkill(null);
    void navigate({ to: "/plugins", search: { focus: pluginName } as never });
  };

  useEffect(() => {
    void loadSkills();
  }, []);

  useEffect(() => {
    if (!overrideMenuOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (overrideMenuRef.current && !overrideMenuRef.current.contains(event.target as Node)) {
        setOverrideMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOverrideMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [overrideMenuOpen]);

  // When a skill card is selected, load its content
  const openSkillDetail = async (skill: SkillItem, agentContext: AgentId | "global" = "global") => {
    setSelectedSkill(skill);
    setEditorAgent(agentContext);
    setEditorLoading(true);
    try {
      const targetAgent = agentContext === "global" ? undefined : agentContext;
      const text = await window.leash.getSkillContent(skill.id, targetAgent);
      setEditorContent(text);
      setEditorOriginalContent(text);
    } catch (err) {
      toast({
        title: "Failed to read skill content",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setEditorLoading(false);
    }
  };

  const handleAgentContextSwitch = async (agentContext: AgentId | "global") => {
    if (!selectedSkill) return;
    setEditorAgent(agentContext);
    setEditorLoading(true);
    try {
      const targetAgent = agentContext === "global" ? undefined : agentContext;
      const text = await window.leash.getSkillContent(selectedSkill.id, targetAgent);
      setEditorContent(text);
      setEditorOriginalContent(text);
    } catch (err) {
      toast({
        title: "Failed to load override content",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setEditorLoading(false);
    }
  };

  const handleSaveContent = async () => {
    if (!selectedSkill) return;
    setSavingContent(true);
    try {
      const targetAgent = editorAgent === "global" ? undefined : editorAgent;
      await window.leash.saveSkillContent(selectedSkill.id, editorContent, targetAgent);
      setEditorOriginalContent(editorContent);
      toast({
        title: "Skill saved",
        description: `Updated ${selectedSkill.name}${targetAgent ? ` for ${targetAgent}` : ""}`,
      });
      await loadSkills();
    } catch (err) {
      toast({
        title: "Failed to save skill",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingContent(false);
    }
  };

  const handleCreateOverride = async (agentId: AgentId) => {
    if (!selectedSkill) return;
    try {
      await window.leash.overrideSkillForAgent(selectedSkill.id, agentId);
      toast({
        title: "Agent override created",
        description: `Created dedicated ${agentId} copy of ${selectedSkill.name}`,
      });
      await loadSkills();
      await handleAgentContextSwitch(agentId);
    } catch (err) {
      toast({
        title: "Error creating override",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleResetOverride = async (skillId: string, agentId: AgentId) => {
    try {
      await window.leash.resetSkillOverride(skillId, agentId);
      toast({
        title: "Reset override to global",
        description: `Removed specific override for ${agentId}`,
      });
      await loadSkills();
      if (editorAgent === agentId) {
        await handleAgentContextSwitch("global");
      }
    } catch (err) {
      toast({
        title: "Failed to reset override",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleToggleAgent = async (skillId: string, agentId: AgentId, currentEnabled: boolean) => {
    try {
      // Optimistic update
      setSkills((prev) => {
        const next = prev.map((s) => {
          if (s.id !== skillId) return s;
          const agents = s.enabledAgents.filter((a) => a !== agentId);
          if (!currentEnabled) agents.push(agentId);
          return { ...s, enabledAgents: agents };
        });
        cachedSkills = next;
        return next;
      });
      await window.leash.toggleSkillForAgent(skillId, agentId, !currentEnabled);
    } catch (err) {
      await loadSkills();
      toast({
        title: "Failed to toggle agent for skill",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDeleteSkill = async (skillId: string) => {
    try {
      const res = await window.leash.deleteSkill(skillId);
      if (res && !res.ok) {
        toast({
          title: "Cannot delete skill",
          description: res.error || "Failed to delete skill",
        });
        return;
      }
      toast({
        title: "Skill deleted",
        description: `Removed skill ${skillId}`,
      });
      setSelectedSkill(null);
      await loadSkills();
    } catch (err) {
      toast({
        title: "Error deleting skill",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleAddCustomSkill = async () => {
    const trimmedName = addForm.name.trim();
    const id = addForm.id.trim() || trimmedName.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    const nextFieldErrors: { name?: string; id?: string } = {};
    if (!trimmedName) {
      nextFieldErrors.name = "Skill name is required";
    }
    if (!id) {
      nextFieldErrors.id = "Skill ID is required";
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setAddFieldErrors(nextFieldErrors);
      setAddError("");
      return;
    }

    setAddFieldErrors({});
    setAddError("");
    setAddingSkill(true);
    try {
      let finalContent = addForm.content;
      const desc = addForm.description.trim();
      if (finalContent.startsWith("---")) {
        finalContent = finalContent.replace(/^---\r?\n([\s\S]*?)\r?\n---/, (_match, fm: string) => {
          let updatedFm = fm;
          if (/^name:\s*.*$/m.test(updatedFm)) {
            updatedFm = updatedFm.replace(/^name:\s*.*$/m, `name: "${trimmedName}"`);
          } else {
            updatedFm = `name: "${trimmedName}"\n` + updatedFm;
          }
          if (desc) {
            if (/^description:\s*.*$/m.test(updatedFm)) {
              updatedFm = updatedFm.replace(/^description:\s*.*$/m, `description: "${desc}"`);
            } else {
              updatedFm = updatedFm + `\ndescription: "${desc}"`;
            }
          }
          return `---\n${updatedFm.trim()}\n---`;
        });
      } else {
        finalContent = `---\nname: "${trimmedName}"\ndescription: "${desc}"\n---\n\n${finalContent}`;
      }

      await window.leash.saveSkillContent(id, finalContent);
      // Toggle for agents
      for (const agent of addForm.enabledAgents) {
        await window.leash.toggleSkillForAgent(id, agent, true);
      }
      toast({
        title: "Custom skill created",
        description: `Saved skill "${trimmedName}"`,
      });
      setAddModalOpen(false);
      setAddForm(INITIAL_ADD_FORM);
      await loadSkills();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingSkill(false);
    }
  };

  const countsByAgent = useMemo(() => {
    const counts: Partial<Record<AgentId, number>> = {};
    for (const agent of CAPABILITY_AGENTS) {
      counts[agent.id] = skills.filter((s) => s.enabledAgents.includes(agent.id)).length;
    }
    return counts;
  }, [skills]);

  const agentScopedSkills = useMemo(() => {
    if (selectedAgent === "all") return skills;
    return skills.filter((s) => s.enabledAgents.includes(selectedAgent));
  }, [skills, selectedAgent]);

  const effectiveSort: SkillSort =
    sortBy ?? (skills.some((s) => (s.usageCount ?? 0) > 0) ? "usage" : "name");

  const getDisplayedUsage = (skill: SkillItem) =>
    selectedAgent === "all"
      ? (skill.usageCount ?? 0)
      : (skill.usageByAgent?.[selectedAgent] ?? 0);

  const filteredSkills = useMemo(() => {
    let result = agentScopedSkills;
    if (filter === "standalone") {
      result = result.filter((s) => !s.isPlugin);
    } else if (filter === "bundled") {
      result = result.filter((s) => s.isPlugin);
    }

    const q = search.toLowerCase().trim();
    if (q) {
      result = result.filter((s) => {
        return (
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          (s.pluginName && s.pluginName.toLowerCase().includes(q)) ||
          s.id.toLowerCase().includes(q)
        );
      });
    }

    return [...result].sort((a, b) => {
      if (effectiveSort === "usage") {
        const diff = getDisplayedUsage(b) - getDisplayedUsage(a);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    });
  }, [agentScopedSkills, filter, search, effectiveSort, selectedAgent]);

  const totalCalls = useMemo(
    () => filteredSkills.reduce((sum, s) => sum + getDisplayedUsage(s), 0),
    [filteredSkills, selectedAgent],
  );

  const hasFilter = Boolean(search.trim()) || selectedAgent !== "all" || filter !== "all";
  const selectedAgentLabel = CAPABILITY_AGENTS.find((a) => a.id === selectedAgent)?.label ?? selectedAgent;

  return (
    <PageContainer>
      {/* Header */}
      <PageHeader
        title="Skills Hub"
        subtitle="Manage reusable agent skills, explore bundled plugin packages, and configure per-agent overrides."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setAddForm(INITIAL_ADD_FORM);
              setAddError("");
              setAddFieldErrors({});
              setAddModalOpen(true);
            }}
            className="gap-1.5 h-8 rounded-lg text-xs font-medium"
          >
            <Plus className="size-3.5" />
            Add Custom Skill
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <AgentFilterBar
          selectedAgent={selectedAgent}
          onSelectAgent={setSelectedAgent}
          totalCount={skills.length}
          countsByAgent={countsByAgent}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-52">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              aria-label="Search skills"
              placeholder="Search skills..."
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

          {/* Filter Pills */}
          <div
            role="group"
            aria-label="Filter skills"
            className="segmented-track inline-flex flex-wrap items-center gap-0.5 p-1 min-h-9"
          >
            <button
              type="button"
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
                filter === "all" ? "bg-accent font-medium text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              All ({agentScopedSkills.length})
            </button>
            <button
              type="button"
              aria-pressed={filter === "standalone"}
              onClick={() => setFilter("standalone")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
                filter === "standalone" ? "bg-accent font-medium text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Standalone ({agentScopedSkills.filter((s) => !s.isPlugin).length})
            </button>
            <button
              type="button"
              aria-pressed={filter === "bundled"}
              onClick={() => setFilter("bundled")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
                filter === "bundled" ? "bg-accent font-medium text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Bundled ({agentScopedSkills.filter((s) => s.isPlugin).length})
            </button>
          </div>

          <Pill
            tone={totalCalls > 0 ? "emerald" : "subtle"}
            className="h-8 rounded-lg px-2.5 text-xs tabular-nums"
            title={
              selectedAgent === "all"
                ? "Total recorded skill calls across displayed skills"
                : `Total recorded skill calls for ${selectedAgentLabel}`
            }
          >
            <Activity className="size-3" />
            <span>
              {totalCalls} {totalCalls === 1 ? "total call" : "total calls"}
            </span>
          </Pill>

          <div
            role="group"
            aria-label="Sort skills"
            className="segmented-track inline-flex flex-wrap items-center gap-0.5 p-1 min-h-9"
          >
            <button
              type="button"
              aria-pressed={effectiveSort === "usage"}
              onClick={() => setSortBy("usage")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
                effectiveSort === "usage"
                  ? "bg-accent font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Most used
            </button>
            <button
              type="button"
              aria-pressed={effectiveSort === "name"}
              onClick={() => setSortBy("name")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors cursor-pointer",
                effectiveSort === "name"
                  ? "bg-accent font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Name A–Z
            </button>
          </div>
        </div>
      </div>

      {/* Grid of Skill Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-label="Loading skills">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-48 animate-pulse rounded-2xl border border-border/60 bg-card/50 p-5" />
          ))}
        </div>
      ) : filteredSkills.length === 0 ? (
        <Empty className="rounded-xl border border-dashed border-border/80 p-8">
          <EmptyHeader>
            <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500">
              <Sparkles className="size-6" />
            </div>
            <EmptyTitle>{hasFilter ? "No matching skills" : "No skills available"}</EmptyTitle>
            <EmptyDescription>
              {hasFilter
                ? selectedAgent !== "all" && !search.trim()
                  ? `No skills are currently enabled for ${selectedAgentLabel}.`
                  : "No skills matched your current filters."
                : "Create custom skills or install plugins to equip your agents with workflows and patterns."}
            </EmptyDescription>
          </EmptyHeader>
          {hasFilter ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedAgent("all");
                setFilter("all");
                setSearch("");
              }}
              className="mt-4"
            >
              Show all skills
            </Button>
          ) : null}
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredSkills.map((skill) => {
            const hasOverrides = skill.isOverriddenFor && skill.isOverriddenFor.length > 0;
            const displayedUsage = getDisplayedUsage(skill);
            return (
              <div
                key={skill.id}
                className="neu-card group relative flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  {/* Badges row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1.5">
                      {skill.isPlugin ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (skill.pluginName) goToPlugin(skill.pluginName);
                          }}
                          title="Click to manage or remove this plugin"
                          className="cursor-pointer rounded-md transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pill tone="violet" className="text-xs">
                            <Package className="size-3" />
                            Plugin: {skill.pluginName || "Bundled"}
                          </Pill>
                        </button>
                      ) : (
                        <Pill tone="amber" className="text-xs">
                          <FileCode className="size-3" />
                          Standalone
                        </Pill>
                      )}
                    </div>
                    <Pill
                      tone={displayedUsage > 0 ? "emerald" : "subtle"}
                      className="text-xs tabular-nums"
                      title={formatUsageTooltip(skill, selectedAgent, selectedAgentLabel)}
                    >
                      <Activity className="size-3" />
                      {displayedUsage} {displayedUsage === 1 ? "call" : "calls"}
                    </Pill>
                  </div>

                  {/* Title & Description (semantic button to inspect) */}
                  <button
                    type="button"
                    onClick={() => void openSkillDetail(skill)}
                    className="flex w-full items-start gap-3 text-left cursor-pointer rounded-xl transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className={cn("icon-medallion icon-medallion-sm shrink-0 mt-0.5", skill.isPlugin ? "icon-medallion-accent" : "icon-medallion-warn")} aria-hidden>
                      {skill.isPlugin ? <Sparkles className="size-4" /> : <FileCode className="size-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold tracking-tight text-foreground flex items-center justify-between gap-2">
                        <span className="truncate">{skill.name}</span>
                        <ExternalLink className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" />
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {skill.description || "No description provided."}
                      </p>
                    </div>
                  </button>

                  {/* Overridden indicators */}
                  {hasOverrides && (
                    <div className="mt-3 rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                      <div className="font-medium flex items-center gap-1">
                        <Layers className="size-3.5" />
                        Overridden for:
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {skill.isOverriddenFor!.map((agentId) => (
                          <span
                            key={agentId}
                            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/20 pl-2 pr-0.5 py-0.5 text-xs"
                          >
                            <AgentIcon agent={agentId} className="size-3.5" />
                            <span>{agentId}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleResetOverride(skill.id, agentId);
                              }}
                              aria-label={`Reset ${agentId} override to global`}
                              title="Reset override to global version"
                              className="inline-flex size-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <RotateCcw className="size-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Per-agent toggle pills */}
                <div className="mt-4 pt-3.5 border-t border-border/50">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground mb-2">
                    <span>Agent Access</span>
                    <div className="flex items-center gap-2.5">
                      {skill.isPlugin && skill.pluginName ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            goToPlugin(skill.pluginName!);
                          }}
                          className="text-primary hover:underline cursor-pointer"
                          title={`Manage or remove plugin "${skill.pluginName}"`}
                        >
                          Manage plugin →
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void openSkillDetail(skill)}
                        className="text-primary hover:underline cursor-pointer"
                      >
                        Inspect SKILL.md
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CAPABILITY_AGENTS.map((agent) => {
                      const isEnabled = skill.enabledAgents.includes(agent.id);
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          aria-pressed={isEnabled}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleAgent(skill.id, agent.id, isEnabled);
                          }}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors duration-150 cursor-pointer",
                            isEnabled
                              ? "bg-primary/15 text-foreground border-primary hover:bg-primary/25"
                              : "bg-muted/40 text-muted-foreground border-border/60 hover:bg-muted/70 hover:text-foreground",
                          )}
                          title={isEnabled ? `Enabled for ${agent.label}. Click to disable.` : `Disabled for ${agent.label}. Click to enable.`}
                        >
                          <AgentIcon agent={agent.id} className="size-3.5" />
                          <span>{agent.label}</span>
                          {isEnabled ? <Check className="size-3 text-primary" /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Slide-over Right Sidebar Panel for SKILL.md */}
      <Sheet open={!!selectedSkill} onOpenChange={(open) => !open && setSelectedSkill(null)}>
        <SheetPopup side="right" className="w-[calc(100%-2rem)] sm:max-w-2xl border-s border-border">
          {selectedSkill && (
            <div className="flex h-full flex-col">
              <SheetHeader className="border-b border-border/60 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SheetTitle className="text-lg font-semibold tracking-tight">{selectedSkill.name}</SheetTitle>
                      {selectedSkill.isPlugin ? (
                        <Pill tone="violet" className="text-xs">
                          {selectedSkill.pluginName || "Bundled Plugin"}
                        </Pill>
                      ) : (
                        <Pill tone="amber" className="text-xs">Standalone</Pill>
                      )}
                      {(() => {
                        const sheetUsage = getDisplayedUsage(selectedSkill);
                        return (
                          <Pill
                            tone={sheetUsage > 0 ? "emerald" : "subtle"}
                            className="text-xs tabular-nums"
                            title={formatUsageTooltip(selectedSkill, selectedAgent, selectedAgentLabel)}
                          >
                            <Activity className="size-3" />
                            {sheetUsage} {sheetUsage === 1 ? "call" : "calls"}
                          </Pill>
                        );
                      })()}
                    </div>
                    <SheetDescription className="mt-1 text-xs text-muted-foreground">
                      {selectedSkill.description}
                    </SheetDescription>
                  </div>
                </div>

                {/* Sub-header controls: Agent Variant context and Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Editing variant:</span>
                    <div role="tablist" aria-label="Skill variants" className="flex rounded-md border border-border bg-card/60 p-0.5">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editorAgent === "global"}
                        onClick={() => void handleAgentContextSwitch("global")}
                        className={cn(
                          "rounded px-2 py-0.5 text-xs font-medium transition-colors",
                          editorAgent === "global"
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Global
                      </button>
                      {selectedSkill.isOverriddenFor?.map((agentId) => (
                        <button
                          key={agentId}
                          type="button"
                          role="tab"
                          aria-selected={editorAgent === agentId}
                          onClick={() => void handleAgentContextSwitch(agentId)}
                          className={cn(
                            "flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors",
                            editorAgent === agentId
                              ? "bg-amber-600 text-white"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <AgentIcon agent={agentId} className="size-3" />
                          <span>{agentId}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Create Override Dropdown (click-triggered) */}
                  <div className="flex items-center gap-1.5">
                    {CAPABILITY_AGENTS.filter(
                      (a) => !selectedSkill.isOverriddenFor?.includes(a.id),
                    ).length > 0 && (
                      <div ref={overrideMenuRef} className="relative">
                        <Button
                          size="sm"
                          variant="outline"
                          type="button"
                          aria-haspopup="menu"
                          aria-expanded={overrideMenuOpen}
                          onClick={() => setOverrideMenuOpen((prev) => !prev)}
                          className="h-8 text-xs gap-1"
                        >
                          <Layers className="size-3" />
                          Create Override
                          <ChevronDown className="size-3 ml-0.5" />
                        </Button>
                        <div
                          role="menu"
                          aria-label="Create override for agent"
                          className={cn(
                            "dropdown-glass absolute right-0 top-9 z-50 flex-col gap-0.5 w-48 rounded-lg border border-border p-1 shadow-lg bg-popover",
                            overrideMenuOpen ? "flex" : "hidden",
                          )}
                        >
                          <div className="px-2 py-1 text-xs text-muted-foreground">Detach agent to custom variant:</div>
                          {CAPABILITY_AGENTS.filter(
                            (a) => !selectedSkill.isOverriddenFor?.includes(a.id),
                          ).map((agent) => (
                            <button
                              key={agent.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOverrideMenuOpen(false);
                                void handleCreateOverride(agent.id);
                              }}
                              className="flex items-center gap-2 rounded px-2 py-1.5 text-xs text-foreground hover:bg-accent cursor-pointer text-left"
                            >
                              <AgentIcon agent={agent.id} className="size-3.5" />
                              <span>{agent.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {editorAgent !== "global" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1 text-amber-600 hover:text-amber-700"
                        onClick={() => void handleResetOverride(selectedSkill.id, editorAgent as AgentId)}
                      >
                        <RotateCcw className="size-3" />
                        Reset Variant to Global
                      </Button>
                    )}
                  </div>
                </div>
              </SheetHeader>

              {/* Editor body */}
              <div className="flex flex-1 flex-col overflow-hidden p-5">
                <div className="flex items-center justify-between pb-2 text-xs text-muted-foreground">
                  <label htmlFor="skill-editor-content" className="font-mono text-xs truncate">
                    {selectedSkill.path}
                  </label>
                  {editorContent !== editorOriginalContent && (
                    <span className="text-amber-500 font-medium text-xs">Unsaved modifications</span>
                  )}
                </div>

                {editorLoading ? (
                  <div className="flex-1 animate-pulse rounded-xl border border-border/60 bg-card/50 p-4" aria-label="Loading SKILL.md" />
                ) : (
                  <textarea
                    id="skill-editor-content"
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    placeholder="Enter markdown skill prompt instructions here..."
                    className="neu-well flex-1 w-full resize-none font-mono text-xs rounded-xl p-4 leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring overflow-y-auto"
                    spellCheck={false}
                  />
                )}
              </div>

              {/* Panel Footer */}
              <div className="flex items-center justify-between border-t border-border/60 bg-muted/30 p-4">
                <div>
                  {selectedSkill.isPlugin ? (
                    <Button
                      size="sm"
                      variant="destructive-outline"
                      className="gap-1.5 text-xs h-8"
                      onClick={() => goToPlugin(selectedSkill.pluginName || "")}
                    >
                      <Package className="size-3.5" />
                      Manage Plugin to Remove ({selectedSkill.pluginName})
                    </Button>
                  ) : (
                    <ConfirmAction
                      trigger={
                        <Button size="sm" variant="destructive-outline" className="gap-1.5 text-xs h-8">
                          <Trash2 className="size-3.5" />
                          Delete Skill
                        </Button>
                      }
                      title={`Delete skill "${selectedSkill.name}"?`}
                      description="This will permanently delete this standalone skill file from disk."
                      effects={["Deletes SKILL.md from your local skills directory.", "AI agents will no longer have access to this skill."]}
                      confirmLabel="Delete Skill"
                      onConfirm={() => void handleDeleteSkill(selectedSkill.id)}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedSkill(null)}
                    className="h-8 text-xs"
                  >
                    Close
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void handleSaveContent()}
                    disabled={savingContent || editorContent === editorOriginalContent}
                    className="gap-1.5 h-8 text-xs font-medium"
                  >
                    <Save className="size-3.5" />
                    {savingContent ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SheetPopup>
      </Sheet>

      {/* Add Custom Skill Modal */}
      <AlertDialog.Root open={addModalOpen} onOpenChange={setAddModalOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] transition-opacity duration-150" />
          <AlertDialog.Viewport className="fixed inset-0 z-50 grid place-items-center p-4 overflow-y-auto">
            <AlertDialog.Popup className="dialog-glass w-full max-w-xl overflow-hidden rounded-2xl border border-border text-popover-foreground shadow-2xl transition-[opacity,transform] duration-150">
              <div className="p-6">
                <AlertDialog.Title className="text-base font-semibold tracking-tight">
                  Add Custom Skill
                </AlertDialog.Title>
                <AlertDialog.Description className="text-xs text-muted-foreground mt-1">
                  Define a standalone skill with custom markdown instructions and guidelines.
                </AlertDialog.Description>

                {addError && (
                  <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {addError}
                  </div>
                )}

                <div className="mt-4 space-y-3.5 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="add-skill-name" className="block font-medium text-foreground mb-1">Skill Name</label>
                      <input
                        id="add-skill-name"
                        type="text"
                        placeholder="e.g. Code Review Assistant"
                        value={addForm.name}
                        disabled={addingSkill}
                        aria-invalid={Boolean(addFieldErrors.name)}
                        aria-describedby={addFieldErrors.name ? "add-skill-name-error" : undefined}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAddForm((prev) => ({
                            ...prev,
                            name: val,
                            id: prev.idManuallyEdited
                              ? prev.id
                              : val.toLowerCase().trim().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, ""),
                          }));
                          if (addFieldErrors.name) setAddFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }}
                        className="w-full rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {addFieldErrors.name ? (
                        <p id="add-skill-name-error" className="mt-1 text-xs text-destructive">{addFieldErrors.name}</p>
                      ) : null}
                    </div>
                    <div>
                      <label htmlFor="add-skill-id" className="block font-medium text-foreground mb-1">Skill ID (slug)</label>
                      <input
                        id="add-skill-id"
                        type="text"
                        placeholder="e.g. code-review-assistant"
                        value={addForm.id}
                        disabled={addingSkill}
                        aria-invalid={Boolean(addFieldErrors.id)}
                        aria-describedby={addFieldErrors.id ? "add-skill-id-error" : undefined}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAddForm((prev) => ({
                            ...prev,
                            id: val,
                            idManuallyEdited: val.trim().length > 0,
                          }));
                          if (addFieldErrors.id) setAddFieldErrors((prev) => ({ ...prev, id: undefined }));
                        }}
                        className="w-full font-mono rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {addFieldErrors.id ? (
                        <p id="add-skill-id-error" className="mt-1 text-xs text-destructive">{addFieldErrors.id}</p>
                      ) : null}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="add-skill-desc" className="block font-medium text-foreground mb-1">Description</label>
                    <input
                      id="add-skill-desc"
                      type="text"
                      placeholder="Brief description of what this skill does"
                      value={addForm.description}
                      disabled={addingSkill}
                      onChange={(e) => setAddForm((prev) => ({ ...prev, description: e.target.value }))}
                      className="w-full rounded-lg border border-border bg-card/60 px-3 py-2 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <div>
                    <label htmlFor="add-skill-content" className="block font-medium text-foreground mb-1">SKILL.md Content</label>
                    <textarea
                      id="add-skill-content"
                      rows={8}
                      value={addForm.content}
                      disabled={addingSkill}
                      onChange={(e) => setAddForm((prev) => ({ ...prev, content: e.target.value }))}
                      className="w-full font-mono rounded-lg border border-border bg-card/60 p-2.5 text-xs leading-relaxed placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <div>
                    <span className="block font-medium text-foreground mb-1.5">Initial Enabled Agents</span>
                    <div className="flex flex-wrap gap-1.5">
                      {CAPABILITY_AGENTS.map((agent) => {
                        const checked = addForm.enabledAgents.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => {
                              setAddForm((prev) => ({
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
                <AlertDialog.Close render={<Button size="sm" variant="ghost" disabled={addingSkill} />}>Cancel</AlertDialog.Close>
                <Button size="sm" disabled={addingSkill} onClick={() => void handleAddCustomSkill()}>
                  {addingSkill ? "Creating..." : "Create Skill"}
                </Button>
              </div>
            </AlertDialog.Popup>
          </AlertDialog.Viewport>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </PageContainer>
  );
}