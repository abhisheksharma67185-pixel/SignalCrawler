"use client";

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Bot,
  Boxes,
  Check,
  ChevronDown,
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
  Layers3,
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
  X,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";

type View = "overview" | "explorer" | "operations";

type Domain = {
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
};

const domains: Domain[] = [
  { name: "linear.app", title: "Linear — Plan and build products", status: 200, latency: 184, lastCrawl: "2 min ago", country: "US", confidence: 98, technologies: ["Next.js", "React", "Cloudflare", "Stripe"], change: "Added Stripe", tone: "added" },
  { name: "raycast.com", title: "Raycast — Your shortcut to everything", status: 200, latency: 231, lastCrawl: "7 min ago", country: "US", confidence: 96, technologies: ["Next.js", "React", "Cloudflare"], change: "Updated Next.js", tone: "updated" },
  { name: "attio.com", title: "Attio — The AI-native CRM", status: 200, latency: 308, lastCrawl: "11 min ago", country: "GB", confidence: 94, technologies: ["Next.js", "React", "HubSpot", "Stripe"], change: "Added HubSpot", tone: "added" },
  { name: "posthog.com", title: "PostHog — How developers build products", status: 200, latency: 412, lastCrawl: "18 min ago", country: "US", confidence: 97, technologies: ["Next.js", "React", "Cloudflare"], change: "Removed Segment", tone: "removed" },
  { name: "notion.so", title: "Notion — Your connected workspace", status: 200, latency: 522, lastCrawl: "24 min ago", country: "US", confidence: 91, technologies: ["React", "Cloudflare", "Google Analytics"], change: "CDN changed", tone: "updated" },
  { name: "loom.com", title: "Loom — Video messaging for work", status: 403, latency: 146, lastCrawl: "31 min ago", country: "US", confidence: 82, technologies: ["React", "Cloudflare", "HubSpot"], change: "Crawl blocked", tone: "removed" },
  { name: "webflow.com", title: "Webflow — Website experience platform", status: 200, latency: 367, lastCrawl: "43 min ago", country: "US", confidence: 89, technologies: ["React", "Cloudflare", "Stripe"], change: "Title updated", tone: "updated" },
];

const changes = [
  { domain: "linear.app", event: "Stripe added", detail: "js.stripe.com/v3 detected on checkout flow", time: "2m", tech: "Stripe", tone: "mint" },
  { domain: "attio.com", event: "HubSpot added", detail: "Tracking script loaded from js.hs-scripts.com", time: "11m", tech: "HubSpot", tone: "mint" },
  { domain: "posthog.com", event: "Segment removed", detail: "No evidence across 4 consecutive snapshots", time: "18m", tech: "Segment", tone: "coral" },
  { domain: "notion.so", event: "CDN changed", detail: "Origin moved from Fastly to Cloudflare", time: "24m", tech: "Cloudflare", tone: "amber" },
  { domain: "vercel.com", event: "Next.js updated", detail: "Build signature changed to 15.4.x", time: "39m", tech: "Next.js", tone: "amber" },
];

