"use client";

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Bot,
  Boxes,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Database,
  ExternalLink,
  FileSearch,
  Filter,
  Gauge,
  Globe2,
  History,
  Menu,
  MoreHorizontal,
  Network,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

type View = "overview" | "explorer" | "technologies" | "changes" | "operations" | "attempts" | "workers" | "settings" | "profile";

type Domain = {
  id: string;
  name: string;
  title: string;
  status: number;
  latency: number;
  lastCrawl: string;
  country: string;
  confidence: number;
  technologies: string[];
  change: string;
  tone: "added" | "removed" | "updated";
  url: string;
  description: string;
  lastCrawledAt: string | null;
  errorType: string | null;
  detections: Array<{ technology: string; confidence: number; evidence: Array<{ id: string; kind: string; value: string; description: string; weight: number }> }>;
  history: Array<{ id: string; status: string; httpStatus: number | null; durationMs: number; errorType: string | null; finishedAt: string }>;
};

type Stats = { domains: number; attempts: number; successful: number; failed: number; detections: number; averageLatencyMs: number };
type ChangeEvent = { id: string; domainId: string; domain: string; eventType: string; technology: string | null; beforeValue: string | null; afterValue: string | null; detectedAt: string };
type CrawlAttempt = { id: string; jobId: string; domainId: string; domain: string; title: string; status: string; httpStatus: number | null; durationMs: number; errorType: string | null; finalUrl: string | null; startedAt: string; finishedAt: string };
type Preferences = { autoRefresh: boolean; compactRows: boolean; defaultView: Exclude<View, "settings" | "profile"> };

const emptyStats: Stats = { domains: 0, attempts: 0, successful: 0, failed: 0, detections: 0, averageLatencyMs: 0 };

function relativeTime(value: string | null) {
  if (!value) return "Never";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

const technologyColor: Record<string, string> = {
  "Next.js": "#111111",
  React: "#087ea4",
  Cloudflare: "#d76a17",
  Stripe: "#635bff",
  HubSpot: "#d95527",
  "Google Analytics": "#e89b18",
};

function TechChip({ name, compact = false }: { name: string; compact?: boolean }) {
  return (
    <span className={`tech-chip ${compact ? "compact" : ""}`}>
      <span className="tech-dot" style={{ background: technologyColor[name] || "#64748b" }} />
      {name}
    </span>
  );
}

function Metric({ label, value, change, direction = "up", accent }: { label: string; value: string; change: string; direction?: "up" | "down"; accent?: string }) {
  return (
    <div className="metric">
      <div className="metric-label">{label}<MoreHorizontal size={16} /></div>
      <div className="metric-value" style={accent ? { color: accent } : undefined}>{value}</div>
      <div className={`metric-change ${direction}`}>
        {direction === "up" ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
        {change} <span>live data</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [view, setView] = useState<View>("overview");
  const [query, setQuery] = useState("");
  const [techFilter, setTechFilter] = useState("All technologies");
  const [selected, setSelected] = useState<Domain | null>(null);
  const [showSubmit, setShowSubmit] = useState(false);
  const [toast, setToast] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [loading, setLoading] = useState(true);
  const [crawling, setCrawling] = useState(false);
  const [changeEvents, setChangeEvents] = useState<ChangeEvent[]>([]);
  const [attempts, setAttempts] = useState<CrawlAttempt[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({ autoRefresh: false, compactRows: false, defaultView: "overview" });
  const [profileName, setProfileName] = useState("Abhishek Sharma");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  async function refreshData() {
    try {
      const [response, changesResponse, attemptsResponse] = await Promise.all([fetch("/api/domains", { cache: "no-store" }), fetch("/api/changes", { cache: "no-store" }), fetch("/api/attempts", { cache: "no-store" })]);
      if (!response.ok || !changesResponse.ok || !attemptsResponse.ok) throw new Error("Could not load crawl data");
      const [payload, changesPayload, attemptsPayload] = await Promise.all([response.json() as Promise<{ domains: Domain[]; stats: Stats }>, changesResponse.json() as Promise<{ changes: ChangeEvent[] }>, attemptsResponse.json() as Promise<{ attempts: CrawlAttempt[] }>]);
      setDomains(payload.domains.map(domain => ({ ...domain, status: domain.errorType ? 0 : domain.status, lastCrawl: relativeTime(domain.lastCrawledAt), country: "—" })));
      setStats(payload.stats);
      setChangeEvents(changesPayload.changes);
      setAttempts(attemptsPayload.attempts);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not load crawl data");
    } finally { setLoading(false); }
  }

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void refreshData();
      try {
        const savedPreferences = window.localStorage.getItem("signalcrawler-preferences");
        const savedProfile = window.localStorage.getItem("signalcrawler-profile-name");
        if (savedPreferences) {
          const parsed = JSON.parse(savedPreferences) as Preferences;
          setPreferences(parsed);
          setView(parsed.defaultView);
        }
        if (savedProfile) setProfileName(savedProfile);
      } catch { /* Ignore invalid browser-local preferences. */ }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!preferences.autoRefresh) return;
    const interval = window.setInterval(() => void refreshData(), 30_000);
    return () => window.clearInterval(interval);
  }, [preferences.autoRefresh]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") setNotificationsOpen(false);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  function updatePreferences(next: Preferences) {
    setPreferences(next);
    window.localStorage.setItem("signalcrawler-preferences", JSON.stringify(next));
    setToast("Dashboard settings updated");
    window.setTimeout(() => setToast(""), 2500);
  }

  function updateProfileName(name: string) {
    const cleanName = name.trim();
    if (!cleanName) return;
    setProfileName(cleanName);
    window.localStorage.setItem("signalcrawler-profile-name", cleanName);
    setToast("Profile updated");
    window.setTimeout(() => setToast(""), 2500);
  }

  const profileInitials = profileName.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();

  const filtered = useMemo(() => domains.filter((domain) => {
    const matchesQuery = domain.name.includes(query.toLowerCase()) || domain.title.toLowerCase().includes(query.toLowerCase());
    const matchesTech = techFilter === "All technologies" || domain.technologies.includes(techFilter);
    return matchesQuery && matchesTech;
  }), [domains, query, techFilter]);

  async function submitJob(values: string[], priority: "low" | "normal" | "high" = "normal") {
    setCrawling(true);
    setToast(`Crawling ${values.length} domain${values.length === 1 ? "" : "s"}…`);
    try {
      const response = await fetch("/api/crawl", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domains: values, priority }) });
      const result = await response.json() as { completed?: number; failed?: number; error?: string };
      if (!response.ok) throw new Error(result.error || "Crawl job failed");
      setShowSubmit(false);
      setToast(`Crawl finished · ${result.completed} succeeded · ${result.failed} failed`);
      await refreshData();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Crawl job failed");
    } finally {
      setCrawling(false);
      window.setTimeout(() => setToast(""), 5000);
    }
  }

  return (
    <div className={`app-shell ${preferences.compactRows ? "compact-rows" : ""}`}>
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <div className="brand" onClick={() => setView("overview")}>
          <span className="brand-mark"><Network size={19} /></span>
          <span>SignalCrawler</span>
        </div>
        <button className="sidebar-close" aria-label="Close navigation" onClick={() => setMobileNav(false)}><X size={19} /></button>
        <nav>
          <p className="nav-label">Workspace</p>
          <button className={view === "overview" ? "active" : ""} onClick={() => { setView("overview"); setMobileNav(false); }}><Gauge size={18} />Overview</button>
          <button className={view === "explorer" ? "active" : ""} onClick={() => { setView("explorer"); setMobileNav(false); }}><Globe2 size={18} />Domain explorer</button>
          <button className={view === "technologies" ? "active" : ""} onClick={() => { setView("technologies"); setMobileNav(false); }}><Sparkles size={18} />Technologies<span className="nav-count">{stats.detections}</span></button>
          <button className={view === "changes" ? "active" : ""} onClick={() => { setView("changes"); setMobileNav(false); }}><History size={18} />Change feed<span className="nav-count">{changeEvents.length}</span></button>
          <p className="nav-label second">System</p>
          <button className={view === "operations" ? "active" : ""} onClick={() => { setView("operations"); setMobileNav(false); }}><Activity size={18} />Operations</button>
          <button className={view === "attempts" ? "active" : ""} onClick={() => { setView("attempts"); setMobileNav(false); }}><Boxes size={18} />Crawl attempts<span className="nav-count">{stats.attempts}</span></button>
          <button className={view === "workers" ? "active" : ""} onClick={() => { setView("workers"); setMobileNav(false); }}><Server size={18} />Workers</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="system-status"><span /><div><strong>Live data connected</strong><small>{stats.attempts} persisted attempts</small></div></div>
          <button className={view === "settings" ? "active" : ""} onClick={() => { setView("settings"); setMobileNav(false); }}><Settings size={18} />Settings</button>
          <button className={`profile profile-button ${view === "profile" ? "active" : ""}`} onClick={() => { setView("profile"); setMobileNav(false); }}><span>{profileInitials}</span><div><strong>{profileName}</strong><small>Owner</small></div><ChevronRight size={16} /></button>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={20} /></button>
          <div className="global-search"><Search size={17} /><input ref={searchRef} value={query} aria-label="Search domains" placeholder="Search domains, technologies, or changes" onChange={(e) => { setQuery(e.target.value); if (e.target.value) setView("explorer"); }} /><kbd>⌘ K</kbd></div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(open => !open)}><Bell size={18} />{(changeEvents.length > 0 || stats.failed > 0) && <span className="notification-dot" />}</button>
            <button className="secondary-button" onClick={() => void refreshData()}><RefreshCw size={16} />Refresh</button>
            <button className="primary-button" onClick={() => setShowSubmit(true)}><Plus size={17} />New crawl</button>
          </div>
        </header>

        {view === "overview" && <Overview domains={domains} stats={stats} attempts={attempts} changes={changeEvents} loading={loading} onExplore={() => setView("explorer")} onOperations={() => setView("operations")} onAttempts={() => setView("attempts")} onDomain={setSelected} />}
        {view === "explorer" && <Explorer filtered={filtered} domains={domains} query={query} setQuery={setQuery} techFilter={techFilter} setTechFilter={setTechFilter} onDomain={setSelected} />}
        {view === "technologies" && <Technologies domains={domains} onSelect={(technology) => { setTechFilter(technology); setView("explorer"); }} onDomain={setSelected} />}
        {view === "changes" && <ChangeFeed changes={changeEvents} domains={domains} onDomain={setSelected} />}
        {view === "attempts" && <CrawlAttempts attempts={attempts} domains={domains} onDomain={setSelected} />}
        {view === "workers" && <Workers attempts={attempts} domains={domains} stats={stats} onDomain={setSelected} />}
        {view === "operations" && <Operations domains={domains} stats={stats} />}
        {view === "settings" && <SettingsView preferences={preferences} onChange={updatePreferences} />}
        {view === "profile" && <ProfileView name={profileName} stats={stats} domains={domains} onSave={updateProfileName} />}
      </main>

      {selected && <DomainDrawer domain={selected} onClose={() => setSelected(null)} onRecrawl={async () => { await submitJob([selected.name]); setSelected(null); }} />}
      {showSubmit && <SubmitModal busy={crawling} onClose={() => !crawling && setShowSubmit(false)} onSubmit={submitJob} />}
      {notificationsOpen && <NotificationsPanel changes={changeEvents} domains={domains} failed={stats.failed} onClose={() => setNotificationsOpen(false)} onChangeFeed={() => { setNotificationsOpen(false); setView("changes"); }} onDomain={(domain) => { setNotificationsOpen(false); setSelected(domain); }} />}
      {toast && <div className="toast"><span><Check size={15} /></span>{toast}</div>}
      {mobileNav && <div className="mobile-overlay" onClick={() => setMobileNav(false)} />}
    </div>
  );
}

