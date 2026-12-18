// One-line summary of a market signal from its grouped offers (spec F5, pipeline step 6).
import { z } from "zod";

export const PROMPT_VERSION = "signal-summary@1";

export const SignalSummary = z.object({
  summary: z.string().describe("One sentence in French, at most 220 characters, saying what the company is looking for and why it matters to an SAP consulting firm"),
  evidence: z.string().describe("The offer passage that best supports the sentence, copied verbatim (max 160 characters)"),
});
export type SignalSummary = z.infer<typeof SignalSummary>;

export const SUMMARY_PROMPT = `You summarise, for the sales team of an SAP consulting firm, what a company's recent job offers reveal.
Input: the company, whether it is an end client or an intermediary, and the structured reading of each offer.
Write one factual sentence in French (tutoiement is not needed: no "you"), at most 220 characters: how many SAP profiles, which modules, which project, when it starts.
Only state what the readings contain; never invent a date, a module or a project. Give the supporting quote in "evidence".`;

/** Input given to the model; the fake provider parses it back. */
export type SummaryInput = {
  company: string;
  kind: "END_CLIENT" | "INTERMEDIARY";
  endClients: string[];
  offers: { title: string; modules: string[]; projectType: string | null; startDate: string | null; evidence: string | null }[];
};

const PROJECT_FR: Record<string, string> = {
  S4_MIGRATION: "une migration S/4HANA", ROLLOUT: "un rollout", UPGRADE: "une montée de version",
  RUN_AMS: "le run de son SAP", GREENFIELD: "une nouvelle implémentation", OTHER: "un projet SAP",
};
const MONTH_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function fakeSummaryDefault(input: string): SignalSummary {
  const s = JSON.parse(input) as SummaryInput;
  const n = s.offers.length;
  const modules = [...new Set(s.offers.flatMap((o) => o.modules.map((m) => m.replace(/^SAP /, ""))))].slice(0, 3);
  const project = s.offers.map((o) => o.projectType).find((p) => p && p !== "OTHER");
  const start = s.offers.map((o) => o.startDate).filter(Boolean).sort()[0];
  const when = start ? ` qui démarre en ${MONTH_FR[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}` : "";
  const list = modules.length > 1 ? `${modules.slice(0, -1).join(", ")} et ${modules.at(-1)}` : modules[0];
  const what = `${n} profil${n > 1 ? "s" : ""} SAP${list ? ` (${list})` : ""}`;
  const summary =
    s.kind === "INTERMEDIARY"
      ? `${s.company} place ${what}${s.endClients.length ? ` chez ${s.endClients.join(", ")}` : " pour un client non nommé"}${project ? ` sur ${PROJECT_FR[project]}` : ""}${start ? `, démarrage en ${MONTH_FR[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}` : ""}.`
      : `${s.company} recrute ${what}${project ? ` pour ${PROJECT_FR[project]}` : ""}${when}.`;
  return { summary, evidence: s.offers.find((o) => o.evidence)?.evidence ?? "" };
}
