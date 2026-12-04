import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useGameStore } from "@stores/gameStore";
import {
  getAuditEvents,
  getFeatureFlags,
  getLiveDashboard,
  getPaymentReconciliation,
  getProductEventSummary,
  getPilotFeedbackSummary,
  getPilotGateSummary,
  getPilotIncidents,
  getPilotParticipants,
  getPilotSessions,
  getModerationMessages,
  getPilotActions,
  getResponsibleGamingExclusions,
  setFeatureFlag,
  setModerationMessage,
  updatePilotActionStatus,
  updatePilotIncidentStatus,
  updatePilotParticipantStatus,
  type LiveDashboardData,
  type PlayJourneyTelemetry,
  type PilotParticipant,
  type PilotSession,
  type ModerationMessage,
  type PilotAction,
  type PilotIncident,
  type AuditEvent,
  type FeatureFlag,
  type RGExclusionItem,
} from "@services/backoffice";
import {
  getBackofficeKYCRequests,
  reviewBackofficeKYCRequest,
  type KYCRequestData,
} from "@services/kyc";
import { CheckCircle2, Download, FileText, HeartHandshake } from "lucide-react";
import { LiveCommandCenter } from "@components/backoffice/LiveCommandCenter";
import { AuthChannelsPanel } from "@components/backoffice/AuthChannelsPanel";
import { PlayerDirectoryPanel } from "@components/backoffice/PlayerDirectoryPanel";
import { SimCashierPanel } from "@components/backoffice/SimCashierPanel";
import { MgaFinancePanel } from "@components/backoffice/MgaFinancePanel";
import {
  OperationsReportsPanel,
  GameOperationsPanel,
} from "@components/backoffice/OperationsReportsPanel";