function Overview({ domains, stats, attempts, changes, loading, onExplore, onOperations, onAttempts, onDomain }: { domains: Domain[]; stats: Stats; attempts: CrawlAttempt[]; changes: ChangeEvent[]; loading: boolean; onExplore: () => void; onOperations: () => void; onAttempts: () => void; onDomain: (d: Domain) => void }) {
  const [rangeHours, setRangeHours] = useState(24);
  const [rangeAnchor] = useState(() => Date.now());
  const cutoff = rangeAnchor - rangeHours * 60 * 60 * 1000;
  const rangeAttempts = attempts.filter(attempt => new Date(attempt.finishedAt).getTime() >= cutoff);
  const rangeSuccessful = rangeAttempts.filter(attempt => attempt.status === "succeeded").length;
  const rangeFailed = rangeAttempts.length - rangeSuccessful;
  const rangeDomains = new Set(rangeAttempts.map(attempt => attempt.domainId)).size;
  const rangeLatency = rangeAttempts.length ? Math.round(rangeAttempts.reduce((sum, attempt) => sum + attempt.durationMs, 0) / rangeAttempts.length) : 0;
  const rangeChanges = changes.filter(change => new Date(change.detectedAt).getTime() >= cutoff);
  const successRate = rangeAttempts.length ? (rangeSuccessful / rangeAttempts.length * 100).toFixed(1) : "0.0";
  const successHeight = rangeAttempts.length ? Math.max(4, rangeSuccessful / rangeAttempts.length * 100) : 0;
  const failureHeight = rangeAttempts.length ? Math.max(4, rangeFailed / rangeAttempts.length * 100) : 0;
  const recentChanges = domains.filter(domain => domain.change && domain.change !== "Baseline crawl" && domain.lastCrawledAt && new Date(domain.lastCrawledAt).getTime() >= cutoff).slice(0, 5);
  const errors = Object.entries(domains.reduce<Record<string, number>>((acc, domain) => { if (domain.errorType) acc[domain.errorType] = (acc[domain.errorType] ?? 0) + 1; return acc; }, {}));
  return (
    <div className="page-content">
      <section className="page-heading">
        <div><p className="eyebrow">Live intelligence</p><h1>Web signal overview</h1><p>Continuous crawl and technology change telemetry across your domain universe.</p></div>
        <div className="range-control"><button className={rangeHours === 24 ? "active" : ""} onClick={() => setRangeHours(24)}>24 hours</button><button className={rangeHours === 168 ? "active" : ""} onClick={() => setRangeHours(168)}>7 days</button><button className={rangeHours === 720 ? "active" : ""} onClick={() => setRangeHours(720)}>30 days</button></div>
      </section>

      <section className="metrics-grid">
        <Metric label="Domains crawled" value={loading ? "—" : String(rangeDomains)} change={`${rangeHours / 24} day range`} />
        <Metric label="Success rate" value={`${successRate}%`} change={`${rangeSuccessful} successful`} />
        <Metric label="Avg. latency" value={`${rangeLatency}ms`} change={`${rangeAttempts.length} attempts`} />
        <Metric label="Changes" value={String(rangeChanges.length)} change="detected in range" accent="#147458" />
      </section>

      <section className="overview-grid">
        <div className="panel throughput-panel">
          <div className="panel-header"><div><h2>Persisted crawl outcomes</h2><p>All attempts in the live dataset</p></div><div className="legend"><span><i className="mint" />Successful</span><span><i className="coral" />Failed</span></div></div>
          <div className="chart-wrap">
            <div className="y-axis"><span>{rangeAttempts.length}</span><span /><span /><span /><span>0</span></div>
            <div className="chart-area">
              <div className="grid-lines"><i /><i /><i /><i /><i /></div>
              <div className="bar-chart">
                <div className="bar-group" style={{ maxWidth: 90 }}><span className="bar-success" style={{ height: `${successHeight}%` }} /><span className="bar-fail" style={{ height: `${failureHeight}%` }} /></div>
              </div>
              <div className="chart-tooltip"><strong>{rangeSuccessful} / {rangeAttempts.length}</strong><span>successful attempts</span></div>
            </div>
          </div>
          <div className="x-axis"><span>First crawl</span><span>Durable history grows with each recrawl</span><span>Latest</span></div>
        </div>

        <div className="panel pipeline-panel">
          <div className="panel-header"><div><h2>Pipeline health</h2><p>Current stage utilization</p></div><button className="icon-button" aria-label="Open operations" onClick={onOperations}><ArrowUpRight size={16} /></button></div>
          <div className="pipeline-list">
            {[
              ["Submission", `${stats.attempts} persisted attempts`, stats.attempts ? 100 : 0, "#111111"],
              ["Crawler", `${stats.successful} successful fetches`, Number(successRate), "#18a77d"],
              ["Snapshots", `${stats.successful} bounded excerpts`, stats.successful ? 100 : 0, "#3478f6"],
              ["Detector", `${stats.detections} explainable signals`, stats.detections ? 100 : 0, "#9b6bf2"],
              ["Changes", "Compared on every recrawl", stats.attempts > stats.domains ? 100 : 0, "#e2a735"],
            ].map(([name, detail, value, color]) => <div className="pipeline-row" key={String(name)}><div className="pipeline-icon" style={{ background: `${color}16`, color: String(color) }}>{name === "Scheduler" ? <Clock3 size={17} /> : name === "Crawler" ? <Globe2 size={17} /> : name === "Parser" ? <FileSearch size={17} /> : name === "Detector" ? <Sparkles size={17} /> : <Database size={17} />}</div><div className="pipeline-info"><div><strong>{name}</strong><span>{detail}</span></div><div className="progress"><i style={{ width: `${value}%`, background: String(color) }} /></div></div><span className="percent">{value}%</span></div>)}
          </div>
        </div>
      </section>

      <section className="lower-grid">
        <div className="panel changes-panel">
          <div className="panel-header"><div><h2>Recent intelligence changes</h2><p>High-confidence changes detected across the web</p></div><button className="text-button" onClick={onExplore}>View explorer <ChevronRight size={15} /></button></div>
          <div className="change-list">
            {recentChanges.map((domain) => <button className="change-row" key={domain.id} onClick={() => onDomain(domain)}><span className={`change-icon ${domain.tone === "added" ? "mint" : domain.tone === "removed" ? "coral" : "amber"}`}>{domain.tone === "added" ? <Plus size={15} /> : domain.tone === "removed" ? <X size={15} /> : <RefreshCw size={14} />}</span><div className="change-copy"><div><strong>{domain.name}</strong><span>{domain.change}</span></div><small>Confirmed from persisted crawl evidence</small></div>{domain.technologies[0] && <TechChip name={domain.technologies[0]} compact />}<time>{domain.lastCrawl}</time><ChevronRight size={16} /></button>)}
            {!recentChanges.length && <div className="empty-state"><History size={26} /><h3>No changes yet</h3><p>Recrawl a domain after its technology stack changes to create a real event.</p></div>}
          </div>
        </div>

        <div className="panel errors-panel">
          <div className="panel-header"><div><h2>Failure distribution</h2><p>Real classified crawl failures</p></div><button className="icon-button" aria-label="Open crawl attempts" onClick={onAttempts}><ArrowUpRight size={16} /></button></div>
          <div className="donut-row"><div className="donut" style={{ background: `conic-gradient(#ef795f 0 ${stats.attempts ? stats.failed / stats.attempts * 100 : 0}%, #dce7e1 0)` }}><div><strong>{stats.failed}</strong><span>failures</span></div></div><div className="error-legend">{errors.map(([name, value], index) => <div key={name}><span><i style={{ background: ["#ef795f", "#e7aa35", "#7c82ee", "#55a8d8"][index % 4] }} />{name}</span><strong>{value}</strong></div>)}{!errors.length && <div><span><i style={{ background: "#45b890" }} />No failures recorded</span><strong>0</strong></div>}</div></div>
          <button className="full-button" onClick={onExplore}>Inspect failed crawls <ArrowUpRight size={15} /></button>
        </div>
      </section>
    </div>
  );
}

