import {
  Activity,
  BarChart3,
  Blocks,
  Bot,
  EyeOff,
  FolderLock,
  History,
  Keyboard,
  LayoutDashboard,
  Palette,
  Radar,
  Scale,
  Server,
  Settings2,
  Sparkles,
  Stethoscope,
} from "lucide-react";

export const MAIN_NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/live", label: "Live", icon: Activity },
  { to: "/history", label: "History", icon: History },
  { to: "/grants", label: "Access", icon: FolderLock },
  { to: "/insights", label: "Insights", icon: BarChart3 },
  { to: "/mcp", label: "MCP", icon: Server },
  { to: "/skills", label: "Skills", icon: Sparkles },
  { to: "/plugins", label: "Plugins", icon: Blocks },
] as const;

export const AGENT_NAV = [
  { id: "claude-code", label: "Claude" },
  { id: "cursor", label: "Cursor" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini CLI" },
  { id: "antigravity", label: "Antigravity" },
] as const;

export const SETTINGS_SECTIONS = [
  { id: "general", label: "General", icon: Settings2 },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "monitoring", label: "Monitoring & storage", icon: Radar },
  { id: "ignored", label: "Hidden from history", icon: EyeOff },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "keybindings", label: "Keybindings", icon: Keyboard },
  { id: "diagnostics", label: "Diagnostics", icon: Stethoscope },
  { id: "licenses", label: "Licenses", icon: Scale },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];
