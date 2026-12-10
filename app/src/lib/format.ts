export const usd = (v: number, d = 2) => (v < 0 ? "-" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const usdShort = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : usd(v, 0));
export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
export const signed = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(d)}%`;
export const num = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const short = (s: string, n = 4) => (s.length > 2 * n + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);
export const date = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const FORK = (import.meta as any).env?.VITE_FORK === "1";
// on the fork, open Solscan pointed at the local Surfpool RPC
const q = FORK ? "?cluster=custom&customUrl=" + encodeURIComponent("http://127.0.0.1:8899") : "";
export const txLink = (sig: string) => `https://solscan.io/tx/${sig}${q}`;
export const addrLink = (a: string) => `https://solscan.io/account/${a}${q}`;