function ChangeFeed({ changes, domains, onDomain }: { changes: ChangeEvent[]; domains: Domain[]; onDomain: (domain: Domain) => void }) {
  const [eventFilter, setEventFilter] = useState("all");
  const filteredChanges = eventFilter === "all" ? changes : changes.filter(change => change.eventType === eventFilter);
  const additions = changes.filter(change => change.eventType === "technology_added").length;
  const removals = changes.filter(change => change.eventType === "technology_removed").length;
  const metadata = changes.filter(change => change.eventType === "title_changed").length;
  const eventTypes = [...new Set(changes.map(change => change.eventType))].sort();

  function eventCopy(change: ChangeEvent) {
    if (change.eventType === "technology_added") return { title: `${change.technology} added`, detail: `A new ${change.technology} signal appeared in the latest crawl.`, tone: "mint" };
    if (change.eventType === "technology_removed") return { title: `${change.technology} removed`, detail: `No current ${change.technology} evidence remained after the latest crawl.`, tone: "coral" };
    if (change.eventType === "title_changed") return { title: "Page title changed", detail: `${change.beforeValue || "(empty)"} → ${change.afterValue || "(empty)"}`, tone: "amber" };
    return { title: "Baseline created", detail: change.afterValue || "Initial crawl snapshot persisted.", tone: "neutral" };
  }

  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Historical intelligence</p><h1>Change feed</h1><p>Immutable events derived by comparing persisted crawl results over time.</p></div><select className="change-filter" value={eventFilter} onChange={event => setEventFilter(event.target.value)} aria-label="Filter change events"><option value="all">All events</option>{eventTypes.map(type => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></section>
      <section className="change-metrics">
        <div><span className="mint"><Plus size={15} /></span><p>Added<strong>{additions}</strong></p></div>
        <div><span className="coral"><X size={15} /></span><p>Removed<strong>{removals}</strong></p></div>
        <div><span className="amber"><RefreshCw size={14} /></span><p>Metadata updates<strong>{metadata}</strong></p></div>
        <div><span className="neutral"><History size={15} /></span><p>Total events<strong>{changes.length}</strong></p></div>
      </section>
      <section className="panel change-feed-panel">
        <div className="change-feed-head"><span>Event</span><span>Domain</span><span>Evidence</span><span>Detected</span><span /></div>
        {filteredChanges.map(change => {
          const copy = eventCopy(change);
          const domain = domains.find(item => item.id === change.domainId);
          return <div className="change-feed-row" key={change.id}><span className="change-event"><i className={copy.tone}>{copy.tone === "mint" ? <Plus size={14} /> : copy.tone === "coral" ? <X size={14} /> : copy.tone === "amber" ? <RefreshCw size={13} /> : <History size={14} />}</i><span><strong>{copy.title}</strong><small>{change.eventType.replaceAll("_", " ")}</small></span></span><span className="change-domain"><strong>{change.domain}</strong><small>{domain?.title || "Persisted domain"}</small></span><span className="change-evidence">{change.technology && <TechChip name={change.technology} compact />}<small>{copy.detail}</small></span><time>{relativeTime(change.detectedAt)}</time><button className="icon-button" aria-label={`Open ${change.domain}`} disabled={!domain} onClick={() => domain && onDomain(domain)}><ChevronRight size={16} /></button></div>;
        })}
        {!filteredChanges.length && <div className="empty-state"><History size={28} /><h3>No matching change events</h3><p>Run a baseline crawl, then recrawl later to create real before-and-after events.</p></div>}
      </section>
      <div className="technology-note"><Database size={15} /><span>Events are generated from stored crawl comparisons and are never inferred from seeded dashboard data.</span></div>
    </div>
  );
}

function Technologies({ domains, onSelect, onDomain }: { domains: Domain[]; onSelect: (technology: string) => void; onDomain: (domain: Domain) => void }) {
  const inventory = new Map<string, { technology: string; confidence: number; evidence: number; domains: Domain[] }>();
  for (const domain of domains) for (const detection of domain.detections) {
    const current = inventory.get(detection.technology) ?? { technology: detection.technology, confidence: 0, evidence: 0, domains: [] };
    current.confidence += detection.confidence;
    current.evidence += detection.evidence.length;
    current.domains.push(domain);
    inventory.set(detection.technology, current);
  }
  const rows = [...inventory.values()].sort((a, b) => b.domains.length - a.domains.length || a.technology.localeCompare(b.technology));
  const evidenceTotal = rows.reduce((sum, row) => sum + row.evidence, 0);
  const averageConfidence = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.confidence / row.domains.length, 0) / rows.length * 100) : 0;

  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Explainable detection</p><h1>Technology inventory</h1><p>Every technology below comes from persisted evidence collected during real crawls.</p></div><button className="secondary-button" onClick={() => onSelect("All technologies")}><Globe2 size={16} />View all domains</button></section>
      <section className="technology-metrics">
        <div><span><Sparkles size={16} /></span><p>Technologies<strong>{rows.length}</strong></p></div>
        <div><span><Globe2 size={16} /></span><p>Domains with signals<strong>{domains.filter(domain => domain.detections.length).length}</strong></p></div>
        <div><span><FileSearch size={16} /></span><p>Evidence records<strong>{evidenceTotal}</strong></p></div>
        <div><span><ShieldCheck size={16} /></span><p>Average confidence<strong>{averageConfidence}%</strong></p></div>
      </section>
      <section className="panel technology-panel">
        <div className="technology-head"><span>Technology</span><span>Detected on</span><span>Avg. confidence</span><span>Evidence</span><span>Domains</span><span /></div>
        {rows.map(row => {
          const confidence = Math.round(row.confidence / row.domains.length * 100);
          return <div className="technology-row" key={row.technology}><span className="technology-name"><i style={{ background: technologyColor[row.technology] || "#64748b" }} /><strong>{row.technology}</strong></span><span><b>{row.domains.length}</b> domain{row.domains.length === 1 ? "" : "s"}</span><span className="confidence-cell"><div><i style={{ width: `${confidence}%` }} /></div><b>{confidence}%</b></span><span><b>{row.evidence}</b> signal{row.evidence === 1 ? "" : "s"}</span><span className="technology-domains">{row.domains.slice(0, 3).map(domain => <button key={domain.id} onClick={() => onDomain(domain)}>{domain.name}</button>)}</span><span><button className="icon-button" aria-label={`View ${row.technology} domains`} onClick={() => onSelect(row.technology)}><ChevronRight size={16} /></button></span></div>;
        })}
        {!rows.length && <div className="empty-state"><Sparkles size={28} /><h3>No technologies detected yet</h3><p>Run a crawl to build the live technology inventory.</p></div>}
      </section>
      <div className="technology-note"><Database size={15} /><span>Counts are calculated from current detection rows. Historical detections remain stored for change analysis.</span></div>
    </div>
  );
}

