// Documents dropped by a user on the radar or on an account (WO-008 §2): PDF, DOCX or a public URL, read by the
// same extraction. A URL is read only over http(s) and when robots.txt allows it.
import { createHash } from "node:crypto";
import { saveFile, MB } from "@/lib/files";
import { CV_MIMES, extractText, ImportError } from "@/lib/profile-import";
import { allowedByRobots, RADAR_UA } from "@/lib/radar/http";
import { articleText, stripHtml } from "@/lib/radar/rss";
import { storeEvidence } from "@/lib/radar/collect";
import { urlHash } from "@/lib/radar/sources/press";
import { LICENCES, type RawEvidence } from "@/lib/radar/types";

export class RadarUploadError extends Error {}

const MAX = 15 * MB;

export async function addDocument(input: { file?: { bytes: Buffer; name: string; mime: string }; url?: string; accountId?: string | null; userId: string; now?: Date }) {
  const now = input.now ?? new Date();
  let raw: RawEvidence;
  if (input.file) {
    const { bytes, name, mime } = input.file;
    if (!Object.values(CV_MIMES).includes(mime)) throw new RadarUploadError("Dépose un PDF ou un fichier Word (.docx).");
    let text: string;
    try {
      text = await extractText(bytes, mime);
    } catch (e) {
      throw new RadarUploadError(e instanceof ImportError ? e.message : "Document illisible.");
    }
    const stored = await saveFile(bytes, { originalName: name, mime, uploadedById: input.userId, maxBytes: MAX, allowedMimes: Object.values(CV_MIMES) });
    raw = {
      source: "UPLOAD", externalId: createHash("sha256").update(bytes).digest("hex").slice(0, 32), url: `/files/${stored.id}`, title: name.replace(/\.(pdf|docx)$/i, "").slice(0, 300),
      publishedAt: now, rawText: text.slice(0, 50_000), licence: LICENCES.UPLOAD, companyName: null, siren: null,
    };
  } else if (input.url) {
    let u: URL;
    try {
      u = new URL(input.url.trim());
    } catch {
      throw new RadarUploadError("Adresse invalide.");
    }
    if (!/^https?:$/.test(u.protocol)) throw new RadarUploadError("Seules les adresses http(s) sont acceptées.");
    if (!(await allowedByRobots(u.toString()))) throw new RadarUploadError("Ce site n'autorise pas la lecture automatique de cette page (robots.txt).");
    const res = await fetch(u, { headers: { "User-Agent": RADAR_UA }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new RadarUploadError(`La page ne répond pas (HTTP ${res.status}).`);
    const type = res.headers.get("content-type") ?? "";
    let text: string;
    let title = u.hostname;
    if (type.includes("pdf")) {
      text = await extractText(Buffer.from(await res.arrayBuffer()), CV_MIMES.pdf).catch(() => "");
    } else {
      const html = await res.text();
      title = stripHtml(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? title).slice(0, 300);
      text = articleText(html);
    }
    if (text.replace(/\s/g, "").length < 80) throw new RadarUploadError("Pas assez de texte lisible sur cette page.");
    raw = { source: "UPLOAD", externalId: urlHash(u.toString()), url: u.toString(), title, publishedAt: now, rawText: text.slice(0, 50_000), licence: `${LICENCES.UPLOAD} (${u.hostname})`, companyName: null, siren: null };
  } else {
    throw new RadarUploadError("Dépose un fichier ou colle une adresse.");
  }
  const usage = { llmCalls: 0, tokensIn: 0, tokensOut: 0 };
  const stats = await storeEvidence([raw], usage, { accountId: input.accountId ?? undefined, userId: input.userId });
  if (stats.new === 0) throw new RadarUploadError("Ce document est déjà dans le radar.");
  if (input.accountId) await (await import("@/lib/radar/account")).refreshAccount(input.accountId, now);
  return { ...stats, ...usage };
}
