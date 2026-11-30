import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  getPaymentCapabilities,
  getPaymentIntents,
  type PaymentCapabilities,
  type PaymentIntent,
} from "@services/payments";
import { DepositModal } from "@components/wallet/DepositModal";
import { WithdrawalModal } from "@components/wallet/WithdrawalModal";

type ResolvedPaymentState = "loading" | "sandbox" | "live" | "unavailable";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function resolvePaymentState(
  loading: boolean,
  capabilities: PaymentCapabilities | null,
  failed: boolean,
): ResolvedPaymentState {
  if (loading && !capabilities && !failed) return "loading";
  if (failed || !capabilities) return "unavailable";
  if (capabilities.mode === "live" && capabilities.live_payments_enabled) {
    return "live";
  }
  if (
    capabilities.mode === "sandbox" &&
    capabilities.sandbox_enabled &&
    !capabilities.live_payments_enabled
  ) {
    return "sandbox";
  }
  return "unavailable";
}

export function WalletPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("mg") ? "fr-FR" : "fr-FR";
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

  const [paymentCapabilities, setPaymentCapabilities] =
    useState<PaymentCapabilities | null>(null);
  const [paymentCapLoading, setPaymentCapLoading] = useState(true);
  const [paymentCapError, setPaymentCapError] = useState(false);

  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [isWithdrawalOpen, setIsWithdrawalOpen] = useState(false);

  const accessToken = useGameStore((state) => state.accessToken);
  const user = useGameStore((state) => state.user);

  const activeTokenRef = useRef<string | null>(accessToken);
  activeTokenRef.current = accessToken;
  const activeCurrencyRef = useRef<string>(currencyFilter);
  activeCurrencyRef.current = currencyFilter;

  const walletRequestIdRef = useRef(0);
  const walletAbortRef = useRef<AbortController | null>(null);
  const confirmedSessionRef = useRef<string | null>(null);

  const detailRequestIdRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);

  const capRequestIdRef = useRef(0);
  const capAbortRef = useRef<AbortController | null>(null);

  const loadPaymentCapabilities = useCallback(() => {
    capAbortRef.current?.abort();
    const controller = new AbortController();
    capAbortRef.current = controller;
    const requestId = ++capRequestIdRef.current;

    setPaymentCapLoading(true);
    setPaymentCapError(false);

    getPaymentCapabilities(controller.signal)
      .then((capabilities) => {
        if (requestId !== capRequestIdRef.current) return;
        setPaymentCapabilities(capabilities);
        setPaymentCapError(false);
      })
      .catch((err) => {
        if (isAbortError(err) || requestId !== capRequestIdRef.current) return;
        setPaymentCapabilities(null);
        setPaymentCapError(true);
      })
      .finally(() => {
        if (requestId === capRequestIdRef.current) {
          setPaymentCapLoading(false);
        }
      });
  }, []);

  useEffect(() => {
    loadPaymentCapabilities();
    return () => {
      capAbortRef.current?.abort();
    };
  }, [loadPaymentCapabilities]);

  const loadWalletData = useCallback(() => {
    walletAbortRef.current?.abort();
    detailAbortRef.current?.abort();
    const requestId = ++walletRequestIdRef.current;
    const requestToken = accessToken;
    const requestCurrency = currencyFilter;

    if (!requestToken) {
      confirmedSessionRef.current = null;
      setBalance(null);
      setTransactions(null);
      setIntents(null);
      setSelectedTransaction(null);
      setDetailError("");
      setDetailLoading(false);
      setError("");
      setIsStale(false);
      setLoading(false);
      setIsDepositOpen(false);
      setIsWithdrawalOpen(false);
      return;
    }

    // Never keep data from a previous session visible while loading a new one.
    if (confirmedSessionRef.current !== requestToken) {
      confirmedSessionRef.current = null;
      setBalance(null);
      setTransactions(null);
      setIntents(null);
      setSelectedTransaction(null);
      setDetailError("");
      setDetailLoading(false);
      setIsStale(false);
      setIsDepositOpen(false);
      setIsWithdrawalOpen(false);
    }

    const controller = new AbortController();
    walletAbortRef.current = controller;

    setLoading(true);
    setError("");

    Promise.all([
      getWalletBalance(requestToken, controller.signal),
      getWalletTransactions(
        requestToken,
        requestCurrency || undefined,
        controller.signal,
      ),
      getPaymentIntents(requestToken, controller.signal),
    ])
      .then(([wallet, history, paymentIntents]) => {
        if (
          requestId !== walletRequestIdRef.current ||
          activeTokenRef.current !== requestToken ||
          activeCurrencyRef.current !== requestCurrency
        ) {
          return;
        }
        confirmedSessionRef.current = requestToken;
        setBalance(wallet);
        setTransactions(history.results);
        setIntents(paymentIntents.results);
        setError("");
        setIsStale(false);
      })
      .catch((requestError) => {
        if (
          isAbortError(requestError) ||
          requestId !== walletRequestIdRef.current ||
          activeTokenRef.current !== requestToken ||
          activeCurrencyRef.current !== requestCurrency
        ) {
          return;
        }
        const hasConfirmedData = confirmedSessionRef.current === requestToken;
        setError(
          requestError instanceof Error
            ? requestError.message
            : t("wallet.loadErrorFallback"),
        );
        setIsStale(hasConfirmedData);
        if (hasConfirmedData) {
          setIsDepositOpen(false);
          setIsWithdrawalOpen(false);
        }
      })
      .finally(() => {
        if (requestId === walletRequestIdRef.current) {
          setLoading(false);
        }
      });
  }, [accessToken, currencyFilter, t]);

  useEffect(() => {
    loadWalletData();
    return () => {
      walletAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, [loadWalletData]);

  const openTransaction = async (transaction: WalletTransaction) => {
    const requestToken = accessToken;
    if (!requestToken) return;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const detailRequestId = ++detailRequestIdRef.current;

    setDetailLoading(true);
    setDetailError("");
    try {
      const detail = await getWalletTransaction(
        requestToken,
        transaction.id,
        controller.signal,
      );
      if (
        detailRequestId !== detailRequestIdRef.current ||
        activeTokenRef.current !== requestToken
      ) {
        return;
      }
      setSelectedTransaction(detail);
    } catch (err) {
      if (
        isAbortError(err) ||
        detailRequestId !== detailRequestIdRef.current ||
        activeTokenRef.current !== requestToken
      ) {
        return;
      }
      setDetailError(t("wallet.detailError"));
    } finally {
      if (detailRequestId === detailRequestIdRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const handleRetryAll = () => {
    loadWalletData();
    if (paymentCapError || !paymentCapabilities) {
      loadPaymentCapabilities();
    }
  };

  const isVisitor = !accessToken;
  const isInitialLoading = !isVisitor && loading && balance === null;
  const isUnavailable = !isVisitor && Boolean(error) && balance === null;
  const isConfirmed = !isVisitor && balance !== null;
  const hasFreshBalance = isConfirmed && !isStale && !error && !loading;

  const paymentState = resolvePaymentState(
    paymentCapLoading,
    paymentCapabilities,
    paymentCapError,
  );
  const minPaymentAmount = paymentCapabilities?.min_amount ?? 1000;
  const isSandboxPayment = paymentState === "sandbox";
  const isLivePayment = paymentState === "live";
  const paymentActionsAllowed = isSandboxPayment || isLivePayment;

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

  const canDeposit = hasFreshBalance && paymentActionsAllowed;
  const canWithdraw =
    hasFreshBalance &&
    paymentActionsAllowed &&
    confirmedMga !== null &&
    confirmedMga >= minPaymentAmount;

  const depositButtonLabel = isLivePayment
    ? t("wallet.depositActionLive")
    : isSandboxPayment
      ? t("wallet.depositActionSandbox")
      : t("wallet.depositActionUnavailable");

  const withdrawButtonLabel = isLivePayment
    ? t("wallet.withdrawActionLive")
    : isSandboxPayment
      ? t("wallet.withdrawActionSandbox")
      : t("wallet.withdrawActionUnavailable");

  return (
    <div className="page-stack wallet-page">
      <div className="page-title-row">
        <div>
          <span className="eyebrow">{t("wallet.title")}</span>
          <h1>{t("wallet.title")}</h1>
          <p>{t("wallet.pageLead")}</p>
        </div>
        <div className="wallet-header-actions">
          {isVisitor ? (
            <Link to="/auth?next=%2Fwallet" className="button button-gold">
              <LogIn size={17} /> {t("wallet.signInToAccess")}
            </Link>
          ) : (
            <>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setIsWithdrawalOpen(true)}
                disabled={!canWithdraw}
              >
                <ArrowUpRight size={17} /> {withdrawButtonLabel}
              </button>
              <button
                type="button"
                className="button button-gold"
                onClick={() => setIsDepositOpen(true)}
                disabled={!canDeposit}
              >
                <Smartphone size={17} /> {depositButtonLabel}
              </button>
            </>
          )}
        </div>
      </div>

      {isVisitor && (
        <section className="payment-card wallet-visitor-banner" role="status">
          <div className="wallet-visitor-copy">
            <strong>{t("wallet.visitorTitle")}</strong>
            <p>{t("wallet.visitorBody")}</p>
          </div>
          <Link to="/auth?next=%2Fwallet" className="button button-gold">
            <LogIn size={16} /> {t("wallet.signInButton")}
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
                  ? t("wallet.staleTitle")
                  : t("wallet.unavailableTitle")}
              </strong>
              <p>{error}</p>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={handleRetryAll}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />{" "}
            {t("wallet.retry")}
          </button>
        </div>
      )}

      {paymentState === "sandbox" && (
        <div
          className="wallet-stale-notice"
          role="status"
          data-testid="wallet-payment-mode-banner"
          style={{
            padding: "12px 14px",
            borderRadius: "10px",
            background: "rgba(211, 176, 107, 0.12)",
            border: "1px solid rgba(211, 176, 107, 0.35)",
            fontSize: "13px",
          }}
        >
          {t("wallet.paymentSandboxBanner")}
        </div>
      )}

      {paymentState === "unavailable" && (
        <div
          className="wallet-error-banner"
          role="status"
          data-testid="wallet-payment-mode-banner"
        >
          <div className="wallet-error-copy">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <strong>{t("wallet.paymentUnavailableTitle")}</strong>
              <p>{t("wallet.paymentUnavailableBody")}</p>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={loadPaymentCapabilities}
            disabled={paymentCapLoading}
          >
            <RefreshCw size={15} className={paymentCapLoading ? "spin" : ""} />{" "}
            {t("wallet.retry")}
          </button>
        </div>
      )}

      <div className="wallet-layout">
        <section className="wallet-main-section">
          {/* Cartes de soldes */}
          <div className="wallet-balance-grid">
            {/* Solde Ariary (MGA) */}
            <div
              className="balance-card"
              style={{ border: "1px solid rgba(211, 176, 107, 0.4)" }}
              data-testid="wallet-mga-card"
            >
              <div className="balance-top">
                <span>{t("wallet.mgaCardTitle")}</span>
                <Smartphone size={18} color="var(--gold)" />
              </div>
              <strong style={{ color: "var(--gold)" }}>
                {isInitialLoading ? (
                  <span className="wallet-loading-inline">
                    <Loader2 className="spin" size={24} />
                    <small>{t("wallet.loadingShort")}</small>
                  </span>
                ) : isVisitor || isUnavailable || confirmedMga === null ? (
                  <>
                    — <small>Ar</small>
                  </>
                ) : (
                  <>
                    {confirmedMga.toLocaleString(locale)} <small>Ar</small>
                  </>
                )}
              </strong>
              <div className="balance-footer">
                <span>
                  {isVisitor
                    ? t("wallet.visitorMgaHint")
                    : isInitialLoading
                      ? t("wallet.loadingBalance")
                      : isUnavailable || confirmedMga === null
                        ? t("wallet.balanceUnavailable")
                        : isStale
                          ? t("wallet.balanceStaleHint")
                          : confirmedMgaHeld > 0
                            ? t("wallet.heldOnTable", {
                                amount: confirmedMgaHeld.toLocaleString(locale),
                              })
                            : confirmedMga === 0
                              ? t("wallet.confirmedZeroMga")
                              : t("wallet.available")}
                </span>
                <span className="balance-up" style={{ color: "var(--gold)" }}>
                  MGA
                </span>
              </div>
            </div>

            {/* Solde Simulation */}
            <div className="balance-card" data-testid="wallet-sim-card">
              <div className="balance-top">
                <span>{t("wallet.simCardTitle")}</span>
                <WalletCards size={18} />
              </div>
              <strong>
                {isInitialLoading ? (
                  <span className="wallet-loading-inline">
                    <Loader2 className="spin" size={24} />
                    <small>{t("wallet.loadingShort")}</small>
                  </span>
                ) : isVisitor || isUnavailable || confirmedSim === null ? (
                  <>
                    — <small>SIM</small>
                  </>
                ) : (
                  <>
                    {confirmedSim.toLocaleString(locale)} <small>SIM</small>
                  </>
                )}
              </strong>
              <div className="balance-footer">
                <span>
                  {isVisitor
                    ? t("wallet.visitorSimHint")
                    : isInitialLoading
                      ? t("wallet.loadingSim")
                      : isUnavailable || confirmedSim === null
                        ? t("wallet.balanceUnavailable")
                        : isStale
                          ? t("wallet.balanceStaleHint")
                          : confirmedSim === 0
                            ? t("wallet.confirmedZeroSim")
                            : t("wallet.trainingMode")}
                </span>
                <span className="balance-up">SIM</span>
              </div>
            </div>
          </div>

          <div className="wallet-tabs" aria-label={t("wallet.tabsLabel")}>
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
              {t("wallet.tabHistory")}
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
              {t("wallet.tabIntents")}
              {intents !== null && !isUnavailable ? ` (${intents.length})` : ""}
            </button>
          </div>

          {tab === "overview" && (
            <>
              <div className="section-heading compact">
                <div>
                  <span className="eyebrow">
                    {t("wallet.operatorsEyebrow")}
                  </span>
                  <h2>{t("wallet.operatorsTitle")}</h2>
                </div>
              </div>
              <div className="deposit-grid">
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={!canDeposit}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#E5A800" }}>MVola</strong>
                  <small>Telma · #111#</small>
                </button>
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={!canDeposit}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#FF7900" }}>Orange Money</strong>
                  <small>Orange · #144#</small>
                </button>
                <button
                  type="button"
                  className="wallet-info-tile"
                  disabled={!canDeposit}
                  onClick={() => setIsDepositOpen(true)}
                >
                  <strong style={{ color: "#E60000" }}>Airtel Money</strong>
                  <small>Airtel · #436#</small>
                </button>
              </div>
              <div className="wallet-conditions-card">
                <h3>{t("wallet.conditionsTitle")}</h3>
                <ul>
                  <li>
                    {isLivePayment
                      ? t("wallet.conditionDepositLive", {
                          min: minPaymentAmount.toLocaleString(locale),
                        })
                      : isSandboxPayment
                        ? t("wallet.conditionDepositSandbox", {
                            min: minPaymentAmount.toLocaleString(locale),
                          })
                        : t("wallet.conditionDepositUnavailable")}
                  </li>
                  <li>
                    {t("wallet.conditionWithdraw", {
                      min: minPaymentAmount.toLocaleString(locale),
                    })}
                  </li>
                  <li>{t("wallet.conditionNonPoker")}</li>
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
                  {t("wallet.filterAllCurrencies")}
                </button>
                <button
                  type="button"
                  className={`button button-sm ${currencyFilter === "MGA" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setCurrencyFilter("MGA")}
                  disabled={isVisitor}
                >
                  {t("wallet.filterMga")}
                </button>
                <button
                  type="button"
                  className={`button button-sm ${currencyFilter === "SIM" ? "button-primary" : "button-secondary"}`}
                  onClick={() => setCurrencyFilter("SIM")}
                  disabled={isVisitor}
                >
                  {t("wallet.filterSim")}
                </button>
              </div>

              {isStale && (
                <p className="secure-note" role="status">
                  {t("wallet.historyStaleNotice")}
                </p>
              )}

              <div className="activity-card">
                {isVisitor ? (
                  <div className="empty-wallet">
                    {t("wallet.historyVisitor")}
                  </div>
                ) : isInitialLoading ? (
                  <div className="empty-wallet">
                    {t("wallet.historyLoading")}
                  </div>
                ) : isUnavailable || transactions === null ? (
                  <div className="empty-wallet">
                    {t("wallet.historyUnavailable")}{" "}
                    <button
                      type="button"
                      className="text-link"
                      onClick={handleRetryAll}
                    >
                      {t("wallet.retry")}
                    </button>
                  </div>
                ) : transactions.length > 0 ? (
                  transactions.map((item) => (
                    <ActivityRow
                      key={item.id}
                      transaction={item}
                      locale={locale}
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
                  locale={locale}
                  onClose={() => setSelectedTransaction(null)}
                  t={t}
                />
              )}
            </>
          )}

          {tab === "intents" && (
            <div className="activity-card">
              {isVisitor ? (
                <div className="empty-wallet">{t("wallet.intentsVisitor")}</div>
              ) : isInitialLoading ? (
                <div className="empty-wallet">{t("wallet.intentsLoading")}</div>
              ) : isUnavailable || intents === null ? (
                <div className="empty-wallet">
                  {t("wallet.intentsUnavailable")}{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={handleRetryAll}
                  >
                    {t("wallet.retry")}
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
                        {new Date(item.created_at).toLocaleString(locale)}
                        {item.provider_reference
                          ? ` · ${t("wallet.refPrefix")} ${item.provider_reference}`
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
                        {item.amount.toLocaleString(locale)} {item.currency}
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
                <div className="empty-wallet">{t("wallet.intentsEmpty")}</div>
              )}
            </div>
          )}
        </section>

        <aside className="wallet-aside">
          <div className="payment-card" data-testid="wallet-payment-card">
            <span className="eyebrow gold">
              <Zap size={13} />{" "}
              {paymentState === "loading"
                ? t("wallet.paymentCheckingEyebrow")
                : paymentState === "live"
                  ? t("wallet.paymentLiveEyebrow")
                  : paymentState === "sandbox"
                    ? t("wallet.paymentSandboxEyebrow")
                    : t("wallet.paymentUnavailableEyebrow")}
            </span>
            <h3>
              {paymentState === "loading"
                ? t("wallet.paymentCheckingTitle")
                : paymentState === "live"
                  ? t("wallet.paymentLiveTitle")
                  : paymentState === "sandbox"
                    ? t("wallet.paymentSandboxTitle")
                    : t("wallet.paymentUnavailableTitle")}
            </h3>
            <p>
              {paymentState === "loading"
                ? t("wallet.paymentCheckingBody")
                : paymentState === "live"
                  ? t("wallet.paymentLiveBody", {
                      min: minPaymentAmount.toLocaleString(locale),
                    })
                  : paymentState === "sandbox"
                    ? t("wallet.paymentSandboxBody")
                    : t("wallet.paymentUnavailableBody")}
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
                <LogIn size={16} /> {t("wallet.signInToDeposit")}
              </Link>
            ) : (
              <button
                type="button"
                className="button button-gold full"
                onClick={() => setIsDepositOpen(true)}
                disabled={!canDeposit}
                style={{ marginTop: "12px" }}
              >
                <Smartphone size={16} />{" "}
                {isLivePayment
                  ? t("wallet.depositAsideLive")
                  : isSandboxPayment
                    ? t("wallet.depositAsideSandbox")
                    : t("wallet.depositActionUnavailable")}
              </button>
            )}
            {isStale && (
              <p className="wallet-withdraw-hint">
                {t("wallet.withdrawHintStale")}
              </p>
            )}
            {!isStale &&
              isConfirmed &&
              confirmedMga !== null &&
              confirmedMga < minPaymentAmount &&
              paymentActionsAllowed && (
                <p className="wallet-withdraw-hint">
                  {t("wallet.withdrawHintMin", {
                    min: minPaymentAmount.toLocaleString(locale),
                  })}
                </p>
              )}
          </div>
          <div className="secure-note">
            <WalletCards size={18} />
            <div>
              <strong>{t("wallet.ledgerTitle")}</strong>
              <span>{t("wallet.ledgerBody")}</span>
            </div>
          </div>
        </aside>
      </div>

      <DepositModal
        isOpen={isDepositOpen && canDeposit}
        onClose={() => setIsDepositOpen(false)}
        token={accessToken}
        defaultPhone={user?.phone}
        sandboxMode={!isLivePayment}
        onDepositSuccess={loadWalletData}
      />

      <WithdrawalModal
        isOpen={isWithdrawalOpen && canWithdraw}
        onClose={() => setIsWithdrawalOpen(false)}
        token={accessToken}
        availableBalance={confirmedMga ?? 0}
        defaultPhone={user?.phone}
        sandboxMode={!isLivePayment}
        onWithdrawalSuccess={loadWalletData}
      />
    </div>
  );
}

function ActivityRow({
  transaction,
  locale,
  onClick,
}: {
  transaction: WalletTransaction;
  locale: string;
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
        <small>{new Date(transaction.created_at).toLocaleString(locale)}</small>
      </span>
      <b className={positive ? "positive-text" : ""}>
        {positive ? "+" : "−"} {transaction.amount.toLocaleString(locale)}{" "}
        {transaction.currency}
      </b>
    </button>
  );
}

function TransactionDetail({
  detail,
  locale,
  onClose,
  t,
}: {
  detail: WalletTransactionDetail;
  locale: string;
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
        {detail.amount.toLocaleString(locale)} {detail.currency}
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
            {entry.amount.toLocaleString(locale)} · {t("wallet.balanceAfter")}:{" "}
            {entry.balance_after.toLocaleString(locale)}
          </b>
        </div>
      ))}
    </section>
  );
}