function Explorer({ filtered, domains, query, setQuery, techFilter, setTechFilter, onDomain }: { filtered: Domain[]; domains: Domain[]; query: string; setQuery: (s: string) => void; techFilter: string; setTechFilter: (s: string) => void; onDomain: (d: Domain) => void }) {
  const availableTechnologies = [...new Set(domains.flatMap(domain => domain.technologies))].sort();
  const [showFilters, setShowFilters] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [changeFilter, setChangeFilter] = useState("all");
  const [latencyFilter, setLatencyFilter] = useState("all");
  const [displayMode, setDisplayMode] = useState<"table" | "signals">("table");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const finalFiltered = filtered.filter(domain => {
    const statusMatches = statusFilter === "all" || (statusFilter === "success" ? domain.status >= 200 && domain.status < 400 : Boolean(domain.errorType) || domain.status >= 400 || domain.status === 0);
    const changeMatches = changeFilter === "all" || (changeFilter === "changed" ? domain.change !== "Baseline crawl" : domain.change === "Baseline crawl");
    const latencyMatches = latencyFilter === "all" || (latencyFilter === "fast" ? domain.latency < 500 : latencyFilter === "medium" ? domain.latency >= 500 && domain.latency < 1500 : domain.latency >= 1500);
    return statusMatches && changeMatches && latencyMatches;
  });
  const pageCount = Math.max(1, Math.ceil(finalFiltered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = finalFiltered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeFilterCount = [statusFilter, changeFilter, latencyFilter].filter(value => value !== "all").length;

  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Searchable intelligence</p><h1>Domain explorer</h1><p>Filter your persisted crawl dataset by stack, response state, and detected changes.</p></div><button className="secondary-button" onClick={() => downloadResults(finalFiltered)}><Upload size={16} />Export results</button></section>
      <section className="query-builder">
        <div className="query-search"><Search size={17} /><input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search hostname or company title" /></div>
        <select aria-label="Technology filter" value={techFilter} onChange={(e) => { setTechFilter(e.target.value); setPage(1); }}><option>All technologies</option>{availableTechnologies.map(technology => <option key={technology}>{technology}</option>)}</select>
        <button className={showFilters ? "active" : ""} onClick={() => setShowFilters(open => !open)}><Filter size={16} />More filters{activeFilterCount > 0 && <span>{activeFilterCount}</span>}</button>
        <div className="saved-query"><Zap size={15} />Live database query</div>
      </section>
      {showFilters && <section className="advanced-filters"><label>Response<select value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }}><option value="all">All responses</option><option value="success">Successful</option><option value="failed">Failed</option></select></label><label>Change state<select value={changeFilter} onChange={event => { setChangeFilter(event.target.value); setPage(1); }}><option value="all">All changes</option><option value="changed">Changed</option><option value="baseline">Baseline only</option></select></label><label>Latency<select value={latencyFilter} onChange={event => { setLatencyFilter(event.target.value); setPage(1); }}><option value="all">Any latency</option><option value="fast">Under 500 ms</option><option value="medium">500–1,499 ms</option><option value="slow">1,500+ ms</option></select></label><button onClick={() => { setStatusFilter("all"); setChangeFilter("all"); setLatencyFilter("all"); setPage(1); }}>Clear filters</button></section>}
      <div className="results-summary"><strong>{finalFiltered.length.toLocaleString()} persisted results</strong><span>Loaded from the live database</span><div><button className={displayMode === "table" ? "active" : ""} onClick={() => setDisplayMode("table")}>Table</button><button className={displayMode === "signals" ? "active" : ""} onClick={() => setDisplayMode("signals")}>Signals</button></div></div>
      {displayMode === "table" ? <section className="data-table panel">
        <div className="table-head"><span>Domain</span><span>Technology stack</span><span>Last crawl</span><span>Response</span><span>Latest change</span><span /></div>
        {pageRows.map((domain) => <button className="table-row" key={domain.name} onClick={() => onDomain(domain)}><span className="domain-cell"><i>{domain.name.slice(0, 2).toUpperCase()}</i><span><strong>{domain.name}</strong><small>{domain.title}</small></span></span><span className="stack-cell">{domain.technologies.slice(0, 3).map(t => <TechChip key={t} name={t} compact />)}{domain.technologies.length > 3 && <em>+{domain.technologies.length - 3}</em>}</span><span className="crawl-cell"><strong>{domain.lastCrawl}</strong><small>{domain.latency} ms</small></span><span><b className={`status-badge ${domain.status >= 200 && domain.status < 400 ? "success" : "warning"}`}>{domain.status || domain.errorType}</b></span><span><b className={`change-badge ${domain.tone}`}>{domain.change}</b></span><span><ChevronRight size={16} /></span></button>)}
        {!pageRows.length && <div className="empty-state"><Search size={28} /><h3>No matching domains</h3><p>Try removing a filter or broadening your search.</p></div>}
      </section> : <section className="signal-grid">{pageRows.map(domain => <button className="panel signal-card" key={domain.id} onClick={() => onDomain(domain)}><div><span>{domain.name.slice(0, 2).toUpperCase()}</span><div><strong>{domain.name}</strong><small>{domain.detections.length} current detections · {domain.confidence}% top confidence</small></div><ChevronRight size={16} /></div><div className="signal-card-stack">{domain.technologies.map(technology => <TechChip key={technology} name={technology} compact />)}{!domain.technologies.length && <em>No supported signals detected</em>}</div><footer><span>{domain.status || domain.errorType}</span><span>{domain.latency} ms</span><span>{domain.change}</span></footer></button>)}{!pageRows.length && <div className="panel empty-state"><Search size={28} /><h3>No matching signals</h3><p>Try removing a filter or broadening your search.</p></div>}</section>}
      <div className="pagination"><span>Showing {finalFiltered.length ? (safePage - 1) * pageSize + 1 : 0}–{Math.min(safePage * pageSize, finalFiltered.length)} of {finalFiltered.length} stored domains</span><div><button disabled={safePage === 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</button>{Array.from({ length: pageCount }, (_, index) => index + 1).slice(Math.max(0, safePage - 3), Math.max(5, safePage + 2)).map(pageNumber => <button key={pageNumber} className={safePage === pageNumber ? "active" : ""} onClick={() => setPage(pageNumber)}>{pageNumber}</button>)}<button disabled={safePage === pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Next</button></div></div>
    </div>
  );
}

function downloadResults(rows: Domain[]) {
  const payload = rows.map(({ name, title, status, latency, technologies, change }) => ({ name, title, status, latency, technologies, change }));
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "signalcrawler-results.json";
  link.click();
  URL.revokeObjectURL(url);
}

function CrawlAttempts({ attempts, domains, onDomain }: { attempts: CrawlAttempt[]; domains: Domain[]; onDomain: (domain: Domain) => void }) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [errorFilter, setErrorFilter] = useState("all");
  const errorTypes = [...new Set(attempts.map(attempt => attempt.errorType).filter((value): value is string => Boolean(value)))].sort();
  const filteredAttempts = attempts.filter(attempt => (statusFilter === "all" || attempt.status === statusFilter) && (errorFilter === "all" || attempt.errorType === errorFilter));
  const succeeded = attempts.filter(attempt => attempt.status === "succeeded").length;
  const failed = attempts.length - succeeded;
  const averageDuration = attempts.length ? Math.round(attempts.reduce((sum, attempt) => sum + attempt.durationMs, 0) / attempts.length) : 0;

  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Execution history</p><h1>Crawl attempts</h1><p>Every persisted request outcome, response code, failure class, and measured duration.</p></div><div className="attempt-filters"><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} aria-label="Filter attempt status"><option value="all">All outcomes</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option></select><select value={errorFilter} onChange={event => setErrorFilter(event.target.value)} aria-label="Filter attempt error"><option value="all">All error types</option>{errorTypes.map(type => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></div></section>
      <section className="attempt-metrics">
        <div><span className="neutral"><Boxes size={15} /></span><p>Total attempts<strong>{attempts.length}</strong></p></div>
        <div><span className="mint"><Check size={15} /></span><p>Succeeded<strong>{succeeded}</strong></p></div>
        <div><span className="coral"><X size={15} /></span><p>Failed<strong>{failed}</strong></p></div>
        <div><span className="amber"><Clock3 size={15} /></span><p>Average duration<strong>{averageDuration} ms</strong></p></div>
      </section>
      <section className="panel attempts-panel">
        <div className="attempts-head"><span>Domain</span><span>Outcome</span><span>HTTP / error</span><span>Duration</span><span>Job</span><span>Finished</span><span /></div>
        {filteredAttempts.map(attempt => {
          const domain = domains.find(item => item.id === attempt.domainId);
          const successful = attempt.status === "succeeded";
          return <div className="attempt-row" key={attempt.id}><span className="attempt-domain"><i>{attempt.domain.slice(0, 2).toUpperCase()}</i><span><strong>{attempt.domain}</strong><small>{attempt.title || attempt.finalUrl || "Persisted domain"}</small></span></span><span><b className={`attempt-status ${successful ? "success" : "failed"}`}>{successful ? <Check size={12} /> : <X size={12} />}{attempt.status}</b></span><span className="attempt-result"><strong>{successful ? `HTTP ${attempt.httpStatus ?? "—"}` : attempt.errorType || "UNKNOWN_ERROR"}</strong><small>{successful ? "Response stored" : "Terminal failure"}</small></span><span className="attempt-duration"><Clock3 size={13} />{attempt.durationMs} ms</span><code>{attempt.jobId.slice(0, 8)}</code><time title={new Date(attempt.finishedAt).toLocaleString()}>{relativeTime(attempt.finishedAt)}</time><button className="icon-button" aria-label={`Open ${attempt.domain}`} disabled={!domain} onClick={() => domain && onDomain(domain)}><ChevronRight size={16} /></button></div>;
        })}
        {!filteredAttempts.length && <div className="empty-state"><Boxes size={28} /><h3>No matching crawl attempts</h3><p>Change the filters or run a new crawl to create a persisted attempt.</p></div>}
      </section>
      <div className="technology-note"><Database size={15} /><span>Showing {filteredAttempts.length} of {attempts.length} latest persisted attempts. New crawls appear here after completion.</span></div>
    </div>
  );
}

