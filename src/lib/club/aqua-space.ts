import { supabase } from "@/lib/supabaseClient";
import { AquaSpaceMember, AquaSpacePayment, AquaSpaceNiveau } from "@/types/club";

const STORAGE_KEY_MEMBERS = "fctoro_aqua_space_members";
const STORAGE_KEY_PAYMENTS = "fctoro_aqua_space_payments";

function getLocalMembers(): AquaSpaceMember[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MEMBERS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalMembers(members: AquaSpaceMember[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_MEMBERS, JSON.stringify(members));
  } catch {}
}

function getLocalPayments(): AquaSpacePayment[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PAYMENTS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalPayments(payments: AquaSpacePayment[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_PAYMENTS, JSON.stringify(payments));
  } catch {}
}

export function generateNextAquaMatricule(existingMembers: AquaSpaceMember[]): string {
  const currentYear = new Date().getFullYear().toString().slice(-2);
  const prefix = `${currentYear}-AQ`;
  
  let maxNum = 0;
  for (const m of existingMembers) {
    if (m.matricule && m.matricule.startsWith(prefix)) {
      const numPart = parseInt(m.matricule.replace(prefix, ""), 10);
      if (!isNaN(numPart) && numPart > maxNum) {
        maxNum = numPart;
      }
    }
  }
  const nextNum = (maxNum + 1).toString().padStart(3, "0");
  return `${prefix}${nextNum}`;
}

export function toDbMemberPayload(member: Partial<AquaSpaceMember>) {
  const meta: Record<string, any> = {};
  if (member.etudiantId !== undefined) meta.etudiantId = member.etudiantId;
  if (member.niveau !== undefined) meta.niveau = member.niveau;
  if (member.parentNom !== undefined) meta.parentNom = member.parentNom;
  if (member.parentPrenom !== undefined) meta.parentPrenom = member.parentPrenom;
  if (member.parentEmail !== undefined) meta.parentEmail = member.parentEmail;
  if (member.parentTelephone !== undefined) meta.parentTelephone = member.parentTelephone;
  if (member.parentAdresse !== undefined) meta.parentAdresse = member.parentAdresse;
  if (member.urgenceLien !== undefined) meta.urgenceLien = member.urgenceLien;
  if (member.urgenceNom !== undefined) meta.urgenceNom = member.urgenceNom;
  if (member.urgencePrenom !== undefined) meta.urgencePrenom = member.urgencePrenom;
  if (member.urgenceTelephone !== undefined) meta.urgenceTelephone = member.urgenceTelephone;
  if (member.urgenceEmail !== undefined) meta.urgenceEmail = member.urgenceEmail;
  if (member.maladies !== undefined) meta.maladies = Array.isArray(member.maladies) ? member.maladies : [];
  if (member.autreMaladie !== undefined) meta.autreMaladie = member.autreMaladie;
  if (member.allergies !== undefined) meta.allergies = member.allergies;
  if (member.priseMedicaments !== undefined) meta.priseMedicaments = Boolean(member.priseMedicaments);
  if (member.medicamentsDetails !== undefined) meta.medicamentsDetails = member.medicamentsDetails;
  if (member.autoAdministrationMedicaments !== undefined) meta.autoAdministrationMedicaments = Boolean(member.autoAdministrationMedicaments);
  if (member.blessuresAnterieures !== undefined) meta.blessuresAnterieures = member.blessuresAnterieures;
  if (member.modePaiementSouhaite !== undefined) meta.modePaiementSouhaite = member.modePaiementSouhaite;
  if (member.autorisationPhotos !== undefined) meta.autorisationPhotos = Boolean(member.autorisationPhotos);
  if (member.absenceContreIndication !== undefined) meta.absenceContreIndication = Boolean(member.absenceContreIndication);
  if (member.autorisationUrgence !== undefined) meta.autorisationUrgence = Boolean(member.autorisationUrgence);
  if (member.notes !== undefined) meta.notes = member.notes;

  const urgenceNomComplet = [member.urgencePrenom, member.urgenceNom].filter(Boolean).join(" ").trim();
  const phone = member.parentTelephone || member.urgenceTelephone || "";
  const email = member.parentEmail || member.urgenceEmail || "";

  const payload: any = {
    matricule: member.matricule || "",
    nom: member.nom || "",
    prenom: member.prenom || "",
    date_naissance: member.dateNaissance || null,
    sexe: member.sexe || "Masculin",
    adresse: member.adresse || member.parentAdresse || null,
    telephone: phone || null,
    email: email || null,
    contact_urgence_nom: urgenceNomComplet || null,
    contact_urgence_telephone: member.urgenceTelephone || null,
    photo_url: member.photoUrl || "/images/user/silhouette.svg",
    plan_abonnement: member.niveau || "Apprentissage",
    statut: member.statut || "actif",
    date_inscription: member.dateInscription || new Date().toISOString().split("T")[0],
    remarques: JSON.stringify(meta),
  };

  return payload;
}

