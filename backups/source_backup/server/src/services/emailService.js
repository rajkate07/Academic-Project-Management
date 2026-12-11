import nodemailer from "nodemailer";
import { config } from "../config/env.js";

let transporter = null;

export function isEmailConfigured() {
  return Boolean(config.smtpHost && config.smtpUser);
}

function getTransporter() {
  if (!transporter && isEmailConfigured()) {
    transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    });
  }
  return transporter;
}

/**
 * Send an email with HTML & text formats.
 * If SMTP is not configured, logs clearly and throws a typed configuration error.
 */
export async function sendEmail({ to, subject, text, html }) {
  if (!isEmailConfigured()) {
    console.warn(`[EMAIL DISPATCH NOTICE] SMTP not configured. Intended recipient: ${to}, Subject: "${subject}".`);
    console.info(`[EMAIL CONTENT]\n${text}\n-------------------`);
    const error = new Error(
      "Email delivery service is not configured (SMTP credentials missing in server/.env). " +
      "The generated security link / temporary password has been output to the server terminal log."
    );
    error.code = "EMAIL_NOT_CONFIGURED";
    error.preview = text;
    throw error;
  }

  const client = getTransporter();
  return client.sendMail({
    from: config.smtpFrom,
    to,
    subject,
    text,
    html,
  });
}