const workers = [
  { id: "crawler-07", zone: "iad-1", state: "Crawling", throughput: "18.4 r/s", memory: 62, heartbeat: "4s ago" },
  { id: "crawler-12", zone: "iad-1", state: "Crawling", throughput: "17.9 r/s", memory: 58, heartbeat: "6s ago" },
  { id: "crawler-03", zone: "fra-1", state: "Crawling", throughput: "16.2 r/s", memory: 71, heartbeat: "3s ago" },
  { id: "etl-04", zone: "fra-1", state: "Normalizing", throughput: "31.7 p/s", memory: 46, heartbeat: "8s ago" },
  { id: "detector-02", zone: "iad-1", state: "Matching", throughput: "29.1 p/s", memory: 54, heartbeat: "5s ago" },
];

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
        {change} <span>vs last 24h</span>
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

  const filtered = useMemo(() => domains.filter((domain) => {
    const matchesQuery = domain.name.includes(query.toLowerCase()) || domain.title.toLowerCase().includes(query.toLowerCase());
    const matchesTech = techFilter === "All technologies" || domain.technologies.includes(techFilter);
    return matchesQuery && matchesTech;
  }), [query, techFilter]);

  function submitJob() {
    setShowSubmit(false);
    setToast("Crawl job queued · 8 domains");
    window.setTimeout(() => setToast(""), 3200);
  }

  return (
    <div className="app-shell">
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
          <button onClick={() => { setView("explorer"); setMobileNav(false); }}><Sparkles size={18} />Technologies<span className="nav-count">25</span></button>
          <button onClick={() => { setView("overview"); setMobileNav(false); }}><History size={18} />Change feed<span className="live-dot" /></button>
          <p className="nav-label second">System</p>
          <button className={view === "operations" ? "active" : ""} onClick={() => { setView("operations"); setMobileNav(false); }}><Activity size={18} />Operations</button>
          <button onClick={() => { setView("operations"); setMobileNav(false); }}><Boxes size={18} />Crawl jobs<span className="nav-count">14</span></button>
          <button onClick={() => { setView("operations"); setMobileNav(false); }}><Server size={18} />Workers</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="system-status"><span /><div><strong>All systems nominal</strong><small>Updated 12s ago</small></div></div>
          <button><Settings size={18} />Settings</button>
          <div className="profile"><span>AS</span><div><strong>Abhishek Sharma</strong><small>Owner</small></div><ChevronRight size={16} /></div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={20} /></button>
          <div className="global-search"><Search size={17} /><input aria-label="Search domains" placeholder="Search domains, technologies, or changes" onChange={(e) => { setQuery(e.target.value); if (e.target.value) setView("explorer"); }} /><kbd>⌘ K</kbd></div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications"><Bell size={18} /><span className="notification-dot" /></button>
            <button className="secondary-button" onClick={() => setView("operations")}><RefreshCw size={16} />Sync now</button>
            <button className="primary-button" onClick={() => setShowSubmit(true)}><Plus size={17} />New crawl</button>
          </div>
        </header>

        {view === "overview" && <Overview onExplore={() => setView("explorer")} onDomain={setSelected} />}
        {view === "explorer" && <Explorer filtered={filtered} query={query} setQuery={setQuery} techFilter={techFilter} setTechFilter={setTechFilter} onDomain={setSelected} />}
        {view === "operations" && <Operations />}
      </main>

      {selected && <DomainDrawer domain={selected} onClose={() => setSelected(null)} />}
      {showSubmit && <SubmitModal onClose={() => setShowSubmit(false)} onSubmit={submitJob} />}
      {toast && <div className="toast"><span><Check size={15} /></span>{toast}</div>}
      {mobileNav && <div className="mobile-overlay" onClick={() => setMobileNav(false)} />}
    </div>
  );
}

