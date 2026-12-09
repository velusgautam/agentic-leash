import { useEffect, useState, type CSSProperties } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Database, Lock, LockOpen, PanelLeftClose, PanelLeftOpen, RotateCw, Settings, ShieldOff, X } from "lucide-react";
import { ConfirmAction, REVOKE_ALL_EFFECTS } from "~/components/ConfirmAction";
import { AgentIcon, LeashMark } from "~/components/Icons";
import { PageHeaderBannersContext, PageHeaderGlobalActionsContext } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { useAppInfo } from "~/components/useAppInfo";
import { toast, Toaster, toastRevoked } from "~/components/ui/toast";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "~/components/ui/sidebar";
import { visibleAgent } from "../../../shared/setup";
import type { HealthWarning } from "../../../shared/types";
import { WelcomeDialog } from "~/components/WelcomeDialog";
import { formatCap, type StorageWarning } from "../../../shared/storage";
import { useLeashData } from "~/hooks/useLeash";
import { cn } from "~/lib/utils";
import { SetupScreen } from "~/components/SetupScreen";
import { UpdatePill } from "~/components/UpdatePill";
import { useGrantStatus } from "~/components/useGrantStatus";
import { SetupProvider, useSetup } from "~/components/useSetup";
import { AGENT_NAV, MAIN_NAV, SETTINGS_SECTIONS } from "~/nav";

function GlobalActions({
  count,
  lockdown,
}: {
  count: number;
  lockdown: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <Button
        size="sm"
        variant={lockdown ? "destructive" : "outline"}
        className={`group h-8 rounded-lg gap-1.5 px-2.5 text-xs font-medium transition-colors duration-200 ${
          lockdown
            ? "border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-xs"
            : "border-border/70 bg-card/60 text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/10"
        }`}
        onClick={() => {
          if (lockdown) {
            void window.leash.unlock().then(() => toast({ title: "Lockdown ended", description: "Paused grants are active again." }));
          } else {
            void (window.leash.lockdown?.() ?? window.leash.revokeAll()).then(() =>
              toast({ title: "Lockdown enabled", description: "All agent calls are blocked. Active grants are paused until you end lockdown." }),
            );
          }
        }}
        title={lockdown ? "Lockdown is active. Click to end and restore grants." : "Pause active grants and block all agent calls"}
      >
        {lockdown ? (
          <Lock className="size-3.5 text-destructive-foreground animate-pulse motion-reduce:animate-none group-hover:scale-110 transition-transform duration-200" />
        ) : (
          <LockOpen className="size-3.5 text-muted-foreground group-hover:text-destructive group-hover:scale-110 transition-[color,transform] duration-200" />
        )}
        <span>{lockdown ? "Locked down" : "Lockdown"}</span>
      </Button>

      <RevokeAll count={count} />
    </div>
  );
}

function RevokeAll({ count }: { count: number }) {
  return (
    <ConfirmAction
      trigger={
        <Button
          size="sm"
          variant="ghost"
          className="group h-8 rounded-lg border border-border/70 bg-card/60 px-2.5 text-xs text-muted-foreground hover:border-destructive/40 hover:text-destructive hover:bg-destructive/10 disabled:opacity-40 transition-colors duration-200"
          disabled={count === 0}
          title={count === 0 ? "No active grants to revoke" : `Revoke all ${count} grants`}
        >
          <ShieldOff className="size-3.5 text-muted-foreground group-hover:text-destructive group-hover:scale-110 transition-[color,transform] duration-200" />
          <span>Revoke ({count})</span>
        </Button>
      }
      title={`Revoke all ${count} grants?`}
      description="Every agent loses the folder access it has now."
      effects={REVOKE_ALL_EFFECTS}
      confirmLabel="Revoke all"
      onConfirm={() => void (window.leash.revokeGrantsOnly?.() ?? window.leash.revokeAll()).then((result) => toastRevoked(result.revoked))}
    />
  );
}

