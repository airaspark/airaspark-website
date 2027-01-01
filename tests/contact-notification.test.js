import test from "node:test";
import assert from "node:assert/strict";
import { sendContactNotification } from "../server/contactNotification.js";

const enquiry = {
  name: "Pricing Visitor",
  email: "visitor@example.com",
  message: "I am interested in Website Development. Please share more details.",
  service: "Website Development",
  packageName: "Starter Pack",
  country: "United States",
  countryCode: "US",
  currency: "USD",
  budget: "$131.99 onwards",
  submittedAt: new Date("2026-12-29T12:00:00.000Z"),
};

function createLogger() {
  return { errorCalls: [], error(...args) { this.errorCalls.push(args); } };
}

test("sends persisted enquiry details to the configured recipient through verified sender", async () => {
  const logger = createLogger();
  let sentEmail;
  const client = {
    emails: {
      async send(email) {
        sentEmail = email;
        return { data: { id: "resend-test-id" }, error: null };
      },
    },
  };

  const result = await sendContactNotification(enquiry, { apiKey: "test-resend-key", client, logger });

  assert.deepEqual(result, { sent: true });
  assert.equal(sentEmail.from, "notifications@mail.airaspark.com");
  assert.deepEqual(sentEmail.to, ["airaspark05@gmail.com"]);
  assert.equal(sentEmail.replyTo, enquiry.email);
  assert.match(sentEmail.text, /Pricing Visitor/);
  assert.match(sentEmail.text, /visitor@example\.com/);
  assert.match(sentEmail.text, /Website Development — Starter Pack/);
  assert.match(sentEmail.text, /Country: United States \(US\)/);
  assert.match(sentEmail.text, /Currency: USD/);
  assert.match(sentEmail.text, /Estimated budget: \$131\.99 onwards USD/);
  assert.match(sentEmail.text, /2026-12-29T12:00:00\.000Z/);
  assert.match(sentEmail.text, /I am interested in Website Development/);
  assert.deepEqual(logger.errorCalls, []);
});

test("reports Resend API delivery errors without logging secrets or claiming success", async () => {
  const logger = createLogger();
  const client = {
    emails: {
      async send() {
        return { data: null, error: { name: "validation_error", message: "sender rejected" } };
      },
    },
  };

  const result = await sendContactNotification(enquiry, { apiKey: "test-resend-key", client, logger });

  assert.deepEqual(result, { sent: false, reason: "delivery_failed" });
  assert.equal(logger.errorCalls.length, 1);
  assert.equal(JSON.stringify(logger.errorCalls).includes("test-resend-key"), false);
});

test("reports thrown Resend failures without losing the persisted enquiry flow", async () => {
  const logger = createLogger();
  const client = { emails: { async send() { throw new Error("network unavailable"); } } };

  const result = await sendContactNotification(enquiry, { apiKey: "test-resend-key", client, logger });

  assert.deepEqual(result, { sent: false, reason: "delivery_failed" });
  assert.equal(logger.errorCalls.length, 1);
  assert.equal(JSON.stringify(logger.errorCalls).includes("test-resend-key"), false);
});

test("does not attempt delivery when the server API key is missing", async () => {
  const logger = createLogger();
  let called = false;
  const client = { emails: { async send() { called = true; return { data: {}, error: null }; } } };

  const result = await sendContactNotification(enquiry, { apiKey: "", client, logger });

  assert.deepEqual(result, { sent: false, reason: "not_configured" });
  assert.equal(called, false);
  assert.equal(logger.errorCalls.length, 1);
});
