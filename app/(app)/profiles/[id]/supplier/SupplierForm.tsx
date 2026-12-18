"use client";

import { useActionState, useState } from "react";
import type { Company } from "@/lib/companies";
import { lookupCompanyAction, saveSupplierAction, type LookupState } from "../supplier-actions";

type Values = {
  companyName: string; legalForm: string; siren: string; siret: string; vatNumber: string; address: string;
  paymentTermsDays: string; contractStart: string; contractEnd: string; notes: string;
};

/** Supplier record form; "Rechercher" fills the company fields from the French company directory. */
export function SupplierForm({ consultantId, initial, verifiedSiren }: { consultantId: string; initial: Values; verifiedSiren: string | null }) {
  const [v, setV] = useState(initial);
  const [verified, setVerified] = useState(verifiedSiren);
  const [lookup, runLookup, searching] = useActionState<LookupState, FormData>(lookupCompanyAction, { results: [], error: null });
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const pick = (c: Company) => {
    setV({ ...v, companyName: c.name, legalForm: c.legalForm ?? "", siren: c.siren, siret: c.siret ?? "", address: [c.address].filter(Boolean).join("") });
    setVerified(c.siren);
  };

  return (
    <>
      <section className="card">
        <h2>Rechercher la société</h2>
        <form action={runLookup} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 280px" }}>
            <label htmlFor="q" className="field-label">SIREN ou raison sociale</label>
            <input id="q" name="q" className="input" defaultValue={v.siren || v.companyName} placeholder="912 345 674" />
          </div>
          <button type="submit" className="btn btn--secondary" disabled={searching}>{searching ? "Recherche…" : "Rechercher"}</button>
        </form>
        {lookup.error && <p className="muted" role="status" style={{ margin: 0 }}>{lookup.error}</p>}
        {lookup.results.length > 0 && (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {lookup.results.map((c) => (
              <li key={c.siren} className="doc-row">
                <div style={{ flex: 1 }}>
                  <strong>{c.name}</strong> <span className="muted">· {c.legalForm ?? "forme inconnue"}</span>
                  <div className="muted num" style={{ fontSize: 13 }}>SIREN {c.siren} · {c.address ?? "adresse inconnue"}</div>
                </div>
                <button type="button" className="btn btn--soft" onClick={() => pick(c)}>Utiliser</button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Source : annuaire des entreprises (recherche-entreprises.api.gouv.fr). Si l&apos;annuaire ne répond pas, les champs restent modifiables à la main.</p>
      </section>

      <section className="card">
        <h2>Fiche fournisseur</h2>
        <form action={saveSupplierAction}>
          <input type="hidden" name="consultantId" value={consultantId} />
          <input type="hidden" name="sirenVerified" value={verified ?? ""} />
          <div className="form-grid">
            <div><label htmlFor="companyName">Raison sociale</label><input id="companyName" name="companyName" required value={v.companyName} onChange={set("companyName")} /></div>
            <div><label htmlFor="legalForm">Forme juridique</label><input id="legalForm" name="legalForm" value={v.legalForm} onChange={set("legalForm")} placeholder="SASU, EURL, EI…" /></div>
            <div>
              <label htmlFor="siren">SIREN {verified && verified === v.siren && <span className="chip chip--success" style={{ marginLeft: 6 }}>vérifié à l&apos;annuaire</span>}</label>
              <input id="siren" name="siren" inputMode="numeric" value={v.siren} onChange={set("siren")} />
            </div>
            <div><label htmlFor="siret">SIRET du siège</label><input id="siret" name="siret" inputMode="numeric" value={v.siret} onChange={set("siret")} /></div>
            <div><label htmlFor="vatNumber">N° de TVA</label><input id="vatNumber" name="vatNumber" value={v.vatNumber} onChange={set("vatNumber")} /></div>
            <div><label htmlFor="paymentTermsDays">Délai de paiement (jours)</label><input id="paymentTermsDays" name="paymentTermsDays" type="number" min="0" max="120" value={v.paymentTermsDays} onChange={set("paymentTermsDays")} /></div>
            <div className="full"><label htmlFor="address">Adresse</label><input id="address" name="address" value={v.address} onChange={set("address")} /></div>
            <div><label htmlFor="contractStart">Contrat-cadre : début</label><input id="contractStart" name="contractStart" type="date" value={v.contractStart} onChange={set("contractStart")} /></div>
            <div><label htmlFor="contractEnd">Contrat-cadre : fin</label><input id="contractEnd" name="contractEnd" type="date" value={v.contractEnd} onChange={set("contractEnd")} /></div>
            <div className="full"><label htmlFor="notes">Notes</label><textarea id="notes" name="notes" value={v.notes} onChange={set("notes")} /></div>
          </div>
          <p className="muted small">Les coordonnées bancaires ne sont pas conservées ici : elles restent dans la comptabilité d&apos;Ortal.</p>
          <div className="row mt"><button type="submit">Enregistrer</button></div>
        </form>
      </section>
    </>
  );
}
