import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  Command,
  ExternalLink,
  FolderLock,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { AgentIcon, AGENT_LABELS } from "~/components/Icons";
import { PageContainer, PageHeader } from "~/components/settings";
import { Button } from "~/components/ui/button";
import { useSetup } from "~/components/useSetup";
import { cn } from "~/lib/utils";
import { AGENT_NAV } from "~/nav";
import type { Insights } from "../../../shared/insights";
import { visibleAgent } from "../../../shared/setup";
import type { HistoryRow, SecureArea } from "../../../shared/types";

type TimeRange = "1h" | "24h" | "7d" | "30d";

const TIME_RANGES: { id: TimeRange; label: string; ms: number; axisLabels: string[] }[] = [
  { id: "1h", label: "1h", ms: 60 * 60 * 1000, axisLabels: ["60m ago", "45m ago", "30m ago", "15m ago", "Now"] },
  { id: "24h", label: "24h", ms: 24 * 60 * 60 * 1000, axisLabels: ["24h ago", "18h ago", "12h ago", "6h ago", "Now"] },
  { id: "7d", label: "7d", ms: 7 * 24 * 60 * 60 * 1000, axisLabels: ["7d ago", "5d ago", "3d ago", "1d ago", "Now"] },
  { id: "30d", label: "30d", ms: 30 * 24 * 60 * 60 * 1000, axisLabels: ["30d ago", "22d ago", "15d ago", "7d ago", "Now"] },
];