function Workers({ attempts, domains, stats, onDomain }: { attempts: CrawlAttempt[]; domains: Domain[]; stats: Stats; onDomain: (domain: Domain) => void }) {
  const latestAttempt = attempts[0];
  const successRate = attempts.length ? Math.round(attempts.filter(attempt => attempt.status === "succeeded").length / attempts.length * 100) : 0;
  const evidenceCount = domains.reduce((sum, domain) => sum + domain.detections.reduce((detectionSum, detection) => detectionSum + detection.evidence.length, 0), 0);
  const recentAttempts = attempts.slice(0, 6);
  const workers = [
    { name: "crawler-api", icon: Globe2, role: "Fetch and classify public web responses", runs: stats.attempts, output: `${stats.successful} snapshots`, health: successRate, runtime: "Edge · on demand", limit: "20 domains / job" },
    { name: "detector-etl", icon: Sparkles, role: "Extract explainable technology signals", runs: stats.successful, output: `${evidenceCount} evidence rows`, health: stats.successful ? 100 : 0, runtime: "Edge · inline", limit: "16 detection rules" },
  ];

  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Execution components</p><h1>Workers</h1><p>Live workload and health signals for the components that execute each crawl job.</p></div><div className="ops-state"><span />{latestAttempt ? `Last activity ${relativeTime(latestAttempt.finishedAt)}` : "Ready for first crawl"}</div></section>
      <section className="worker-metrics">
        <Metric label="Active components" value="2" change="deployed" />
        <Metric label="Worker runs" value={String(stats.attempts + stats.successful)} change="observed" />
        <Metric label="Crawler success" value={`${successRate}%`} change={`${stats.failed} failures`} direction={stats.failed ? "down" : "up"} />
        <Metric label="Evidence emitted" value={String(evidenceCount)} change="persisted" accent="#147458" />
      </section>
      <section className="worker-card-grid">
        {workers.map(worker => {
          const Icon = worker.icon;
          return <article className="panel worker-card" key={worker.name}><div className="worker-card-top"><span><Icon size={18} /></span><div><h2>{worker.name}</h2><p>{worker.role}</p></div><b><i />Operational</b></div><div className="worker-health"><div><span>Observed health</span><strong>{worker.health}%</strong></div><div className="worker-health-track"><i style={{ width: `${worker.health}%` }} /></div></div><dl><div><dt>Execution</dt><dd>{worker.runtime}</dd></div><div><dt>Runs</dt><dd>{worker.runs}</dd></div><div><dt>Output</dt><dd>{worker.output}</dd></div><div><dt>Bound</dt><dd>{worker.limit}</dd></div></dl></article>;
        })}
      </section>
      <section className="panel worker-activity-panel">
        <div className="panel-header"><div><h2>Recent worker activity</h2><p>Latest persisted handoffs from fetch to detection</p></div><span className="status-badge success">Live</span></div>
        <div className="worker-activity-head"><span>Domain</span><span>Crawler</span><span>Detector input</span><span>Duration</span><span>Finished</span><span /></div>
        {recentAttempts.map(attempt => {
          const domain = domains.find(item => item.id === attempt.domainId);
          const successful = attempt.status === "succeeded";
          return <div className="worker-activity-row" key={attempt.id}><span className="worker-activity-domain"><strong>{attempt.domain}</strong><small>{attempt.jobId.slice(0, 8)}</small></span><span><b className={`attempt-status ${successful ? "success" : "failed"}`}>{successful ? <Check size={12} /> : <X size={12} />}{successful ? `HTTP ${attempt.httpStatus}` : "Failed"}</b></span><span className="worker-handoff"><i className={successful ? "complete" : "stopped"} />{successful ? "Snapshot analyzed" : attempt.errorType || "No snapshot"}</span><span>{attempt.durationMs} ms</span><time>{relativeTime(attempt.finishedAt)}</time><button className="icon-button" aria-label={`Open ${attempt.domain}`} disabled={!domain} onClick={() => domain && onDomain(domain)}><ChevronRight size={16} /></button></div>;
        })}
        {!recentAttempts.length && <div className="empty-state"><Server size={28} /><h3>No worker activity yet</h3><p>Run the first crawl to create a real execution trace.</p></div>}
      </section>
      <div className="technology-note"><Database size={15} /><span>Worker activity is calculated from persisted crawl attempts, snapshots, detections, and evidence records.</span></div>
    </div>
  );
}