function Overview({ onExplore, onDomain }: { onExplore: () => void; onDomain: (d: Domain) => void }) {
  return (
    <div className="page-content">
      <section className="page-heading">
        <div><p className="eyebrow">Live intelligence</p><h1>Web signal overview</h1><p>Continuous crawl and technology change telemetry across your domain universe.</p></div>
        <div className="range-control"><button className="active">24 hours</button><button>7 days</button><button>30 days</button><button aria-label="Select date range"><ChevronDown size={15} /></button></div>
      </section>

      <section className="metrics-grid">
        <Metric label="Domains crawled" value="128,492" change="12.8%" />
        <Metric label="Success rate" value="96.7%" change="1.4%" />
        <Metric label="Requests / sec" value="52.8" change="8.2%" />
        <Metric label="Queue depth" value="2,841" change="18.6%" direction="down" accent="#b45309" />
      </section>

      <section className="overview-grid">
        <div className="panel throughput-panel">
          <div className="panel-header"><div><h2>Crawl throughput</h2><p>Requests completed per minute</p></div><div className="legend"><span><i className="mint" />Successful</span><span><i className="coral" />Failed</span></div></div>
          <div className="chart-wrap">
            <div className="y-axis"><span>4K</span><span>3K</span><span>2K</span><span>1K</span><span>0</span></div>
            <div className="chart-area">
              <div className="grid-lines"><i /><i /><i /><i /><i /></div>
              <div className="bar-chart">
                {[62,68,54,73,78,70,84,76,91,87,94,80,89,96,82,92,100,88,95,90,98,86,93,89].map((height, i) => <div className="bar-group" key={i}><span className="bar-success" style={{ height: `${height}%` }} /><span className="bar-fail" style={{ height: `${Math.max(4, 16 - height / 10)}%` }} /></div>)}
              </div>
              <div className="chart-tooltip"><strong>3,284</strong><span>10:00</span></div>
            </div>
          </div>
          <div className="x-axis"><span>00:00</span><span>04:00</span><span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span><span>Now</span></div>
        </div>

        <div className="panel pipeline-panel">
          <div className="panel-header"><div><h2>Pipeline health</h2><p>Current stage utilization</p></div><button className="icon-button"><MoreHorizontal size={18} /></button></div>
          <div className="pipeline-list">
            {[
              ["Scheduler", "14 active jobs", 78, "#111111"],
              ["Crawler", "6 workers · 52.8 r/s", 64, "#18a77d"],
              ["Parser", "1,204 pages pending", 46, "#3478f6"],
              ["Detector", "25 rules · 99.9% healthy", 88, "#9b6bf2"],
              ["ETL", "682 rows/s", 57, "#e2a735"],
            ].map(([name, detail, value, color]) => <div className="pipeline-row" key={String(name)}><div className="pipeline-icon" style={{ background: `${color}16`, color: String(color) }}>{name === "Scheduler" ? <Clock3 size={17} /> : name === "Crawler" ? <Globe2 size={17} /> : name === "Parser" ? <FileSearch size={17} /> : name === "Detector" ? <Sparkles size={17} /> : <Database size={17} />}</div><div className="pipeline-info"><div><strong>{name}</strong><span>{detail}</span></div><div className="progress"><i style={{ width: `${value}%`, background: String(color) }} /></div></div><span className="percent">{value}%</span></div>)}
          </div>
        </div>
      </section>

      <section className="lower-grid">
        <div className="panel changes-panel">
          <div className="panel-header"><div><h2>Recent intelligence changes</h2><p>High-confidence changes detected across the web</p></div><button className="text-button" onClick={onExplore}>View explorer <ChevronRight size={15} /></button></div>
          <div className="change-list">
            {changes.map((item) => <button className="change-row" key={`${item.domain}${item.event}`} onClick={() => onDomain(domains.find(d => d.name === item.domain) || domains[0])}><span className={`change-icon ${item.tone}`}>{item.tone === "mint" ? <Plus size={15} /> : item.tone === "coral" ? <X size={15} /> : <RefreshCw size={14} />}</span><div className="change-copy"><div><strong>{item.domain}</strong><span>{item.event}</span></div><small>{item.detail}</small></div><TechChip name={item.tech} compact /><time>{item.time}</time><ChevronRight size={16} /></button>)}
          </div>
        </div>

        <div className="panel errors-panel">
          <div className="panel-header"><div><h2>Failure distribution</h2><p>Last 24 hours · 4,241 failures</p></div><button className="icon-button"><MoreHorizontal size={18} /></button></div>
          <div className="donut-row"><div className="donut"><div><strong>3.3%</strong><span>error rate</span></div></div><div className="error-legend">{[["HTTP 4XX", "1,486", "#ef795f"], ["Read timeout", "1,028", "#e7aa35"], ["DNS error", "824", "#7c82ee"], ["HTTP 5XX", "592", "#55a8d8"], ["Other", "311", "#aeb5bd"]].map(([name, value, color]) => <div key={name}><span><i style={{ background: color }} />{name}</span><strong>{value}</strong></div>)}</div></div>
          <button className="full-button" onClick={onExplore}>Inspect failed crawls <ArrowUpRight size={15} /></button>
        </div>
      </section>
    </div>
  );
}