function StatusPill({
  restart,
  onClearRestart,
}: {
  lockdown?: boolean;
  restart: { name: string; kind: "gui" | "cli"; count: number }[];
  onClearRestart: () => void;
}) {
  if (restart.length) {
    return (
      <div className="no-drag flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 py-1 pr-2 pl-3 text-xs text-amber-700 dark:text-amber-300">
        <RotateCw className="size-3.5 text-amber-500 shrink-0" aria-hidden />
        <span className="font-medium">Restart needed for {restart.map((r) => r.name).join(", ")}</span>
        <ConfirmAction
          trigger={
            <button type="button" className="min-h-8 rounded-lg px-2.5 py-1 text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Restart
            </button>
          }
          title="Restart these agents?"
          description="Unsaved work in them may be lost."
          effects={restart.map((item) =>
            item.kind === "gui"
              ? `Quits ${item.name}. Open it again yourself.`
              : `Stops ${item.count} ${item.name} ${item.count === 1 ? "session" : "sessions"}. Start ${item.count === 1 ? "it" : "them"} again in the terminal${item.name === "Claude" ? " (claude --continue resumes)" : ""}.`,
          )}
          confirmLabel="Restart"
          onConfirm={() => void window.leash.restartAgents().then(onClearRestart)}
        />
        <button
          type="button"
          aria-label="Dismiss restart notice"
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => void window.leash.dismissRestart().then(onClearRestart)}
        >
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  return <div className="min-w-0" />;
}

function LockdownBanner() {
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg border border-destructive/35 bg-destructive/10 py-2 pr-2 pl-3.5 text-sm">
      <Lock className="size-4 shrink-0 text-destructive" aria-hidden />
      <span className="min-w-0 flex-1 text-foreground">Lockdown is on. Every agent tool call is blocked.</span>
      <Button
        size="sm"
        variant="outline"
        className="h-8 rounded-lg border-destructive/40 bg-background/90 px-3 text-xs font-medium text-foreground hover:bg-destructive hover:text-white dark:bg-background/80 dark:hover:bg-destructive dark:hover:text-white transition-colors"
        onClick={() => void window.leash.unlock().then(() => toast({ title: "Lockdown ended" }))}
      >
        End lockdown
      </Button>
    </div>
  );
}

function HealthBanner() {
  const [warning, setWarning] = useState<HealthWarning | null>(null);
  useEffect(() => {
    if (!window.leash.healthWarning) return;
    const load = () => void window.leash.healthWarning().then(setWarning).catch(() => {});
    load();
    const off = window.leash.onHealthWarning ? window.leash.onHealthWarning(setWarning) : undefined;
    const timer = window.setInterval(load, 5000);
    return () => {
      off?.();
      window.clearInterval(timer);
    };
  }, []);
  if (!warning) return null;
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 py-2 pr-2 pl-3.5 text-sm">
      <AlertTriangle className="size-4 shrink-0 text-amber-500" aria-hidden />
      <span className="min-w-0 flex-1">{warning.message}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Dismiss health warning"
        onClick={() => {
          setWarning(null);
          void window.leash.dismissHealthWarning?.();
        }}
      >
        <X />
      </Button>
    </div>
  );
}

type StorageState = { warning: StorageWarning | null; capBytes: number } | null;
const loadWarning = () => window.leash.storageWarning();
const subscribeStorage = (refresh: () => void) => window.leash.onStorage(refresh);

function StorageBanner() {
  const navigate = useNavigate();
  const state: StorageState = useLeashData<StorageState>(loadWarning, subscribeStorage, null, 30_000);
  const warning = state?.warning;
  if (!state || !warning) return null;
  const cap = formatCap(state.capBytes);
  const manage = <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/settings/$section", params: { section: "monitoring" }, hash: "storage" })}>Manage storage</Button>;
  if (!warning.closable) {
    return (
      <div role="status" className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 py-2 pr-2 pl-3.5 text-sm">
        <Database className="size-4 shrink-0 text-destructive" aria-hidden />
        <span className="min-w-0 flex-1">History is at its {cap} limit. The oldest history, including sensitive files, is being deleted. Raise the limit or clean up to stop this.</span>
        {manage}
      </div>
    );
  }
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 py-2 pr-2 pl-3.5 text-sm">
      <Database className="size-4 shrink-0 text-amber-500" aria-hidden />
      <span className="min-w-0 flex-1">History is using {warning.percent}% of its {cap} limit. Automatic cleanup is removing old reads first, then file changes and network activity if needed.</span>
      {manage}
      <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => void window.leash.dismissStorageWarning(warning.step)}>
        <X />
      </Button>
    </div>
  );
}

