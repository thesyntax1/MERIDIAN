import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PilotMeetingDraft } from "../components/pilot/pilot-interactions";
import { pilotAmount, pilotContact, pilotDraft, pilotOffer, pilotPriceWithTax } from "./pilot-offer";

test("paid pilot is opt-in and publishes only a valid configured business email", () => {
  for (const raw of [undefined, "", " ", "user", "user@example", "user@-domain.test", "user?bcc=extra@test.example", "user@example.test\r\nBcc:x@test.example", "mailto:user@example.test", "üç@example.test"])
    assert.equal(pilotContact(raw), null);
  const contact = pilotContact(" owner+pilot@example.test ");
  assert.equal(contact?.email, "owner+pilot@example.test");
  assert.equal(contact?.href.split("?")[0], "mailto:owner%2Bpilot@example.test");
  const link = new URL(contact!.href);
  assert.deepEqual([...link.searchParams.keys()], ["subject", "body"]);
  assert.equal(link.searchParams.get("subject"), "MERIDIAN ücretli pilot görüşmesi");
  assert.match(link.searchParams.get("body")!, /müşteri, banka veya erişim bilgisi eklemeyin/);
});

test("scope and price stay single-use and TRY values never substitute zero for missing bank data", () => {
  assert.equal(pilotOffer.payouts, pilotOffer.recordedPayouts + pilotOffer.waitingPayouts);
  assert.equal(pilotPriceWithTax, "₺10.000 + KDV");
  assert.equal(pilotAmount(-1690, true), "−₺16,90");
  assert.equal(pilotAmount(200, true), "+₺2,00");
  assert.equal(pilotAmount(0), "₺0,00");
  assert.equal(pilotAmount(null), "—");
});

test("meeting drafts use only predefined choices; invalid values do not reach email", () => {
  const input = { volume: "500-1500", focus: "bank", time: "afternoon" };
  const draft = pilotDraft(input);
  assert.match(draft, /20 dakikalık.*\r\nAylık sipariş bandı: 500–1.500/);
  assert.match(draft, /Öncelikli konu: Ekstre ile banka arasındaki fark/);
  assert.match(draft, /Görüşme tercihi \(TSİ\): Hafta içi 13.00–17.00/);
  const link = new URL(pilotContact("business@example.test", input)!.href);
  assert.equal(link.searchParams.get("body"), draft);
  const unknown = pilotDraft({ volume: "not-an-option", focus: "other@example.test", time: "Hi\r\n extra" });
  assert.doesNotMatch(unknown, /not-an-option|other@example|extra/);
  assert.equal(unknown.match(/Belirtilmedi/g)?.length, 3);
});

test("preview has no submission path; configured contact renders a user-controlled draft link", () => {
  for (const email of [null, "bad-config"]) {
    const preview = renderToStaticMarkup(createElement(PilotMeetingDraft, { email }));
    assert.match(preview, /Gönderim kapalı/);
    assert.doesNotMatch(preview, /href="mailto:|<form|type="file"/);
  }
  const configured = renderToStaticMarkup(createElement(PilotMeetingDraft, { email: "business@example.test" }));
  assert.match(configured, /href="mailto:business@example\.test\?subject=/);
  assert.match(configured, /E-postada aç/);
  assert.doesNotMatch(configured, /<form|type="file"|Gönderim kapalı/);
});