export function fromDbMemberRow(row: any): AquaSpaceMember {
  let meta: any = {};
  if (row.remarques) {
    try {
      meta = typeof row.remarques === "string" ? JSON.parse(row.remarques) : row.remarques;
    } catch {
      meta = { notes: row.remarques };
    }
  }

  const urgenceParts = (row.contact_urgence_nom || "").split(" ");
  const urgencePrenomFallback = urgenceParts[0] || "";
  const urgenceNomFallback = urgenceParts.slice(1).join(" ") || "";

  return {
    id: String(row.id),
    matricule: row.matricule || "",
    etudiantId: meta.etudiantId ?? row.etudiant_id ?? null,
    nom: row.nom || "",
    prenom: row.prenom || "",
    dateNaissance: row.date_naissance ? String(row.date_naissance).split("T")[0] : "",
    sexe: (row.sexe === "Féminin" ? "Féminin" : "Masculin"),
    adresse: row.adresse || meta.parentAdresse || "",
    photoUrl: row.photo_url || "/images/user/silhouette.svg",
    niveau: (meta.niveau || row.plan_abonnement || "Apprentissage") as AquaSpaceNiveau,
    statut: (row.statut || "actif") as "actif" | "inactif" | "en_attente",
    dateInscription: row.date_inscription
      ? String(row.date_inscription).split("T")[0]
      : (row.created_at ? String(row.created_at).split("T")[0] : ""),

    // Parent
    parentNom: meta.parentNom ?? row.parent_nom ?? "",
    parentPrenom: meta.parentPrenom ?? row.parent_prenom ?? "",
    parentEmail: meta.parentEmail ?? row.email ?? "",
    parentTelephone: meta.parentTelephone ?? row.telephone ?? "",
    parentAdresse: meta.parentAdresse ?? row.adresse ?? "",

    // Urgence
    urgenceLien: meta.urgenceLien ?? "Parent",
    urgenceNom: meta.urgenceNom ?? urgenceNomFallback,
    urgencePrenom: meta.urgencePrenom ?? urgencePrenomFallback,
    urgenceTelephone: meta.urgenceTelephone ?? row.contact_urgence_telephone ?? "",
    urgenceEmail: meta.urgenceEmail ?? "",

    // Fiche médicale
    maladies: Array.isArray(meta.maladies) ? meta.maladies : (Array.isArray(row.maladies) ? row.maladies : []),
    autreMaladie: meta.autreMaladie ?? row.autre_maladie ?? "",
    allergies: meta.allergies ?? row.allergies ?? "",
    priseMedicaments: Boolean(meta.priseMedicaments ?? row.prise_medicaments),
    medicamentsDetails: meta.medicamentsDetails ?? row.medicaments_details ?? "",
    autoAdministrationMedicaments: Boolean(meta.autoAdministrationMedicaments ?? row.auto_administration_medicaments),
    blessuresAnterieures: meta.blessuresAnterieures ?? row.blessures_anterieures ?? "",

    // Paiement & Autorisations
    modePaiementSouhaite: meta.modePaiementSouhaite ?? "Cash/chèque",
    autorisationPhotos: Boolean(meta.autorisationPhotos ?? row.autorisation_photos),
    absenceContreIndication: Boolean(meta.absenceContreIndication ?? row.absence_contre_indication),
    autorisationUrgence: Boolean(meta.autorisationUrgence ?? row.autorisation_urgence),
    notes: meta.notes ?? row.notes ?? "",
  };
}

