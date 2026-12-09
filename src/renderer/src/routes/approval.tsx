import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Undo2, X } from "lucide-react";
import { denyCountdown, pendingSecondsLeft, POPUP_TIMEOUT_S } from "../../../shared/pending";
import { AllowButtons, ApprovalChoices, defaultPreset, defaultScope, Kbd, presetsFor, scopeChoicesFor } from "~/components/ApprovalChoices";
import type { PendingRequest, PresetId } from "../../../shared/types";
import { AGENT_LABELS, AgentIcon, LeashMark } from "~/components/Icons";
import { Button } from "~/components/ui/button";
import { usePending } from "~/hooks/useLeash";

const ARM_MS = 600;
// Matches how long the main process keeps the popup open after a Deny.
const UNDO_MS = 6000;

function CloseButton() {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label="Close approval prompt"
      className="size-8 rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => void window.leash.closeApproval()}
    >
      <X />
    </Button>
  );
}

function ArmingBar({ armed, resetKey }: { armed: boolean; resetKey: string }) {
  const [animating, setAnimating] = useState(false);
  useEffect(() => {
    setAnimating(false);
    const frame = window.requestAnimationFrame(() => setAnimating(true));
    return () => window.cancelAnimationFrame(frame);
  }, [resetKey, armed]);

  return (
    <div className="neu-well h-[4px] w-full shrink-0 overflow-hidden rounded-none border-0" aria-hidden="true">
      <div
        className={
          armed
            ? "h-full w-full origin-left scale-x-100 bg-primary opacity-25 transition-opacity duration-200 motion-reduce:transition-none"
            : animating
              ? "h-full w-full origin-left scale-x-100 bg-primary transition-transform duration-[600ms] ease-linear motion-reduce:transition-none"
              : "h-full w-full origin-left scale-x-0 bg-primary transition-none"
        }
      />
    </div>
  );
}

const targetOf = (item: PendingRequest) => item.request.command?.trim() || item.request.url || item.request.paths.join(", ");

const isSecretsItem = (item: PendingRequest | undefined) =>
  Boolean(item && (item.matchedSecureArea?.group === "secrets" || item.policy?.kind === "secret"));

function UndoBar({ undo, onUndo }: { undo: { id: string; label: string }; onUndo: () => void }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="neu-card flex items-center gap-2 rounded-xl px-3 py-2 text-xs transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
    >
      <p className="min-w-0 flex-1 truncate">
        Denied <span className="font-mono">{undo.label}</span>
      </p>
      <Button size="sm" variant="ghost" className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium" onClick={onUndo}>
        <Undo2 className="size-3.5" aria-hidden />
        Undo
      </Button>
    </div>
  );
}