export function BackofficePage() {
  const token = useGameStore((state) => state.accessToken);
  const user = useGameStore((state) => state.user);
  const [liveDashboard, setLiveDashboard] = useState<LiveDashboardData | null>(
    null,
  );
  const [windowDays, setWindowDays] = useState<number>(7);
  const [selectedPeriod, setSelectedPeriod] = useState<
    "day" | "week" | "month" | "year"
  >("week");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<
    "all" | "finance" | "games" | "app" | "flow" | "ops"
  >("all");
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [flagCanUpdate, setFlagCanUpdate] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const [flagMfa, setFlagMfa] = useState("");
  const [flagSaving, setFlagSaving] = useState(false);
  const [reconciliation, setReconciliation] = useState<{
    intents_pending: number;
    intents_completed: number;
    webhooks_received: number;
    webhooks_processed: number;
    unmatched_webhooks: string[];
  } | null>(null);
  const [pilotGate, setPilotGate] = useState<{
    scope: "pilot_cohort";
    participants: number;
    status: "blocked" | "monitor" | "go_provisional";
    criteria: Array<{
      key: string;
      label: string;
      observed: number | null;
      target: number;
      unit: string;
      status: "pass" | "pending" | "blocked";
    }>;
  } | null>(null);
  const [feedbackSummary, setFeedbackSummary] = useState<{
    count: number;
    average_rating: number | null;
  } | null>(null);
  const [incidents, setIncidents] = useState<PilotIncident[]>([]);
  const [participants, setParticipants] = useState<PilotParticipant[]>([]);
  const [sessions, setSessions] = useState<PilotSession[]>([]);
  const [moderationMessages, setModerationMessages] = useState<
    ModerationMessage[]
  >([]);
  const [pilotActions, setPilotActions] = useState<PilotAction[]>([]);
  const [kycRequests, setKycRequests] = useState<KYCRequestData[]>([]);
  const [kycReviewNotes, setKycReviewNotes] = useState<Record<number, string>>(
    {},
  );
  const [kycReviewMsg, setKycReviewMsg] = useState("");
  const [rgExclusions, setRgExclusions] = useState<RGExclusionItem[]>([]);
  const [incidentUpdateError, setIncidentUpdateError] = useState("");
  const [error, setError] = useState("");
  const [productSummary, setProductSummary] = useState<{
    total: number;
    events: Record<string, number>;
    unique_actors: number;
    unique_sessions: number;
    funnel: Record<string, number>;
    play_journey?: PlayJourneyTelemetry;
    errors_per_completed_game: number | null;
    reconnections_succeeded: number;
    heartbeat_latency_ms: {
      samples: number;
      average: number | null;
      p95: number | null;
    };
    retention: Record<
      "d1" | "d7",
      {
        eligible_actors: number;
        returned_actors: number;
        rate: number | null;
      }
    >;
  } | null>(null);
  const loadAllBackofficeData = useCallback(
    (days: number, period?: "day" | "week" | "month" | "year") => {
      if (!token) {
        setError("Connexion staff requise.");
        return;
      }
      if (user && !user.isStaff) {
        setError(
          "Accès refusé : espace réservé uniquement au staff Back-office.",
        );
        return;
      }
      setRefreshing(true);
      Promise.all([
        getAuditEvents(token),
        getFeatureFlags(token),
        getPaymentReconciliation(token),
        getProductEventSummary(token),
        getPilotFeedbackSummary(token),
        getPilotGateSummary(token),
        getPilotIncidents(token),
        getPilotParticipants(token),
        getPilotSessions(token),
        getModerationMessages(token),
        getPilotActions(token),
        getBackofficeKYCRequests(token),
        getResponsibleGamingExclusions(token),
        getLiveDashboard(token, days, period || selectedPeriod).catch(
          () => null,
        ),
      ])
        .then(
          ([
            audit,
            featureFlags,
            report,
            summary,
            feedback,
            gate,
            tickets,
            pilot,
            sessionReport,
            moderation,
            actions,
            kycData,
            rgData,
            liveData,
          ]) => {
            setEvents(audit.results);
            setFlags(featureFlags.results);
            setFlagCanUpdate(featureFlags.can_update);
            setReconciliation(report);
            setProductSummary(summary);
            setFeedbackSummary(feedback);
            setPilotGate(gate);
            setIncidents(tickets.results);
            setParticipants(pilot.results);
            setSessions(sessionReport.results);
            setModerationMessages(moderation.results);
            setPilotActions(actions.results);
            setKycRequests(kycData.results);
            setRgExclusions(rgData.results);
            if (liveData) {
              setLiveDashboard(liveData);
            }
          },
        )
        .catch((reason: Error) => setError(reason.message))
        .finally(() => setRefreshing(false));
    },
    [selectedPeriod, token, user],
  );

  const handlePeriodChange = (period: "day" | "week" | "month" | "year") => {
    setSelectedPeriod(period);
    const daysMap = { day: 1, week: 7, month: 30, year: 365 };
    const days = daysMap[period];
    setWindowDays(days);
    loadAllBackofficeData(days, period);
  };

  useEffect(() => {
    loadAllBackofficeData(windowDays, selectedPeriod);
  }, [loadAllBackofficeData, selectedPeriod, windowDays]);

  useEffect(() => {
    if (!autoRefresh || !token) return;
    const interval = window.setInterval(() => {
      loadAllBackofficeData(windowDays, selectedPeriod);
    }, 10000);
    return () => window.clearInterval(interval);
  }, [autoRefresh, loadAllBackofficeData, selectedPeriod, token, windowDays]);

  const handleToggleFlag = async (flag: FeatureFlag) => {
    if (!token || !flagCanUpdate || flagSaving) return;
    setFlagSaving(true);
    setError("");
    try {
      const updated = await setFeatureFlag(
        token,
        flag.key,
        !flag.enabled,
        flagReason.trim(),
        flagMfa,
        flag.updated_at,
      );
      setFlags((current) =>
        current.map((item) =>
          item.key === flag.key ? { ...item, ...updated } : item,
        ),
      );
      setFlagReason("");
      setFlagMfa("");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Impossible de modifier le flag.",
      );
    } finally {
      setFlagSaving(false);
    }
  };

  const handleReviewKYC = async (
    requestId: number,
    action: "approve" | "reject" | "request_resubmission",
  ) => {
    if (!token) return;
    const notes = kycReviewNotes[requestId] || "";
    try {
      const updated = await reviewBackofficeKYCRequest(
        token,
        requestId,
        action,
        notes,
      );
      setKycRequests((current) =>
        current.map((req) =>
          req.id === requestId
            ? {
                ...req,
                status: updated.status,
                status_display: updated.status_display,
                reviewer_notes: updated.reviewer_notes,
              }
            : req,
        ),
      );
      setKycReviewMsg(
        `Demande #${requestId} traitée avec succès (${action === "approve" ? "Approuvée" : action === "reject" ? "Rejetée" : "Complément demandé"}).`,
      );
    } catch (err) {
      setKycReviewMsg(
        err instanceof Error ? err.message : "Erreur lors du traitement.",
      );
    }
  };
  const updateIncidentStatus = async (ticketId: number, status: string) => {
    if (!token) return;
    setIncidentUpdateError("");
    try {
      const updated = await updatePilotIncidentStatus(token, ticketId, status);
      setIncidents((current) =>
        current.map((incident) =>
          incident.id === ticketId
            ? { ...incident, status: updated.status }
            : incident,
        ),
      );
    } catch (reason) {
      setIncidentUpdateError(
        reason instanceof Error ? reason.message : "Statut non mis à jour.",
      );
    }
  };
  const updateParticipantStatus = async (
    participantId: number,
    status: PilotParticipant["status"],
  ) => {
    if (!token) return;
    try {
      const updated = await updatePilotParticipantStatus(
        token,
        participantId,
        status,
      );
      setParticipants((current) =>
        current.map((participant) =>
          participant.id === participantId
            ? { ...participant, status: updated.status }
            : participant,
        ),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Participant non mis à jour.",
      );
    }
  };
  const toggleModeration = async (message: ModerationMessage) => {
    if (!token) return;
    const updated = await setModerationMessage(
      token,
      message.id,
      !message.hidden,
    );
    setModerationMessages((current) =>
      current.map((item) =>
        item.id === message.id ? { ...item, hidden: updated.hidden } : item,
      ),
    );
  };
  const updateActionStatus = async (
    actionId: number,
    status: PilotAction["status"],
  ) => {
    if (!token) return;
    const updated = await updatePilotActionStatus(token, actionId, status);
    setPilotActions((current) =>
      current.map((item) =>
        item.id === actionId ? { ...item, status: updated.status } : item,
      ),
    );
  };
  if (error)
    return (
      <div className="page-stack">
        <div className="empty-note">
          <ShieldCheck size={18} />
          <span>{error}</span>
        </div>
        <Link to="/profile" className="back-link">
          <ArrowLeft size={16} /> Retour
        </Link>
      </div>
    );
  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div>
          <span className="eyebrow gold">
            <ShieldCheck size={13} /> Back-office
          </span>
          <h1>
            Contrôle <em>opérationnel.</em>
          </h1>
          <p>
            Audit, flags et rapprochement sandbox protégés par le rôle staff.
          </p>
        </div>
        <Link to="/profile" className="back-link">
          <ArrowLeft size={16} /> Retour
        </Link>
      </div>
      <div className="stats-grid">
        <div>
          <strong>{reconciliation?.intents_pending ?? "…"}</strong>
          <span>Intents en attente</span>
        </div>
        <div>
          <strong>{reconciliation?.intents_completed ?? "…"}</strong>
          <span>Intents terminés</span>
        </div>
        <div>
          <strong>{reconciliation?.webhooks_processed ?? "…"}</strong>
          <span>Webhooks traités</span>
        </div>
        <div>
          <strong>{reconciliation?.unmatched_webhooks.length ?? "…"}</strong>
          <span>Non rapprochés</span>
        </div>
        <div>
          <strong>{productSummary?.total ?? "…"}</strong>
          <span>Événements produit · 7j</span>
        </div>
        <div>
          <strong>{feedbackSummary?.average_rating?.toFixed(1) ?? "…"}</strong>
          <span>Note pilote</span>
        </div>
        <div>
          <strong>{productSummary?.unique_actors ?? "…"}</strong>
          <span>Acteurs uniques · 7j</span>
        </div>
        <div>
          <strong>{productSummary?.errors_per_completed_game ?? "—"}</strong>
          <span>Erreurs / partie terminée</span>
        </div>
        <div>
          <strong>{productSummary?.reconnections_succeeded ?? "…"}</strong>
          <span>Reconnexions réussies · 7j</span>
        </div>
        <div>
          <strong>{productSummary?.heartbeat_latency_ms.p95 ?? "—"}</strong>
          <span>Latence réseau p95 · ms</span>
        </div>
        <div>
          <strong>
            {productSummary?.retention.d1.rate === null ||
            productSummary?.retention.d1.rate === undefined
              ? "—"
              : `${Math.round(productSummary.retention.d1.rate * 100)}%`}
          </strong>
          <span>Rétention D1 · acteurs éligibles</span>
        </div>
        <div>
          <strong>
            {productSummary?.retention.d7.rate === null ||
            productSummary?.retention.d7.rate === undefined
              ? "—"
              : `${Math.round(productSummary.retention.d7.rate * 100)}%`}
          </strong>
          <span>Rétention D7 · acteurs éligibles</span>
        </div>
      </div>
      <LiveCommandCenter
        data={liveDashboard}
        loading={refreshing}
        windowDays={windowDays}
        onChangeWindowDays={(days) => {
          setWindowDays(days);
          const p =
            days === 1
              ? "day"
              : days === 30
                ? "month"
                : days === 365
                  ? "year"
                  : "week";
          setSelectedPeriod(p);
          loadAllBackofficeData(days, p);
        }}
        autoRefresh={autoRefresh}
        onToggleAutoRefresh={() => setAutoRefresh((prev) => !prev)}
        onManualRefresh={() =>
          loadAllBackofficeData(windowDays, selectedPeriod)
        }
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        selectedPeriod={selectedPeriod}
        onChangePeriod={handlePeriodChange}
      />
      {token && (activeTab === "all" || activeTab === "ops") && (
        <AuthChannelsPanel token={token} />
      )}
      {token && (activeTab === "all" || activeTab === "ops") && (
        <PlayerDirectoryPanel token={token} />
      )}
      {token && (activeTab === "all" || activeTab === "finance") && (
        <SimCashierPanel token={token} />
      )}
      {token && (activeTab === "all" || activeTab === "finance") && (
        <MgaFinancePanel token={token} />
      )}
      {token && (activeTab === "all" || activeTab === "games") && (
        <GameOperationsPanel token={token} />
      )}
      {token &&
        (activeTab === "all" ||
          activeTab === "finance" ||
          activeTab === "flow") && <OperationsReportsPanel token={token} />}
      {(activeTab === "all" || activeTab === "ops") && (
        <div className="wallet-layout">
          <section className="activity-card">
            <div className="chat-head">Cohorte pilote · suivi d’activation</div>
            {participants.length ? (
              participants.map((participant) => (
                <div className="activity-row" key={participant.id}>
                  <div>
                    <strong>{participant.display_name}</strong>
                    <span>{participant.email}</span>
                    <small>
                      Activation {participant.progress.activated ? "✓" : "—"} ·
                      Partie {participant.progress.played ? "✓" : "—"} · Finie{" "}
                      {participant.progress.completed ? "✓" : "—"}
                    </small>
                  </div>
                  <select
                    aria-label={`Statut de ${participant.display_name}`}
                    value={participant.status}
                    onChange={(event) =>
                      void updateParticipantStatus(
                        participant.id,
                        event.target.value as PilotParticipant["status"],
                      )
                    }
                  >
                    <option value="invited">Invité</option>
                    <option value="active">Actif</option>
                    <option value="completed">Terminé</option>
                    <option value="withdrawn">Retiré</option>
                  </select>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucun participant enregistré.</div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">
              Modération chat · 100 derniers messages
            </div>
            {moderationMessages.length ? (
              moderationMessages.map((message) => (
                <div className="activity-row" key={message.id}>
                  <div>
                    <strong>
                      {message.author} · table {message.table_id}
                    </strong>
                    <span>{message.body}</span>
                  </div>
                  <button
                    className="button button-ghost"
                    onClick={() => void toggleModeration(message)}
                  >
                    {message.hidden ? "Restaurer" : "Masquer"}
                  </button>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucun message à modérer.</div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Actions correctives · bilan pilote</div>
            {pilotActions.length ? (
              pilotActions.map((action) => (
                <div className="activity-row" key={action.id}>
                  <div>
                    <strong>{action.title}</strong>
                    <span>
                      {action.source} ·{" "}
                      {action.incident_id
                        ? `incident #${action.incident_id}`
                        : "sans incident"}
                    </span>
                    <small>{action.description || "Sans description"}</small>
                  </div>
                  <select
                    aria-label={`Statut de l’action ${action.title}`}
                    value={action.status}
                    onChange={(event) =>
                      void updateActionStatus(
                        action.id,
                        event.target.value as PilotAction["status"],
                      )
                    }
                  >
                    <option value="todo">À faire</option>
                    <option value="in_progress">En cours</option>
                    <option value="done">Terminé</option>
                  </select>
                </div>
              ))
            ) : (
              <div className="empty-wallet">
                Aucune action corrective enregistrée.
              </div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Sessions pilote · 30 derniers jours</div>
            {sessions.length ? (
              sessions.slice(0, 8).map((session) => (
                <div
                  className="activity-row"
                  key={`${session.user_id}-${session.session_id}`}
                >
                  <div>
                    <strong>{session.display_name}</strong>
                    <span>
                      {session.game_types.join(", ") || "Jeu non précisé"} ·{" "}
                      {session.modes.join(", ") || "Mode non précisé"}
                    </span>
                    <small>
                      {session.events} événements ·{" "}
                      {session.completed
                        ? "partie terminée"
                        : "partie non terminée"}
                      {session.errors ? " · erreur détectée" : ""}
                    </small>
                  </div>
                  <small>
                    {new Date(session.last_event_at).toLocaleDateString(
                      "fr-FR",
                    )}
                  </small>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucune session de participant.</div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Incidents pilote · reproduction</div>
            {incidents.length ? (
              incidents.slice(0, 8).map((incident) => (
                <div className="activity-row" key={incident.id}>
                  <div>
                    <strong>{incident.subject}</strong>
                    <span>
                      {incident.player} ·{" "}
                      {incident.game_type || "jeu non précisé"} ·{" "}
                      {incident.status}
                    </span>
                    <small>
                      Table {incident.table_id || "—"} · session{" "}
                      {incident.session_id || "—"} ·{" "}
                      {incident.app_version || "version inconnue"}
                    </small>
                    <select
                      aria-label={`Statut de ${incident.subject}`}
                      value={incident.status}
                      onChange={(event) =>
                        void updateIncidentStatus(
                          incident.id,
                          event.target.value,
                        )
                      }
                    >
                      <option value="open">Ouvert</option>
                      <option value="in_progress">En cours</option>
                      <option value="closed">Fermé</option>
                    </select>
                  </div>
                  <small>
                    {new Date(incident.created_at).toLocaleDateString("fr-FR")}
                  </small>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucun incident signalé.</div>
            )}
            {incidentUpdateError && (
              <small className="form-error">{incidentUpdateError}</small>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Décision pilote · fenêtre 7 jours</div>
            {pilotGate ? (
              <>
                <div className="activity-row">
                  <div>
                    <strong>Cohorte pilote uniquement</strong>
                    <span>Données de participants inscrits</span>
                  </div>
                  <b>{pilotGate.participants}</b>
                </div>
                <div className="activity-row">
                  <div>
                    <strong>
                      {pilotGate.status === "go_provisional"
                        ? "GO provisoire"
                        : pilotGate.status === "blocked"
                          ? "Bloqué"
                          : "À surveiller"}
                    </strong>
                    <span>Décision assistée par les preuves disponibles</span>
                  </div>
                  <b>
                    {
                      pilotGate.criteria.filter(
                        (item) => item.status === "pass",
                      ).length
                    }
                    /{pilotGate.criteria.length}
                  </b>
                </div>
                {pilotGate.criteria.map((criterion) => (
                  <div className="activity-row" key={criterion.key}>
                    <div>
                      <strong>{criterion.label}</strong>
                      <span>
                        Objectif : {criterion.target} {criterion.unit}
                      </span>
                    </div>
                    <b>
                      {criterion.observed ?? "—"} · {criterion.status}
                    </b>
                  </div>
                ))}
              </>
            ) : (
              <div className="empty-wallet">Chargement des critères.</div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Activation · 7 derniers jours</div>
            {productSummary ? (
              [
                "activation_viewed",
                "test_game_played",
                "human_match_found",
                "demo_started",
              ].map((name) => (
                <div className="activity-row" key={name}>
                  <div>
                    <strong>{name}</strong>
                    <span>Événements reçus</span>
                  </div>
                  <b>{productSummary.events[name] ?? 0}</b>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Chargement des métriques.</div>
            )}
          </section>
          {productSummary?.play_journey?.by_game && (
            <section className="activity-card" style={{ gridColumn: "1 / -1" }}>
              <h3>Parcours par jeu · 7 derniers jours</h3>
              <p>
                Événements déclarés par les clients, non vérifiés par le moteur.
                Ces volumes ne représentent ni des joueurs uniques ni des
                parties confirmées.
              </p>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <caption>Volumes de télémétrie client par jeu</caption>
                  <thead>
                    <tr>
                      <th scope="col">Jeu</th>
                      <th scope="col">Recherches</th>
                      <th scope="col">Matchs signalés</th>
                      <th scope="col">Échecs de recherche</th>
                      <th scope="col">Entrées signalées</th>
                      <th scope="col">États moteur reçus (client)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...productSummary.play_journey.by_game,
                      {
                        game_type: "unattributed",
                        label: "Non attribué",
                        events: productSummary.play_journey.unattributed_events,
                      },
                    ].map((row) => (
                      <tr key={row.game_type}>
                        <th scope="row">{row.label}</th>
                        <td>{row.events.matchmaking_started}</td>
                        <td>{row.events.human_match_found}</td>
                        <td>{row.events.matchmaking_failed}</td>
                        <td>{row.events.table_joined}</td>
                        <td>{row.events.engine_state_received}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <section className="activity-card" style={{ gridColumn: "1 / -1" }}>
            <div
              className="chat-head"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span>Conformité & Vérification KYC (Pièces Justificatives)</span>
              <span style={{ fontSize: "12px", color: "var(--gold)" }}>
                {kycRequests.filter((r) => r.status === "pending").length} en
                attente
              </span>
            </div>

            {kycReviewMsg && (
              <div className="alert-box success" style={{ margin: "12px" }}>
                <CheckCircle2 size={16} />
                <span>{kycReviewMsg}</span>
              </div>
            )}

            {kycRequests.length ? (
              <div style={{ display: "grid", gap: "16px", padding: "12px" }}>
                {kycRequests.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      padding: "16px",
                      borderRadius: "8px",
                      background: "var(--panel-2)",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "15px", display: "block" }}>
                          Demande #{req.id} ·{" "}
                          {req.user?.display_name || "Joueur"} (
                          {req.user?.phone || "—"})
                        </strong>
                        <small
                          style={{ color: "var(--muted)", fontSize: "12px" }}
                        >
                          Niveau actuel :{" "}
                          <b style={{ color: "var(--text)" }}>
                            {req.user?.current_level || "discovered"}
                          </b>{" "}
                          ➔ Demandé :{" "}
                          <b style={{ color: "var(--gold)" }}>
                            {req.level_display}
                          </b>{" "}
                          · Soumis le{" "}
                          {new Date(req.created_at).toLocaleString("fr-FR")}
                        </small>
                        {req.note && (
                          <p
                            style={{
                              margin: "6px 0 0",
                              fontSize: "12px",
                              fontStyle: "italic",
                              color: "var(--soft)",
                            }}
                          >
                            Note joueur : « {req.note} »
                          </p>
                        )}
                      </div>
                      <div>
                        <span
                          className={`kyc-badge ${req.status}`}
                          style={{
                            padding: "4px 10px",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 600,
                            background:
                              req.status === "approved"
                                ? "rgba(105, 214, 160, 0.2)"
                                : req.status === "rejected"
                                  ? "rgba(232, 120, 120, 0.2)"
                                  : "rgba(211, 176, 107, 0.2)",
                            color:
                              req.status === "approved"
                                ? "var(--green)"
                                : req.status === "rejected"
                                  ? "var(--red)"
                                  : "var(--gold)",
                          }}
                        >
                          {req.status_display}
                        </span>
                      </div>
                    </div>

                    {/* Documents soumis */}
                    <div
                      style={{
                        marginTop: "14px",
                        paddingTop: "12px",
                        borderTop: "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "11px",
                          textTransform: "uppercase",
                          letterSpacing: "0.08em",
                          color: "var(--muted)",
                        }}
                      >
                        Documents joints ({req.documents.length}) :
                      </span>
                      {req.documents.length > 0 ? (
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns:
                              "repeat(auto-fill, minmax(220px, 1fr))",
                            gap: "10px",
                            marginTop: "8px",
                          }}
                        >
                          {req.documents.map((doc) => (
                            <div
                              key={doc.id}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "8px 12px",
                                borderRadius: "6px",
                                background: "var(--panel)",
                                border: "1px solid var(--line)",
                                fontSize: "12px",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                  overflow: "hidden",
                                }}
                              >
                                <FileText size={16} color="var(--gold)" />
                                <span
                                  style={{
                                    whiteSpace: "nowrap",
                                    textOverflow: "ellipsis",
                                    overflow: "hidden",
                                  }}
                                  title={doc.file_name}
                                >
                                  {doc.document_type_display}
                                </span>
                              </div>
                              <a
                                href={doc.download_url}
                                target="_blank"
                                rel="noreferrer"
                                className="button button-sm button-secondary"
                                style={{
                                  padding: "4px 8px",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  fontSize: "11px",
                                }}
                              >
                                <Download size={12} /> Voir
                              </a>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          style={{
                            fontSize: "12px",
                            color: "var(--muted)",
                            marginTop: "4px",
                          }}
                        >
                          Aucun fichier joint à cette demande.
                        </div>
                      )}
                    </div>

                    {/* Zone de décision Staff */}
                    {req.status === "pending" ||
                    req.status === "resubmission_requested" ? (
                      <div
                        style={{
                          marginTop: "14px",
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          flexWrap: "wrap",
                        }}
                      >
                        <input
                          type="text"
                          placeholder="Notes / Motif de validation ou rejet..."
                          value={kycReviewNotes[req.id] || ""}
                          onChange={(e) =>
                            setKycReviewNotes({
                              ...kycReviewNotes,
                              [req.id]: e.target.value,
                            })
                          }
                          style={{
                            flex: 1,
                            minWidth: "220px",
                            padding: "8px 12px",
                            borderRadius: "6px",
                            background: "var(--panel)",
                            border: "1px solid var(--line)",
                            color: "var(--text)",
                            fontSize: "12px",
                          }}
                        />
                        <button
                          type="button"
                          className="button button-primary button-sm"
                          onClick={() => handleReviewKYC(req.id, "approve")}
                          style={{
                            background: "var(--green)",
                            color: "#000",
                            border: "none",
                          }}
                        >
                          Approuver
                        </button>
                        <button
                          type="button"
                          className="button button-secondary button-sm"
                          onClick={() =>
                            handleReviewKYC(req.id, "request_resubmission")
                          }
                        >
                          Complément
                        </button>
                        <button
                          type="button"
                          className="button button-outline button-sm"
                          onClick={() => handleReviewKYC(req.id, "reject")}
                          style={{
                            color: "var(--red)",
                            borderColor: "var(--red)",
                          }}
                        >
                          Rejeter
                        </button>
                      </div>
                    ) : (
                      req.reviewer_notes && (
                        <div
                          style={{
                            marginTop: "10px",
                            fontSize: "12px",
                            color: "var(--muted)",
                          }}
                        >
                          Note de révision : « {req.reviewer_notes} »
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-wallet">
                Aucune demande KYC enregistrée.
              </div>
            )}
          </section>

          <section className="activity-card">
            <div
              className="chat-head"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", gap: "8px" }}
              >
                <HeartHandshake size={18} color="var(--gold)" />
                <span>
                  Jeu Responsable · Pauses & Auto-exclusions actives (
                  {rgExclusions.length})
                </span>
              </div>
            </div>
            {rgExclusions.length ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  marginTop: "10px",
                }}
              >
                {rgExclusions.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "8px",
                      background: "var(--panel-2)",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "6px",
                      }}
                    >
                      <div>
                        <strong>
                          {item.user.display_name || item.user.phone}
                        </strong>{" "}
                        <small style={{ color: "var(--muted)" }}>
                          ({item.user.phone})
                        </small>
                      </div>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "4px",
                          fontSize: "11px",
                          fontWeight: 600,
                          background:
                            item.is_permanently_excluded ||
                            item.is_active_self_exclusion
                              ? "rgba(232, 120, 120, 0.2)"
                              : "rgba(211, 176, 107, 0.2)",
                          color:
                            item.is_permanently_excluded ||
                            item.is_active_self_exclusion
                              ? "var(--red)"
                              : "var(--gold)",
                        }}
                      >
                        {item.is_permanently_excluded
                          ? "Auto-exclusion définitive"
                          : item.is_active_self_exclusion
                            ? `Auto-exclusion (fin : ${new Date(item.self_exclusion_until!).toLocaleDateString("fr-FR")})`
                            : `Pause temporaire (fin : ${new Date(item.cooling_off_until!).toLocaleString("fr-FR")})`}
                      </span>
                    </div>
                    {item.reason && (
                      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Motif : « {item.reason} »
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-wallet">
                Aucun joueur sous auto-exclusion ou pause active.
              </div>
            )}
          </section>

          <section className="activity-card">
            <div className="chat-head">
              Feature flags — modifications sécurisées
            </div>
            {flagCanUpdate ? (
              <div style={{ display: "grid", gap: "8px", margin: "12px 0" }}>
                <label className="field-label" htmlFor="flag-change-reason">
                  Justification du changement
                </label>
                <textarea
                  id="flag-change-reason"
                  className="auth-name-field"
                  maxLength={255}
                  value={flagReason}
                  onChange={(event) => setFlagReason(event.target.value)}
                  placeholder="Motif précis de la modification (10 caractères minimum)"
                />
                <label className="field-label" htmlFor="flag-step-up-code">
                  Code TOTP du super-administrateur
                </label>
                <input
                  id="flag-step-up-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="auth-name-field"
                  value={flagMfa}
                  onChange={(event) =>
                    setFlagMfa(event.target.value.replace(/\D/g, ""))
                  }
                />
              </div>
            ) : (
              <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                Consultation uniquement. La modification exige un
                super-administrateur avec un appareil TOTP confirmé.
              </p>
            )}
            {flags.length ? (
              flags.map((flag) => (
                <div className="activity-row" key={flag.key}>
                  <div>
                    <strong>{flag.key}</strong>
                    <span>{flag.reason || "Sans raison"}</span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <b>{flag.enabled ? "ON" : "OFF"}</b>
                    <button
                      type="button"
                      className="button button-sm button-ghost"
                      onClick={() => void handleToggleFlag(flag)}
                      disabled={
                        !flagCanUpdate ||
                        flagSaving ||
                        flagReason.trim().length < 10 ||
                        flagMfa.length !== 6
                      }
                    >
                      {flagSaving ? "Validation..." : "Basculer"}
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucun flag configuré.</div>
            )}
          </section>
          <section className="activity-card">
            <div className="chat-head">Derniers événements d’audit</div>
            {events.length ? (
              events.slice(0, 10).map((event) => (
                <div className="activity-row" key={event.id}>
                  <div>
                    <strong>{event.action}</strong>
                    <span>
                      {event.actor || "Système"} · {event.target_type}
                    </span>
                  </div>
                  <small>
                    {new Date(event.created_at).toLocaleDateString("fr-FR")}
                  </small>
                </div>
              ))
            ) : (
              <div className="empty-wallet">Aucun événement.</div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
