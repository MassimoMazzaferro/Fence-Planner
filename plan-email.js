const mailbox = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const namedSender = /^(?:"[^"<>\r\n]+"|[^"@<>,;\r\n]+) *<([^<>]+)>$/;

export function supplierEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.FENCE_EMAIL_FROM?.trim();
  const to = process.env.FENCE_SUPPLIER_EMAIL?.trim();
  const fromAddress = from?.match(namedSender)?.[1] ?? from;
  if (!apiKey || !mailbox.test(fromAddress ?? "") || !mailbox.test(to ?? "")) return null;
  return { apiKey, from, to };
}

export async function sendSupplierPlan({ apiKey, from, to }, { name, filename, bytes }) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Fence plan: ${name.replace(/\s+/g, " ")}`,
      text: "The saved fence plan and material list are attached.",
      attachments: [{ filename, content: bytes.toString("base64") }],
    }),
  });
  const result = await response.json();
  if (!response.ok || typeof result?.id !== "string" || !result.id) {
    throw new Error("Resend did not return a message ID.");
  }
}