function Explorer({ filtered, query, setQuery, techFilter, setTechFilter, onDomain }: { filtered: Domain[]; query: string; setQuery: (s: string) => void; techFilter: string; setTechFilter: (s: string) => void; onDomain: (d: Domain) => void }) {
  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Searchable intelligence</p><h1>Domain explorer</h1><p>Filter 2.4M normalized company profiles by stack, crawl state, and recent changes.</p></div><button className="secondary-button"><Upload size={16} />Export results</button></section>
      <section className="query-builder">
        <div className="query-search"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search hostname or company title" /></div>
        <select aria-label="Technology filter" value={techFilter} onChange={(e) => setTechFilter(e.target.value)}><option>All technologies</option><option>Next.js</option><option>React</option><option>Cloudflare</option><option>Stripe</option><option>HubSpot</option></select>
        <button><Filter size={16} />More filters<span>3</span></button>
        <div className="saved-query"><Zap size={15} />Recently added Stripe + Next.js</div>
      </section>
      <div className="results-summary"><strong>{filtered.length.toLocaleString()} visible results</strong><span>Updated 28 seconds ago</span><div><button className="active">Table</button><button>Signals</button></div></div>
      <section className="data-table panel">
        <div className="table-head"><span>Domain</span><span>Technology stack</span><span>Last crawl</span><span>Response</span><span>Latest change</span><span /></div>
        {filtered.map((domain) => <button className="table-row" key={domain.name} onClick={() => onDomain(domain)}><span className="domain-cell"><i>{domain.name.slice(0, 2).toUpperCase()}</i><span><strong>{domain.name}</strong><small>{domain.title}</small></span></span><span className="stack-cell">{domain.technologies.slice(0, 3).map(t => <TechChip key={t} name={t} compact />)}{domain.technologies.length > 3 && <em>+{domain.technologies.length - 3}</em>}</span><span className="crawl-cell"><strong>{domain.lastCrawl}</strong><small>{domain.latency} ms</small></span><span><b className={`status-badge ${domain.status === 200 ? "success" : "warning"}`}>{domain.status}</b></span><span><b className={`change-badge ${domain.tone}`}>{domain.change}</b></span><span><ChevronRight size={16} /></span></button>)}
        {filtered.length === 0 && <div className="empty-state"><Search size={28} /><h3>No matching domains</h3><p>Try removing a technology filter or broadening your search.</p></div>}
      </section>
      <div className="pagination"><span>Showing 1–{filtered.length} of 2,419,802</span><div><button disabled>Previous</button><button className="active">1</button><button>2</button><button>3</button><button>Next</button></div></div>
    </div>
  );
}

function Operations() {
  return (
    <div className="page-content">
      <section className="page-heading"><div><p className="eyebrow">Distributed runtime</p><h1>Operations</h1><p>Worker health, active jobs, retry pressure, and classified failure telemetry.</p></div><div className="ops-state"><span />Operational · 5/5 workers healthy</div></section>
      <section className="ops-metrics"><Metric label="Active jobs" value="14" change="3 new" /><Metric label="Healthy workers" value="5 / 5" change="100%" /><Metric label="Retry queue" value="328" change="9.4%" direction="down" /><Metric label="Dead letter" value="17" change="4 items" direction="down" /></section>
      <section className="panel worker-panel">
        <div className="panel-header"><div><h2>Worker fleet</h2><p>Heartbeat and resource telemetry from all active processes</p></div><button className="secondary-button"><RefreshCw size={15} />Refresh</button></div>
        <div className="worker-head"><span>Worker</span><span>Zone</span><span>State</span><span>Throughput</span><span>Memory</span><span>Heartbeat</span></div>
        {workers.map(worker => <div className="worker-row" key={worker.id}><span><i className="worker-status" /><strong>{worker.id}</strong></span><span>{worker.zone}</span><span><b>{worker.state}</b></span><span>{worker.throughput}</span><span><div className="memory-bar"><i style={{ width: `${worker.memory}%` }} /></div>{worker.memory}%</span><span>{worker.heartbeat}</span></div>)}
      </section>
      <section className="operations-grid">
        <div className="panel jobs-panel"><div className="panel-header"><div><h2>Active crawl jobs</h2><p>Priority queue ordered by scheduler score</p></div><button className="text-button">View all <ChevronRight size={15} /></button></div>{[["job_9fa2", "SaaS watchlist", "8,492 / 12,000", 71], ["job_4cb7", "Fintech weekly", "3,109 / 8,500", 37], ["job_2ad1", "Commerce discovery", "14,208 / 20,000", 71], ["job_7ee3", "Recrawl: high value", "2,884 / 4,200", 69]].map(([id, name, progress, value]) => <div className="job-row" key={String(id)}><span className="job-play"><Play size={13} /></span><div><strong>{name}</strong><small>{id}</small></div><span>{progress}</span><div className="job-progress"><i style={{ width: `${value}%` }} /></div><b>{value}%</b></div>)}</div>
        <div className="panel retry-panel"><div className="panel-header"><div><h2>Retry policy activity</h2><p>Classified decisions in the last hour</p></div></div>{[["READ_TIMEOUT", 128, true], ["HTTP_5XX", 94, true], ["DNS_ERROR", 61, true], ["HTTP_4XX", 32, false], ["ROBOTS_DISALLOWED", 13, false]].map(([error, count, retry]) => <div className="retry-row" key={String(error)}><span className={retry ? "retry" : "halt"}>{retry ? <RefreshCw size={14} /> : <ShieldCheck size={14} />}</span><div><strong>{error}</strong><small>{retry ? "Exponential backoff" : "Terminal · no retry"}</small></div><b>{count}</b></div>)}</div>
      </section>
    </div>
  );
}

