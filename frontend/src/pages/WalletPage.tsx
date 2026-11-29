import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  LogIn,
  RefreshCw,
  Smartphone,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import { useGameStore } from "@stores/gameStore";
import {
  getWalletBalance,
  getWalletTransaction,
  getWalletTransactions,
  type WalletBalance,
  type WalletTransaction,
  type WalletTransactionDetail,
} from "@services/wallet";
import { getPaymentIntents, type PaymentIntent } from "@services/payments";
import { DepositModal } from "@components/wallet/DepositModal";
import { WithdrawalModal } from "@components/wallet/WithdrawalModal";

export function WalletPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"overview" | "history" | "intents">(
    "overview",
  );
  const [currencyFilter, setCurrencyFilter] = useState<string>("");
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[] | null>(
    null,
  );
  const [intents, setIntents] = useState<PaymentIntent[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isStale, setIsStale] = useState(false);
  const [selectedTransaction, setSelectedTransaction] =
    useState<WalletTransactionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [isWithdrawalOpen, setIsWithdrawalOpen] = useState(false);

  const accessToken = useGameStore((state) => state.accessToken);
  const user = useGameStore((state) => state.user);

  const loadWalletData = useCallback(() => {
    if (!accessToken) {
      setBalance(null);
      setTransactions(null);
      setIntents(null);
      setError("");
      setIsStale(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    Promise.all([
      getWalletBalance(accessToken),
      getWalletTransactions(accessToken, currencyFilter || undefined),
      getPaymentIntents(accessToken),
    ])
      .then(([wallet, history, paymentIntents]) => {
        setBalance(wallet);
        setTransactions(history.results);
        setIntents(paymentIntents.results);
        setIsStale(false);
      })
      .catch((requestError) => {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Impossible de charger le portefeuille.",
        );
        setIsStale((prev) => prev || balance !== null);
      })
      .finally(() => setLoading(false));
  }, [accessToken, currencyFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadWalletData();
  }, [loadWalletData]);

  const openTransaction = async (transaction: WalletTransaction) => {
    if (!accessToken) return;
    setDetailLoading(true);
    setDetailError("");
    try {
      setSelectedTransaction(
        await getWalletTransaction(accessToken, transaction.id),
      );
    } catch {
      setDetailError(t("wallet.detailError"));
    } finally {
      setDetailLoading(false);
    }
  };

  const isVisitor = !accessToken;
  const isInitialLoading = !isVisitor && loading && balance === null;
  const isUnavailable = !isVisitor && Boolean(error) && balance === null;
  const isConfirmed = !isVisitor && balance !== null;

  const confirmedMga =
    isConfirmed && typeof balance.mga_balance === "number"
      ? balance.mga_balance
      : null;
  const confirmedMgaHeld =
    isConfirmed && typeof balance.mga_held_balance === "number"
      ? balance.mga_held_balance
      : 0;
  const confirmedSim =
    isConfirmed && typeof balance.balance === "number" ? balance.balance : null;
  const canWithdraw =
    isConfirmed && confirmedMga !== null && confirmedMga >= 1000 && !error;

  return (
    <div className="page-stack wallet-page">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">{t("wallet.title")}</span>
          <h1>{t("wallet.title")}</h1>
          <p>
            Gérez vos jetons d’entraînement (SIM) et votre solde en Ariary (MGA)
            via Mobile Money.
          </p>
        </div>
        <div className="wallet-header-actions">
          {isVisitor ? (
            <Link to="/auth?next=%2Fwallet" className="button button-gold">
              <LogIn size={17} /> Se connecter pour accéder au portefeuille
            </Link>
          ) : (
            <>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setIsWithdrawalOpen(true)}
                disabled={!canWithdraw}
              >
                <ArrowUpRight size={17} /> Retirer mes gains
              </button>
              <button
                type="button"
                className="button button-gold"
                onClick={() => setIsDepositOpen(true)}
                disabled={isInitialLoading}
              >
                <Smartphone size={17} /> Déposer (Mobile Money)
              </button>
            </>
          )}
        </div>
      </div>

      {isVisitor && (
        <section className="payment-card wallet-visitor-banner" role="status">
          <div className="wallet-visitor-copy">
            <strong>Connexion requise pour consulter vos soldes</strong>
            <p>
              Aucun solde n’est chargé en mode visiteur. Connectez-vous pour
              voir votre solde Ariary (MGA), vos jetons SIM et votre historique
              comptable.
            </p>
          </div>
          <Link to="/auth?next=%2Fwallet" className="button button-gold">
            <LogIn size={16} /> Se connecter
          </Link>
        </section>
      )}

      {!isVisitor && error && (
        <div className="wallet-error-banner" role="alert">
          <div className="wallet-error-copy">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <strong>
                {isStale
                  ? "Actualisation impossible — données potentiellement périmées"
                  : "Données du portefeuille indisponibles"}
              </strong>
              <p>{error}</p>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={loadWalletData}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} /> Réessayer
          </button>
        </div>
      )}

      <div className="wallet-layout">
        <section className="wallet-main-section">
          {/* Cartes de soldes */}
          <div className="wallet-balance-grid">
            {/* Solde Ariary Réel */}
            <div
              className="balance-card"
              style={{ border: "1px solid rgba(211, 176, 107, 0.4)" }}
              data-testid="wallet-mga-card"
            >
              <div className="balance-top">
                <span>Solde Réel (Ariary)</span>
                <Smartphone size={18} color="var(--gold)" />
              </div>
              <strong style={{ color: "var(--gold)" }}>
                {isInitialLoading ? (
                  <span className="wallet-loading-inline">
                    <Loader2 className="spin" size={24} />
                    <small>Chargement…</small>
                  </span>
                ) : isVisitor || isUnavailable || confirmedMga === null ? (
                  <>
                    — <small>Ar</small>
                  </>
                ) : (
                  <>
                    {confirmedMga.toLocaleString("fr-FR")} <small>Ar</small>
                  </>
                )}
              </strong>
              <div className="balance-footer">
                <span>
                  {isVisitor
                    ? "Connectez-vous pour voir votre solde"
                    : isInitialLoading
                      ? "Chargement du solde en cours…"
                      : isUnavailable || confirmedMga === null
                        ? "Solde indisponible"
                        : confirmedMgaHeld > 0
                          ? `Engagé sur table : ${confirmedMgaHeld.toLocaleString("fr-FR")} Ar`
                          : confirmedMga === 0
                            ? "Solde confirmé à 0 Ar"
                            : "Solde disponible"}
                </span>
                <span className="balance-up" style={{ color: "var(--gold)" }}>
                  MGA
                </span>
              </div>
            </div>

            {/* Solde Simulation */}
            <div className="balance-card" data-testid="wallet-sim-card">
              <div className="balance-top">
                <span>Jetons Simulation</span>
                <WalletCards size={18} />
              </div>
              <strong>
                {isInitialLoading ? (
                  <span className="wallet-loading-inline">
                    <Loader2 className="spin" size={24} />
                    <small>Chargement…</small>
                  </span>
                ) : isVisitor || isUnavailable || confirmedSim === null ? (
                  <>
                    — <small>SIM</small>
                  </>
                ) : (
                  <>
                    {confirmedSim.toLocaleString("fr-FR")} <small>SIM</small>
                  </>
                )}
              </strong>
              <div className="balance-footer">
                <span>
                  {isVisitor
                    ? "Connectez-vous pour voir vos jetons"
                    : isInitialLoading
                      ? "Chargement en cours…"
                      : isUnavailable || confirmedSim === null
                        ? "Solde indisponible"
                        : confirmedSim === 0
                          ? "Solde confirmé à 0 SIM"
                          : "Mode entraînement"}
                </span>
                <span className="balance-up">SIM</span>
              </div>
            </div>
          </div>

          <div className="wallet-tabs" aria-label="Sections du portefeuille">
            <button
              type="button"
              aria-pressed={tab === "overview"}
              className={tab === "overview" ? "active" : ""}
              onClick={() => setTab("overview")}
            >
              {t("wallet.overview")}
            </button>
            <button
              type="button"
              aria-pressed={tab === "history"}
              className={tab === "history" ? "active" : ""}
              onClick={() => setTab("history")}
            >
              Historique Grand Livre
              {transactions !== null && !isUnavailable
                ? ` (${transactions.length})`
                : ""}
            </button>
            <button
              type="button"
              aria-pressed={tab === "intents"}
              className={tab === "intents" ? "active" : ""}
              onClick={() => setTab("intents")}
            >
              Transactions Mobile Money
              {intents !== null && !isUnavailable ? ` (${intents.length})` : ""}
            </button>
          </div>

          {tab === "overview" && (
            <>
              <div className="section-heading compact">
                <div>
                  <span className="eyebrow">Opérateurs partenaires</span>
                  <h2>Paiements mobiles à Madagascar</h2>
                </div>
              </div>
              <div className="deposit-grid">
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={isVisitor}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#E5A800" }}>MVola</strong>
                  <small>Telma · #111#</small>
                </button>
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={isVisitor}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#FF7900" }}>Orange Money</strong>
                  <small>Orange · #144#</small>
                </button>
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={isVisitor}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#E60000" }}>Airtel Money</strong>
                  <small>Airtel · #436#</small>
                </button>
              </div>
              <div className="wallet-conditions-card">
                <h3>Conditions de dépôt et de retrait</h3>
                <ul>
                  <li>
                    <strong>Dépôt :</strong> compte connecté requis, à partir de
                    1 000 Ar via MVola, Orange Money ou Airtel Money.
                  </li>
                  <li>
                    <strong>Retrait :</strong> possible dès 1 000 Ar de solde
                    MGA disponible (hors fonds actuellement engagés sur une
                    table de Poker).
                  </li>
                  <li>
                    <strong>Tables hors Poker :</strong> le minimum affiché
                    vérifie votre solde disponible sans débiter votre
                    portefeuille.
                  </li>
                </ul>
              </div>
            </>
          )}

          {tab === "history" && (
            <>
              <div className="wallet-currency-filters">
                <button
                  type="button"
                  className={`button button-sm ${currencyFilter === "" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setCurrencyFilter("")}
                  disabled={isVisitor}
                >
                  Toutes devises
                </button>
                <button
                  type="button"
                  className={`button button-sm ${currencyFilter === "MGA" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setCurrencyFilter("MGA")}
                  disabled={isVisitor}
                >
                  Ariary (MGA)
                </button>
                <button
                  type="button"
                  className={`button button-sm ${currencyFilter === "SIM" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setCurrencyFilter("SIM")}
                  disabled={isVisitor}
                >
                  Simulation (SIM)
                </button>
              </div>

              <div className="activity-card">
                {isVisitor ? (
                  <div className="empty-wallet">
                    Connectez-vous pour consulter votre historique comptable.
                  </div>
                ) : isInitialLoading ? (
                  <div className="empty-wallet">
                    Chargement de l’historique…
                  </div>
                ) : isUnavailable || transactions === null ? (
                  <div className="empty-wallet">
                    Historique indisponible.{" "}
                    <button
                      type="button"
                      className="text-link"
                      onClick={loadWalletData}
                    >
                      Réessayer
                    </button>
                  </div>
                ) : transactions.length > 0 ? (
                  transactions.map((item) => (
                    <ActivityRow
                      key={item.id}
                      transaction={item}
                      onClick={() => void openTransaction(item)}
                    />
                  ))
                ) : (
                  <div className="empty-wallet">
                    {t("wallet.noTransactions")}
                  </div>
                )}
              </div>
              {detailLoading && (
                <p className="secure-note">{t("wallet.loadingDetail")}</p>
              )}
              {detailError && <p className="auth-error">{detailError}</p>}
              {selectedTransaction && (
                <TransactionDetail
                  detail={selectedTransaction}
                  onClose={() => setSelectedTransaction(null)}
                  t={t}
                />
              )}
            </>
          )}

          {tab === "intents" && (
            <div className="activity-card">
              {isVisitor ? (
                <div className="empty-wallet">
                  Connectez-vous pour consulter vos demandes Mobile Money.
                </div>
              ) : isInitialLoading ? (
                <div className="empty-wallet">
                  Chargement des transactions Mobile Money…
                </div>
              ) : isUnavailable || intents === null ? (
                <div className="empty-wallet">
                  Transactions Mobile Money indisponibles.{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={loadWalletData}
                  >
                    Réessayer
                  </button>
                </div>
              ) : intents.length > 0 ? (
                intents.map((item) => (
                  <div
                    key={item.id}
                    className="activity-row"
                    style={{ cursor: "default" }}
                  >
                    <span
                      className={`activity-icon ${item.direction === "deposit" ? "positive" : ""}`}
                    >
                      {item.direction === "deposit" ? (
                        <ArrowDownLeft />
                      ) : (
                        <ArrowUpRight />
                      )}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>
                        {item.direction_display || item.direction}{" "}
                        {item.provider_display || item.provider.toUpperCase()}
                      </strong>
                      <small
                        style={{ display: "block", color: "var(--muted)" }}
                      >
                        {item.phone_number ? `${item.phone_number} · ` : ""}
                        {new Date(item.created_at).toLocaleString("fr-FR")}
                        {item.provider_reference
                          ? ` · Réf : ${item.provider_reference}`
                          : ""}
                      </small>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <b
                        className={
                          item.direction === "deposit" ? "positive-text" : ""
                        }
                      >
                        {item.direction === "deposit" ? "+" : "−"}{" "}
                        {item.amount.toLocaleString("fr-FR")} {item.currency}
                      </b>
                      <span
                        style={{
                          display: "block",
                          fontSize: "11px",
                          fontWeight: 600,
                          color:
                            item.status === "completed"
                              ? "var(--green)"
                              : item.status === "failed" ||
                                  item.status === "cancelled"
                                ? "var(--red)"
                                : "var(--gold)",
                        }}
                      >
                        {item.status_display || item.status}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty-wallet">
                  Aucune transaction Mobile Money enregistrée.
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="wallet-aside">
          <div className="payment-card">
            <span className="eyebrow gold">
              <Zap size={13} /> Mobile Money Réel
            </span>
            <h3>Opérations instantanées</h3>
            <p>
              Rechargez votre compte de jeu dès 1 000 Ar et retirez vos gains
              disponibles sur votre numéro Telma, Orange ou Airtel.
            </p>
            <div className="payment-methods">
              <span>MVola</span>
              <span>Orange Money</span>
              <span>Airtel Money</span>
            </div>
            {isVisitor ? (
              <Link
                to="/auth?next=%2Fwallet"
                className="button button-gold full"
                style={{ marginTop: "12px" }}
              >
                <LogIn size={16} /> Se connecter pour déposer
              </Link>
            ) : (
              <button
                type="button"
                className="button button-gold full"
                onClick={() => setIsDepositOpen(true)}
                disabled={isInitialLoading}
                style={{ marginTop: "12px" }}
              >
                <Smartphone size={16} /> Effectuer un dépôt
              </button>
            )}
            {isConfirmed && confirmedMga !== null && confirmedMga < 1000 && (
              <p className="wallet-withdraw-hint">
                Retrait disponible dès 1 000 Ar de solde MGA confirmé.
              </p>
            )}
          </div>
          <div className="secure-note">
            <WalletCards size={18} />
            <div>
              <strong>Grand livre audité & sécurisé</strong>
              <span>
                Toutes les écritures comptables respectent le principe de partie
                double.
              </span>
            </div>
          </div>
        </aside>
      </div>

      <DepositModal
        isOpen={isDepositOpen}
        onClose={() => setIsDepositOpen(false)}
        token={accessToken}
        defaultPhone={user?.phone}
        onDepositSuccess={loadWalletData}
      />

      <WithdrawalModal
        isOpen={isWithdrawalOpen}
        onClose={() => setIsWithdrawalOpen(false)}
        token={accessToken}
        availableBalance={confirmedMga ?? 0}
        defaultPhone={user?.phone}
        onWithdrawalSuccess={loadWalletData}
      />
    </div>
  );
}

function ActivityRow({
  transaction,
  onClick,
}: {
  transaction: WalletTransaction;
  onClick: () => void;
}) {
  const positive = transaction.direction === "credit";
  return (
    <button type="button" className="activity-row" onClick={onClick}>
      <span className={`activity-icon ${positive ? "positive" : ""}`}>
        {positive ? <ArrowDownLeft /> : <ArrowUpRight />}
      </span>
      <span style={{ minWidth: 0 }}>
        <strong>{transaction.description || transaction.type}</strong>
        <small>
          {new Date(transaction.created_at).toLocaleString("fr-FR")}
        </small>
      </span>
      <b className={positive ? "positive-text" : ""}>
        {positive ? "+" : "−"} {transaction.amount.toLocaleString("fr-FR")}{" "}
        {transaction.currency}
      </b>
    </button>
  );
}

function TransactionDetail({
  detail,
  onClose,
  t,
}: {
  detail: WalletTransactionDetail;
  onClose: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return (
    <section className="payment-card">
      <div className="chat-head">
        <strong>{t("wallet.details")}</strong>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label={t("a11y.close")}
        >
          <X size={16} />
        </button>
      </div>
      <p>
        {detail.description || detail.type} ·{" "}
        {detail.amount.toLocaleString("fr-FR")} {detail.currency}
      </p>
      <p className="secure-note">
        {t("wallet.transactionCode")}: {detail.transaction_code}
      </p>
      <h4>{t("wallet.ledgerEntries")}</h4>
      {detail.entries.map((entry, index) => (
        <div className="activity-row" key={`${entry.account_type}-${index}`}>
          <span>{t("wallet.account", { type: entry.account_type })}</span>
          <span>{entry.entry_type}</span>
          <b>
            {entry.amount.toLocaleString("fr-FR")} · {t("wallet.balanceAfter")}:{" "}
            {entry.balance_after.toLocaleString("fr-FR")}
          </b>
        </div>
      ))}
    </section>
  );
}