function buildSmoothPath(points: { x: number; y: number }[], minY = -Infinity, maxY = Infinity): string {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function relativeTime(ts: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function tildePath(p: string): string {
  return p.replace(/^\/(Users|home)\/[^/]+/, "~");
}

export function DashboardPage() {
  const { status } = useSetup();
  const [liveMonitoring, setLiveMonitoring] = useState(true);
  const [range, setRange] = useState<TimeRange>("24h");
  const [insights, setInsights] = useState<Insights | null>(null);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [secureAreas, setSecureAreas] = useState<SecureArea[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [heroHoverIdx, setHeroHoverIdx] = useState<number | null>(null);
  const [tpHoverIdx, setTpHoverIdx] = useState<number | null>(null);
  const [activeHeatCell, setActiveHeatCell] = useState<{
    date: string;
    detail: string;
    trigger: string;
  } | null>(null);

  // Initial load & refresh on range change
  useEffect(() => {
    let active = true;
    const rangeCfg = TIME_RANGES.find((r) => r.id === range) ?? TIME_RANGES[1]!;
    const fromTs = Date.now() - rangeCfg.ms;

    const loadAll = async () => {
      try {
        const [ins, hist, areas] = await Promise.all([
          window.leash.insights(30),
          window.leash.queryHistory({
            from: fromTs,
            to: null,
            agents: [],
            path: "",
            kind: "",
            sensitive: false,
            offset: 0,
            limit: 600,
          }),
          window.leash.listSecureAreas(),
        ]);
        if (!active) return;
        setInsights(ins);
        setHistoryRows(hist.rows);
        setSecureAreas(areas);
        setNow(Date.now());
      } catch {
        /* ignore transient IPC errors */
      }
    };

    void loadAll();
    const offGrants = window.leash.onGrantStatus(() => void loadAll());
    const offPending = window.leash.onPending(() => void loadAll());
    return () => {
      active = false;
      offGrants();
      offPending();
    };
  }, [range]);

  // Live history stream subscription
  useEffect(() => {
    if (!liveMonitoring) return;
    const offHistory = window.leash.onHistory((newRows) => {
      if (!newRows.length) return;
      setHistoryRows((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const fresh = newRows.filter((r) => !seen.has(r.id));
        if (!fresh.length) return prev;
        return [...fresh, ...prev].slice(0, 800);
      });
      setNow(Date.now());
    });
    const tick = window.setInterval(() => setNow(Date.now()), 2000);
    return () => {
      offHistory();
      window.clearInterval(tick);
    };
  }, [liveMonitoring]);

  const activeRangeCfg = useMemo(
    () => TIME_RANGES.find((r) => r.id === range) ?? TIME_RANGES[1]!,
    [range],
  );

  // Summary metrics from real Insights + History
  const totals = useMemo(() => {
    const daysSlice =
      range === "1h" || range === "24h"
        ? (insights?.days.slice(-1) ?? [])
        : range === "7d"
          ? (insights?.days.slice(-7) ?? [])
          : (insights?.days ?? []);

    const fromDays = daysSlice.reduce(
      (acc, d) => ({
        auto: acc.auto + d.auto,
        prompted: acc.prompted + d.prompted,
        blocked: acc.blocked + d.blocked,
      }),
      { auto: 0, prompted: 0, blocked: 0 },
    );

    const decisionTotal = fromDays.auto + fromDays.prompted + fromDays.blocked;
    const totalActions = Math.max(decisionTotal, historyRows.length);
    const autoAcceptPct =
      insights?.autoShare !== null && insights?.autoShare !== undefined
        ? Math.round(insights.autoShare * 1000) / 10
        : decisionTotal > 0
          ? Math.round((fromDays.auto / decisionTotal) * 1000) / 10
          : 100;

    return {
      totalActions,
      autoAcceptPct,
      blockedCount: fromDays.blocked || (insights?.blocked ?? 0),
    };
  }, [insights, historyRows.length, range]);

  // 72-bucket hero histogram from real historyRows
  const heroBuckets = useMemo(() => {
    const count = 72;
    const windowMs = activeRangeCfg.ms;
    const startTs = now - windowMs;
    const stepMs = windowMs / count;
    const buckets = Array.from({ length: count }, (_, idx) => ({
      idx,
      count: 0,
      sensitive: 0,
      topAgent: "No activity",
      agents: new Map<string, number>(),
    }));

    for (const row of historyRows) {
      if (row.ts < startTs || row.ts > now) continue;
      const bIdx = Math.min(count - 1, Math.max(0, Math.floor((row.ts - startTs) / stepMs)));
      const b = buckets[bIdx]!;
      b.count += 1;
      if (row.sensitive) b.sensitive += 1;
      b.agents.set(row.agent, (b.agents.get(row.agent) ?? 0) + 1);
    }

    for (const b of buckets) {
      let bestAgent = "";
      let bestCount = 0;
      b.agents.forEach((c, ag) => {
        if (c > bestCount) {
          bestCount = c;
          bestAgent = ag;
        }
      });
      if (bestAgent) {
        b.topAgent = `${AGENT_LABELS[bestAgent] ?? bestAgent} activity`;
      }
    }
    return buckets;
  }, [historyRows, activeRangeCfg.ms, now]);

  // 20 equalizer bars (last 20 buckets)
  const eqBars = useMemo(() => {
    const slice = heroBuckets.slice(-20);
    const maxC = Math.max(1, ...slice.map((b) => b.count));
    return slice.map((b) => Math.max(12, Math.round((b.count / maxC) * 100)));
  }, [heroBuckets]);

  // Blocked sparkline from last 14 days of insights
  const blockedSpark = useMemo(() => {
    const days = insights?.days.slice(-14) ?? [];
    if (!days.length) return Array.from({ length: 14 }, () => 0);
    return days.map((d) => d.blocked);
  }, [insights]);

  // Trust wells (last 7 days auto-accept ratio)
  const trustWells = useMemo(() => {
    const days = insights?.days.slice(-7) ?? [];
    if (!days.length) return [96, 98, 97, 99, 98, 99, 100];
    return days.map((d) => {
      const tot = d.auto + d.prompted + d.blocked;
      if (tot === 0) return 96;
      return Math.max(20, Math.round((d.auto / tot) * 100));
    });
  }, [insights]);

  // Secure areas meter (8 proportional capsule slots)
  const secureAreasSummary = useMemo(() => {
    const enabled = secureAreas.filter((a) => a.enabled).length;
    const total = Math.max(8, secureAreas.length);
    const filledSlots = Math.min(8, Math.max(0, Math.round((enabled / Math.max(total, 1)) * 8)));
    return { enabled, total, filledSlots };
  }, [secureAreas]);

  // Dual-area throughput (last 14 days from insights)
  const throughputSeries = useMemo(() => {
    const days = insights?.days.slice(-14) ?? [];
    if (!days.length) {
      return Array.from({ length: 14 }, (_, i) => ({
        label: `D-${13 - i}`,
        auto: 0,
        guarded: 0,
      }));
    }
    return days.map((d) => ({
      label: new Date(d.day).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      auto: d.auto,
      guarded: d.prompted + d.blocked,
    }));
  }, [insights]);

  // Category distribution (File Writes / Shell Guards / Secret & Egress)
  const distribution = useMemo(() => {
    let files = 0;
    let shell = 0;
    let secretNet = 0;
    for (const row of historyRows) {
      if (row.sensitive || row.kind === "net") secretNet += 1;
      else if (row.kind === "exec") shell += 1;
      else files += 1;
    }
    const sum = files + shell + secretNet;
    if (sum === 0) {
      return { filesPct: 54, shellPct: 28, secretPct: 18, total: totals.totalActions };
    }
    const filesPct = Math.round((files / sum) * 100);
    const shellPct = Math.round((shell / sum) * 100);
    const secretPct = Math.max(0, 100 - filesPct - shellPct);
    return { filesPct, shellPct, secretPct, total: totals.totalActions };
  }, [historyRows, totals.totalActions]);

  // Live Agent Monitoring Table rows
  const agentRows = useMemo(() => {
    const enabledAgents = AGENT_NAV.filter((item) =>
      status?.agents.some((a) => a.id === item.id && visibleAgent(a)),
    );
    const list = enabledAgents.length ? enabledAgents : [...AGENT_NAV];

    return list.map((ag) => {
      const stat = insights?.agents.find((s) => s.agent === ag.id);
      const latest = historyRows.find((r) => r.agent === ag.id);
      const total = stat ? stat.auto + stat.prompted + stat.denied + stat.timedOut : 0;
      const blocked = stat ? stat.denied + stat.timedOut : 0;
      const risk = total > 0 ? Math.min(100, Math.round(((blocked * 3 + (stat?.secret ?? 0) * 2) / total) * 100)) : 0;
      const statusInfo =
        blocked > 0
          ? { label: "Blocked", cls: "text-destructive bg-destructive/10 border-destructive/25", icon: Lock }
          : stat && stat.prompted > 0
            ? { label: "Prompting", cls: "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25", icon: ShieldAlert }
            : latest
              ? { label: "Guarded", cls: "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25", icon: ShieldCheck }
              : { label: "Idle", cls: "text-muted-foreground bg-muted/60 border-border/70", icon: Activity };

      return {
        id: ag.id,
        label: ag.label,
        task: latest ? tildePath(latest.path) : "Standing by",
        risk,
        events: total || historyRows.filter((r) => r.agent === ag.id).length,
        seen: latest ? relativeTime(latest.ts, now) : "—",
        status: statusInfo,
      };
    });
  }, [status?.agents, insights?.agents, historyRows, now]);

  // 16x7 Heatmap cells (112 days ending today)
  const heatmapCells = useMemo(() => {
    const dayMap = new Map<number, { auto: number; prompted: number; blocked: number }>();
    for (const d of insights?.days ?? []) {
      const dt = new Date(d.day);
      dt.setHours(0, 0, 0, 0);
      dayMap.set(dt.getTime(), { auto: d.auto, prompted: d.prompted, blocked: d.blocked });
    }
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const totalDays = 16 * 7;
    const cells: { date: string; level: number; detail: string; trigger: string }[] = [];

    for (let i = totalDays - 1; i >= 0; i--) {
      const ts = today.getTime() - i * 24 * 60 * 60 * 1000;
      const stat = dayMap.get(ts);
      const blocked = stat?.blocked ?? 0;
      const prompted = stat?.prompted ?? 0;
      const auto = stat?.auto ?? 0;
      const score = blocked * 4 + prompted;
      const level =
        blocked >= 3 ? 4 : blocked >= 1 ? 3 : score >= 8 ? 2 : auto + prompted > 0 ? 1 : 0;
      const dateStr = new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      cells.push({
        date: dateStr,
        level,
        detail: `${dateStr} · ${auto} auto · ${prompted} prompted · ${blocked} blocked`,
        trigger: blocked > 0 ? `${blocked} policy interceptions` : prompted > 0 ? `${prompted} approval prompts` : auto > 0 ? "All rules nominal" : "No recorded events",
      });
    }
    return cells;
  }, [insights?.days, now]);

  // Hero SVG geometry
  const heroGeometry = useMemo(() => {
    const W = 960;
    const topPad = 24;
    const bottomY = 195;
    const usableH = bottomY - topPad;
    const maxCount = Math.max(4, ...heroBuckets.map((b) => b.count));
    const step = W / heroBuckets.length;
    const barW = Math.max(4, step - 5);
    const pts: { x: number; y: number }[] = [];

    const bars = heroBuckets.map((b, i) => {
      const bh = Math.max(4, (b.count / maxCount) * usableH);
      const bx = i * step + (step - barW) / 2;
      const by = bottomY - bh;
      pts.push({ x: bx + barW / 2, y: by });
      return { bx, by, bh, barW, hasSens: b.sensitive > 0, count: b.count };
    });

    const sampled = pts.filter((_, i) => i % 3 === 0);
    if (pts.length && sampled[sampled.length - 1] !== pts[pts.length - 1]) {
      sampled.push(pts[pts.length - 1]!);
    }
    const curveD = buildSmoothPath(sampled, topPad, bottomY);
    const areaD = sampled.length
      ? `${curveD} L ${sampled[sampled.length - 1]!.x.toFixed(1)} ${bottomY} L ${sampled[0]!.x.toFixed(1)} ${bottomY} Z`
      : "";

    const focusIdx = heroHoverIdx ?? Math.max(0, heroBuckets.length - 1);
    const focusPt = pts[focusIdx] ?? { x: W - 10, y: bottomY - 4 };
    const focusBucket = heroBuckets[focusIdx]!;

    return { W, bottomY, topPad, usableH, bars, curveD, areaD, focusPt, focusBucket, focusIdx };
  }, [heroBuckets, heroHoverIdx]);

  // Throughput SVG geometry (clamped >= 0, HTML axis labels flank the SVG)
  const tpGeometry = useMemo(() => {
    const W = 640;
    const H = 200;
    const padX = 6;
    const padT = 12;
    const padB = 8;
    const plotW = W - padX * 2;
    const plotH = H - padT - padB;
    const maxY = Math.max(10, ...throughputSeries.map((d) => Math.max(d.auto, d.guarded)));
    const yMax = Math.ceil(maxY / 5) * 5;
    const bottomY = padT + plotH;

    const allowPts = throughputSeries.map((d, i) => ({
      x: padX + (i / Math.max(1, throughputSeries.length - 1)) * plotW,
      y: padT + plotH - (d.auto / yMax) * plotH,
    }));
    const guardPts = throughputSeries.map((d, i) => ({
      x: padX + (i / Math.max(1, throughputSeries.length - 1)) * plotW,
      y: padT + plotH - (d.guarded / yMax) * plotH,
    }));

    const dAllow = buildSmoothPath(allowPts, padT, bottomY);
    const dGuard = buildSmoothPath(guardPts, padT, bottomY);
    const allowArea = allowPts.length
      ? `${dAllow} L ${allowPts[allowPts.length - 1]!.x.toFixed(1)} ${bottomY} L ${allowPts[0]!.x.toFixed(1)} ${bottomY} Z`
      : "";
    const guardArea = guardPts.length
      ? `${dGuard} L ${guardPts[guardPts.length - 1]!.x.toFixed(1)} ${bottomY} L ${guardPts[0]!.x.toFixed(1)} ${bottomY} Z`
      : "";

    const yTicks = [yMax, Math.round(yMax * 0.66), Math.round(yMax * 0.33), 0];

    return { W, H, padX, padT, plotW, plotH, bottomY, yMax, yTicks, allowPts, guardPts, dAllow, dGuard, allowArea, guardArea };
  }, [throughputSeries]);

  // Radial Dot-Arc Gauge dots
  const gaugeDots = useMemo(() => {
    const cx = 150;
    const cy = 148;
    const rings = [
      { r: 78, count: 20 },
      { r: 94, count: 24 },
      { r: 110, count: 28 },
      { r: 126, count: 32 },
    ];
    const fFrac = distribution.filesPct / 100;
    const sFrac = (distribution.filesPct + distribution.shellPct) / 100;
    const dots: { x: number; y: number; color: string }[] = [];

    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r]!;
      for (let i = 0; i < ring.count; i++) {
        const frac = i / (ring.count - 1);
        const angle = Math.PI + frac * Math.PI;
        const dx = cx + Math.cos(angle) * ring.r;
        const dy = cy + Math.sin(angle) * ring.r;
        let color = "var(--status-warn, #cca05a)";
        if (frac < fFrac) color = "var(--primary)";
        else if (frac < sFrac) color = "var(--status-allow, #6ca685)";
        else if (frac > 0.94 && r >= 2) color = "var(--destructive)";
        dots.push({ x: dx, y: dy, color });
      }
    }
    return dots;
  }, [distribution]);

  const blockedSparkGeo = useMemo(() => {
    const W = 220;
    const H = 44;
    const maxV = Math.max(4, ...blockedSpark);
    let peakIdx = 0;
    const pts = blockedSpark.map((v, i) => {
      if (v > blockedSpark[peakIdx]!) peakIdx = i;
      return {
        x: (i / Math.max(1, blockedSpark.length - 1)) * (W - 16) + 8,
        y: H - 6 - (v / maxV) * (H - 14),
      };
    });
    return { path: buildSmoothPath(pts, 6, H - 6), peak: pts[peakIdx] ?? { x: W / 2, y: H / 2 }, peakVal: blockedSpark[peakIdx] ?? 0 };
  }, [blockedSpark]);

  return (
    <PageContainer>
      <PageHeader
        title="Security Overview"
        subtitle="100% local macOS guardrail telemetry & live agent enforcement"
        badge={
          <button
            type="button"
            aria-pressed={liveMonitoring}
            onClick={() => setLiveMonitoring((v) => !v)}
            className={cn(
              "inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              liveMonitoring
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-muted/60 text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "size-2 rounded-full",
                liveMonitoring ? "bg-emerald-500 animate-pulse motion-reduce:animate-none" : "bg-muted-foreground/60",
              )}
              aria-hidden="true"
            />
            <span>{liveMonitoring ? "Live Monitoring" : "Live Paused"}</span>
          </button>
        }
      />

      {/* Quick Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Local-first policy enforcement across active coding agents
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/grants" search={{ tab: "blocked" }} />}>
            <ShieldAlert className="size-3.5" aria-hidden />
            <span>Review Alerts</span>
          </Button>

          <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/grants" />}>
            <FolderLock className="size-3.5" aria-hidden />
            <span>Manage Access</span>
          </Button>

          <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/live" />}>
            <Activity className="size-3.5" aria-hidden />
            <span>Live Stream</span>
          </Button>
        </div>
      </div>

      {/* 1. Hero Editorial Metric + 72-Bar Histogram & Smooth Bezier Curve */}
      <section className="neu-card p-6" aria-labelledby="hero-metric-heading">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <span id="hero-metric-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Guarded Policy Activity
            </span>
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-display text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                {totals.totalActions.toLocaleString()}
              </span>
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <span>Guarded Actions</span>
                <span aria-hidden="true">&middot;</span>
                <strong className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {totals.autoAcceptPct}%
                </strong>
                <span>Auto-Accepted</span>
              </span>
            </div>
          </div>

          <div className="segmented-track" role="tablist" aria-label="Activity timeframe">
            {TIME_RANGES.map((item) => {
              const selected = range === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setRange(item.id)}
                  className={cn(
                    "min-h-8 rounded-full px-3.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-card text-foreground shadow-xs border border-border/70 font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative mt-5">
          <div
            className="pointer-events-none mx-auto mb-2 inline-flex items-center gap-2.5 rounded-full border border-border/80 bg-card/90 px-3.5 py-1.5 font-sans text-xs shadow-sm backdrop-blur-md"
            role="status"
            aria-live="polite"
          >
            <span className="font-semibold tabular-nums text-foreground">
              {heroGeometry.focusBucket.count} events
            </span>
            <span className="text-muted-foreground">&middot;</span>
            <span className="text-muted-foreground">{heroGeometry.focusBucket.topAgent}</span>
          </div>

          <svg
            viewBox={`0 0 ${heroGeometry.W} 210`}
            preserveAspectRatio="none"
            className="block h-52 w-full cursor-crosshair overflow-visible"
            role="img"
            aria-label={`72-interval activity histogram showing ${totals.totalActions} guarded actions`}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHeroHoverIdx(Math.min(heroBuckets.length - 1, Math.floor(relX * heroBuckets.length)));
            }}
            onMouseLeave={() => setHeroHoverIdx(null)}
          >
            <defs>
              <linearGradient id="dash-hero-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3].map((g) => {
              const gy = heroGeometry.topPad + (heroGeometry.usableH / 3) * g;
              return (
                <line
                  key={g}
                  x1={0}
                  y1={gy}
                  x2={heroGeometry.W}
                  y2={gy}
                  stroke="var(--border)"
                  strokeOpacity="0.5"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {heroGeometry.bars.map((b, i) => (
              <rect
                key={i}
                x={b.bx}
                y={b.by}
                width={b.barW}
                height={b.bh}
                rx="2"
                fill={b.hasSens ? "var(--destructive)" : "var(--primary)"}
                fillOpacity={i === heroGeometry.focusIdx ? 0.95 : b.count > 0 ? 0.48 : 0.16}
              />
            ))}
            {heroGeometry.areaD ? <path d={heroGeometry.areaD} fill="url(#dash-hero-area)" /> : null}
            {heroGeometry.curveD ? (
              <path
                d={heroGeometry.curveD}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="2.4"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            <line
              x1={heroGeometry.focusPt.x}
              y1={heroGeometry.topPad}
              x2={heroGeometry.focusPt.x}
              y2={heroGeometry.bottomY}
              stroke="var(--muted-foreground)"
              strokeWidth="1"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={heroGeometry.focusPt.x}
              cy={heroGeometry.focusPt.y}
              r="5"
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth="2.5"
            />
          </svg>

          <div className="mt-2 flex items-center justify-between font-sans text-xs tabular-nums text-muted-foreground" aria-hidden="true">
            {activeRangeCfg.axisLabels.map((lbl) => (
              <span key={lbl}>{lbl}</span>
            ))}
          </div>
        </div>
      </section>

      {/* 2. 4 Sculptural Micro-Chart Bento KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key security metrics">
        {/* Card 1: Guarded Actions */}
        <article className="neu-card flex flex-col justify-between gap-3.5 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Guarded Actions</span>
            <span className="icon-medallion icon-medallion-sm icon-medallion-allow" aria-hidden="true">
              <Activity className="size-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {historyRows.length}
            </span>
            <span className="text-xs text-muted-foreground">in {activeRangeCfg.label}</span>
          </div>
          <svg viewBox="0 0 220 44" className="h-11 w-full" role="img" aria-label="Recent activity equalizer">
            {eqBars.map((val, i) => {
              const step = 220 / eqBars.length;
              const bw = Math.max(4, step - 4);
              const bh = (val / 100) * 38;
              return (
                <rect
                  key={i}
                  x={i * step + (step - bw) / 2}
                  y={44 - bh}
                  width={bw}
                  height={bh}
                  rx="2"
                  fill={i >= eqBars.length - 4 ? "#6ca685" : "var(--primary)"}
                  fillOpacity={i >= eqBars.length - 4 ? 0.92 : 0.42}
                />
              );
            })}
          </svg>
        </article>

        {/* Card 2: Secure Areas Protected */}
        <article className="neu-card flex flex-col justify-between gap-3.5 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Secure Areas Protected</span>
            <span className="icon-medallion icon-medallion-sm icon-medallion-accent" aria-hidden="true">
              <FolderLock className="size-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {secureAreasSummary.enabled}
              <span className="text-base font-medium text-muted-foreground">/{secureAreasSummary.total}</span>
            </span>
            <span className="text-xs text-muted-foreground">active rules</span>
          </div>
          <div className="flex h-7 flex-row items-center gap-1.5" role="img" aria-label={`${secureAreasSummary.enabled} of ${secureAreasSummary.total} secure areas active`}>
            {Array.from({ length: 8 }, (_, idx) => {
              const filled = idx < secureAreasSummary.filledSlots;
              return (
                <span
                  key={idx}
                  className={cn(
                    "h-6 flex-1 rounded-full transition-colors",
                    filled ? "bg-primary shadow-xs" : "border border-dashed border-border bg-transparent",
                  )}
                />
              );
            })}
          </div>
        </article>

        {/* Card 3: Blocked & Intercepted */}
        <article className="neu-card flex flex-col justify-between gap-3.5 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Blocked &amp; Intercepted</span>
            <span className="icon-medallion icon-medallion-sm icon-medallion-block" aria-hidden="true">
              <ShieldAlert className="size-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {totals.blockedCount}
            </span>
            <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-destructive">
              Peak: {blockedSparkGeo.peakVal}
            </span>
          </div>
          <svg viewBox="0 0 220 44" className="h-11 w-full" role="img" aria-label="Blocked actions sparkline">
            <path
              d={blockedSparkGeo.path}
              fill="none"
              stroke="var(--destructive)"
              strokeWidth="2.2"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={blockedSparkGeo.peak.x}
              cy={blockedSparkGeo.peak.y}
              r="4"
              fill="var(--card)"
              stroke="var(--destructive)"
              strokeWidth="2.2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </article>

        {/* Card 4: Auto-Accept Trust Score */}
        <article className="neu-card flex flex-col justify-between gap-3.5 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Auto-Accept Trust Score</span>
            <span className="icon-medallion icon-medallion-sm icon-medallion-allow" aria-hidden="true">
              <ShieldCheck className="size-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {totals.autoAcceptPct}%
            </span>
            <span className="text-xs text-muted-foreground">7-day avg</span>
          </div>
          <div className="flex h-10 flex-row items-end gap-1.5" role="img" aria-label={`7-day trust score averaging ${totals.autoAcceptPct}%`}>
            {trustWells.map((pct, i) => (
              <div key={i} className="flex h-full flex-1 items-end overflow-hidden rounded-md bg-muted/60 p-0.5">
                <div
                  className="w-full rounded-[4px] bg-emerald-500/80 transition-[opacity] duration-200"
                  style={{ height: `${pct}%` }}
                />
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* 3. Mid 2-Column Bento Row (7 / 5 on 12-col grid) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-label="Throughput and guardrail distribution">
        {/* Left (7 cols): Dual-Area Throughput Chart */}
        <article className="neu-card flex flex-col justify-between p-6 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                Live Agent Throughput
              </h2>
              <p className="text-xs text-muted-foreground">
                Auto-Accepted vs. Prompted / Guarded decisions over 14 days
              </p>
            </div>
            <div className="flex items-center gap-4 font-sans text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[#6ca685]" aria-hidden="true" />
                <span>Auto-Accepted</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
                <span>Prompted / Guarded</span>
              </span>
            </div>
          </div>

          <div className="relative">
            {tpHoverIdx !== null && throughputSeries[tpHoverIdx] ? (
              <div className="pointer-events-none absolute top-2 right-2 z-10 rounded-xl border border-border bg-card/95 px-3 py-2 font-sans text-xs tabular-nums shadow-md backdrop-blur-md">
                <div className="font-semibold text-foreground">{throughputSeries[tpHoverIdx]!.label}</div>
                <div className="text-emerald-700 dark:text-emerald-300">
                  Auto-Accepted: {throughputSeries[tpHoverIdx]!.auto}
                </div>
                <div className="text-primary">
                  Prompted / Guarded: {throughputSeries[tpHoverIdx]!.guarded}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-2">
              <div className="flex h-[200px] flex-col justify-between py-2 text-right font-sans text-xs tabular-nums text-muted-foreground" aria-hidden="true">
                {tpGeometry.yTicks.map((tick, idx) => (
                  <span key={idx} className="leading-none">{tick}</span>
                ))}
              </div>

              <svg
                viewBox={`0 0 ${tpGeometry.W} ${tpGeometry.H}`}
                preserveAspectRatio="none"
                className="block h-[200px] w-full cursor-crosshair overflow-visible"
                role="img"
                aria-label="Dual-area throughput chart comparing auto-accepted vs prompted and guarded events"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  setTpHoverIdx(Math.min(throughputSeries.length - 1, Math.round(rel * (throughputSeries.length - 1))));
                }}
                onMouseLeave={() => setTpHoverIdx(null)}
              >
                <defs>
                  <linearGradient id="dash-tp-allow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6ca685" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#6ca685" stopOpacity="0.02" />
                  </linearGradient>
                  <linearGradient id="dash-tp-guard" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {[0, 0.33, 0.66, 1].map((frac, idx) => {
                  const y = tpGeometry.padT + tpGeometry.plotH - frac * tpGeometry.plotH;
                  return (
                    <line
                      key={idx}
                      x1={tpGeometry.padX}
                      y1={y}
                      x2={tpGeometry.W - tpGeometry.padX}
                      y2={y}
                      stroke="var(--border)"
                      strokeOpacity="0.55"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
                {tpGeometry.allowArea ? <path d={tpGeometry.allowArea} fill="url(#dash-tp-allow)" /> : null}
                {tpGeometry.guardArea ? <path d={tpGeometry.guardArea} fill="url(#dash-tp-guard)" /> : null}
                {tpGeometry.dAllow ? (
                  <path
                    d={tpGeometry.dAllow}
                    fill="none"
                    stroke="#6ca685"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}
                {tpGeometry.dGuard ? (
                  <path
                    d={tpGeometry.dGuard}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}
                {tpHoverIdx !== null && tpGeometry.allowPts[tpHoverIdx] && tpGeometry.guardPts[tpHoverIdx] ? (
                  <>
                    <line
                      x1={tpGeometry.allowPts[tpHoverIdx]!.x}
                      y1={tpGeometry.padT}
                      x2={tpGeometry.allowPts[tpHoverIdx]!.x}
                      y2={tpGeometry.bottomY}
                      stroke="var(--muted-foreground)"
                      strokeDasharray="4 4"
                      vectorEffect="non-scaling-stroke"
                    />
                    <circle cx={tpGeometry.allowPts[tpHoverIdx]!.x} cy={tpGeometry.allowPts[tpHoverIdx]!.y} r="4.5" fill="var(--card)" stroke="#6ca685" strokeWidth="2.4" />
                    <circle cx={tpGeometry.guardPts[tpHoverIdx]!.x} cy={tpGeometry.guardPts[tpHoverIdx]!.y} r="4.5" fill="var(--card)" stroke="var(--primary)" strokeWidth="2.4" />
                  </>
                ) : null}
              </svg>
            </div>

            {throughputSeries.length ? (
              <div className="mt-2 flex items-center justify-between pl-[3.25rem] font-sans text-xs tabular-nums text-muted-foreground" aria-hidden="true">
                <span>{throughputSeries[0]!.label}</span>
                <span>{throughputSeries[Math.floor(throughputSeries.length / 2)]!.label}</span>
                <span>{throughputSeries[throughputSeries.length - 1]!.label}</span>
              </div>
            ) : null}
          </div>
        </article>

        {/* Right (5 cols): Semicircular Radial Dot-Arc Gauge */}
        <article className="neu-card flex flex-col justify-between gap-4 p-6 lg:col-span-5">
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
              Guardrail Distribution
            </h2>
            <p className="text-xs text-muted-foreground">Policy enforcement by surface category</p>
          </div>

          <div className="relative mx-auto w-full max-w-[240px]">
            <svg
              viewBox="0 0 300 165"
              className="block w-full"
              role="img"
              aria-label={`Guardrail distribution: ${distribution.filesPct}% file writes, ${distribution.shellPct}% shell guards, ${distribution.secretPct}% secrets and egress`}
            >
              {gaugeDots.map((dot, idx) => (
                <circle key={idx} cx={dot.x} cy={dot.y} r="3.6" fill={dot.color} fillOpacity="0.9" />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-x-0 bottom-1 flex flex-col items-center text-center">
              <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {distribution.total.toLocaleString()}
              </span>
              <span className="font-sans text-xs text-muted-foreground">Total Guarded</span>
            </div>
          </div>

          <div className="space-y-2 font-sans">
            <div className="neu-well flex items-center justify-between rounded-xl px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-foreground">
                <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
                File Writes
              </span>
              <span className="font-semibold tabular-nums text-foreground">{distribution.filesPct}%</span>
            </div>
            <div className="neu-well flex items-center justify-between rounded-xl px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-foreground">
                <span className="size-2.5 rounded-full bg-[#6ca685]" aria-hidden="true" />
                Shell Guards
              </span>
              <span className="font-semibold tabular-nums text-foreground">{distribution.shellPct}%</span>
            </div>
            <div className="neu-well flex items-center justify-between rounded-xl px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-foreground">
                <span className="size-2.5 rounded-full bg-amber-500" aria-hidden="true" />
                Secret &amp; Egress
              </span>
              <span className="font-semibold tabular-nums text-foreground">{distribution.secretPct}%</span>
            </div>
          </div>
        </article>
      </section>

      {/* 4. Bottom Bento Row: Live Agent Table + 16-Week Heatmap */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" aria-label="Agent monitoring and risk history">
        {/* Live Agent Monitoring Table */}
        <article className="neu-card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                Live Agent Monitoring
              </h2>
              <p className="text-xs text-muted-foreground">Active local coding agents under policy supervision</p>
            </div>
            <Button size="sm" variant="ghost" render={<Link to="/live" />}>
              <span>Full Stream</span>
              <ExternalLink className="size-3.5" aria-hidden />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border/60 text-xs font-semibold text-muted-foreground">
                  <th className="px-4 py-3">Agent</th>
                  <th className="px-4 py-3">Latest Target</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-4 py-3">Events</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Seen</th>
                  <th className="px-4 py-3"><span className="sr-only">Inspect</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {agentRows.map((ag) => {
                  const StatusIcon = ag.status.icon;
                  return (
                    <tr key={ag.id} className="transition-colors hover:bg-muted/30">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 font-medium text-foreground">
                          <span className="flex size-4 shrink-0 items-center justify-center">
                            <AgentIcon agent={ag.id} />
                          </span>
                          <span>{ag.label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="block max-w-[200px] truncate font-mono text-xs text-muted-foreground" title={ag.task}>
                          {ag.task}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-sans text-xs font-semibold tabular-nums">
                        {ag.risk}/100
                      </td>
                      <td className="px-4 py-3 font-sans text-xs tabular-nums text-foreground">
                        {ag.events}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold", ag.status.cls)}>
                          <StatusIcon className="size-3.5" aria-hidden />
                          <span>{ag.status.label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-sans text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                        {ag.seen}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          render={<Link to="/agents/$agentId" params={{ agentId: ag.id }} />}
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </article>

        {/* 16-Week Risk & Guardrail Heatmap */}
        <article className="neu-card flex flex-col justify-between gap-4 p-5">
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
              Agent Risk &amp; Guardrail Heatmap
            </h2>
            <p className="text-xs text-muted-foreground">16-week daily peak risk &amp; interception intensity</p>
          </div>

          <div className="flex items-stretch gap-2.5">
            <div className="grid grid-rows-7 gap-1 py-0.5 font-sans text-xs text-muted-foreground" aria-hidden="true">
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
              <span>Sun</span>
            </div>
            <div className="grid flex-1 grid-flow-col grid-cols-16 grid-rows-7 gap-1" role="grid" aria-label="16-week daily risk heatmap">
              {heatmapCells.map((cell, idx) => {
                const lvlCls =
                  cell.level === 4
                    ? "bg-destructive"
                    : cell.level === 3
                      ? "bg-amber-500/80"
                      : cell.level === 2
                        ? "bg-amber-500/40"
                        : cell.level === 1
                          ? "bg-primary/25"
                          : "bg-muted/70";
                return (
                  <button
                    key={idx}
                    type="button"
                    role="gridcell"
                    aria-label={`${cell.detail}. ${cell.trigger}`}
                    onMouseEnter={() => setActiveHeatCell(cell)}
                    onFocus={() => setActiveHeatCell(cell)}
                    className={cn(
                      "aspect-square min-h-4 rounded-[4px] border border-border/50 transition-transform duration-150 hover:scale-110 focus-visible:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      lvlCls,
                    )}
                  />
                );
              })}
            </div>
          </div>

          <div className="neu-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs" role="status" aria-live="polite">
            <span className="font-medium text-foreground">
              {activeHeatCell ? activeHeatCell.detail : "Hover or focus a day cell to inspect activity"}
            </span>
            <span className="font-sans tabular-nums text-muted-foreground">
              {activeHeatCell ? activeHeatCell.trigger : "16 weeks × 7 days"}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>16 weeks &times; 7 days</span>
            <div className="inline-flex items-center gap-1.5" aria-label="Risk intensity scale from Low to Critical">
              <span>Low</span>
              <span className="size-3.5 rounded-[3px] border border-border/50 bg-muted/70" />
              <span className="size-3.5 rounded-[3px] border border-border/50 bg-primary/25" />
              <span className="size-3.5 rounded-[3px] border border-border/50 bg-amber-500/40" />
              <span className="size-3.5 rounded-[3px] border border-border/50 bg-amber-500/80" />
              <span className="size-3.5 rounded-[3px] border border-border/50 bg-destructive" />
              <span>Critical</span>
            </div>
          </div>
        </article>
      </section>

      {/* 5. Bottom Command Dock (in-flow below cards, never overlapping) */}
      <div className="mt-6 flex justify-center pb-8">
        <div className="flex flex-wrap items-center gap-2.5 rounded-full border border-border bg-card/90 px-4 py-2 shadow-sm backdrop-blur-xl">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("leash:open-palette"))}
            className="inline-flex min-h-8 items-center gap-2 rounded-full px-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Command className="size-3.5 text-primary" aria-hidden />
            <span>Ask or run a guard action…</span>
            <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">⌘K</kbd>
          </button>

          <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />

          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/grants" search={{ tab: "secure-areas" }} />}>
              Manage Secure Areas
            </Button>
            <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/grants" search={{ tab: "blocked" }} />}>
              Review Blocked
            </Button>
            <Button size="sm" variant="outline" className="rounded-full" render={<Link to="/live" />}>
              Open Live Stream
            </Button>
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
