import { Resend } from "resend";

const CONTACT_RECIPIENT = "airaspark05@gmail.com";
const CONTACT_SENDER = "notifications@mail.airaspark.com";

export async function sendContactNotification(enquiry, options = {}) {
  const apiKey = options.apiKey ?? process.env.RESEND_API_KEY;
  const logger = options.logger ?? console;

  if (!apiKey) {
    logger.error("[Contact] Resend notification not sent: RESEND_API_KEY is not configured.");
    return { sent: false, reason: "not_configured" };
  }

  const submittedAt = enquiry.submittedAt instanceof Date
    ? enquiry.submittedAt.toISOString()
    : new Date(enquiry.submittedAt).toISOString();
  const selection = [enquiry.service, enquiry.packageName].filter(Boolean).join(" — ");
  const text = [
    "A new public website enquiry was persisted.",
    "",
    `Name: ${enquiry.name}`,
    `Email: ${enquiry.email}`,
    ...(selection ? [`Service/package: ${selection}`] : []),
    ...(enquiry.country ? [`Country: ${enquiry.country}${enquiry.countryCode ? ` (${enquiry.countryCode})` : ""}`] : []),
    ...(enquiry.currency ? [`Currency: ${enquiry.currency}`] : []),
    ...(enquiry.budget ? [`Estimated budget: ${enquiry.budget}${enquiry.currency ? ` ${enquiry.currency}` : ""}`] : []),
    `Submitted at: ${submittedAt}`,
    "",
    "Message:",
    enquiry.message,
  ].join("\n");

  try {
    const client = options.client ?? new Resend(apiKey);
    const result = await client.emails.send({
      from: CONTACT_SENDER,
      to: [CONTACT_RECIPIENT],
      subject: "New AiraSpark website enquiry",
      replyTo: enquiry.email,
      text,
    });

    if (result?.error || !result?.data?.id) {
      logger.error("[Contact] Resend did not confirm notification delivery.", {
        errorName: typeof result?.error?.name === "string" ? result.error.name : "UnconfirmedDelivery",
      });
      return { sent: false, reason: "delivery_failed" };
    }

    return { sent: true };
  } catch (error) {
    logger.error("[Contact] Resend notification request failed.", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { sent: false, reason: "delivery_failed" };
  }
}