function SidebarFoldButton({ className }: { className?: string }) {
  const { isMobile, open, openMobile, toggleSidebar } = useSidebar();
  const expanded = isMobile ? openMobile : open;
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      onClick={toggleSidebar}
      aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
      aria-expanded={expanded}
      title={expanded ? "Collapse sidebar" : "Expand sidebar"}
      className={cn("no-drag size-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground", className)}
    >
      {expanded ? <PanelLeftClose className="size-4" aria-hidden /> : <PanelLeftOpen className="size-4" aria-hidden />}
    </Button>
  );
}

function MainNav({ pathname, agents }: { pathname: string; agents: readonly { id: string; label: string }[] }) {
  return (
    <>
      <SidebarGroup className="p-0">
        <SidebarMenu className="gap-1">
          {MAIN_NAV.map(({ to, label, icon: Icon, iconActive, iconHover }) => {
            const active = pathname === to;
            return (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  className="group min-h-9 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto"
                  isActive={active}
                  tooltip={label}
                  render={<Link to={to} />}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0 group-data-[collapsible=icon]:size-5 transition-[color,transform] duration-150 group-hover:scale-105",
                      active ? iconActive : cn("text-muted-foreground", iconHover),
                    )}
                  />
                  <span className={cn("truncate group-data-[collapsible=icon]:hidden transition-colors duration-150 group-hover:text-foreground", active && "font-semibold text-foreground")}>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroup>
      <div className="mx-1 mt-3 border-t border-sidebar-border" role="separator" />
      <SidebarGroup className="p-0">
        <div className="px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground group-data-[collapsible=icon]:hidden">Agents</div>
        <SidebarMenu className="gap-1">
          {agents.map(({ id, label }) => (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton
                className="group min-h-9 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto"
                isActive={pathname === `/agents/${id}`}
                tooltip={label}
                render={<Link to="/agents/$agentId" params={{ agentId: id }} />}
              >
                <div className="flex size-4 shrink-0 items-center justify-center group-data-[collapsible=icon]:size-5 transition-transform duration-200 group-hover:scale-105">
                  <AgentIcon agent={id} />
                </div>
                <span className="truncate group-data-[collapsible=icon]:hidden transition-colors duration-200 group-hover:text-foreground">{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    </>
  );
}

function SettingsNav({ pathname }: { pathname: string }) {
  return (
    <SidebarGroup className="p-0">
      <SidebarMenu className="gap-1">
        <SidebarMenuItem>
          <SidebarMenuButton
            className="group min-h-9 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto"
            tooltip="Back"
            render={<Link to="/dashboard" />}
          >
            <ArrowLeft className="size-4 shrink-0 text-muted-foreground transition-[color,transform] duration-150 group-hover:-translate-x-0.5 group-hover:text-primary group-data-[collapsible=icon]:size-5" />
            <span className="truncate group-data-[collapsible=icon]:hidden transition-colors duration-150 group-hover:text-foreground">Back</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        {SETTINGS_SECTIONS.map(({ id, label, icon: Icon, iconActive, iconHover }) => {
          const active = pathname === `/settings/${id}`;
          return (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton
                className="group min-h-9 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto"
                isActive={active}
                tooltip={label}
                render={<Link to="/settings/$section" params={{ section: id }} />}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0 group-data-[collapsible=icon]:size-5 transition-[color,transform] duration-150 group-hover:scale-105",
                    active ? iconActive : cn("text-muted-foreground", iconHover),
                  )}
                />
                <span className={cn("truncate group-data-[collapsible=icon]:hidden transition-colors duration-150 group-hover:text-foreground", active && "font-semibold text-foreground")}>{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}

export function AppLayout() {
  return (
    <SetupProvider>
      <AppShell />
    </SetupProvider>
  );
}

const TAB_KEYS: Record<string, "/dashboard" | "/live" | "/history" | "/grants" | "/insights" | "/mcp" | "/skills" | "/plugins"> = {
  "1": "/dashboard",
  "2": "/live",
  "3": "/history",
  "4": "/grants",
  "5": "/insights",
  "6": "/mcp",
  "7": "/skills",
  "8": "/plugins",
};

const SIDEBAR_OPEN_STORAGE_KEY = "agentic-leash:sidebar-open";

function readSidebarOpen(): boolean {
  try {
    const saved = localStorage.getItem(SIDEBAR_OPEN_STORAGE_KEY);
    if (saved === "false") return false;
  } catch {
    /* ignore storage errors */
  }
  return true;
}

function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [palette, setPalette] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(readSidebarOpen);
  const [restart, setRestart] = useState<{ name: string; kind: "gui" | "cli"; count: number }[]>([]);
  const [path, setPath] = useState("");
  const { status } = useSetup();
  const grants = useGrantStatus();
  const info = useAppInfo();
  const onSettings = pathname.startsWith("/settings");
  const shownAgents = AGENT_NAV.filter((item) => status?.agents.some((agent) => agent.id === item.id && visibleAgent(agent)));

  const handleSidebarOpenChange = (open: boolean) => {
    setSidebarOpen(open);
    try {
      localStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, String(open));
    } catch {
      /* ignore storage errors */
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette((open) => !open);
      } else if (event.metaKey && !event.shiftKey && !event.altKey && !event.ctrlKey && event.key in TAB_KEYS) {
        event.preventDefault();
        void navigate({ to: TAB_KEYS[event.key] });
      }
    };
    const onOpenPalette = () => setPalette(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("leash:open-palette", onOpenPalette);
    const timer = window.setInterval(() => void window.leash.restartNeeded().then(setRestart), 2000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("leash:open-palette", onOpenPalette);
      window.clearInterval(timer);
    };
  }, [navigate]);
  useEffect(() => {
    document.body.classList.toggle("lockdown-active", grants.lockdown);
    return () => {
      document.body.classList.remove("lockdown-active");
    };
  }, [grants.lockdown]);
  useEffect(() => {
    if (info?.build === "dev" && pathname !== "/approval") document.title = "Agentic Leash (dev)";
  }, [info, pathname]);
  useEffect(() => {
    if (pathname === "/approval") return;
    const go = () => void window.leash.takeNav().then((to) => {
      if (to && typeof to === "string" && to.startsWith("/")) {
        void navigate({ to: to as never });
      }
    });
    go();
    return window.leash.onNavigate(go);
  }, [navigate, pathname]);
  if (pathname === "/approval") return <Outlet />;
  if (!status?.ready) return <SetupScreen />;
  const headerGlobalActions = (
    <div className="flex items-center gap-2.5">
      <SidebarFoldButton className="md:hidden" />
      {onSettings ? null : (
        <>
          <StatusPill
            lockdown={grants.lockdown}
            restart={restart}
            onClearRestart={() => setRestart([])}
          />
          <GlobalActions
            count={grants.count}
            lockdown={grants.lockdown}
          />
        </>
      )}
    </div>
  );
  const headerBanners = (
    <div className="space-y-2 empty:hidden">
      {grants.lockdown ? <LockdownBanner /> : null}
      <HealthBanner />
      <StorageBanner />
    </div>
  );
  return (
    <PageHeaderGlobalActionsContext.Provider value={headerGlobalActions}>
      <PageHeaderBannersContext.Provider value={headerBanners}>
      <SidebarProvider
        className="h-dvh! min-h-0!"
        style={{ "--sidebar-width": "14.75rem", "--sidebar-width-icon": "4rem" } as CSSProperties}
        open={sidebarOpen}
        onOpenChange={handleSidebarOpenChange}
      >
        <Sidebar
          side="left"
          collapsible="icon"
          aria-label={onSettings ? "Settings" : "Navigation"}
        >
          <SidebarHeader className="gap-0 overflow-visible p-0">
            {/* Permanent 36px macOS chrome drag strip (VS Code / Cursor / Linear style) */}
            <div className="drag-region h-9 shrink-0" aria-hidden="true" />
            <div className="drag-region flex h-14 shrink-0 items-center justify-between overflow-visible border-b border-border/60 px-3.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
              <div className="flex min-w-0 items-center gap-2.5 overflow-visible group-data-[collapsible=icon]:justify-center">
                <LeashMark className="size-5 shrink-0" />
                <div className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-foreground">Agentic Leash</span>
                  <span className="text-xs font-medium text-muted-foreground">Beta</span>
                </div>
              </div>
              <SidebarFoldButton className="group-data-[collapsible=icon]:hidden" />
            </div>
          </SidebarHeader>
          <SidebarContent className="px-3 py-3.5 group-data-[collapsible=icon]:px-2">
            <div className="hidden justify-center pb-1 group-data-[collapsible=icon]:flex">
              <SidebarFoldButton />
            </div>
            {onSettings ? <SettingsNav pathname={pathname} /> : <MainNav pathname={pathname} agents={shownAgents} />}
          </SidebarContent>
          {onSettings ? <UpdatePill toastsOnly /> : (
            <SidebarFooter className="gap-2.5 border-t border-sidebar-border px-3 py-3 group-data-[collapsible=icon]:px-2">
              <div
                className="shield-beacon group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-full group-data-[collapsible=icon]:p-0"
                role="status"
                aria-live="polite"
                title={
                  grants.lockdown
                    ? "Lockdown Active · All agent calls blocked"
                    : `${shownAgents.length} ${shownAgents.length === 1 ? "Agent" : "Agents"} Guarded · 100% Local`
                }
              >
                <span className="shield-beacon-dot motion-reduce:animate-none" aria-hidden="true" />
                <div className="min-w-0 flex flex-col group-data-[collapsible=icon]:hidden">
                  <span className="truncate text-xs font-semibold text-foreground">
                    {grants.lockdown
                      ? "Lockdown Active"
                      : `${shownAgents.length} ${shownAgents.length === 1 ? "Agent" : "Agents"} Guarded`}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {grants.lockdown ? "All agent calls blocked" : "0 Leaks · 100% Local"}
                  </span>
                </div>
              </div>
              <SidebarMenu className="gap-1">
                <SidebarMenuItem className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
                  <SidebarMenuButton
                    className="group min-h-9 min-w-0 flex-1 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto"
                    tooltip="Settings"
                    render={<Link to="/settings/$section" params={{ section: "general" }} />}
                  >
                    <Settings className="size-4 shrink-0 text-muted-foreground transition-[color,transform] duration-150 group-hover:scale-105 group-hover:text-primary group-data-[collapsible=icon]:size-5" />
                    <span className="truncate group-data-[collapsible=icon]:hidden transition-colors duration-150 group-hover:text-foreground">Settings</span>
                  </SidebarMenuButton>
                  <span className="group-data-[collapsible=icon]:hidden">
                    <UpdatePill />
                  </span>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarFooter>
          )}
        </Sidebar>
        <SidebarInset className="min-h-0 overflow-hidden">
          <div className="drag-region h-9 shrink-0" aria-hidden="true" />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <Outlet />
          </div>
        </SidebarInset>
      <Dialog.Root open={palette} onOpenChange={setPalette}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-24">
            <Dialog.Popup
              aria-modal="true"
              className="dropdown-glass w-[32rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-border p-3 text-popover-foreground shadow-2xl transition-[opacity,transform] duration-150 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
            >
              <Dialog.Title className="sr-only">Command palette</Dialog.Title>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const target = path.trim();
                  if (target) {
                    void window.leash.createGrant({ agent: "*", path: target, access: "write", ttlSeconds: 3600 }).then(
                      () => toast({ title: "Granted write access", description: `${target} · all agents · 1 hour` }),
                      (error: unknown) => toast({ title: "Couldn't grant access", description: error instanceof Error ? error.message : String(error), tone: "destructive" }),
                    );
                  }
                  setPalette(false);
                }}
              >
                <input
                  aria-label="Grant a folder path or search commands"
                  className="mb-2 h-9 w-full rounded-lg border border-border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Grant a folder path, then press Return"
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  autoFocus
                />
                <div className="flex flex-col gap-0.5">
                  <Button type="submit" variant="ghost" className="min-h-9 justify-start">Grant folder for 1 hour</Button>
                  <Button type="button" variant="ghost" className="min-h-9 justify-start" onClick={() => { setPalette(false); void navigate({ to: "/grants" }); }}>Open Access</Button>
                  <Button type="button" variant="ghost" className="min-h-9 justify-start" onClick={() => { setPalette(false); void navigate({ to: "/agents/$agentId", params: { agentId: "claude-code" } }); }}>Jump to Claude</Button>
                  <ConfirmAction
                    trigger={<Button type="button" variant="ghost-destructive" className="min-h-9 justify-start focus-visible:ring-2 focus-visible:ring-ring">Revoke all</Button>}
                    title="Revoke all grants?"
                    description="Every agent loses the folder access it has now."
                    effects={REVOKE_ALL_EFFECTS}
                    confirmLabel="Revoke all"
                    onConfirm={() => {
                      setPalette(false);
                      void (window.leash.revokeGrantsOnly?.() ?? window.leash.revokeAll()).then((result) => toastRevoked(result.revoked));
                    }}
                  />
                </div>
              </form>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>
      <WelcomeDialog />
      <Toaster />
    </SidebarProvider>
    </PageHeaderBannersContext.Provider>
    </PageHeaderGlobalActionsContext.Provider>
  );
}
