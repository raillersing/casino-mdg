import { useEffect, useState } from "react";
import {
  getSimAnomalies,
  type SimAnomalies,
  type SimAnomalyCategory,
} from "@/services/backofficePlayersSim";

const labels: Record<SimAnomalyCategory, string> = {
  all: "Toutes les anomalies",
  missing_side: "Débit ou crédit manquant",
  unequal_totals: "Totaux inégaux",
  wrong_currency: "Écriture hors SIM",
};

export function SimAnomaliesPanel({ token }: { token: string }) {
  const [category, setCategory] = useState<SimAnomalyCategory>("all");
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<SimAnomalies | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setData(null);
    setError("");
    getSimAnomalies(token, category, offset)
      .then((result) => {
        if (current) setData(result);
      })
      .catch((err: unknown) => {
        if (current) {
          setError(
            err instanceof Error ? err.message : "Anomalies indisponibles.",
          );
        }
      });
    return () => {
      current = false;
    };
  }, [token, category, offset, revision]);

  return (
    <div style={{ marginBottom: "16px" }}>
      <h3>Transactions SIM signalées</h3>
      <p>
        Diagnostic en lecture seule des écritures actuellement enregistrées.
      </p>
      <label htmlFor="sim-anomaly-category">Catégorie</label>
      <select
        id="sim-anomaly-category"
        className="auth-name-field"
        value={category}
        onChange={(event) => {
          setCategory(event.target.value as SimAnomalyCategory);
          setOffset(0);
        }}
      >
        {Object.entries(labels).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="button button-outline"
        onClick={() => setRevision((value) => value + 1)}
      >
        Actualiser
      </button>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Chargement des anomalies…</p>}
      {data && (
        <>
          <p>{data.count} transaction(s) signalée(s).</p>
          {data.results.map((row) => (
            <div className="activity-row" key={row.id}>
              <div>
                <strong>{row.transaction_code}</strong>
                <span>{new Date(row.created_at).toLocaleString("fr-FR")}</span>
                <small>
                  {row.flags.map((flag) => labels[flag]).join(" · ")}
                </small>
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="button button-outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 15))}
            >
              Précédent
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={data.next_offset === null}
              onClick={() => setOffset(data.next_offset ?? offset)}
            >
              Suivant
            </button>
          </div>
        </>
      )}
    </div>
  );
}
