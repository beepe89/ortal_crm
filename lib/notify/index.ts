// Notifications (spec F2 "Channels"): every message goes through a NotificationChannel and is recorded
// in Notification, whose unique dedupKey guarantees that a given reminder is never sent twice.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type Message = { to: string; subject: string; text: string };
export interface NotificationChannel {
  name: string;
  send(msg: Message): Promise<void>;
}

/** SMTP through nodemailer (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM). */
const emailChannel: NotificationChannel = {
  name: "email",
  async send(msg) {
    const nodemailer = await import("nodemailer");
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    });
    await transport.sendMail({ from: process.env.MAIL_FROM || "Ortal CRM <no-reply@localhost>", to: msg.to, subject: msg.subject, text: msg.text });
  },
};

/** Without SMTP: each message is written as an .eml file under MAIL_DIR (default ./var/mail). */
const devMailChannel: NotificationChannel = {
  name: "dev-mail",
  async send(msg) {
    const dir = path.resolve(process.env.MAIL_DIR || "./var/mail");
    await mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `${stamp}-${msg.to.replace(/[^\w.@-]/g, "_")}.eml`);
    const eml = [
      `From: ${process.env.MAIL_FROM || "Ortal CRM <no-reply@localhost>"}`,
      `To: ${msg.to}`,
      `Subject: =?UTF-8?B?${Buffer.from(msg.subject).toString("base64")}?=`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      msg.text,
    ].join("\r\n");
    await writeFile(file, eml, "utf8");
  },
};

/** In-memory channel used by tests. */
export const memoryOutbox: Message[] = [];
const memoryChannel: NotificationChannel = {
  name: "memory",
  async send(msg) {
    memoryOutbox.push(msg);
  },
};

export function channel(): NotificationChannel {
  if (process.env.VITEST || process.env.NOTIFY_CHANNEL === "memory") return memoryChannel;
  return process.env.SMTP_HOST ? emailChannel : devMailChannel;
}

export const appUrl = (p: string) => `${(process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "")}${p}`;

/**
 * Records then sends one message. Returns "sent", "duplicate" (same dedupKey already recorded) or "failed".
 * The unique constraint on dedupKey is what makes jobs idempotent, even when two runs race.
 */
export async function notify(n: {
  userId: string;
  to: string;
  type: string;
  dedupKey: string;
  payload?: Prisma.InputJsonValue;
  message: Omit<Message, "to">;
}): Promise<"sent" | "duplicate" | "failed"> {
  const ch = channel();
  let id: string;
  try {
    id = (await prisma.notification.create({
      data: { userId: n.userId, channel: ch.name, type: n.type, dedupKey: n.dedupKey, payload: n.payload ?? {} },
    })).id;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return "duplicate";
    throw e;
  }
  try {
    await ch.send({ ...n.message, to: n.to });
    await prisma.notification.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
    return "sent";
  } catch (e) {
    await prisma.notification.update({ where: { id }, data: { status: "FAILED", error: e instanceof Error ? e.message.slice(0, 500) : String(e) } });
    return "failed";
  }
}
