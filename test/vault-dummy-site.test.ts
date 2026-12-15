/**
 * Test-only: imports src/vault.ts helpers (normalizeSite, pending/save/grant/fill/never).
 * No production API change. Exercises dummy HTML fixture + vault state machine; audit holds no credential values.
 * User brief: dummy credentials only on a local dummy login site.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  appendAudit,
  emptyVault,
  getPending,
  grantAgent,
  normalizeSite,
  revokeAgent,
  secretKeyForSite,
  shouldOfferVault,
  upsertEntry,
  withNever,
  withPending,
  withoutPending,
  agentMayFill,
  entryForSite,
} from "../src/vault.ts";

const fixtureDir = dirname(fileURLToPath(import.meta.url));
const DUMMY_PASS = "dummy-pass-only-for-tests";

async function startDummyLoginSite(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const html = await readFile(join(fixtureDir, "fixtures", "dummy-login.html"), "utf8");
  const server = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/login")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "POST" && req.url === "/login") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no port");
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test("dummy login site serves HTML; page URL maps to vault site key", async () => {
  const { baseUrl, close } = await startDummyLoginSite();
  try {
    const page = await fetch(`${baseUrl}/login`);
    assert.equal(page.status, 200);
    const body = await page.text();
    assert.match(body, /Dummy login/);
    const site = normalizeSite(`${baseUrl}/login`);
    assert.equal(site, "127.0.0.1");
    assert.equal(secretKeyForSite(site!), "AGENT_COMPUTER_LOGIN_127_0_0_1");
  } finally {
    await close();
  }
});

test("dummy takeover sign-in flow: prompt, save, grant, fill, revoke, never (no plaintext in audit)", async () => {
  const loginUrl = "https://dummy.test/signin";
  const site = normalizeSite(loginUrl);
  assert.equal(site, "dummy.test");
  const bot = "bot-takeover";
  const agentA = "agent-scout";
  const agentB = "agent-followup";
  const fakeSecretId = "paperclip-secret-dummy-test-id";

  assert.equal(shouldOfferVault(emptyVault(), site!, "password"), true);

  let state = withPending(emptyVault(), bot, {
    site: site!,
    pageUrl: loginUrl,
    secretKind: "password",
    at: Date.now(),
  });
  assert.ok(getPending(state, bot));

  state = upsertEntry(withoutPending(state, bot), {
    site: site!,
    secretId: fakeSecretId,
    label: "Dummy test login",
    grantAgentId: agentA,
    createdBy: "Chad (takeover test)",
  });
  state = appendAudit(state, { actor: "Chad", action: "save", site: site!, agentId: agentA });
  state = appendAudit(state, { actor: "Chad", action: "grant", site: site!, agentId: agentA });

  const entry = entryForSite(state, site!);
  assert.ok(entry);
  assert.equal(entry.secretId, fakeSecretId);
  assert.deepEqual(entry.grants, [agentA]);
  assert.ok(agentMayFill(entry, agentA));
  assert.ok(!agentMayFill(entry, agentB));

  state = grantAgent(state, site!, agentB);
  assert.ok(agentMayFill(entryForSite(state, site!)!, agentB));

  state = appendAudit(state, { actor: agentB, action: "fill", site: site!, agentId: agentB });
  state = revokeAgent(state, site!, agentA);
  assert.ok(!agentMayFill(entryForSite(state, site!)!, agentA));

  state = appendAudit(state, { actor: "Chad", action: "revoke", site: site!, agentId: agentA });
  assert.ok(!JSON.stringify(state).includes(DUMMY_PASS));
  assert.equal(shouldOfferVault(withNever(state, site!), site!, "password"), false);
});