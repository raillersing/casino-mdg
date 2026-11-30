import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, FileText, LifeBuoy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { buildAuthPath, sanitizeNextPath } from "@utils/navigation";

export function TermsPage() {
  const { i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const mg = i18n.language.startsWith("mg");
  const safeNext = sanitizeNextPath(searchParams.get("next"));
  const backToAuth = buildAuthPath(safeNext);

  return (
    <div className="page-stack" style={{ maxWidth: "760px", margin: "0 auto" }}>
      <Link to={backToAuth} className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />{" "}
        {mg ? "Hiverina any amin’ny fidirana" : "Retour à la connexion"}
      </Link>

      <section className="payment-card" aria-labelledby="terms-heading">
        <span className="eyebrow gold">
          <FileText size={13} aria-hidden="true" />{" "}
          {mg ? "Fepetran’ny klioba" : "Conditions du club"}
        </span>
        <h1 id="terms-heading" style={{ marginTop: "8px" }}>
          {mg
            ? "Fepetra ankapobeny fampiasana"
            : "Conditions générales d’utilisation"}
        </h1>
        <p role="status" style={{ marginTop: "12px", lineHeight: 1.7 }}>
          {mg
            ? "Mbola eo am-panomanana sy fanamarinana avy amin’ny tompon’andraikitra ara-dalàna ny lahatsoratra ofisialin’ny fepetran’ny klioba. Tsy misy lahatsoratra ara-dalàna foronina aseho eto raha tsy mbola voamarina."
            : "Le texte juridique officiel des conditions du club est en attente de validation et de publication par le responsable compétent. Aucune clause juridique provisoire ou inventée n’est affichée ici."}
        </p>
        <p style={{ color: "var(--muted)", fontSize: "13px", lineHeight: 1.6 }}>
          {mg
            ? "Raha manana fanontaniana momba ny kaonty, ny fiarovana na ny fitsipiky ny lalao ianao, mifandraisa amin’ny fanampiana."
            : "Pour toute question concernant votre compte, la confidentialité ou le fonctionnement des tables, vous pouvez contacter l’équipe d’assistance."}
        </p>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "10px",
            marginTop: "18px",
          }}
        >
          <Link to="/support" className="button button-gold">
            <LifeBuoy size={16} aria-hidden="true" />{" "}
            {mg ? "Hifandray amin’ny fanampiana" : "Contacter le support"}
          </Link>
          <Link to="/" className="button button-secondary">
            {mg ? "Hiverina any amin’ny trano" : "Retour à l’accueil"}
          </Link>
        </div>
      </section>
    </div>
  );
}
