import { Player, PlayerFormValues } from "@/types/club";
import { getCurrentSeason } from "./season";

export const normalizePlayerFormValues = (
  values: PlayerFormValues,
): PlayerFormValues => ({
  photoUrl: (values.photoUrl || "").trim(),
  nom: (values.nom || "").trim(),
  prenom: (values.prenom || "").trim(),
  dateNaissance: (values.dateNaissance || "").trim(),
  poste: (values.poste || "").trim(),
  sexe: values.sexe || "Masculin",
  categorie: (values.categorie || "").trim(),
  telephone: (values.telephone || "").trim(),
  email: (values.email || "").trim(),
  adresse: (values.adresse || "").trim(),
  statut: values.statut || "actif",
  cotisationMontant: Number.isFinite(values.cotisationMontant)
    ? values.cotisationMontant
    : 0,
  cotisationDevise: values.cotisationDevise || "US",
  cotisationStatut: values.cotisationStatut || "pending",

  photoIdentiteUrl: values.photoIdentiteUrl,
  acteNaissanceUrl: values.acteNaissanceUrl,
  carteIdentiteParentUrl: values.carteIdentiteParentUrl,
  dossierPdfUrl: values.dossierPdfUrl,
  fiche9eUrl: values.fiche9eUrl,
  carnetVaccinationUrl: values.carnetVaccinationUrl,

  programme: values.programme === "tiToro" ? "Ti Toro" : values.programme === "fcToro" ? "FC Toro" : (values.programme || "FC Toro"),
  ecole: values.ecole || "",
  experienceSoccer: values.experienceSoccer || "",
  commentIdentifie: cleanCommentIdentifie(values.commentIdentifie),
  piedDominant: parsePiedDominant(values.piedDominant).pied,
  postePrincipal: values.postePrincipal || parsePiedDominant(values.piedDominant).postePrincipal || "",
  posteSecondaire: values.posteSecondaire || parsePiedDominant(values.piedDominant).posteSecondaire || "",
  clubActuel: values.clubActuel || "",

  parentNomPrenom: values.parentNomPrenom || "",
  parentLien: values.parentLien || "",
  parentEmail: values.parentEmail || "",
  parentTelephone: values.parentTelephone || "",
  parentAdresse: values.parentAdresse || "",

  urgenceNomPrenom: values.urgenceNomPrenom || "",
  urgenceLien: values.urgenceLien || "",
  urgenceTelephone: values.urgenceTelephone || "",
  urgenceEmail: values.urgenceEmail || "",
  urgenceAdresse: values.urgenceAdresse || "",

  tailleHaut: values.tailleHaut || "Choisir",
  tailleShort: values.tailleShort || "Choisir",
  numerosPreferes: values.numerosPreferes || "",

  planPaiement: values.planPaiement || "PLAN #1 (Annuel)",
  modePaiementChoisi: values.modePaiementChoisi || "Transfert bancaire",
  saison: String(values.saison || "").replace(/saison\s+/i, "").trim() || getCurrentSeason(),
  statutJoueur: values.statutJoueur || "",
  sourceDetection: values.sourceDetection || false,
  programmesAssignesIds: values.programmesAssignesIds,
  playerIds: (values as any).playerIds,
});

export const toPlayerFormValues = (player: Player): PlayerFormValues => ({
  ...normalizePlayerFormValues({
    photoUrl: player.photoUrl || "",
    nom: player.nom || "",
    prenom: player.prenom || "",
    dateNaissance: player.dateNaissance || "",
    poste: player.poste || "",
    sexe: player.sexe,
    categorie: player.categorie || "",
    telephone: player.telephone || "",
    email: player.email || "",
    adresse: player.adresse || "",
    statut: player.statut,
    cotisationMontant: player.cotisationMontant,
    cotisationDevise: player.cotisationDevise,
    cotisationStatut: player.cotisationStatut,
    photoIdentiteUrl: player.photoIdentiteUrl,
    acteNaissanceUrl: player.acteNaissanceUrl,
    carteIdentiteParentUrl: player.carteIdentiteParentUrl,
    dossierPdfUrl: player.dossierPdfUrl,
    fiche9eUrl: player.fiche9eUrl,
    carnetVaccinationUrl: player.carnetVaccinationUrl,

    programme: player.programme,
    ecole: player.ecole,
    experienceSoccer: player.experienceSoccer,
    commentIdentifie: player.commentIdentifie,
    piedDominant: player.piedDominant,
    postePrincipal: player.postePrincipal,
    posteSecondaire: player.posteSecondaire,
    clubActuel: player.clubActuel,

    parentNomPrenom: player.parentNomPrenom || "",
    parentLien: player.parentLien || "",
    parentEmail: player.parentEmail || player.email || "",
    parentTelephone: player.parentTelephone || player.telephone || "",
    parentAdresse: player.parentAdresse || player.adresse || "",

    urgenceNomPrenom: player.urgenceNomPrenom || "",
    urgenceLien: player.urgenceLien || "",
    urgenceTelephone: player.urgenceTelephone || "",
    urgenceEmail: player.urgenceEmail || "",
    urgenceAdresse: player.urgenceAdresse || "",

    tailleHaut: player.tailleHaut,
    tailleShort: player.tailleShort,
    numerosPreferes: player.numerosPreferes,

    planPaiement: player.planPaiement,
    modePaiementChoisi: player.modePaiementChoisi,
    saison: player.saison,
    statutJoueur: player.statutJoueur || "",
    sourceDetection: (player as any).sourceDetection || false,
    playerIds: player.playerIds || (player.id ? [player.id] : []),
  }),
});