function Operations({ domains, stats }: { domains: Domain[]; stats: Stats }) {
  const failures = domains.filter(domain => domain.errorType);
  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Hosted runtime</p><h1>Operations</h1><p>Durable attempts, classified failures, and on-demand crawl execution.</p></div><div className="ops-state"><span />Live · database connected</div></section>
      <section className="ops-metrics"><Metric label="Persisted attempts" value={String(stats.attempts)} change="all time" /><Metric label="Successful" value={String(stats.successful)} change="completed" /><Metric label="Failed" value={String(stats.failed)} change="classified" direction={stats.failed ? "down" : "up"} /><Metric label="Average latency" value={`${stats.averageLatencyMs}ms`} change="observed" /></section>
      <section className="panel worker-panel">
        <div className="panel-header"><div><h2>Execution model</h2><p>The hosted MVP runs bounded crawl jobs on demand</p></div><span className="status-badge success">Operational</span></div>
        <div className="worker-head"><span>Component</span><span>Runtime</span><span>State</span><span>Limit</span><span>Storage</span><span>Health</span></div>
        <div className="worker-row"><span><i className="worker-status" /><strong>crawler-api</strong></span><span>Edge</span><span><b>On demand</b></span><span>20 domains/job</span><span>Durable DB</span><span>Healthy</span></div>
        <div className="worker-row"><span><i className="worker-status" /><strong>detector-etl</strong></span><span>Edge</span><span><b>Inline</b></span><span>16 rules</span><span>Evidence rows</span><span>Healthy</span></div>
      </section>
      <section className="operations-grid">
        <div className="panel jobs-panel"><div className="panel-header"><div><h2>Recent crawl attempts</h2><p>Latest real outcomes from stored domain history</p></div></div>{domains.flatMap(domain => domain.history.slice(0, 2).map(attempt => ({ ...attempt, domain: domain.name }))).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt)).slice(0, 8).map(attempt => <div className="job-row" key={attempt.id}><span className="job-play"><Play size={13} /></span><div><strong>{attempt.domain}</strong><small>{attempt.status} · {attempt.errorType ?? `HTTP ${attempt.httpStatus}`}</small></div><span>{attempt.durationMs} ms</span><div className="job-progress"><i style={{ width: attempt.status === "succeeded" ? "100%" : "25%" }} /></div><b>{attempt.status === "succeeded" ? "OK" : "FAIL"}</b></div>)}{!stats.attempts && <div className="empty-state"><Activity size={26} /><h3>No attempts yet</h3><p>Submit the first crawl job to populate operations data.</p></div>}</div>
        <div className="panel retry-panel"><div className="panel-header"><div><h2>Classified failures</h2><p>Terminal results from real requests</p></div></div>{failures.map(domain => <div className="retry-row" key={domain.id}><span className="halt"><ShieldCheck size={14} /></span><div><strong>{domain.errorType}</strong><small>{domain.name} · {domain.lastCrawl}</small></div><b>1</b></div>)}{!failures.length && <div className="empty-state"><ShieldCheck size={26} /><h3>No failures</h3><p>Failures will appear here with their retry classification.</p></div>}</div>
      </section>
    </div>
  );
}