function DomainDrawer({ domain, onClose }: { domain: Domain; onClose: () => void }) {
  return <div className="drawer-wrap"><div className="drawer-overlay" onClick={onClose} /><aside className="drawer"><div className="drawer-top"><div className="drawer-domain"><span>{domain.name.slice(0, 2).toUpperCase()}</span><div><p>Company intelligence</p><h2>{domain.name}</h2></div></div><button className="icon-button" onClick={onClose} aria-label="Close domain detail"><X size={20} /></button></div><div className="drawer-actions"><button className="primary-button"><RefreshCw size={15} />Recrawl</button><button className="secondary-button"><ExternalLink size={15} />Visit site</button><button className="icon-button"><MoreHorizontal size={18} /></button></div><div className="drawer-summary"><div><span>Status</span><strong className="status-ok"><i />{domain.status} OK</strong></div><div><span>Last crawl</span><strong>{domain.lastCrawl}</strong></div><div><span>Latency</span><strong>{domain.latency} ms</strong></div><div><span>Confidence</span><strong>{domain.confidence}%</strong></div></div><section className="drawer-section"><div className="section-title"><h3>Current technology stack</h3><span>{domain.technologies.length} detected</span></div><div className="stack-cards">{domain.technologies.map((tech, index) => <div className="stack-card" key={tech}><div><span className="large-tech-dot" style={{ background: technologyColor[tech] || "#64748b" }} /><div><strong>{tech}</strong><small>First seen {index + 2} months ago</small></div></div><b>{Math.max(82, domain.confidence - index * 2)}%</b></div>)}</div></section><section className="drawer-section"><div className="section-title"><h3>Detection evidence</h3><span>Explainable signals</span></div><div className="evidence-list"><div><Check size={14} /><span><strong>Script source</strong><code>/_next/static/chunks/app.js</code></span><b>high</b></div><div><Check size={14} /><span><strong>HTML marker</strong><code>__NEXT_DATA__</code></span><b>high</b></div><div><Check size={14} /><span><strong>Response header</strong><code>cf-cache-status: HIT</code></span><b>medium</b></div></div></section><section className="drawer-section"><div className="section-title"><h3>Technology timeline</h3><span>Last 90 days</span></div><div className="timeline"><div><i className="added" /><time>Today</time><span><strong>{domain.change}</strong><small>Confirmed across the latest crawl snapshot</small></span></div><div><i /><time>Jun 28</time><span><strong>Metadata updated</strong><small>Title and description changed</small></span></div><div><i /><time>May 04</time><span><strong>Baseline snapshot</strong><small>{domain.technologies.length - 1} technologies detected</small></span></div></div></section></aside></div>;
}

function SubmitModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: () => void }) {
  const [priority, setPriority] = useState("Normal");
  return <div className="modal-wrap"><div className="modal-overlay" onClick={onClose} /><div className="modal"><div className="modal-header"><div><span><Bot size={20} /></span><div><h2>Submit crawl job</h2><p>Add one domain per line or upload a CSV.</p></div></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div><label>Domains<textarea defaultValue={"stripe.com\nlinear.app\nattio.com\nraycast.com\nposthog.com\nnotion.so\nwebflow.com\nloom.com"} /></label><button className="upload-zone"><Upload size={19} /><span><strong>Upload domain list</strong><small>CSV or TXT · up to 100,000 domains</small></span></button><div className="modal-options"><label>Priority<select value={priority} onChange={e => setPriority(e.target.value)}><option>Low</option><option>Normal</option><option>High</option></select></label><label className="toggle-row"><span><strong>Respect robots.txt</strong><small>Required for production crawls</small></span><input type="checkbox" defaultChecked /></label></div><div className="callout"><CircleAlert size={17} /><span>Duplicate active domains will be skipped automatically. Retries use classified exponential backoff.</span></div><div className="modal-footer"><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" onClick={onSubmit}><Play size={15} />Queue 8 domains</button></div></div></div>;
}
