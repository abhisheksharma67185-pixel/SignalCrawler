export type CrawlErrorType =
  | "INVALID_URL"
  | "ROBOTS_DISALLOWED"
  | "CONNECTION_TIMEOUT"
  | "HTTP_4XX"
  | "HTTP_5XX"
  | "RESPONSE_TOO_LARGE"
  | "INVALID_CONTENT_TYPE"
  | "FETCH_ERROR";

export type SignalEvidence = {
  kind: "html" | "header" | "cookie";
  value: string;
  description: string;
  weight: number;
};

export type TechnologyMatch = {
  technology: string;
  confidence: number;
  evidence: SignalEvidence[];
};

export type CrawlResult = {
  requestedUrl: string;
  finalUrl: string;
  hostname: string;
  status: number;
  durationMs: number;
  title: string;
  description: string;
  contentType: string;
  contentBytes: number;
  contentHash: string;
  htmlExcerpt: string;
  detections: TechnologyMatch[];
};

export class CrawlError extends Error {
  readonly type: CrawlErrorType;
  readonly durationMs: number;
  readonly status?: number;

  constructor(type: CrawlErrorType, message: string, durationMs = 0, status?: number) {
    super(message);
    this.type = type;
    this.durationMs = durationMs;
    this.status = status;
  }
}

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 12_000;
const USER_AGENT = "SignalCrawler/1.0 (+https://signalcrawler-intelligence.abhisheksharma67185.chatgpt.site)";

type Rule = { technology: string; kind: SignalEvidence["kind"]; needle: string; weight: number; description: string };

const RULES: Rule[] = [
  { technology: "Next.js", kind: "html", needle: "/_next/static/", weight: .55, description: "Found a Next.js static asset" },
  { technology: "Next.js", kind: "html", needle: "__next_data__", weight: .45, description: "Found the __NEXT_DATA__ payload" },
  { technology: "Next.js", kind: "header", needle: "x-nextjs-cache", weight: .45, description: "Found the x-nextjs-cache response header" },
  { technology: "React", kind: "html", needle: "data-reactroot", weight: .60, description: "Found a React root marker" },
  { technology: "React", kind: "html", needle: "react-dom", weight: .45, description: "Found a React DOM asset reference" },
  { technology: "Shopify", kind: "html", needle: "cdn.shopify.com", weight: .65, description: "Found a Shopify CDN asset" },
  { technology: "Shopify", kind: "header", needle: "x-shopid", weight: .45, description: "Found a Shopify response header" },
  { technology: "WordPress", kind: "html", needle: "/wp-content/", weight: .65, description: "Found a wp-content asset path" },
  { technology: "WordPress", kind: "html", needle: "wp-json", weight: .45, description: "Found a WordPress REST API reference" },
  { technology: "Cloudflare", kind: "header", needle: "cf-ray", weight: .70, description: "Found the Cloudflare request identifier" },
  { technology: "Cloudflare", kind: "header", needle: "cf-cache-status", weight: .55, description: "Found Cloudflare cache metadata" },
  { technology: "Google Analytics", kind: "html", needle: "googletagmanager.com/gtag", weight: .75, description: "Found the gtag loader" },
  { technology: "Stripe", kind: "html", needle: "js.stripe.com", weight: .80, description: "Found Stripe.js" },
  { technology: "Stripe", kind: "html", needle: "stripe.com/v3", weight: .55, description: "Found a Stripe v3 asset" },
  { technology: "HubSpot", kind: "html", needle: "js.hs-scripts.com", weight: .80, description: "Found the HubSpot tracking loader" },
  { technology: "Vercel", kind: "header", needle: "x-vercel-id", weight: .75, description: "Found a Vercel deployment header" },
];

export function normalizeUrl(input: string): URL {
  const raw = input.trim();
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try { url = new URL(candidate); } catch { throw new CrawlError("INVALID_URL", `Invalid URL: ${input}`); }
  if (!/^https?:$/.test(url.protocol)) throw new CrawlError("INVALID_URL", "Only HTTP and HTTPS URLs are allowed");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".local") || /^127\.|^10\.|^192\.168\.|^169\.254\./.test(host)) {
    throw new CrawlError("INVALID_URL", "Private network targets are not allowed");
  }
  url.hostname = host;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_") || ["fbclid", "gclid"].includes(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}