function SettingsView({ preferences, onChange }: { preferences: Preferences; onChange: (next: Preferences) => void }) {
  return (
    <div className="page-content settings-page">
      <section className="page-heading"><div><p className="eyebrow">Workspace preferences</p><h1>Settings</h1><p>Configure how this browser displays and refreshes your SignalCrawler workspace.</p></div><span className="settings-saved"><Check size={14} />Saved in this browser</span></section>
      <section className="settings-layout">
        <div className="panel settings-panel">
          <div className="panel-header"><div><h2>Dashboard behavior</h2><p>These controls take effect immediately</p></div><Settings size={18} /></div>
          <label className="setting-row"><span><strong>Automatic refresh</strong><small>Reload live domains, attempts, and events every 30 seconds.</small></span><input type="checkbox" checked={preferences.autoRefresh} onChange={event => onChange({ ...preferences, autoRefresh: event.target.checked })} /></label>
          <label className="setting-row"><span><strong>Compact table rows</strong><small>Show more crawl and worker records on screen.</small></span><input type="checkbox" checked={preferences.compactRows} onChange={event => onChange({ ...preferences, compactRows: event.target.checked })} /></label>
          <label className="setting-select"><span><strong>Default section</strong><small>Open this section when SignalCrawler loads.</small></span><select value={preferences.defaultView} onChange={event => onChange({ ...preferences, defaultView: event.target.value as Preferences["defaultView"] })}><option value="overview">Overview</option><option value="explorer">Domain explorer</option><option value="technologies">Technologies</option><option value="changes">Change feed</option><option value="operations">Operations</option><option value="attempts">Crawl attempts</option><option value="workers">Workers</option></select></label>
        </div>
        <aside className="panel runtime-settings">
          <div className="panel-header"><div><h2>Crawler safeguards</h2><p>Production-enforced limits</p></div><ShieldCheck size={18} /></div>
          <dl><div><dt>Robots policy</dt><dd>Always respected</dd></div><div><dt>Request timeout</dt><dd>12 seconds</dd></div><div><dt>Response limit</dt><dd>2 MB</dd></div><div><dt>Job size</dt><dd>20 domains</dd></div></dl>
          <p><CircleAlert size={15} />Runtime safeguards are read-only because they protect the hosted crawler and target websites.</p>
        </aside>
      </section>
    </div>
  );
}

function ProfileView({ name, stats, domains, onSave }: { name: string; stats: Stats; domains: Domain[]; onSave: (name: string) => void }) {
  const [draftName, setDraftName] = useState(name);
  const initials = name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  const evidenceCount = domains.reduce((sum, domain) => sum + domain.detections.reduce((inner, detection) => inner + detection.evidence.length, 0), 0);
  return (
    <div className="page-content profile-page">
      <section className="page-heading"><div><p className="eyebrow">Workspace owner</p><h1>Profile</h1><p>Manage the identity shown inside this SignalCrawler workspace.</p></div><span className="owner-badge"><ShieldCheck size={14} />Owner access</span></section>
      <section className="profile-layout">
        <div className="panel profile-editor">
          <div className="profile-hero"><span>{initials}</span><div><h2>{name}</h2><p>SignalCrawler workspace owner</p></div></div>
          <form onSubmit={event => { event.preventDefault(); onSave(draftName); }}><label>Display name<input value={draftName} maxLength={60} onChange={event => setDraftName(event.target.value)} /></label><label>Workspace role<input value="Owner" readOnly /></label><div className="profile-form-footer"><small>Name changes are saved only for this workspace in your browser.</small><button className="primary-button" type="submit" disabled={!draftName.trim() || draftName.trim() === name}><Check size={15} />Save profile</button></div></form>
        </div>
        <aside className="panel profile-summary">
          <div className="panel-header"><div><h2>Owned workspace</h2><p>Current persisted dataset</p></div><UserRound size={18} /></div>
          <div className="profile-workspace"><span className="brand-mark"><Network size={18} /></span><div><strong>SignalCrawler</strong><small>Web intelligence operations</small></div></div>
          <dl><div><dt>Domains</dt><dd>{stats.domains}</dd></div><div><dt>Crawl attempts</dt><dd>{stats.attempts}</dd></div><div><dt>Detections</dt><dd>{stats.detections}</dd></div><div><dt>Evidence rows</dt><dd>{evidenceCount}</dd></div></dl>
        </aside>
      </section>
    </div>
  );
}

