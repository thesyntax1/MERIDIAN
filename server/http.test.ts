import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET as getAnalysis } from "../app/api/workspace/ledger/analysis/route";
import { GET as getGrowth, POST as postGrowth } from "../app/api/workspace/ledger/growth/route";
import { GET as getReviews, POST as postReview } from "../app/api/workspace/close-reviews/route";
import { GET as getRadar } from "../app/api/workspace/close-review-radar/route";
import { GET as getPacket } from "../app/api/workspace/close-review-packet/route";
import { GET as getMeetings, POST as postMeeting } from "../app/api/workspace/review-meetings/route";
import { GET as getControl } from "../app/api/workspace/ledger/control/route";
import { GET as getPlanning } from "../app/api/workspace/ledger/planning/route";
import { GET as getAudit } from "../app/api/workspace/ledger/audit/route";
import { GET as getBriefing } from "../app/api/workspace/briefing/route";
import { GET as getTrials, POST as postTrial } from "../app/api/workspace/decision-trials/route";
import { GET as getSkuDecisions } from "../app/api/workspace/ledger/sku-decisions/route";
import { GET as getOrders } from "../app/api/workspace/ledger/orders/route";
import { assertSameOrigin, json, requestJson, writeSessionCookie } from "./http";

const target = "https://meridian.example/api/workspace";

test("workspace writes demand an exact same-origin browser request", () => {
  const request = (origin?: string, site?: string) => new NextRequest(target, { method: "POST", headers: { ...(origin ? { Origin: origin } : {}), ...(site ? { "Sec-Fetch-Site": site } : {}) } });
  assert.doesNotThrow(() => assertSameOrigin(request("https://meridian.example", "same-origin")));
  assert.throws(() => assertSameOrigin(request(undefined, "same-origin")), { status: 403 });
  assert.throws(() => assertSameOrigin(request("https://other.example", "cross-site")), { status: 403 });
  assert.throws(() => assertSameOrigin(request("https://meridian.example", "same-site")), { status: 403 });
});

test("JSON reading enforces byte limits without a Content-Length header", async () => {
  const request = (body: string, contentType = "application/json") => new NextRequest(target, { method: "POST", body, headers: { "Content-Type": contentType } });
  assert.deepEqual(await requestJson(request('{"a":"ç"}'), 10), { a: "ç" });
  await assert.rejects(() => requestJson(request('{"a":"ç"}'), 9), { status: 413 });
  await assert.rejects(() => requestJson(request("[]"), 10), { status: 400 });
  await assert.rejects(() => requestJson(request("x=1", "application/x-www-form-urlencoded"), 10), { status: 415 });
});