async function robotsAllowed(url: URL, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(new URL("/robots.txt", url.origin), { headers: { "user-agent": USER_AGENT }, signal, redirect: "follow" });
    if (!response.ok) return true;
    const lines = (await response.text()).split(/\r?\n/);
    let applies = false;
    for (const rawLine of lines) {
      const [rawKey, ...rest] = rawLine.split(":");
      const key = rawKey.trim().toLowerCase();
      const value = rest.join(":").trim();
      if (key === "user-agent") applies = value === "*" || value.toLowerCase().includes("signalcrawler");
      if (applies && key === "disallow" && value === "/") return false;
    }
    return true;
  } catch { return true; }
}

function extractMeta(html: string) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const description = html.match(/<meta[^>]+(?:name=["']description["'][^>]+content=["']([^"']*)|content=["']([^"']*)["'][^>]+name=["']description)/i);
  return { title: decodeEntities(title).slice(0, 300), description: decodeEntities(description?.[1] ?? description?.[2] ?? "").slice(0, 600) };
}

function decodeEntities(value: string) { return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"); }

function detect(html: string, headers: Headers): TechnologyMatch[] {
  const sources = { html: html.toLowerCase(), header: [...headers.entries()].map(([k, v]) => `${k}:${v}`).join("\n").toLowerCase(), cookie: headers.get("set-cookie")?.toLowerCase() ?? "" };
  const grouped = new Map<string, SignalEvidence[]>();
  for (const rule of RULES) if (sources[rule.kind].includes(rule.needle)) {
    const evidence = grouped.get(rule.technology) ?? [];
    evidence.push({ kind: rule.kind, value: rule.needle, description: rule.description, weight: rule.weight });
    grouped.set(rule.technology, evidence);
  }
  return [...grouped].map(([technology, evidence]) => ({ technology, evidence, confidence: Math.min(.99, 1 - evidence.reduce((remaining, item) => remaining * (1 - item.weight), 1)) })).sort((a, b) => b.confidence - a.confidence);
}

export async function crawl(input: string): Promise<CrawlResult> {
  const requested = normalizeUrl(input);
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    if (!(await robotsAllowed(requested, controller.signal))) throw new CrawlError("ROBOTS_DISALLOWED", "robots.txt disallows crawling", Date.now() - started);
    const response = await fetch(requested, { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow", signal: controller.signal });
    if (response.status >= 500) throw new CrawlError("HTTP_5XX", `HTTP ${response.status}`, Date.now() - started, response.status);
    if (response.status >= 400) throw new CrawlError("HTTP_4XX", `HTTP ${response.status}`, Date.now() - started, response.status);
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) throw new CrawlError("INVALID_CONTENT_TYPE", contentType || "Missing content type", Date.now() - started, response.status);
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_BYTES) throw new CrawlError("RESPONSE_TOO_LARGE", `${declaredLength} bytes`, Date.now() - started, response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_BYTES) throw new CrawlError("RESPONSE_TOO_LARGE", `${bytes.byteLength} bytes`, Date.now() - started, response.status);
    const html = new TextDecoder().decode(bytes);
    const meta = extractMeta(html);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");
    return { requestedUrl: requested.href, finalUrl: response.url, hostname: requested.hostname, status: response.status, durationMs: Date.now() - started, ...meta, contentType, contentBytes: bytes.byteLength, contentHash: hash, htmlExcerpt: html.slice(0, 12_000), detections: detect(html, response.headers) };
  } catch (error) {
    if (error instanceof CrawlError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw new CrawlError("CONNECTION_TIMEOUT", `Timed out after ${TIMEOUT_MS}ms`, Date.now() - started);
    throw new CrawlError("FETCH_ERROR", error instanceof Error ? error.message : "Fetch failed", Date.now() - started);
  } finally { clearTimeout(timeout); }
}