export function ApprovalPage() {
  const pending = usePending();
  const [now, setNow] = useState(() => Date.now());
  const [undo, setUndo] = useState<{ id: string; label: string; at: number } | null>(null);
  const denyButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const current = pending[0];
  const currentIsSecrets = isSecretsItem(current);
  const hasSecretsInBatch = pending.some(isSecretsItem);
  const [scope, setScope] = useState<string | null>(() =>
    current ? defaultScope(current.request, current.policy, current.matchedSecureArea) : null,
  );
  useEffect(() => {
    setScope(current ? defaultScope(current.request, current.policy, current.matchedSecureArea) : null);
  }, [current?.id]);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      setArmed(false);
      timer = window.setTimeout(() => setArmed(true), ARM_MS);
    };
    arm();
    window.addEventListener("focus", arm);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", arm);
    };
  }, [current?.id]);
  useEffect(() => {
    if (currentIsSecrets) {
      denyButtonRef.current?.focus();
    }
  }, [current?.id, currentIsSecrets]);
  const showUndo = undo && now - undo.at < UNDO_MS ? undo : null;
  const hasScope = current ? scopeChoicesFor(current.request, current.policy, current.matchedSecureArea).length > 0 : false;
  const presets = presetsFor(current?.policy, current?.matchedSecureArea, hasScope);
  const allow = (preset: PresetId) =>
    current && armed && void window.leash.decidePending(current.id, "allow", null, scope ?? undefined, preset);
  const deny = () => {
    if (!current) return;
    setUndo({ id: current.id, label: targetOf(current), at: Date.now() });
    void window.leash.decidePending(current.id, "deny", null);
  };
  const undoDeny = () => {
    if (!undo) return;
    void window.leash.undoDeny(undo.id);
    setUndo(null);
  };
  const allowAll = () => {
    if (hasSecretsInBatch) return;
    for (const id of pending.map((item) => item.id)) void window.leash.decidePending(id, "allow", null, undefined, "session");
  };
  const denyAll = () => {
    for (const id of pending.map((item) => item.id)) void window.leash.decidePending(id, "deny", null);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!current) return;
      // High-risk and Secrets requests keep focus on Deny so Enter muscle memory can't approve them.
      if (
        event.key === "Enter" &&
        !currentIsSecrets &&
        current.policy?.risk !== "high" &&
        !(event.target instanceof HTMLElement && event.target.closest("button"))
      ) {
        allow(defaultPreset(current.policy, current.matchedSecureArea));
      }
      if (event.key === "Escape") deny();
      const preset = presets[Number(event.key) - 1];
      if (/^[1-9]$/.test(event.key) && preset) allow(preset);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!current) {
    return (
      <div className="drag-region flex h-dvh flex-col justify-center gap-2 bg-popover px-4 font-sans text-sm text-popover-foreground">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="size-4 text-success" aria-hidden />
          <p className="flex-1">No requests waiting.</p>
          <CloseButton />
        </div>
        {showUndo ? <UndoBar undo={showUndo} onUndo={undoDeny} /> : null}
      </div>
    );
  }

  const { request } = current;
  const riskBorderClass =
    currentIsSecrets || current.policy?.risk === "high"
      ? "border-destructive/35"
      : current.policy?.risk === "medium" || current.matchedSecureArea
        ? "border-warning/35"
        : "border-border/70";

  return (
    <div className={`flex h-dvh flex-col overflow-hidden rounded-2xl border bg-popover font-sans text-popover-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${riskBorderClass}`}>
      <ArmingBar armed={armed} resetKey={current.id} />
      <header className="drag-region flex shrink-0 items-center gap-3 border-b border-border/60 bg-card/60 px-4 py-3">
        <span
          className={`icon-medallion shrink-0 ${
            currentIsSecrets || current.policy?.risk === "high"
              ? "icon-medallion-block"
              : current.policy?.risk === "medium" || current.matchedSecureArea
                ? "icon-medallion-warn"
                : "icon-medallion-accent"
          }`}
          aria-hidden="true"
        >
          <LeashMark className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-semibold tracking-tight">
            {AGENT_LABELS[request.agent] ?? request.agent} wants {current.policy ? `to ${current.policy.summary}` : `${request.access} access`}
          </h1>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <AgentIcon agent={request.agent} className="size-3.5 shrink-0" />
            <span className="shrink-0 font-mono">{request.tool}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono">{request.cwd}</span>
          </div>
        </div>
        {pending.length > 1 ? <span className="neu-well rounded-full px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">1 of {pending.length}</span> : null}
        <CloseButton />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 [&>*]:shrink-0">
        {showUndo ? <UndoBar undo={showUndo} onUndo={undoDeny} /> : null}
        <ApprovalChoices
          request={request}
          policy={current.policy}
          matchedSecureArea={current.matchedSecureArea}
          scope={scope}
          onScope={setScope}
        />
      </div>
      <div className="shrink-0 border-t border-border/60 bg-popover px-4 py-3">
        <AllowButtons
          request={request}
          policy={current.policy}
          matchedSecureArea={current.matchedSecureArea}
          scope={scope}
          disabled={!armed}
          showKeys
          onAllow={allow}
        />
      </div>
      {pending.length > 1 ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border/60 bg-muted/25 px-4 py-2">
          <p className="mr-auto text-xs font-medium text-muted-foreground tabular-nums">{pending.length} waiting</p>
          <Button
            size="sm"
            variant="ghost"
            className="h-9 rounded-xl px-3 font-sans text-[13px] font-medium"
            onClick={denyAll}
          >
            Deny all ({pending.length})
          </Button>
          {!hasSecretsInBatch ? (
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-xl px-3 font-sans text-[13px] font-medium"
              aria-label={`Allow all (${pending.length}) this session`}
              title={`Allow all ${pending.length} waiting requests for this session`}
              disabled={!armed}
              onClick={allowAll}
            >
              Allow all ({pending.length})
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Secrets in batch — decide individually</span>
          )}
        </div>
      ) : null}
      <footer className="flex shrink-0 items-center gap-2 border-t border-border/60 bg-muted/50 px-4 py-2.5">
        <p className="mr-auto text-xs text-muted-foreground tabular-nums">
          {!armed ? "Arming controls (600ms)…" : denyCountdown(pendingSecondsLeft(current.askedAt, now, POPUP_TIMEOUT_S))}
        </p>
        <Button
          ref={denyButtonRef}
          size="sm"
          variant={currentIsSecrets ? "destructive" : "outline"}
          className="h-10 gap-2 rounded-xl px-3.5 font-sans text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          onClick={() => deny()}
        >
          <span>Deny</span>
          <Kbd>esc</Kbd>
        </Button>
      </footer>
    </div>
  );
}
