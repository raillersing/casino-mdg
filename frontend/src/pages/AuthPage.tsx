import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Gamepad2,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useGameStore } from "@stores/gameStore";
import { useTranslation } from "react-i18next";
import {
  buildTermsPath,
  requiresServerSession,
  sanitizeNextPath,
} from "@utils/navigation";
import {
  createGuestToken,
  ensureGuestSession,
  getAuthMethods,
  requestEmailOtp,
  requestOtp,
  verifyEmailOtp,
  verifyOtp,
  type AuthMethodCapabilities,
} from "@/services/auth";

const GAME_LABELS: Record<string, string> = {
  belote: "Belote Malagasy",
  domino: "Domino Double-Six",
  ludo: "Ludo Mada",
  rami: "Rami Malagasy",
  poker: "Poker Texas Hold’em",
};

function describeNextAction(
  nextPath: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): string | null {
  try {
    const parsed = new URL(nextPath, "http://local");
    const action = parsed.searchParams.get("action");
    const matchLobby = parsed.pathname.match(
      /^\/lobby\/(belote|domino|ludo|rami|poker)/,
    );
    const gameLabel = matchLobby ? GAME_LABELS[matchLobby[1]] : null;
    if (action === "create") {
      return gameLabel
        ? t("authUi.contextCreateGame", { game: gameLabel })
        : t("authUi.contextCreate");
    }
    if (action === "join-private") {
      return gameLabel
        ? t("authUi.contextJoinPrivateGame", { game: gameLabel })
        : t("authUi.contextJoinPrivate");
    }
    if (action === "matchmaking") {
      return gameLabel
        ? t("authUi.contextMatchmakingGame", { game: gameLabel })
        : t("authUi.contextMatchmaking");
    }
    if (parsed.pathname.startsWith("/wallet")) {
      return t("authUi.contextWallet");
    }
    if (parsed.pathname.startsWith("/game/")) {
      return t("authUi.contextGame");
    }
    return null;
  } catch {
    return null;
  }
}

