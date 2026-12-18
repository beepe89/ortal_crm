import Link from "next/link";
import { llmModel, llmProvider } from "@/lib/llm";
import { PROMPT_VERSION } from "@/lib/llm/prompts/cv-extract";
import { loadProposals } from "@/lib/profile-import";
import { applyImportAction, discardImportAction, uploadCvAction } from "./import-actions";
import { ImportReview } from "./ImportReview";
import { SubmitButton } from "@/components/SubmitButton";

const Sparkle = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--cyan-glow)" strokeWidth="1.9" strokeLinejoin="round" style={{ flex: "0 0 16px", marginTop: 2 }}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
  </svg>
);

function ModelNotice({ model }: { model: string }) {
  const fake = model === "fake-llm" || llmProvider() === "fake";
  return (
    <div className="notice-dark" role="note">
      <Sparkle />
      <span>
        {fake ? (
          <>Mode démonstration : aucune clé d&apos;API configurée, la lecture est simulée à partir de fixtures. </>
        ) : (
          <>Ce document est lu par un modèle d&apos;IA externe (<span className="mono">{model}</span>, Anthropic). </>
        )}
        Rien n&apos;est écrit sur la fiche avant « Appliquer à la fiche ». Le fichier est supprimé 30 jours après.
      </span>
    </div>
  );
}

function Steps({ step }: { step: 1 | 3 }) {
  const items = ["Fichier", "Lecture IA", "Vérification"];
  return (
    <ol aria-label="Étapes" style={{ display: "flex", gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
      {items.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} aria-current={current ? "step" : undefined} className={`chip ${current ? "" : "chip--accent"}`}
            style={current ? { background: "var(--accent)", color: "var(--on-dark)", padding: "6px 12px" } : { padding: "6px 12px", opacity: done || current ? 1 : 0.55 }}>
            {done ? "✓ " : `${n} · `}{label}
          </li>
        );
      })}
    </ol>
  );
}

/** Upload step (existing profile or new profile). */
export function UploadScreen({ consultant, error }: { consultant: { id: string; name: string } | null; error?: string }) {
  return (
    <>
      <nav className="small" aria-label="Fil d'Ariane">
        <Link href="/profiles">Profils</Link> / {consultant ? <><Link href={`/profiles/${consultant.id}`}>{consultant.name}</Link> / Mise à jour depuis un CV</> : "Nouveau profil depuis un CV"}
      </nav>
      <header className="page-head">
        <h1>{consultant ? "Mettre à jour depuis un CV" : "Créer un profil depuis un CV"}</h1>
        <Steps step={1} />
      </header>
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}
      <ModelNotice model={llmModel()} />
      <section className="card">
        <h2>Document</h2>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Un CV ou l&apos;export PDF d&apos;un profil LinkedIn (« Plus » → « Enregistrer au format PDF »). PDF ou Word (.docx), 10 Mo maximum.
          Un PDF scanné, sans texte, est refusé.
        </p>
        <form action={uploadCvAction} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
          {consultant && <input type="hidden" name="consultantId" value={consultant.id} />}
          <div style={{ flex: "1 1 320px" }}>
            <label htmlFor="file" className="field-label">Fichier</label>
            <input id="file" name="file" type="file" required accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="input" />
          </div>
          <SubmitButton pendingLabel="Lecture du document…">Lire le document</SubmitButton>
        </form>
      </section>
    </>
  );
}

/** Review step. */
export async function ReviewScreen({
  imp,
  error,
}: {
  imp: {
    id: string; consultantId: string | null; consultant: { user: { name: string } } | null; extracted: unknown; status: string;
    fileName: string; sourceType: string; model: string; promptVersion: string; durationMs: number; inputTokens: number; outputTokens: number;
    createdAt: Date; createdBy: { name: string }; file: { size: number } | null;
  };
  error?: string;
}) {
  const { extraction, proposals } = await loadProposals(imp);
  const name = imp.consultant?.user.name ?? extraction.fullName ?? "Nouveau profil";
  const readOnly = imp.status !== "PENDING_REVIEW";
  return (
    <>
      <nav className="small" aria-label="Fil d'Ariane">
        <Link href="/profiles">Profils</Link> /{" "}
        {imp.consultantId ? <Link href={`/profiles/${imp.consultantId}`}>{name}</Link> : name} / Mise à jour depuis un CV
      </nav>
      <header className="page-head">
        <h1>Vérifier les changements proposés</h1>
        <Steps step={3} />
      </header>
      {error && <div className="banner banner--danger" role="alert"><span>{error}</span></div>}
      {readOnly && (
        <div className="banner banner--success"><span>Cet import a déjà été {imp.status === "APPLIED" ? "appliqué" : "abandonné"}.</span></div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 16, alignItems: "stretch" }}>
        <section className="card" style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: "16px 18px" }}>
          <span aria-hidden="true" style={{ width: 40, height: 48, borderRadius: "var(--r-8)", background: "var(--danger-bg)", color: "var(--danger-ink)", display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 6, fontSize: 10, fontWeight: 700 }}>
            {imp.fileName.toLowerCase().endsWith(".docx") ? "DOCX" : "PDF"}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{imp.fileName}</div>
            <div className="muted" style={{ fontSize: 13 }}>
              {imp.sourceType === "LINKEDIN_PDF" ? "Export « Enregistrer au format PDF » de LinkedIn" : "CV"}
              {imp.file ? ` · ${Math.max(1, Math.round(imp.file.size / 1024))} Ko` : ""} · déposé par {imp.createdBy.name}
            </div>
          </div>
          <span className="muted num" style={{ fontSize: 13 }}>Lu en {Math.max(1, Math.round(imp.durationMs / 1000))} s</span>
        </section>
        <ModelNotice model={imp.model} />
      </div>
      <ImportReview
        importId={imp.id}
        proposals={proposals}
        newProfile={imp.consultantId ? null : { name: extraction.fullName ?? "" }}
        applyAction={applyImportAction}
        discardAction={discardImportAction}
        readOnly={readOnly}
      />
      <footer className="ai-footer">
        <span>Lu le {imp.createdAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" })}</span>
        <span>
          Modèle <span className="mono">{imp.model}</span> · prompt <span className="mono">{imp.promptVersion || PROMPT_VERSION}</span> ·{" "}
          <span className="num">{imp.inputTokens + imp.outputTokens}</span> jetons
        </span>
      </footer>
    </>
  );
}
