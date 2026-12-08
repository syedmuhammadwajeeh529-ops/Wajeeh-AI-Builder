import nodemailer from "nodemailer";

let transporter;

function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  if (!host) {
    const error = new Error("Email delivery is not configured. Set SMTP_HOST and the SMTP credentials on the server.");
    error.status = 503;
    error.code = "EMAIL_NOT_CONFIGURED";
    throw error;
  }
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" }
      : undefined,
  });
  return transporter;
}

export async function sendAuthEmail({ to, subject, text, html }) {
  if (!process.env.SMTP_HOST && process.env.NODE_ENV !== "production") {
    process.stdout.write(`\n[DEV EMAIL] To: ${to}\nSubject: ${subject}\n${text}\n\n`);
    return;
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  if (!from) {
    const error = new Error("Email delivery is not configured. Set SMTP_FROM on the server.");
    error.status = 503;
    error.code = "EMAIL_NOT_CONFIGURED";
    throw error;
  }

  await getTransporter().sendMail({ from, to, subject, text, html });
}
