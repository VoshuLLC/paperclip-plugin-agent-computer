import { hostsFrom } from "./shares.ts";

export const VAULT_STATE_KEY = "vault";
export const MAX_AUDIT = 500;

export interface VaultPending {
  site: string;
  pageUrl: string;
  secretKind: string;
  at: number;
}

export interface VaultEntry {
  site: string;
  secretId: string;
  label: string;
  grants: string[];
  createdAt: number;
  createdBy: string;
  updatedAt: number;
}

export type VaultAuditAction = "save" | "fill" | "grant" | "revoke" | "dismiss" | "never";

export interface VaultAuditEvent {
  at: number;
  actor: string;
  action: VaultAuditAction;
  site: string;
  agentId?: string;
}

export interface VaultState {
  entries: VaultEntry[];
  never: string[];
  audit: VaultAuditEvent[];
  pending: Record<string, VaultPending>;
}

export const emptyVault = (): VaultState => ({ entries: [], never: [], audit: [], pending: {} });

/** One registrable host for vault scoping, from a page URL or host string. */
export function normalizeSite(urlOrHost: string): string | null {
  const raw = urlOrHost.trim();
  if (!raw) return null;
  const asUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  const [host] = hostsFrom([asUrl]);
  if (!host) return null;
  return host.replace(/^www\./, "");
}

export function secretKeyForSite(site: string): string {
  const norm = site.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 80);
  return `AGENT_COMPUTER_LOGIN_${norm || "SITE"}`;
}

export function isPasswordKind(secretWanted: string): boolean {
  return /password|passcode|pin/i.test(secretWanted);
}

export function shouldOfferVault(state: VaultState, site: string, secretKind: string): boolean {
  if (!site || !isPasswordKind(secretKind)) return false;
  return !state.never.includes(site);
}

export function getPending(state: VaultState, bot: string): VaultPending | null {
  return state.pending[bot] ?? null;
}

export function withPending(state: VaultState, bot: string, pending: VaultPending): VaultState {
  return { ...state, pending: { ...state.pending, [bot]: pending } };
}

export function withoutPending(state: VaultState, bot: string): VaultState {
  if (!state.pending[bot]) return state;
  const pending = { ...state.pending };
  delete pending[bot];
  return { ...state, pending };
}

export function withNever(state: VaultState, site: string): VaultState {
  if (state.never.includes(site)) return state;
  return { ...state, never: [...state.never, site] };
}

export function appendAudit(state: VaultState, event: Omit<VaultAuditEvent, "at"> & { at?: number }): VaultState {
  const line: VaultAuditEvent = { ...event, at: event.at ?? Date.now() };
  return { ...state, audit: [...state.audit, line].slice(-MAX_AUDIT) };
}

export function upsertEntry(
  state: VaultState,
  input: { site: string; secretId: string; label: string; grantAgentId: string; createdBy: string },
): VaultState {
  const now = Date.now();
  const grants = [...new Set([input.grantAgentId])];
  const existing = state.entries.find((e) => e.site === input.site);
  const entries = existing
    ? state.entries.map((e) =>
      e.site === input.site
        ? { ...e, secretId: input.secretId, label: input.label, grants: [...new Set([...e.grants, ...grants])], updatedAt: now }
        : e,
    )
    : [...state.entries, { site: input.site, secretId: input.secretId, label: input.label, grants, createdAt: now, createdBy: input.createdBy, updatedAt: now }];
  return { ...state, entries };
}

export function entryForSite(state: VaultState, site: string): VaultEntry | null {
  return state.entries.find((e) => e.site === site) ?? null;
}

export function agentMayFill(entry: VaultEntry, agentId: string): boolean {
  return entry.grants.includes(agentId);
}

export function grantAgent(state: VaultState, site: string, agentId: string): VaultState {
  const entries = state.entries.map((e) =>
    e.site === site ? { ...e, grants: [...new Set([...e.grants, agentId])], updatedAt: Date.now() } : e,
  );
  return { ...state, entries };
}

export function revokeAgent(state: VaultState, site: string, agentId: string): VaultState {
  const entries = state.entries.map((e) =>
    e.site === site ? { ...e, grants: e.grants.filter((g) => g !== agentId), updatedAt: Date.now() } : e,
  );
  return { ...state, entries };
}

export function secretRef(secretId: string): { type: "secret_ref"; version: "latest"; secretId: string } {
  return { type: "secret_ref", version: "latest", secretId };
}