export const createPlayerFromForm = (
  id: string,
  values: PlayerFormValues,
  dateInscription: string,
): Player => {
  const normalized = normalizePlayerFormValues(values);
  const avatar =
    normalized.photoUrl ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(
      `${normalized.prenom} ${normalized.nom}`.trim() || "Nouveau Joueur",
    )}&background=0D8ABC&color=fff`;

  return {
    id,
    ...normalized,
    photoUrl: avatar,
    dateInscription,
    dernierPaiement: "",
  };
};

export const cleanCommentIdentifie = (raw: unknown): string => {
  if (raw === null || raw === undefined) return "";
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? "").trim()).filter(Boolean).join(", ");
  }
  const str = String(raw).trim();
  if (!str) return "";
  if (str.startsWith("[")) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? "").trim()).filter(Boolean).join(", ");
      }
    } catch {
      // Fallback: strip outer brackets and quotes if malformed JSON array
      return str.replace(/^\[|\]$/g, "").replace(/^["']|["']$/g, "").trim();
    }
  }
  if (str.startsWith('"') && str.endsWith('"') && str.length >= 2) {
    return str.slice(1, -1).trim();
  }
  return str;
};

export const parsePiedDominant = (
  raw: unknown,
): { pied: string; postePrincipal: string; posteSecondaire: string } => {
  if (!raw) return { pied: "", postePrincipal: "", posteSecondaire: "" };
  const str = String(raw).trim();
  if (str.startsWith("{")) {
    try {
      const parsed = JSON.parse(str);
      return {
        pied: String(parsed.pied || "").trim(),
        postePrincipal: String(parsed.poste_principal || "").trim(),
        posteSecondaire: String(parsed.poste_secondaire || "").trim(),
      };
    } catch {
      return { pied: str, postePrincipal: "", posteSecondaire: "" };
    }
  }
  return { pied: str, postePrincipal: "", posteSecondaire: "" };
};

export const buildInfo1String = (data: {
  sourceDetection?: boolean;
  commentIdentifie?: unknown;
  piedDominant?: unknown;
  postePrincipal?: unknown;
  posteSecondaire?: unknown;
  clubActuel?: unknown;
}): string | null => {
  const parts: string[] = [];
  if (data.sourceDetection) {
    parts.push("SOURCE:DETECTION");
  }
  const parsedPied = parsePiedDominant(data.piedDominant);
  if (parsedPied.pied) {
    parts.push(`PIED:${parsedPied.pied}`);
  }
  const posteP = String(data.postePrincipal || parsedPied.postePrincipal || "").trim();
  if (posteP) {
    parts.push(`POSTE_P:${posteP}`);
  }
  const posteS = String(data.posteSecondaire || parsedPied.posteSecondaire || "").trim();
  if (posteS) {
    parts.push(`POSTE_S:${posteS}`);
  }
  const club = String(data.clubActuel || "").trim();
  if (club) {
    parts.push(`CLUB:${club}`);
  }
  const identifie = cleanCommentIdentifie(data.commentIdentifie);
  if (identifie) {
    parts.push(`IDENTIFIE:${identifie}`);
  }
  const joined = parts.join("|");
  return joined || null;
};

export const compactInfo1ToLimit = (info1: string, maxLen: number): string => {
  if (!info1 || info1.length <= maxLen) return info1;
  const tokens = info1.split("|").filter(Boolean);
  const kept: string[] = [];
  let currentLen = 0;

  for (const token of tokens) {
    const sep = kept.length > 0 ? 1 : 0;
    if (currentLen + sep + token.length <= maxLen) {
      kept.push(token);
      currentLen += sep + token.length;
    } else {
      const remaining = maxLen - currentLen - sep;
      const colonIdx = token.indexOf(":");
      // Only include a partially truncated token if we can fit key + colon + at least 3 chars of value
      if (colonIdx > 0 && remaining >= colonIdx + 4) {
        kept.push(token.substring(0, remaining));
      }
      break;
    }
  }

  return kept.join("|") || info1.substring(0, maxLen);
};

export const extractVarcharLimit = (error: any): number | null => {
  const msg = String(error?.message || "");
  if (error?.code === "22001" || msg.toLowerCase().includes("value too long for type character varying")) {
    const match = msg.match(/character varying\((\d+)\)/i);
    return match ? parseInt(match[1], 10) : 50;
  }
  return null;
};

export const sanitizePayloadForVarcharLimit = (payload: Record<string, any>, maxLen: number): { nextPayload: Record<string, any>; changed: boolean } => {
  const nextPayload = { ...payload };
  let changed = false;

  // 1. Compact Info1 first while preserving SOURCE:DETECTION and priority tags
  if (typeof nextPayload.Info1 === "string" && nextPayload.Info1.length > maxLen) {
    nextPayload.Info1 = compactInfo1ToLimit(nextPayload.Info1, maxLen);
    changed = true;
    return { nextPayload, changed };
  }

  // 2. If Info1 is already <= maxLen (or absent) and 22001 still occurs, clamp long non-URL text fields
  const urlKeys = new Set(["PhotoIdentiteUrl", "ActeNaissanceUrl", "CarteIdentiteParentUrl", "PhotoUrl", "Info2", "Info3"]);
  for (const key of Object.keys(nextPayload)) {
    const val = nextPayload[key];
    if (typeof val === "string" && val.length > maxLen) {
      if (urlKeys.has(key) && /^https?:\/\//i.test(val)) {
        // Never truncate an HTTP URL (would corrupt the link); omit if the DB column cannot store it
        delete nextPayload[key];
      } else {
        nextPayload[key] = val.substring(0, maxLen);
      }
      changed = true;
    }
  }

  return { nextPayload, changed };
};
