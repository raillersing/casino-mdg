import { useGameStore } from "../../stores/gameStore";
import React, { useState } from "react";
import {
  GameTable,
  joinTableByCode,
  previewTableByCode,
} from "../../services/games";

interface JoinPrivateTableModalProps {
  isOpen: boolean;
  accessToken: string;
  onClose: () => void;
  onJoined: (table: GameTable, admissionToken?: string) => void;
}

export const JoinPrivateTableModal: React.FC<JoinPrivateTableModalProps> = ({
  isOpen,
  accessToken,
  onClose,
  onJoined,
}) => {
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<GameTable | null>(null);
  const [buyIn, setBuyIn] = useState(0);
  const available = useGameStore((state) => state.user?.mgaBalance ?? 0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      setError("Veuillez saisir un code de salle.");
      return;
    }
    setLoading(true);
    setError("");

    try {
      if (!preview) {
        const info = await previewTableByCode(accessToken, cleanCode);
        if (
          info.table.game_type === "poker" &&
          Number(info.table.stake_amount) > 0
        ) {
          setPreview(info.table);
          setBuyIn(info.table.stake_amount || 0);
          return;
        }
      }
      const response = await joinTableByCode(
        accessToken,
        cleanCode,
        preview && preview.game_type === "poker" ? buyIn : undefined,
      );
      onJoined(response.table, response.admission_token);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Code de salle invalide ou table indisponible.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={onClose}
      style={{
        zIndex: 1000,
        backgroundColor: "rgba(10, 14, 23, 0.85)",
        backdropFilter: "blur(6px)",
      }}
    >
      <section
        className="create-table-modal join-private-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-private-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(92vw, 440px)",
          padding: "24px",
          background: "linear-gradient(165deg, #161e2e 0%, #0d121c 100%)",
          border: "1px solid rgba(216, 180, 106, 0.34)",
          borderRadius: "20px",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.65)",
        }}
      >
        <div className="modal-heading" style={{ marginBottom: "16px" }}>
          <div>
            <span
              className="eyebrow"
              style={{
                color: "#f2dc9f",
                textTransform: "uppercase",
                fontSize: "11px",
                letterSpacing: "1px",
                fontWeight: 700,
              }}
            >
              Salon Privé
            </span>
            <h2
              id="join-private-title"
              style={{ margin: "4px 0 0", fontSize: "20px", color: "#fffdf8" }}
            >
              Rejoindre une Table Privée
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Fermer"
            onClick={onClose}
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#fff",
              borderRadius: "12px",
              width: "40px",
              height: "40px",
              cursor: "pointer",
              fontSize: "16px",
            }}
          >
            ✕
          </button>
        </div>

        <p
          style={{
            color: "#c5ccd8",
            fontSize: "13px",
            lineHeight: 1.5,
            marginBottom: "16px",
          }}
        >
          Entrez le code à 6 caractères partagé par votre ami (ex:{" "}
          <strong style={{ color: "#f2dc9f" }}>XKAMHZ</strong>) ou le code de
          salle pour entrer directement dans la partie.
        </p>

        {error && (
          <div
            role="alert"
            style={{
              padding: "10px 14px",
              marginBottom: "16px",
              borderRadius: "10px",
              background: "rgba(239, 68, 68, 0.14)",
              border: "1px solid rgba(239, 68, 68, 0.4)",
              color: "#fca5a5",
              fontSize: "13px",
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label
            htmlFor="private-table-code"
            style={{
              display: "block",
              fontWeight: 600,
              color: "#d7dde8",
              fontSize: "13px",
              marginBottom: "8px",
            }}
          >
            Code d'accès de la table
          </label>
          <input
            id="private-table-code"
            type="text"
            className="text-input"
            value={code}
            placeholder="Ex: XKAMHZ"
            autoFocus
            maxLength={16}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setPreview(null);
            }}
            style={{
              width: "100%",
              minHeight: "50px",
              fontSize: "18px",
              fontWeight: 700,
              letterSpacing: "3px",
              textAlign: "center",
              textTransform: "uppercase",
              boxSizing: "border-box",
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(216, 180, 106, 0.45)",
              borderRadius: "12px",
              color: "#f8fafc",
              marginBottom: "20px",
            }}
          />

          {preview && (
            <div style={{ marginBottom: "18px" }}>
              <p style={{ color: "#d7dde8", fontSize: "13px" }}>
                {preview.name} · Minimum{" "}
                {(preview.stake_amount || 0).toLocaleString()} Ar · Disponible{" "}
                {available.toLocaleString()} Ar
              </p>
              <label htmlFor="private-buy-in">Mon tapis en Ariary</label>
              <input
                id="private-buy-in"
                type="number"
                inputMode="numeric"
                step="1"
                min={preview.stake_amount}
                value={buyIn}
                onChange={(e) => setBuyIn(Number(e.target.value))}
                className="text-input"
              />
              <p style={{ color: "#98a2b3", fontSize: "12px" }}>
                Sans plafond de table, dans la limite du solde disponible.
              </p>
            </div>
          )}
          <div
            className="modal-actions"
            style={{
              display: "flex",
              gap: "10px",
              justifyContent: "flex-end",
            }}
          >
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
              disabled={loading}
              style={{
                minHeight: "44px",
                padding: "10px 18px",
                borderRadius: "12px",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Annuler
            </button>
            <button
              type="submit"
              className="button button-gold"
              disabled={loading || !code.trim()}
              style={{
                minHeight: "44px",
                padding: "10px 22px",
                borderRadius: "12px",
                fontSize: "13px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {loading ? "Connexion..." : "Rejoindre la Salle"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
