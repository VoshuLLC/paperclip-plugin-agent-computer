import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agentMayFill,
  appendAudit,
  emptyVault,
  grantAgent,
  normalizeSite,
  revokeAgent,
  secretKeyForSite,
  shouldOfferVault,
  upsertEntry,
  withNever,
  withPending,
  withoutPending,
} from "../src/vault.ts";

test("normalizeSite and secret keys", () => {
  assert.equal(normalizeSite("https://www.facebook.com/login"), "facebook.com");
  assert.equal(normalizeSite("sso.godaddy.com"), "sso.godaddy.com");
  assert.equal(normalizeSite(""), null);
  assert.equal(secretKeyForSite("facebook.com"), "AGENT_COMPUTER_LOGIN_facebook_com");
});

test("vault prompt eligibility and never list", () => {
  let s = emptyVault();
  assert.ok(shouldOfferVault(s, "example.com", "password"));
  assert.ok(!shouldOfferVault(s, "example.com", "code"));
  s = withNever(s, "example.com");
  assert.ok(!shouldOfferVault(s, "example.com", "password"));
});

test("pending lifecycle", () => {
  let s = emptyVault();
  s = withPending(s, "bot-1", { site: "dummy.test", pageUrl: "https://dummy.test/login", secretKind: "password", at: 1 });
  assert.equal(s.pending["bot-1"]?.site, "dummy.test");
  s = withoutPending(s, "bot-1");
  assert.equal(s.pending["bot-1"], undefined);
});

test("entries, grants, and fill authorization", () => {
  let s = emptyVault();
  s = upsertEntry(s, { site: "dummy.test", secretId: "sec-1", label: "Dummy login", grantAgentId: "agent-a", createdBy: "Chad" });
  const entry = s.entries[0];
  assert.ok(agentMayFill(entry, "agent-a"));
  assert.ok(!agentMayFill(entry, "agent-b"));
  s = grantAgent(s, "dummy.test", "agent-b");
  assert.ok(agentMayFill(s.entries[0], "agent-b"));
  s = revokeAgent(s, "dummy.test", "agent-a");
  assert.ok(!agentMayFill(s.entries[0], "agent-a"));
});

test("audit never stores credential values", () => {
  const s = appendAudit(emptyVault(), { actor: "tester", action: "save", site: "dummy.test", agentId: "agent-a" });
  assert.equal(s.audit.length, 1);
  assert.equal("password" in (s.audit[0] as object), false);
});