test("HTTPS credentials are scoped and protected by HttpOnly, Secure and no-store", () => {
  const request = new NextRequest(target, { method: "POST", headers: { Origin: "https://meridian.example" } });
  const response = writeSessionCookie(json({ ok: true }), request, "opaque-token");
  const raw = response.headers.get("set-cookie") ?? "";
  assert.match(raw, /HttpOnly/i);
  assert.match(raw, /Secure/i);
  assert.match(raw, /SameSite=strict/i);
  assert.match(raw, /Path=\//);
  assert.doesNotMatch(raw, /Domain=/);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});


test("briefing requires a real session even with a workspace header and sends no-store errors", async () => {
  const response = await getBriefing(new NextRequest(`${target}/briefing`, { headers: { "X-Meridian-Workspace": "untrusted-workspace" } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Object.keys(await response.json()), ["error"]);
});


test("order API returns no evidence to an unauthenticated request with a workspace header", async () => {
  const response = await getOrders(new NextRequest(`${target}/ledger/orders?order=TY-61001`, { headers: { "X-Meridian-Workspace": "untrusted-workspace" } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Object.keys(await response.json()), ["error"]);
});


test("all three analysis views and exports require authentic workspace access and disclose nothing on anonymous reads", async () => {
  for (const view of ["channels", "returns", "versions"]) for (const format of ["json", "csv"]) {
    const query = new URLSearchParams({ view, format, version: "2", channel: "all", from: "2026-11-12", to: "2026-11-18", ...(view === "returns" ? { through: "2026-11-18" } : view === "versions" ? { base: "1" } : {}) });
    const response = await getAnalysis(new NextRequest(`${target}/ledger/analysis?${query}`, { headers: { "X-Meridian-Workspace": "untrusted-workspace" } }));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});

test("growth reports require authentication and draft approval also requires same origin", async () => {
  const url = `${target}/ledger/growth`;
  const headers = { "X-Meridian-Workspace": "untrusted-area" };
  for (const view of ["portfolio", "baskets", "costs"]) for (const format of ["json", "csv"]) {
    const r = await getGrowth(new NextRequest(`${url}?view=${view}&format=${format}`, { headers }));
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal(r.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
  for (const [origin, status] of [["https://meridian.example", 401], ["https://unrelated.example", 403]] as const) {
    const r = await postGrowth(new NextRequest(url, { method: "POST", body: '{"action":"commit"}', headers: { ...headers, Origin: origin, "Content-Type": "application/json" } }));
    assert.equal(r.status, status); assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
});

test("all three plan boards and their exports require a private session", async () => {
  for (const view of ["rhythm", "bundle", "goals"]) for (const format of ["json", "csv"]) {
    const response = await getPlanning(new NextRequest(`${target}/ledger/planning?view=${view}&format=${format}`, { headers: { "X-Meridian-Workspace": "not-an-account" } }));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});

test("private audit JSON and CSV return only no-store errors without an authenticated session", async () => {
  for (const query of ["", "?format=csv&version=1&from=2026-11-06&to=2026-11-18&channel=Trendyol"]) {
    const response = await getAudit(new NextRequest(`${target}/ledger/audit${query}`, { headers: { "X-Meridian-Workspace": "untrusted-workspace" } }));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});


test("SKU comparison reads never return private prices or product rows to a request without a session", async () => {
  const response = await getSkuDecisions(new NextRequest(`${target}/ledger/sku-decisions?sku=SKU-T01`, { headers: { "X-Meridian-Workspace": "fake" } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Object.keys(await response.json()), ["error"]);
});


test("decision journal rejects anonymous reads/writes and cross-origin writes without cacheable receipts", async () => {
  const path = `${target}/decision-trials`;
  const headers = { "X-Meridian-Workspace": "fake" };
  for (const [response, status] of [
    [await getTrials(new NextRequest(path, { headers })), 401],
    [await getTrials(new NextRequest(`${path}?trial=377b7fcc-a440-4733-8da6-65db3b31964b`, { headers })), 401],
    [await postTrial(new NextRequest(path, { method: "POST", headers: { ...headers, Origin: "https://meridian.example", "Content-Type": "application/json" }, body: '{"action":"create"}' })), 401],
    [await postTrial(new NextRequest(path, { method: "POST", headers: { ...headers, Origin: "https://other.example" } })), 403],
  ] as const) {
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});

test("all control boards and full exports require a matching authenticated session, never anonymous demo data", async () => {
  for (const view of ["close", "expenses", "bridge", "pulse"]) for (const format of ["json", "csv"]) {
    const response = await getControl(new NextRequest(`${target}/ledger/control?view=${view}&format=${format}&version=2&from=2026-11-12&to=2026-11-18&channel=all`, { headers: { "X-Meridian-Workspace": "not-an-account" } }));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});

test("control dossiers never serve anonymous evidence or accept writes without same-origin private auth", async () => {
  const path = `${target}/close-reviews`, id = "fd170001-0000-4000-8000-000000000001", headers = { "X-Meridian-Workspace": "fake", "Content-Type": "application/json" };
  for (const query of ["", `?id=${id}`, `?id=${id}&revision=1&format=csv`, `?id=${id}&revision=1&compareVersion=2`, `?id=${id}&revision=1&compareRevision=2&format=csv`, "?from=2026-11-12&to=2026-11-18&channel=all&version=1", "?demo=1"]) {
    const response = await getReviews(new NextRequest(path + query, { headers }));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
  for (const [origin, status] of [["https://meridian.example", 401], ["https://unrelated.example", 403], ["", 403]] as const) {
    const response = await postReview(new NextRequest(path, { method: "POST", headers: { ...headers, ...(origin ? { Origin: origin } : {}) }, body: '{"action":"create"}' }));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Object.keys(await response.json()), ["error"]);
  }
});

test("packet JSON and ZIP never disclose private pins without a matching authenticated session", async () => {
  const example = "version=2&pin=fd170001-0000-4000-8000-000000000001:2";
  for (const q of [example, `${example}&format=zip`, `${example}&demo=1`, `pin=invalid&format=zip`]) {
    const r = await getPacket(new NextRequest(`${target}/close-review-packet?${q}`, { headers: { "X-Meridian-Workspace": "fake" } }));
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
});

test("radar JSON and both stamped exports are private even on a forged or explicit demo request", async () => {
  for (const q of ["radar=1", "demo=1", ...["csv", "ics"].map((f) => `format=${f}&stamp=${"0".repeat(64)}`)]) {
    const r = await getRadar(new NextRequest(`${target}/close-review-radar?${q}`, { headers: { "X-Meridian-Workspace": "fake" } }));
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("content-disposition"), null);
    assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
});

test("meeting agenda, notes and pinned exports require scoped private auth; writes also require same origin", async () => {
  const id = "fd220001-0000-4000-8000-000000000001", path = `${target}/review-meetings`;
  const headers = { "X-Meridian-Workspace": "not-an-account", "Content-Type": "application/json" };
  for (const q of ["", "demo=1", `id=${id}`, ...["txt", "csv", "ics"].map((f) => `id=${id}&revision=1&format=${f}`)]) {
    const r = await getMeetings(new NextRequest(`${path}?${q}`, { headers }));
    assert.equal(r.status, 401); assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal(r.headers.get("content-disposition"), null); assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
  for (const [origin, status] of [["https://meridian.example", 401], ["https://other.example", 403]] as const) {
    const r = await postMeeting(new NextRequest(path, { method: "POST", body: '{"action":"create"}', headers: { ...headers, Origin: origin } }));
    assert.equal(r.status, status); assert.equal(r.headers.get("cache-control"), "private, no-store"); assert.deepEqual(Object.keys(await r.json()), ["error"]);
  }
});
