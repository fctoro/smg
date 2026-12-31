import type { Payment, Player } from "@/types/club";

function planName(value: unknown) {
  if (typeof value !== "string") return undefined;
  return value.match(/\b(annuel|semestriel|mensuel)\b/i)?.[1].toUpperCase();
}

// Même convention que getCurrentSeason à la création du paiement.
function matchingPlan(payment: Payment, player?: Player) {
  const source = player?.planSaisonExplicite;
  const year = payment.datePaiement?.match(/^(\d{4})-\d{2}-\d{2}/)?.[1];
  if (!source || !year || source.saison.replace("/", "-") !== year + "-" + (Number(year) + 1)) return;
  if (payment.periode && !payment.periode.startsWith(year + "-") && payment.periode !== source.saison) return;
  if (source.plan !== player?.planPaiement || source.saison !== player.saison) return;
  return planName(source.plan);
}

export function paymentDisplay(payment: Payment, player?: Player) {
  const text = (payment.remarque || "").replace(/\[JUSTIFICATIF:[^\]]*\]/gi, "");
  const status = player?.statutJoueur || "";
  const special = /sponsor|bours|demi/i.test(status) ? status : "";
  const marker = text.match(/\[PLAN:\s*([^\]]+)\]/i)?.[1].trim();
  const recorded = planName(marker) || text.match(/\bplan\s*:\s*(annuel|mensuel|semestriel)\b/i)?.[1].toUpperCase();
  const adhesion = /adh[ée]sion/i.test(text);
  const aid = /sponsor|demi|boursier|\[ADHESION:BOURSE\]/i.test(text);
  const contribution = adhesion || /cotisation|mensualit/i.test(text);
  const kit = !contribution
    && /\b(kit|uniforme|maillot|short|chaussette)s?\b/i.test(text);
  const statusMarker = /^(?:boursier|bourse|demi[- ]bourse|sponsoris[ée])$/i.test(marker || "");
  const dossier = matchingPlan(payment, player);
  let plan = "Non renseigné";
  if (recorded) plan = recorded;
  else if (kit) plan = "Non applicable";
  else if (dossier && !/\[PROGRAMME:/i.test(text)
    && (contribution || statusMarker || aid || special)
    && (!marker || /^aucun$/i.test(marker) || statusMarker)) {
    plan = dossier;
  }

  const notes: string[] = [];
  if (recorded && dossier && recorded !== dossier) notes.push("Plan du dossier : " + dossier + " (à vérifier)");
  if (!recorded && plan === dossier) notes.push("Plan issu du dossier " + player?.saison);
  if (aid) {
    const label = /sponsor/i.test(text) ? "Sponsorisé" : /demi/i.test(text) ? "Demi-bourse" : "Bourse";
    const months = text.match(/\[MOIS_PAYES:\s*(\d+)\s*\]/i)?.[1] || text.match(/(\d+)\s*mois/i)?.[1];
    notes.push("Paiement : " + label + (months ? " (" + months + "/12 mois)" : ""));
    if (special && !special.toLowerCase().startsWith(label.toLowerCase().split("-")[0])) {
      notes.push("Statut différent du dossier actuel (à vérifier)");
    }
  }
  return { plan, status: special, note: notes.join(" · ") };
}