function NotificationsPanel({ changes, domains, failed, onClose, onChangeFeed, onDomain }: { changes: ChangeEvent[]; domains: Domain[]; failed: number; onClose: () => void; onChangeFeed: () => void; onDomain: (domain: Domain) => void }) {
  const recentChanges = changes.slice(0, 5);
  const failures = domains.filter(domain => domain.errorType).slice(0, 3);
  return <div className="notifications-wrap"><button className="notifications-overlay" aria-label="Close notifications" onClick={onClose} /><aside className="notifications-panel"><header><div><h2>Notifications</h2><p>{recentChanges.length + failures.length} current workspace updates</p></div><button className="icon-button" aria-label="Close notifications" onClick={onClose}><X size={17} /></button></header><section><h3>Recent changes</h3>{recentChanges.map(change => { const domain = domains.find(item => item.id === change.domainId); return <button key={change.id} disabled={!domain} onClick={() => domain && onDomain(domain)}><span className="notification-icon change"><History size={14} /></span><span><strong>{change.domain}</strong><small>{change.eventType.replaceAll("_", " ")} · {relativeTime(change.detectedAt)}</small></span><ChevronRight size={15} /></button>; })}{!recentChanges.length && <p className="notification-empty">No change events yet.</p>}</section><section><h3>Failed crawls · {failed}</h3>{failures.map(domain => <button key={domain.id} onClick={() => onDomain(domain)}><span className="notification-icon failure"><CircleAlert size={14} /></span><span><strong>{domain.name}</strong><small>{domain.errorType} · {domain.lastCrawl}</small></span><ChevronRight size={15} /></button>)}{!failures.length && <p className="notification-empty">No current crawl failures.</p>}</section><footer><button className="secondary-button" onClick={onChangeFeed}>Open change feed <ArrowUpRight size={14} /></button></footer></aside></div>;
}

function DomainDrawer({ domain, onClose, onRecrawl }: { domain: Domain; onClose: () => void; onRecrawl: () => Promise<void> }) {
  const signals = domain.detections.flatMap(detection => detection.evidence.map(item => ({ ...item, technology: detection.technology, confidence: detection.confidence })));
  return <div className="drawer-wrap"><div className="drawer-overlay" onClick={onClose} /><aside className="drawer"><div className="drawer-top"><div className="drawer-domain"><span>{domain.name.slice(0, 2).toUpperCase()}</span><div><p>Live company intelligence</p><h2>{domain.name}</h2></div></div><button className="icon-button" onClick={onClose} aria-label="Close domain detail"><X size={20} /></button></div><div className="drawer-actions"><button className="primary-button" onClick={() => void onRecrawl()}><RefreshCw size={15} />Recrawl</button><button className="secondary-button" onClick={() => window.open(domain.url, "_blank", "noopener,noreferrer")}><ExternalLink size={15} />Visit site</button></div><div className="drawer-summary"><div><span>Status</span><strong className={domain.status >= 200 && domain.status < 400 ? "status-ok" : ""}><i />{domain.status || domain.errorType || "Unknown"}</strong></div><div><span>Last crawl</span><strong>{domain.lastCrawl}</strong></div><div><span>Latency</span><strong>{domain.latency} ms</strong></div><div><span>Confidence</span><strong>{domain.confidence}%</strong></div></div><section className="drawer-section"><div className="section-title"><h3>Current technology stack</h3><span>{domain.technologies.length} detected</span></div><div className="stack-cards">{domain.detections.map(detection => <div className="stack-card" key={detection.technology}><div><span className="large-tech-dot" style={{ background: technologyColor[detection.technology] || "#64748b" }} /><div><strong>{detection.technology}</strong><small>{detection.evidence.length} contributing signal{detection.evidence.length === 1 ? "" : "s"}</small></div></div><b>{Math.round(detection.confidence * 100)}%</b></div>)}{!domain.detections.length && <p className="no-signals">No supported technologies detected in the returned HTML.</p>}</div></section><section className="drawer-section"><div className="section-title"><h3>Detection evidence</h3><span>Persisted signals</span></div><div className="evidence-list">{signals.map(item => <div key={item.id}><Check size={14} /><span><strong>{item.technology} · {item.kind}</strong><code>{item.description}: {item.value}</code></span><b>{Math.round(item.confidence * 100)}%</b></div>)}{!signals.length && <div><CircleAlert size={14} /><span><strong>No evidence rows</strong><code>The crawl completed without a supported rule match.</code></span><b>—</b></div>}</div></section><section className="drawer-section"><div className="section-title"><h3>Crawl history</h3><span>{domain.history.length} persisted attempts</span></div><div className="timeline">{domain.history.map(attempt => <div key={attempt.id}><i className={attempt.status === "succeeded" ? "added" : ""} /><time>{relativeTime(attempt.finishedAt)}</time><span><strong>{attempt.status === "succeeded" ? `HTTP ${attempt.httpStatus}` : attempt.errorType}</strong><small>{attempt.durationMs} ms · persisted attempt</small></span></div>)}</div></section></aside></div>;
}

function SubmitModal({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (domains: string[], priority: "low" | "normal" | "high") => Promise<void> }) {
  const [priority, setPriority] = useState<"low" | "normal" | "high">("normal");
  const [value, setValue] = useState("stripe.com\nlinear.app\nposthog.com");
  const values = [...new Set(value.split(/[\n,]/).map(item => item.trim()).filter(Boolean))].slice(0, 20);
  return <div className="modal-wrap"><div className="modal-overlay" onClick={onClose} /><div className="modal"><div className="modal-header"><div><span><Bot size={20} /></span><div><h2>Run a real crawl</h2><p>Fetched now, analyzed, and persisted to the live database.</p></div></div><button className="icon-button" onClick={onClose} disabled={busy}><X size={19} /></button></div><label>Domains<textarea value={value} onChange={event => setValue(event.target.value)} disabled={busy} /></label><div className="modal-options"><label>Priority<select value={priority} onChange={e => setPriority(e.target.value as "low" | "normal" | "high")} disabled={busy}><option value="low">Low · sequential</option><option value="normal">Normal · 2 concurrent</option><option value="high">High · 3 concurrent</option></select></label><label className="toggle-row"><span><strong>Respect robots.txt</strong><small>Always enabled for hosted crawls</small></span><input type="checkbox" checked readOnly /></label></div><div className="callout"><CircleAlert size={17} /><span>Up to 20 public HTTP(S) domains per job and 10 jobs per 15 minutes. Each request has a 12-second timeout and 2 MB response limit.</span></div><div className="modal-footer"><button className="secondary-button" onClick={onClose} disabled={busy}>Cancel</button><button className="primary-button" onClick={() => void onSubmit(values, priority)} disabled={busy || !values.length}>{busy ? <RefreshCw size={15} /> : <Play size={15} />}{busy ? "Crawling…" : `Crawl ${values.length} domain${values.length === 1 ? "" : "s"}`}</button></div></div></div>;
}
