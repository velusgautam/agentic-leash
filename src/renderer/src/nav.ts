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
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, iconActive: "text-primary", iconHover: "group-hover:text-primary" },
  { to: "/live", label: "Live", icon: Activity, iconActive: "text-success", iconHover: "group-hover:text-success" },
  { to: "/history", label: "History", icon: History, iconActive: "text-info", iconHover: "group-hover:text-info" },
  { to: "/grants", label: "Access", icon: FolderLock, iconActive: "text-warning", iconHover: "group-hover:text-warning" },
  { to: "/insights", label: "Insights", icon: BarChart3, iconActive: "text-[#6866A3] dark:text-[#A09ED6]", iconHover: "group-hover:text-[#6866A3] dark:group-hover:text-[#A09ED6]" },
  { to: "/mcp", label: "MCP", icon: Server, iconActive: "text-[#2E7B78] dark:text-[#6FB8B5]", iconHover: "group-hover:text-[#2E7B78] dark:group-hover:text-[#6FB8B5]" },
  { to: "/skills", label: "Skills", icon: Sparkles, iconActive: "text-warning", iconHover: "group-hover:text-warning" },
  { to: "/plugins", label: "Plugins", icon: Blocks, iconActive: "text-[#A35A52] dark:text-[#D58C84]", iconHover: "group-hover:text-[#A35A52] dark:group-hover:text-[#D58C84]" },
] as const;

export const AGENT_NAV = [
  { id: "claude-code", label: "Claude" },
  { id: "cursor", label: "Cursor" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini CLI" },
  { id: "antigravity", label: "Antigravity" },
] as const;

export const SETTINGS_SECTIONS = [
  { id: "general", label: "General", icon: Settings2, iconActive: "text-primary", iconHover: "group-hover:text-primary" },
  { id: "agents", label: "Agents", icon: Bot, iconActive: "text-success", iconHover: "group-hover:text-success" },
  { id: "monitoring", label: "Monitoring & storage", icon: Radar, iconActive: "text-info", iconHover: "group-hover:text-info" },
  { id: "ignored", label: "Hidden from history", icon: EyeOff, iconActive: "text-warning", iconHover: "group-hover:text-warning" },
  { id: "appearance", label: "Appearance", icon: Palette, iconActive: "text-[#6866A3] dark:text-[#A09ED6]", iconHover: "group-hover:text-[#6866A3] dark:group-hover:text-[#A09ED6]" },
  { id: "keybindings", label: "Keybindings", icon: Keyboard, iconActive: "text-[#2E7B78] dark:text-[#6FB8B5]", iconHover: "group-hover:text-[#2E7B78] dark:group-hover:text-[#6FB8B5]" },
  { id: "diagnostics", label: "Diagnostics", icon: Stethoscope, iconActive: "text-destructive", iconHover: "group-hover:text-destructive" },
  { id: "licenses", label: "Licenses", icon: Scale, iconActive: "text-info", iconHover: "group-hover:text-info" },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];