export function toDbPaymentPayload(payment: Omit<AquaSpacePayment, "id">) {
  const meta = {
    etudiantId: payment.etudiantId || null,
    nomMembre: payment.nomMembre,
    matricule: payment.matricule,
    periode: payment.periode,
    typePaiement: payment.typePaiement,
    methode: payment.methode,
    statut: payment.statut,
    recuNumero: payment.recuNumero,
    remarque: payment.remarque || "",
  };

  return {
    member_id: payment.memberId,
    montant: payment.montant,
    devise: payment.devise === "HTG" ? "HTG" : "USD",
    taux_change: 1,
    methode_paiement: payment.methode,
    reference_paiement: payment.recuNumero || `REC-AQ-${Date.now()}`,
    recu_par: "Admin",
    remarques: JSON.stringify(meta),
    date_paiement: payment.datePaiement || new Date().toISOString(),
  };
}

export function fromDbPaymentRow(row: any): AquaSpacePayment {
  let meta: any = {};
  if (row.remarques) {
    try {
      meta = typeof row.remarques === "string" ? JSON.parse(row.remarques) : row.remarques;
    } catch {
      meta = { remarque: row.remarques };
    }
  }

  return {
    id: String(row.id),
    memberId: String(row.member_id),
    etudiantId: meta.etudiantId ?? row.etudiant_id ?? null,
    nomMembre: meta.nomMembre ?? row.nom_membre ?? "",
    matricule: meta.matricule ?? row.matricule ?? "",
    montant: Number(row.montant || 0),
    devise: row.devise === "HTG" ? "HTG" : "US",
    periode: meta.periode ?? row.periode ?? "",
    typePaiement: meta.typePaiement ?? row.type_paiement ?? "Cotisation",
    methode: meta.methode ?? row.methode_paiement ?? "especes",
    statut: meta.statut ?? row.statut ?? "paid",
    datePaiement: row.date_paiement
      ? String(row.date_paiement).split("T")[0]
      : (row.created_at ? String(row.created_at).split("T")[0] : ""),
    remarque: meta.remarque ?? row.remarques ?? "",
    recuNumero: meta.recuNumero ?? row.reference_paiement ?? "",
  };
}

// --- MEMBERS CRUD ---

export async function fetchAquaSpaceMembers(): Promise<AquaSpaceMember[]> {
  try {
    const { fetchAquaSpaceMembersAdmin } = await import("@/app/actions/club");
    const adminRes = await fetchAquaSpaceMembersAdmin();
    if (adminRes.success && adminRes.data) {
      const mapped: AquaSpaceMember[] = adminRes.data.map(fromDbMemberRow);
      saveLocalMembers(mapped);
      return mapped;
    }
  } catch (e) {
    console.warn("fetchAquaSpaceMembersAdmin fallback to client/local:", e);
  }

  if (supabase) {
    const { data, error } = await supabase
      .from("aqua_space_members")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error && data) {
      const mapped: AquaSpaceMember[] = data.map(fromDbMemberRow);
      saveLocalMembers(mapped);
      return mapped;
    }
  }

  return getLocalMembers();
}

export async function createAquaSpaceMember(
  memberData: Omit<AquaSpaceMember, "id">
): Promise<{ success: boolean; data?: AquaSpaceMember; error?: string }> {
  const payload = toDbMemberPayload(memberData);

  try {
    const { createAquaSpaceMemberAdmin } = await import("@/app/actions/club");
    const adminRes = await createAquaSpaceMemberAdmin(payload);
    if (adminRes.success && adminRes.data) {
      const created: AquaSpaceMember = fromDbMemberRow(adminRes.data);
      const locals = getLocalMembers();
      saveLocalMembers([created, ...locals.filter(m => m.id !== created.id)]);
      return { success: true, data: created };
    }
    if (adminRes.error) {
      console.error("createAquaSpaceMemberAdmin error:", adminRes.error);
      return { success: false, error: adminRes.error };
    }
  } catch (e: any) {
    console.error("createAquaSpaceMember exception:", e);
    return { success: false, error: e?.message || "Erreur de connexion au serveur" };
  }

  return { success: false, error: "Impossible de créer le nageur dans la base de données." };
}

