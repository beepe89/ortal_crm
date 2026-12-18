"use client";

import { useState } from "react";
import type { Proposal, ProposalKind, Section } from "@/lib/profile-import";
import { SKILL_LEVELS } from "@/lib/skill-levels";

// Review screen of a CV import (docs/design/screens/cv-import): one table per section, current vs proposed
// value, evidence quote, checkbox per line; a sticky bar applies the ticked lines.

const SECTIONS: { id: Section; title: string; note?: string }[] = [
  { id: "profile", title: "Profil" },
  { id: "skills", title: "Compétences", note: "Niveau suggéré d'après les années de pratique, à confirmer" },
  { id: "experiences", title: "Expériences" },
  { id: "certifications", title: "Certifications" },
];
const KIND: Record<ProposalKind, { label: string; chip: string }> = {
  NEW: { label: "Nouveau", chip: "chip--success" },
  CHANGED: { label: "Modifié", chip: "chip--accent" },
  UNCHANGED: { label: "Identique", chip: "" },
  LOWER: { label: "Plus bas", chip: "chip--danger" },
  OFF_CATALOG: { label: "Hors catalogue", chip: "chip--warning" },
};

export function ImportReview({
  importId,
  proposals,
  newProfile,
  applyAction,
  discardAction,
  readOnly,
}: {
  importId: string;
  proposals: Proposal[];
  newProfile: { name: string } | null;
  applyAction: (fd: FormData) => void;
  discardAction: (fd: FormData) => void;
  readOnly: boolean;
}) {
  const [checked, setChecked] = useState(() => new Set(proposals.filter((p) => p.checked).map((p) => p.id)));
  const [showSame, setShowSame] = useState(false);
  const actionable = proposals.filter((p) => p.kind !== "UNCHANGED");
  const hidden = proposals.length - actionable.length;
  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };
  const selected = actionable.filter((p) => checked.has(p.id)).length;

  return (
    <form action={applyAction} style={{ display: "contents" }}>
      <input type="hidden" name="importId" value={importId} />
      {newProfile && (
        <section className="card">
          <h2>Nouveau profil</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Le compte est créé avec un mot de passe provisoire : envoie ensuite ses accès depuis Administration (« Réinitialiser le mot de passe »).
          </p>
          <div className="form-grid">
            <div><label htmlFor="name">Nom complet</label><input id="name" name="name" required defaultValue={newProfile.name} disabled={readOnly} /></div>
            <div><label htmlFor="email">Email de connexion</label><input id="email" name="email" type="email" required disabled={readOnly} /></div>
          </div>
        </section>
      )}

      {SECTIONS.map((s) => {
        const rows = proposals.filter((p) => p.section === s.id && (showSame || p.kind !== "UNCHANGED"));
        if (!rows.length) return null;
        return (
          <section key={s.id} className="card card--flush" aria-labelledby={`sec-${s.id}`}>
            <div className="card-head" style={{ alignItems: "center" }}>
              <h2 id={`sec-${s.id}`}>{s.title}</h2>
              {s.note && <span className="muted" style={{ fontSize: 12 }}>{s.note}</span>}
            </div>
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th style={{ width: 44 }}><span className="sr-only">Appliquer</span></th>
                    <th style={{ width: "18%" }}>Champ</th>
                    <th style={{ width: "18%" }}>Sur la fiche</th>
                    <th style={{ width: "28%" }}>Proposé</th>
                    <th>Passage du document</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} aria-selected={checked.has(p.id) && p.kind !== "UNCHANGED" ? true : undefined}>
                      <td>
                        {p.kind !== "UNCHANGED" && (
                          <input
                            type="checkbox"
                            name="accept"
                            value={p.id}
                            checked={checked.has(p.id)}
                            onChange={() => toggle(p.id)}
                            disabled={readOnly}
                            aria-label={`Appliquer : ${p.label}`}
                          />
                        )}
                      </td>
                      <th scope="row" style={{ fontWeight: 600 }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                          <span>{p.label}</span>
                          <span className={`chip ${KIND[p.kind].chip}`} style={{ fontSize: 11, padding: "1px 7px" }}>{KIND[p.kind].label}</span>
                        </div>
                      </th>
                      <td className="muted">{p.current ?? "—"}</td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <strong>{p.proposed}</strong>
                          {(p.apply.type === "skill" || p.apply.type === "offCatalogSkill") && !readOnly && (
                            <select
                              name={`level:${p.id}`}
                              defaultValue={String(p.apply.level)}
                              aria-label={`Niveau retenu pour ${p.label}`}
                              style={{ width: 140, padding: "4px 8px", fontSize: 13 }}
                            >
                              {SKILL_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                            </select>
                          )}
                          {p.detail && (
                            <span style={{ fontSize: 12, color: p.kind === "LOWER" ? "var(--danger-ink)" : p.kind === "OFF_CATALOG" ? "var(--warning-ink)" : "var(--muted)" }}>
                              {p.detail}
                            </span>
                          )}
                        </div>
                      </td>
                      <td><span className="evidence">{p.evidence}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {hidden > 0 && (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {hidden} champ{hidden > 1 ? "s" : ""} identique{hidden > 1 ? "s" : ""} à la fiche {showSame ? "affiché" : "masqué"}{hidden > 1 ? "s" : ""}.{" "}
          <button type="button" className="btn--link" onClick={() => setShowSame(!showSame)}>{showSame ? "Les masquer" : "Les afficher"}</button>
        </p>
      )}

      {!readOnly && (
        <div className="sticky-bar">
          <span><strong className="num">{selected}</strong> changement{selected > 1 ? "s" : ""} sélectionné{selected > 1 ? "s" : ""} sur <span className="num">{actionable.length}</span></span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" formAction={discardAction} formNoValidate className="btn btn--secondary">Abandonner</button>
            <button type="submit" className="btn" disabled={selected === 0 && !newProfile}>Appliquer à la fiche</button>
          </div>
        </div>
      )}
    </form>
  );
}
