import { mkdirSync, mkdtempSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, type ElectronApplication } from "@playwright/test";

export function launch(args: string[] = [], env: Record<string, string> = {}): Promise<ElectronApplication> {
  const home = env.AGENTIC_LEASH_HOME || mkdtempSync(join(tmpdir(), "al-home-"));
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(join(home, ".cursor"), { recursive: true });
  return electron.launch({
    args: [".", ...args],
    env: { ...process.env, AGENTIC_LEASH_USER_DATA: mkdtempSync(join(tmpdir(), "al-e2e-")), AGENTIC_LEASH_HOME: home, AGENTIC_LEASH_HISTORY_DIR: mkdtempSync(join(tmpdir(), "al-history-")), AGENTIC_LEASH_SKIP_SETUP: "1", ...env },
  });
}

/** Connects to the runtime broker socket, retrying briefly while server.listen() binds. */
export async function connectBroker(home: string, timeoutMs = 5000): Promise<Socket> {
  const socketPath = join(home, ".agentic-leash", "agentic-leash.sock");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await new Promise<Socket>((resolve, reject) => {
        const socket = connect(socketPath);
        const onConnect = () => {
          socket.off("error", onError);
          resolve(socket);
        };
        const onError = (error: NodeJS.ErrnoException) => {
          socket.off("connect", onConnect);
          socket.destroy();
          reject(error);
        };
        socket.once("connect", onConnect);
        socket.once("error", onError);
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if ((code === "ENOENT" || code === "ECONNREFUSED") && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        continue;
      }
      throw error;
    }
  }
}