export async function updateAquaSpaceMember(
  id: string,
  updates: Partial<AquaSpaceMember>
): Promise<{ success: boolean; data?: AquaSpaceMember; error?: string }> {
  const currentMembers = getLocalMembers();
  const existing = currentMembers.find(m => m.id === id);
  const merged = { ...existing, ...updates };
  const payload = toDbMemberPayload(merged);

  try {
    const { updateAquaSpaceMemberAdmin } = await import("@/app/actions/club");
    const adminRes = await updateAquaSpaceMemberAdmin(id, payload);
    if (adminRes.success && adminRes.data) {
      const updated: AquaSpaceMember = fromDbMemberRow(adminRes.data);
      const updatedList = currentMembers.map(m => m.id === id ? updated : m);
      saveLocalMembers(updatedList);
      return { success: true, data: updated };
    }
    if (adminRes.error) {
      console.error("updateAquaSpaceMemberAdmin error:", adminRes.error);
      return { success: false, error: adminRes.error };
    }
  } catch (e: any) {
    console.error("updateAquaSpaceMember exception:", e);
    return { success: false, error: e?.message || "Erreur lors de la mise à jour." };
  }

  return { success: false, error: "Impossible de mettre à jour le nageur dans la base de données." };
}

export async function deleteAquaSpaceMember(id: string): Promise<boolean> {
  try {
    const { deleteAquaSpaceMemberAdmin } = await import("@/app/actions/club");
    const adminRes = await deleteAquaSpaceMemberAdmin(id);
    if (adminRes.success) {
      const locals = getLocalMembers();
      saveLocalMembers(locals.filter(m => m.id !== id));
      return true;
    }
  } catch (e) {
    console.warn("deleteAquaSpaceMemberAdmin fallback:", e);
  }

  return false;
}

// --- PAYMENTS CRUD ---

export async function fetchAquaSpacePayments(): Promise<AquaSpacePayment[]> {
  try {
    const { fetchAquaSpacePaymentsAdmin } = await import("@/app/actions/club");
    const adminRes = await fetchAquaSpacePaymentsAdmin();
    if (adminRes.success && adminRes.data) {
      const mapped: AquaSpacePayment[] = adminRes.data.map(fromDbPaymentRow);
      saveLocalPayments(mapped);
      return mapped;
    }
  } catch (e) {
    console.warn("fetchAquaSpacePayments fallback:", e);
  }

  if (supabase) {
    const { data, error } = await supabase
      .from("aqua_space_payments")
      .select("*")
      .order("date_paiement", { ascending: false });

    if (!error && data) {
      const mapped: AquaSpacePayment[] = data.map(fromDbPaymentRow);
      saveLocalPayments(mapped);
      return mapped;
    }
  }

  return getLocalPayments();
}

export async function createAquaSpacePayment(
  paymentData: Omit<AquaSpacePayment, "id">
): Promise<{ success: boolean; data?: AquaSpacePayment; error?: string }> {
  const payload = toDbPaymentPayload(paymentData);

  try {
    const { createAquaSpacePaymentAdmin } = await import("@/app/actions/club");
    const adminRes = await createAquaSpacePaymentAdmin(payload);
    if (adminRes.success && adminRes.data) {
      const created: AquaSpacePayment = fromDbPaymentRow(adminRes.data);
      const locals = getLocalPayments();
      saveLocalPayments([created, ...locals.filter(p => p.id !== created.id)]);
      return { success: true, data: created };
    }
    if (adminRes.error) {
      console.error("createAquaSpacePaymentAdmin error:", adminRes.error);
      return { success: false, error: adminRes.error };
    }
  } catch (e: any) {
    console.error("createAquaSpacePayment exception:", e);
    return { success: false, error: e?.message || "Erreur lors de l'enregistrement du paiement." };
  }

  return { success: false, error: "Impossible d'enregistrer le paiement dans la base de données." };
}

export async function deleteAquaSpacePayment(id: string): Promise<boolean> {
  try {
    const { deleteAquaSpacePaymentAdmin } = await import("@/app/actions/club");
    const adminRes = await deleteAquaSpacePaymentAdmin(id);
    if (adminRes.success) {
      const locals = getLocalPayments();
      saveLocalPayments(locals.filter(p => p.id !== id));
      return true;
    }
  } catch (e) {
    console.warn("deleteAquaSpacePaymentAdmin fallback:", e);
  }

  return false;
}
