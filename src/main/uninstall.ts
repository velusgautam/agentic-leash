import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP_NAME, leashDir } from "../shared/constants";
import { writtenBackups } from "./backup";
import { sweepAgentPath } from "./helperInstall";
import { LOGIN_AGENT_LABEL, loginAgentPath } from "./loginItem";

export type LeftoverOptions = { home: string; claudeRoot: string; userData: string; historyDir: string; systemHistory: string };

const ownHistoryFile = (name: string) => /^(history\.db(-wal|-shm|-journal|\.(optimize|backup)-\d+-\d+(-wal|-shm|-journal)?)?|helper\.log(\.1)?)$/.test(name);

function historyFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir);
  const ours = names.filter(ownHistoryFile);
  return [...ours.map((name) => join(dir, name)), ...(ours.length && ours.length === names.length ? [dir] : [])];
}

export function uninstallLeftovers(options: LeftoverOptions): string[] {
  const home = options.home;
  const library = (path: string) => join(home, "Library", path);

  return [
    ...writtenBackups(home),
    leashDir(home),
    options.userData,
    ...(options.historyDir === options.systemHistory ? [] : historyFiles(options.historyDir)),
    sweepAgentPath(home),
    loginAgentPath(home),
    library(`Logs/${APP_NAME}`),
    library(`Caches/${LOGIN_AGENT_LABEL}`),
    library(`Caches/${APP_NAME}`),
    library(`Preferences/${LOGIN_AGENT_LABEL}.plist`),
    library(`Saved Application State/${LOGIN_AGENT_LABEL}.savedState`),
    library(`HTTPStorages/${LOGIN_AGENT_LABEL}`),
  ];
}

export function removeLeftovers(paths: string[]): void {
  for (const path of paths) rmSync(path, { recursive: true, force: true });
}

export function cleanupLegacyHermes(home: string): void {
  const hermesDir = join(home, ".hermes");
  if (!existsSync(hermesDir)) return;

  const configPath = join(hermesDir, "config.yaml");
  try {
    if (existsSync(configPath)) {
      const text = readFileSync(configPath, "utf8");
      if (text.includes("# agentic-leash:start") && text.includes("# agentic-leash:end")) {
        const cleaned = text
          .replace(/^[ \t]*# agentic-leash:start[\s\S]*?^[ \t]*# agentic-leash:end[ \t]*\r?\n?/gm, "")
          .replace(/\n{3,}/g, "\n\n");
        const next = cleaned.trim().length > 0 ? `${cleaned.trimEnd()}\n` : "";
        if (next !== text) writeFileSync(configPath, next);
      }
    }
  } catch {
    /* ignore legacy hermes config cleanup errors */
  }

  try {
    rmSync(join(hermesDir, "agent-hooks", "agentic-leash.sh"), { force: true });
  } catch {
    /* ignore legacy hermes hook script cleanup errors */
  }

  try {
    for (const entry of readdirSync(hermesDir)) {
      if (entry.startsWith("config.yaml.agentic-leash.bak")) {
        rmSync(join(hermesDir, entry), { force: true });
      }
    }
  } catch {
    /* ignore legacy hermes backup cleanup errors */
  }
}