export function AuthPage() {
  const { t } = useTranslation();
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"email" | "sms">(
    "email",
  );
  const [emailRequestId, setEmailRequestId] = useState("");
  const [authCapabilities, setAuthCapabilities] =
    useState<AuthMethodCapabilities | null>(null);
  const [capabilitiesError, setCapabilitiesError] = useState(false);
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [step, setStep] = useState<"phone" | "code" | "done">("phone");
  const [devCode, setDevCode] = useState<string>();
  const [smsSent, setSmsSent] = useState<boolean>(false);
  const [error, setError] = useState("");
  const [guestError, setGuestError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const safeNext = sanitizeNextPath(searchParams.get("next"));
  const termsHref = buildTermsPath(safeNext);
  const needsServerSession = requiresServerSession(safeNext);
  const contextReason = describeNextAction(safeNext, t);
  const setUser = useGameStore((state) => state.setUser);
  const setAuthenticated = useGameStore((state) => state.setAuthenticated);
  const setSession = useGameStore((state) => state.setSession);
  const clearGuestMode = useGameStore((state) => state.clearGuestMode);
  const setGuestMode = useGameStore((state) => state.setGuestMode);

  useEffect(() => {
    let current = true;
    getAuthMethods()
      .then((capabilities) => {
        if (!current) return;
        setCapabilitiesError(false);
        setAuthCapabilities(capabilities);
        if (capabilities.default_channel) {
          setDeliveryMethod(capabilities.default_channel);
        }
      })
      .catch(() => {
        if (current) setCapabilitiesError(true);
      });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleRequest = async () => {
    setLoading(true);
    setError("");
    setGuestError("");
    try {
      if (authCapabilities && !authCapabilities[deliveryMethod].available) {
        throw new Error(t("authUi.channelUnavailableError"));
      }
      const result =
        deliveryMethod === "email"
          ? await requestEmailOtp(phone, email.trim())
          : await requestOtp(phone);
      setEmailRequestId(deliveryMethod === "email" ? result.request_id : "");
      setDevCode(result.dev_code);
      setSmsSent(Boolean(result.sms_sent));
      if (result.dev_code) {
        setCode(result.dev_code);
      }
      setResendCooldown(25);
      setStep("code");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Impossible d’envoyer le code.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setLoading(true);
    setError("");
    try {
      const result =
        deliveryMethod === "email"
          ? await verifyEmailOtp(
              emailRequestId,
              code,
              displayName || "Joueur MDG",
            )
          : await verifyOtp(phone, code, displayName || "Joueur MDG");
      clearGuestMode();
      setUser({
        id: result.user.id,
        displayName: result.user.display_name,
        email: result.user.email,
        emailVerified: result.user.email_verified,
        phone: result.user.phone,
        xp: result.user.xp,
        level: result.user.level,
        balance: result.wallet.balance,
        isStaff: result.user.is_staff,
      });
      setSession(result.access, result.refresh);
      setAuthenticated(true);
      setStep("done");
      window.setTimeout(() => navigate(safeNext), 700);
    } catch (verifyError) {
      setError(
        verifyError instanceof Error ? verifyError.message : "Code invalide.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGuestAccess = async () => {
    setLoading(true);
    setError("");
    setGuestError("");
    try {
      const auth = await createGuestToken("Joueur Invité");
      setSession(auth.access, auth.refresh);
      setGuestMode(auth.user.display_name, auth.wallet.balance);
      setStep("done");
      window.setTimeout(() => navigate(safeNext), 600);
    } catch {
      setGuestError(
        needsServerSession
          ? t("authUi.guestServerFailedMultiplayer")
          : t("authUi.guestServerFailedGeneral"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-layout">
      <Link to="/" className="back-link">
        <ArrowLeft size={16} /> {t("authUi.back", "Retour à l'accueil")}
      </Link>
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark">♠</span>
          <strong>MDG GAME CLUB</strong>
        </div>
        {step === "done" ? (
          <div className="success-state">
            <div className="success-icon">
              <Check size={26} />
            </div>
            <h1>{t("authUi.welcome", "Bienvenue au Club !")}</h1>
            <p>
              {t(
                "authUi.redirect",
                "Connexion réussie. Redirection vers vos tables...",
              )}
            </p>
          </div>
        ) : (
          <>
            <span className="eyebrow">
              {step === "phone"
                ? t("authUi.firstHand", "Connexion & Inscription Rapide")
                : t("authUi.secureCheck", "Vérification de Sécurité")}
            </span>
            <h1>
              {step === "phone" ? (
                <>
                  Entrez dans le
                  <br />
                  <em>Cercle de Jeu</em>
                </>
              ) : (
                <>
                  Dernière étape,
                  <br />
                  <em>confirmez votre code</em>
                </>
              )}
            </h1>
            {contextReason && step === "phone" && (
              <p className="auth-context-reason" role="status">
                {contextReason}
              </p>
            )}
            <p className="auth-intro">
              {step === "phone"
                ? deliveryMethod === "email"
                  ? t("authUi.emailIntro")
                  : t("authUi.smsIntro")
                : deliveryMethod === "email"
                  ? t("authUi.emailCodeSent")
                  : smsSent
                    ? t("authUi.smsCodeSent")
                    : t("authUi.smsCodePending")}
            </p>
            {step === "phone" ? (
              <>
                <button
                  type="button"
                  className="button button-gold full"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    setError("");
                    try {
                      await ensureGuestSession();
                      const next = searchParams.get("next");
                      navigate(
                        next &&
                          next.startsWith("/") &&
                          !next.startsWith("//") &&
                          !next.startsWith("/backoffice")
                          ? next
                          : "/games?intent=matchmaking",
                      );
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Connexion invitée impossible.",
                      );
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  Jouer maintenant — invité
                  <ArrowRight size={17} />
                </button>
                <p style={{ color: "var(--muted)", margin: "8px 0 20px" }}>
                  Sans SMS ni email, en monnaie virtuelle SIM uniquement.
                </p>
                <div className="eyebrow" style={{ marginBottom: "10px" }}>
                  Ou se connecter à son compte
                </div>
                <div
                  role="group"
                  aria-label={t("authUi.methodGroupLabel")}
                  style={{ display: "flex", gap: "10px", marginBottom: "16px" }}
                >
                  <button
                    type="button"
                    className={`button ${deliveryMethod === "email" ? "button-gold" : "button-outline"}`}
                    aria-pressed={deliveryMethod === "email"}
                    disabled={Boolean(
                      authCapabilities && !authCapabilities.email.available,
                    )}
                    onClick={() => {
                      setDeliveryMethod("email");
                      setError("");
                    }}
                  >
                    {t("auth.email")}
                  </button>
                  <button
                    type="button"
                    className={`button ${deliveryMethod === "sms" ? "button-gold" : "button-outline"}`}
                    aria-pressed={deliveryMethod === "sms"}
                    disabled={Boolean(
                      authCapabilities && !authCapabilities.sms.available,
                    )}
                    onClick={() => {
                      setDeliveryMethod("sms");
                      setError("");
                    }}
                  >
                    SMS
                  </button>
                </div>
                {authCapabilities && !authCapabilities.default_channel && (
                  <p role="alert" className="auth-error">
                    {t("authUi.noChannelAvailable")}{" "}
                    <Link to="/support" className="text-link">
                      {t("authUi.contactSupport")}
                    </Link>
                    .
                  </p>
                )}
                {authCapabilities &&
                  authCapabilities.default_channel &&
                  (!authCapabilities.sms.available ||
                    !authCapabilities.email.available) && (
                    <p
                      role="status"
                      style={{
                        fontSize: "12px",
                        color: "var(--muted)",
                        margin: "0 0 12px",
                      }}
                    >
                      {!authCapabilities.sms.available
                        ? t("authUi.smsUnavailableHint")
                        : t("authUi.emailUnavailableHint")}
                    </p>
                  )}
                {capabilitiesError && (
                  <p
                    role="status"
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      margin: "0 0 12px",
                    }}
                  >
                    {t("authUi.capabilitiesCheckFailed")}
                  </p>
                )}
                {deliveryMethod === "email" && (
                  <>
                    <label className="field-label" htmlFor="auth-email">
                      {t("authUi.emailAddressLabel")}
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      className="auth-name-field"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="exemple@domaine.com"
                      required
                    />
                    <p style={{ fontSize: "12px", color: "var(--muted)" }}>
                      {t("authUi.legacyAccountEmailHint")}
                    </p>
                  </>
                )}
                <label className="field-label">
                  {t("auth.phone", "Numéro de téléphone portable")}
                </label>
                <div className="phone-field">
                  <span>+261</span>
                  <input
                    aria-label={t("auth.phone", "Numéro de téléphone")}
                    autoFocus
                    value={phone}
                    onChange={(event) =>
                      setPhone(event.target.value.replace(/\D/g, ""))
                    }
                    placeholder="34 00 000 00"
                  />
                </div>
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    margin: "-4px 0 12px",
                    display: "block",
                  }}
                >
                  {t("authUi.acceptedPhonesHint")}
                </span>
                <button
                  type="button"
                  className="button button-gold full"
                  disabled={
                    loading ||
                    (authCapabilities !== null &&
                      !authCapabilities[deliveryMethod].available) ||
                    phone.replace(/^0/, "").length < 8 ||
                    (deliveryMethod === "email" && !email.includes("@"))
                  }
                  onClick={() => void handleRequest()}
                >
                  {loading ? (
                    <Loader2 className="spin" size={17} />
                  ) : (
                    <>
                      {t("authUi.receiveCode", "Recevoir mon code")}{" "}
                      <ArrowRight size={17} />
                    </>
                  )}
                </button>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    margin: "16px 0 12px",
                    color: "var(--muted)",
                    fontSize: "0.78rem",
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      height: "1px",
                      background: "rgba(255,255,255,0.1)",
                    }}
                  />
                  <span>{t("authUi.orWithoutAccount")}</span>
                  <div
                    style={{
                      flex: 1,
                      height: "1px",
                      background: "rgba(255,255,255,0.1)",
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="button button-outline full"
                  onClick={() => void handleGuestAccess()}
                  disabled={loading}
                  style={{ fontSize: "0.85rem", padding: "10px 14px" }}
                >
                  <Gamepad2 size={16} aria-hidden="true" />{" "}
                  {t("authUi.guestDirectButton")}
                </button>
                {guestError && (
                  <div
                    role="alert"
                    data-testid="auth-guest-error"
                    style={{
                      marginTop: "12px",
                      padding: "12px",
                      borderRadius: "10px",
                      background: "rgba(239, 68, 68, 0.12)",
                      border: "1px solid rgba(239, 68, 68, 0.35)",
                      display: "grid",
                      gap: "8px",
                    }}
                  >
                    <p
                      className="auth-error"
                      style={{ margin: 0, textAlign: "left" }}
                    >
                      {guestError}
                    </p>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={loading}
                        onClick={() => void handleGuestAccess()}
                      >
                        {t("authUi.guestRetry")}
                      </button>
                      {!needsServerSession && (
                        <button
                          type="button"
                          className="button button-outline button-small"
                          disabled={loading}
                          onClick={() => {
                            setGuestMode("Invité", 10000);
                            navigate(safeNext);
                          }}
                        >
                          {t("authUi.guestContinueLocal")}
                        </button>
                      )}
                    </div>
                    {!needsServerSession && (
                      <small
                        style={{ color: "var(--muted)", fontSize: "11px" }}
                      >
                        {t("authUi.guestLocalOnlyHint")}
                      </small>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <label className="field-label">
                  {t(
                    "authUi.receivedCode",
                    "Code de vérification (6 chiffres)",
                  )}
                </label>
                <input
                  aria-label={t("authUi.receivedCode", "Code de vérification")}
                  className="auth-code-field"
                  autoFocus
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="000 000"
                />
                <label className="field-label">
                  {t("authUi.nickname", "Votre pseudo à la table (optionnel)")}
                </label>
                <input
                  aria-label={t("authUi.nickname", "Pseudo")}
                  className="auth-name-field"
                  maxLength={50}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Ex. Miora, Faly, Rado..."
                />

                {devCode && (
                  <div
                    style={{
                      margin: "12px 0",
                      padding: "12px 14px",
                      background: "rgba(211, 176, 107, 0.12)",
                      border: "1px solid rgba(211, 176, 107, 0.35)",
                      borderRadius: "10px",
                      textAlign: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "11px",
                        color: "var(--gold)",
                        display: "block",
                        marginBottom: "4px",
                        fontWeight: 600,
                      }}
                    >
                      <Sparkles
                        size={13}
                        style={{
                          display: "inline-block",
                          verticalAlign: "middle",
                          marginRight: "4px",
                        }}
                      />
                      {smsSent
                        ? "SMS envoyé ! Code de confirmation direct :"
                        : "Code local de développement :"}
                    </span>
                    <strong
                      style={{
                        fontSize: "22px",
                        letterSpacing: "4px",
                        color: "#fff",
                        fontFamily: "var(--mono)",
                        display: "block",
                        margin: "4px 0",
                      }}
                    >
                      {devCode}
                    </strong>
                    <button
                      type="button"
                      className="button button-small button-gold"
                      style={{
                        marginTop: "6px",
                        width: "100%",
                        fontSize: "11.5px",
                      }}
                      onClick={() => setCode(devCode)}
                    >
                      <CheckCircle2 size={13} /> Remplir automatiquement le code
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="button button-gold full"
                  disabled={loading || code.length !== 6}
                  onClick={() => void handleVerify()}
                >
                  {loading ? (
                    <Loader2 className="spin" size={17} />
                  ) : (
                    <>
                      {t("authUi.enterClub", "Valider et entrer au Club")}{" "}
                      <ArrowRight size={17} />
                    </>
                  )}
                </button>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: "12px",
                  }}
                >
                  <button
                    type="button"
                    className="auth-resend"
                    disabled={resendCooldown > 0 || loading}
                    onClick={() => void handleRequest()}
                    style={{
                      background: "none",
                      border: 0,
                      color:
                        resendCooldown > 0 ? "var(--muted)" : "var(--gold)",
                      cursor: resendCooldown > 0 ? "default" : "pointer",
                      fontSize: "12px",
                    }}
                  >
                    {resendCooldown > 0
                      ? `Renvoyer le code (${resendCooldown}s)`
                      : "Renvoyer un nouveau code"}
                  </button>

                  <button
                    type="button"
                    className="auth-resend"
                    onClick={() => {
                      setStep("phone");
                      setCode("");
                      setDevCode(undefined);
                      setEmailRequestId("");
                    }}
                    style={{
                      background: "none",
                      border: 0,
                      color: "var(--muted)",
                      cursor: "pointer",
                      fontSize: "12px",
                    }}
                  >
                    {deliveryMethod === "email"
                      ? "Modifier mes coordonnées"
                      : t("authUi.changePhone", "Changer de numéro")}
                  </button>
                </div>
              </>
            )}
            {error && <p className="auth-error">{error}</p>}
            <div className="auth-trust">
              <ShieldCheck size={16} />
              <span>
                {t(
                  "authUi.protected",
                  "Connexion chiffrée SSL & Protection des données",
                )}
              </span>
            </div>
          </>
        )}
      </div>
      <p className="auth-footer">
        {t("authUi.termsPrefix", "En continuant, vous acceptez les")}{" "}
        <Link to={termsHref}>{t("authUi.terms", "Conditions Générales")}</Link>.
      </p>
    </div>
  );
}
