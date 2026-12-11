import { readFile, stat } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { Binary } from "./schema.js";

// Fixed safety caps for untrusted templates.
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv6");

/** Refuse hosts that resolve to loopback, private or link-local addresses (SSRF). */
async function assertPublic(url: URL) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // shortcut: checks DNS once before fetching, so DNS rebinding is not covered; pass bytes for full control.
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  for (const { address, family } of addrs) {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
    if (PRIVATE.check(v4 ?? address, v4 || family === 4 ? "ipv4" : "ipv6"))
      throw new Error(`Refusing to fetch ${url.host}: it resolves to a private address`);
  }
}

/**
 * Bytes from a Uint8Array, data: URL, public http(s) URL, or (only with `allowFiles`) a file path.
 * Templates may be untrusted, so files are off unless the caller opts in.
 */
export async function loadBytes(src: Binary, allowFiles: boolean): Promise<Buffer> {
  if (typeof src !== "string") return Buffer.from(src);
  const tooBig = (n: number) => {
    if (n > MAX_ASSET_BYTES) throw new Error(`Asset is larger than ${MAX_ASSET_BYTES} bytes`);
  };
  const data = /^data:[^,]*?(;base64)?,(.*)$/s.exec(src);
  if (data) {
    tooBig(src.length);
    return data[1] ? Buffer.from(data[2]!, "base64") : Buffer.from(decodeURIComponent(data[2]!));
  }
  if (/^https?:\/\//i.test(src)) {
    await assertPublic(new URL(src));
    const res = await fetch(src, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "error" });
    if (!res.ok) throw new Error(`GET ${src} failed: HTTP ${res.status}`);
    tooBig(Number(res.headers.get("content-length") ?? 0));
    // Count while reading: without Content-Length the server could stream far more than the cap.
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body ?? []) {
      total += chunk.length;
      tooBig(total); // throwing out of the loop cancels the download
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  if (/^[a-z][a-z0-9+.-]+:/i.test(src) && !/^[a-z]:[\\/]/i.test(src))
    throw new Error(`Unsupported asset URL "${src.slice(0, 60)}"`);
  if (!allowFiles)
    throw new Error(
      `Cannot read file "${src.slice(0, 80)}": pass { allowFiles: true } to renderCustomPdf to allow file paths`,
    );
  tooBig((await stat(src)).size);
  return readFile(src);
}

/**
 * Reject SVG that could run code or reach outside the document: scripts, event handlers,
 * foreignObject, DTD/entities and external references.
 */
export function sanitizeSvg(svg: string): string {
  const fail = (why: string) => {
    throw new Error(`Unsafe SVG: ${why}`);
  };
  if (!/<svg[\s>]/i.test(svg)) fail("no <svg> element");
  if (/<!DOCTYPE|<!ENTITY/i.test(svg)) fail("DOCTYPE/ENTITY not allowed");
  if (/<\s*(script|foreignObject|iframe|object|embed)\b/i.test(svg)) fail("script-capable element");
  if (/\son[a-z]+\s*=/i.test(svg)) fail("event handler attribute");
  if (/@import/i.test(svg)) fail("@import");
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi))
    if (!m[1]!.trim().startsWith("#") && !/^data:image\/(png|jpeg);base64,/i.test(m[1]!.trim()))
      fail(`external reference "${m[1]!.slice(0, 60)}"`);
  for (const m of svg.matchAll(/url\(\s*['"]?([^'")]*)/gi))
    if (!m[1]!.trim().startsWith("#")) fail("external url()");
  return svg;
}

/** Intrinsic SVG size in points from width/height, else viewBox. */
export function svgSize(svg: string): { width: number; height: number } {
  const root = /<svg\b([^>]*)>/i.exec(svg)?.[1] ?? "";
  const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  const unit: Record<string, number> = { px: 0.75, pt: 1, mm: 72 / 25.4, cm: 72 / 2.54, in: 72 };
  const len = (v?: string) => {
    const m = v ? /^\s*(\d*\.?\d+)\s*(px|pt|mm|cm|in)?\s*$/.exec(v) : null;
    return m ? Number(m[1]) * unit[m[2] ?? "px"]! : undefined;
  };
  const vb = attr("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const [vw, vh] = vb?.length === 4 ? [vb[2]! * 0.75, vb[3]! * 0.75] : [100, 100];
  const w = len(attr("width"));
  const h = len(attr("height"));
  return { width: w ?? (h ? (h * vw) / vh : vw), height: h ?? (w ? (w * vh) / vw : vh) };
}
