"use server";

import { createClient } from "@supabase/supabase-js";
import { extractVarcharLimit, sanitizePayloadForVarcharLimit } from "@/lib/club/player-form";

const supabaseAdmin: any = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    )
  : null;

export async function insertPlayerAdmin(insertPayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  const calculateMaxId = async (): Promise<number> => {
    let maxId = 0;
    let from = 0;
    const step = 1000;
    while (true) {
      const { data: rows, error } = await supabaseAdmin
        .from("tblEtudiants")
        .select("EtudiantID")
        .range(from, from + step - 1);

      if (error || !rows || rows.length === 0) break;

      for (const r of rows) {
        const num = Number(r.EtudiantID);
        if (!isNaN(num) && num > maxId) {
          maxId = num;
        }
      }

      if (rows.length < step) break;
      from += step;
    }
    return maxId;
  };

  if (!insertPayload.EtudiantID) {
    const currentMax = await calculateMaxId();
    insertPayload.EtudiantID = currentMax > 0 ? currentMax + 1 : 1;
  }

  let attempts = 0;
  let lastError: any = null;

  while (attempts < 10) {
    attempts++;
    const { data, error } = await supabaseAdmin
      .from("tblEtudiants")
      .insert(insertPayload)
      .select("EtudiantID")
      .single();

    if (!error && data) {
      return { success: true, data };
    }

    lastError = error;

    // Duplicate key error handler (code 23505 or PK_tblEtudiant)
    if (error && (error.code === "23505" || error.message?.includes("PK_tblEtudiant") || error.message?.includes("duplicate key"))) {
      const freshMax = await calculateMaxId();
      insertPayload.EtudiantID = Math.max(Number(insertPayload.EtudiantID) + 1, freshMax + 1);
    } else if (error && extractVarcharLimit(error) !== null) {
      const limit = extractVarcharLimit(error)!;
      const { nextPayload, changed } = sanitizePayloadForVarcharLimit(insertPayload, limit);
      if (changed) {
        insertPayload = nextPayload;
      } else {
        break;
      }
    } else {
      // Non-duplicate error, break immediately
      break;
    }
  }

  return { success: false, error: lastError?.message || "Erreur lors de l'insertion." };
}

export async function updatePlayerAdmin(etudiantId: number | string | (number | string)[], updatePayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  let payload = { ...updatePayload };
  delete payload.Programme;
  delete payload.photoUrl;
  delete payload.photoIdentiteUrl;
  delete payload.carteIdentiteParentUrl;
  delete payload.acteNaissanceUrl;
  delete payload.fiche9eUrl;
  delete payload.carnetVaccinationUrl;
  delete payload.playerIds;

  // Prévention des incompatibilités de types PostgreSQL
  if (typeof payload.PaymentPlan === "string") {
    const num = payload.PaymentPlan.match(/\d+/)?.[0];
    payload.PaymentPlan = num ? parseInt(num, 10) : null;
  }
  if (typeof payload.DateNaissance === "string" && payload.DateNaissance.trim().length < 8) {
    payload.DateNaissance = null;
  }
  if ("EstAlumni" in payload && typeof payload.EstAlumni === "number") {
    payload.EstAlumni = payload.EstAlumni === 1;
  }

  const idList = Array.isArray(etudiantId) ? etudiantId : [etudiantId];
  const targetIds: number[] = [];
  const strIds: string[] = [];

  for (const rawId of idList) {
    const sId = String(rawId).trim();
    const nId = Number(sId.replace(/\D/g, ""));
    if (!isNaN(nId) && nId > 0) targetIds.push(nId);
    if (sId) strIds.push(sId);
  }

  if (targetIds.length === 0 && strIds.length === 0) {
    return { success: false, error: "Identifiant étudiant invalide" };
  }

  const runUpdate = async (p: any) => {
    let q = supabaseAdmin.from("tblEtudiants").update(p);
    if (targetIds.length > 0) {
      q = q.in("EtudiantID", targetIds);
    } else {
      q = q.in("EtudiantID", strIds);
    }
    return await q;
  };

  // Attempt 1: Full payload
  let { data, error } = await runUpdate(payload);
  if (!error) return { success: true, data };

  // Attempt 1b: Handle PostgreSQL VARCHAR length overflow (22001) without dropping existing data
  let varcharRetries = 0;
  while (error && varcharRetries < 3 && extractVarcharLimit(error) !== null) {
    varcharRetries++;
    const limit = extractVarcharLimit(error)!;
    const { nextPayload, changed } = sanitizePayloadForVarcharLimit(payload, limit);
    if (!changed) break;
    payload = nextPayload;
    const retryVarchar = await runUpdate(payload);
    if (!retryVarchar.error) return { success: true, data: retryVarchar.data };
    error = retryVarchar.error;
  }

  // Attempt 2: Toggle EstAlumni representation only if not a varchar length error
  if (error && "EstAlumni" in payload && (error.code === "22P02" || error.code === "42804" || error.message?.toLowerCase().includes("boolean") || error.message?.toLowerCase().includes("estalumni"))) {
    payload.EstAlumni = typeof payload.EstAlumni === "boolean" 
      ? (payload.EstAlumni ? 1 : 0) 
      : (payload.EstAlumni === 1);
    const res2 = await runUpdate(payload);
    if (!res2.error) return { success: true, data: res2.data };
    error = res2.error;
  }

  // Attempt 3: Gestion des erreurs de syntaxe PostgreSQL (22P02, 22007)
  if (error && (error.code === "22P02" || error.message?.includes("integer") || error.message?.includes("PaymentPlan"))) {
    delete payload.PaymentPlan;
    const resType = await runUpdate(payload);
    if (!resType.error) return { success: true, data: resType.data };
    error = resType.error;
  }

  if (error && (error.code === "22007" || error.message?.includes("date") || error.message?.includes("timestamp"))) {
    delete payload.DateNaissance;
    const resDate = await runUpdate(payload);
    if (!resDate.error) return { success: true, data: resDate.data };
    error = resDate.error;
  }

  // Attempt 4: If a specific column is missing from schema cache, strip only that column and retry
  let retries = 0;
  while (error && retries < 5 && (error.code === "PGRST204" || error.message?.includes("Could not find the") || error.message?.includes("column"))) {
    retries++;
    const colMatch = error.message?.match(/Could not find the '([^']+)' column/i);
    if (colMatch && colMatch[1] && colMatch[1] in payload) {
      delete payload[colMatch[1]];
      const retryRes = await runUpdate(payload);
      if (!retryRes.error) return { success: true, data: retryRes.data };
      error = retryRes.error;
    } else {
      break;
    }
  }

  return { success: false, error: error?.message || "Erreur de mise à jour" };
}

export async function upsertPlayerStatusAdmin(etudiantId: number | string | (number | string)[], status: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  
  const idList = Array.isArray(etudiantId) ? etudiantId : [etudiantId];
  const normalizedStatus = (status || "").trim();

  for (const rawId of idList) {
    const numId = Number(String(rawId).replace(/\D/g, ""));
    if (isNaN(numId) || numId <= 0) continue;

    const finalSt = (!normalizedStatus || normalizedStatus.toLowerCase() === "normal" || normalizedStatus.toLowerCase() === "aucun" || normalizedStatus.toLowerCase() === "standard")
      ? "Normal"
      : normalizedStatus;

    const { error } = await supabaseAdmin
      .from('player_status')
      .upsert({ 
        player_id: numId, 
        status: finalSt,
        updated_at: new Date().toISOString()
      }, { onConflict: 'player_id' });

    if (error) {
      console.warn(`Erreur upsert player_status pour ${numId}:`, error);
    }
  }

  return { success: true };
}

export async function updatePlayerSpecialStatusAdmin(
  etudiantId: number | string | (number | string)[],
  status: string
) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  const idList = Array.isArray(etudiantId) ? etudiantId : [etudiantId];
  const targetIds: number[] = [];
  for (const rawId of idList) {
    const numId = Number(String(rawId).replace(/\D/g, ""));
    if (!isNaN(numId) && numId > 0) targetIds.push(numId);
  }

  if (targetIds.length === 0) {
    return { success: false, error: "Identifiant joueur invalide." };
  }

  const normalizedStatus = (status || "").trim();
  const finalSt =
    !normalizedStatus ||
    normalizedStatus.toLowerCase() === "normal" ||
    normalizedStatus.toLowerCase() === "aucun" ||
    normalizedStatus.toLowerCase() === "standard"
      ? "Normal"
      : normalizedStatus;

  let allIds = [...targetIds];
  if (targetIds.length === 1) {
    try {
      const { data: currentStudent } = await supabaseAdmin
        .from("tblEtudiants")
        .select("Nom, Prenom")
        .eq("EtudiantID", targetIds[0])
        .maybeSingle();

      if (currentStudent?.Nom && currentStudent?.Prenom) {
        const { data: duplicates } = await supabaseAdmin
          .from("tblEtudiants")
          .select("EtudiantID")
          .ilike("Nom", currentStudent.Nom.trim())
          .ilike("Prenom", currentStudent.Prenom.trim());

        if (duplicates && duplicates.length > 0) {
          allIds = Array.from(
            new Set([
              ...allIds,
              ...duplicates.map((d: any) => Number(d.EtudiantID)).filter((n: number) => !isNaN(n) && n > 0),
            ])
          );
        }
      }
    } catch {
      // Ignore duplicate lookup errors
    }
  }

  let statusTableOk = false;
  let lastError: string | null = null;

  for (const numId of allIds) {
    const { error } = await supabaseAdmin
      .from("player_status")
      .upsert(
        {
          player_id: numId,
          status: finalSt,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "player_id" }
      );
    if (!error) {
      statusTableOk = true;
    } else {
      lastError = error.message;
    }
  }

  const { error: etudiantError } = await supabaseAdmin
    .from("tblEtudiants")
    .update({ StatutJoueur: finalSt })
    .in("EtudiantID", allIds);

  if (etudiantError) {
    lastError = etudiantError.message;
  }

  if (statusTableOk || !etudiantError) {
    return { success: true, status: finalSt };
  }

  return { success: false, error: lastError || "Erreur lors de la mise à jour du statut." };
}

export async function softDeletePlayerAdmin(etudiantId: number) {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  // First, fetch the email before deleting to revert site_messages
  const { data: playerInfo } = await supabaseAdmin
    .from("tblEtudiants")
    .select("Email")
    .eq("EtudiantID", etudiantId)
    .single();

  const { error } = await supabaseAdmin
    .from("tblEtudiants")
    .delete()
    .eq("EtudiantID", etudiantId);

  if (error) {
    return { success: false, error: error.message };
  }
  
  // Revert site_messages from "enrolled" to "resolved" (LU)
  if (playerInfo?.Email) {
    await supabaseAdmin
      .from("site_messages")
      .update({ status: "resolved" })
      .eq("email", playerInfo.Email)
      .eq("status", "enrolled");
  }

  return { success: true };
}
export async function getEmployeesAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblEmployes")
    .select("*")
    .order("EmployeId", { ascending: true });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function insertEmployeeAdmin(insertPayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblEmployes")
    .insert(insertPayload)
    .select("EmployeId")
    .single();

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true, data };
}

export async function updateEmployeeAdmin(employeeId: number | string, updatePayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const numericId = typeof employeeId === "number" ? employeeId : parseInt(String(employeeId).replace(/\D/g, ""), 10);
  const targetId = isNaN(numericId) ? employeeId : numericId;

  const { data, error } = await supabaseAdmin
    .from("tblEmployes")
    .update(updatePayload)
    .eq("EmployeId", targetId)
    .select("EmployeId")
    .single();

  if (error) {
    return { success: false, error: error.message };
  }

  // Synchroniser automatiquement le nom, prénom et la fonction dans tblPayroll
  if (updatePayload.Nom !== undefined || updatePayload.Prenom !== undefined || updatePayload.Fonction !== undefined) {
    const payrollUpdates: any = {};
    if (updatePayload.Nom !== undefined) payrollUpdates.EmployeNom = updatePayload.Nom;
    if (updatePayload.Prenom !== undefined) payrollUpdates.EmployePrenom = updatePayload.Prenom;
    if (updatePayload.Fonction !== undefined) payrollUpdates.Fonction = updatePayload.Fonction;

    const strTargetId = String(targetId);
    const numTargetId = typeof targetId === "number" ? targetId : parseInt(strTargetId, 10);

    await supabaseAdmin
      .from("tblPayroll")
      .update(payrollUpdates)
      .or(`EmployeId.eq.${numTargetId},EmployeId.eq.${strTargetId}`);
  }

  return { success: true, data };
}

export async function softDeleteEmployeeAdmin(employeeId: number | string) {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  const strId = String(employeeId).trim();
  const numId = Number(strId.replace(/\D/g, ""));
  const targetId = !isNaN(numId) && numId > 0 ? numId : strId;

  let res = await supabaseAdmin
    .from("tblEmployes")
    .update({ Desactive: 1 })
    .or(`EmployeId.eq.${targetId},EmployeId.eq.${strId}`);

  if (res.error) {
    res = await supabaseAdmin
      .from("tblEmployes")
      .update({ Desactive: true })
      .or(`EmployeId.eq.${targetId},EmployeId.eq.${strId}`);
  }

  if (res.error) {
    return { success: false, error: res.error.message };
  }
  return { success: true };
}

export async function updateParentAdmin(playerIds: (number | string)[], updatePayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const numericIds = playerIds.map(id => typeof id === "number" ? id : parseInt(String(id).replace(/\D/g, ""), 10)).filter(id => !isNaN(id));

  const { error } = await supabaseAdmin
    .from("tblEtudiants")
    .update(updatePayload)
    .in("EtudiantID", numericIds);

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

export async function deleteParentAdmin(playerIds: (number | string)[]) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const numericIds = playerIds.map(id => typeof id === "number" ? id : parseInt(String(id).replace(/\D/g, ""), 10)).filter(id => !isNaN(id));

  const { error } = await supabaseAdmin
    .from("tblEtudiants")
    .update({
      NomParent: null,
      PrenomParent: null,
      TelephoneParent: null,
      EmailParent: null,
      LienParente: null,
    })
    .in("EtudiantID", numericIds);

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

export async function fetchProgrammesAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("programmes_match")
    .select("*")
    .order("date_programme", { ascending: false });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function createProgrammeAdmin(payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin.from("programmes_match").insert([payload]).select().single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function updateProgrammeAdmin(id: string, updates: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin.from("programmes_match").update(updates).eq("id", id).select().single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function deleteProgrammeAdmin(id: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin.from("programmes_match").delete().eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function insertPaymentAdmin(paymentPayload: Record<string, any>) {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  const payload = {
    FactureId: 0,
    Annule: 0,
    ...paymentPayload,
  };

  try {
    const { data, error } = await supabaseAdmin
      .from("tblPaiements")
      .insert(payload)
      .select("Id")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error?.message || "Impossible d’enregistrer le paiement." };
  }
}

export async function insertInvoiceAdmin(invoicePayload: Record<string, any>) {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  try {
    const { data, error } = await supabaseAdmin
      .from("tblFacture")
      .insert(invoicePayload)
      .select("Id")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error?.message || "Impossible d’enregistrer la facture." };
  }
}

export async function getSiteStatus() {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  try {
    const { data, error } = await supabaseAdmin
      .from("site_status")
      .select("inscriptions_ouvertes, detections_ouvertes")
      .eq("id", 1)
      .single();

    if (error) throw error;
    return { success: true, status: data };
  } catch (error: any) {
    return { 
      success: false, 
      error: error.message, 
      status: { inscriptions_ouvertes: true, detections_ouvertes: true } 
    };
  }
}

export async function updateSiteStatus(field: "inscriptions_ouvertes" | "detections_ouvertes", isOpen: boolean) {
  if (!supabaseAdmin) {
    return { success: false, error: "Service role Supabase indisponible." };
  }

  try {
    const { error } = await supabaseAdmin
      .from("site_status")
      .update({ 
        [field]: isOpen,
        updated_at: new Date().toISOString()
      })
      .eq("id", 1);

    if (error) throw error;
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getRubriquesAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblRubriques")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function insertRubriqueAdmin(payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("tblRubriques")
    .insert([payload]);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updateRubriqueAdmin(id: string, payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("tblRubriques")
    .update(payload)
    .eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteRubriqueAdmin(id: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("tblRubriques")
    .delete()
    .eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchCoachesAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblCoachs")
    .select("*")
    .order("nom", { ascending: true });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function createCoachAdmin(payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblCoachs")
    .insert([payload])
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function updateCoachAdmin(id: string, payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("tblCoachs")
    .update(payload)
    .eq("id", id)
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function deleteCoachAdmin(id: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("tblCoachs")
    .delete()
    .eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function getSiteMessagesAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  let allData: any[] = [];
  let from = 0;
  const step = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("site_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + step - 1);

    if (error) break;
    if (data && data.length > 0) {
      allData = [...allData, ...data];
      if (data.length < step) break;
      from += step;
    } else {
      break;
    }
  }
  return { success: true, data: allData };
}

export async function getDetectionRegistrationsAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  let allData: any[] = [];
  let from = 0;
  const step = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("detection_registrations")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + step - 1);

    if (error) break;
    if (data && data.length > 0) {
      allData = [...allData, ...data];
      if (data.length < step) break;
      from += step;
    } else {
      break;
    }
  }
  return { success: true, data: allData };
}

export async function getPaiementsAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  let allData: any[] = [];
  let from = 0;
  const step = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from("tblPaiements")
      .select("*")
      .order("Id", { ascending: false })
      .range(from, from + step - 1);

    if (error) break;
    if (data && data.length > 0) {
      allData = [...allData, ...data];
      if (data.length < step) break;
      from += step;
    } else {
      break;
    }
  }
  return { success: true, data: allData };
}

export async function insertPayrollAdmin(insertPayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  try {
    const calculateMaxId = async (): Promise<number> => {
      const { data, error } = await supabaseAdmin
        .from("tblPayroll")
        .select("Id")
        .order("Id", { ascending: false })
        .limit(1);
      if (!error && data && data.length > 0) {
        const num = Number(data[0].Id);
        return !isNaN(num) ? num : 0;
      }
      return 0;
    };

    if (!insertPayload.Id) {
      const maxId = await calculateMaxId();
      if (maxId > 0) {
        insertPayload.Id = maxId + 1;
      }
    }

    let { data, error } = await supabaseAdmin
      .from("tblPayroll")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error) {
      const payloadCopy = { ...insertPayload };
      const optionalCols = [
        "PrelevementSnowizz", "Ajustement", "TaxeIRI", "TaxeCFGDCT",
        "TaxeCAS", "TaxeFDU", "TaxeONA", "VacancesPayees", "CongeSansSolde",
        "CumulPaiements", "PrelevementPourcentage", "PrelevementMontant",
        "PrelevementAvance", "PrelevementType", "TypeSalaire", "NombreSeances",
        "TauxParSeance", "Devise", "PieceJointe"
      ];
      for (const col of optionalCols) {
        delete payloadCopy[col];
      }
      const retry = await supabaseAdmin
        .from("tblPayroll")
        .insert(payloadCopy)
        .select("*")
        .single();
      if (!retry.error) {
        return { success: true, data: retry.data || { Id: insertPayload.Id } };
      }
      return { success: false, error: error.message || String(error) };
    }
    return { success: true, data: data || { Id: insertPayload.Id } };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function updatePayrollAdmin(id: string, updatePayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  try {
    let { data, error } = await supabaseAdmin
      .from("tblPayroll")
      .update(updatePayload)
      .eq("Id", parseInt(id, 10))
      .select("*");

    if (error) {
      const payloadCopy = { ...updatePayload };
      const optionalCols = [
        "PrelevementSnowizz", "Ajustement", "TaxeIRI", "TaxeCFGDCT",
        "TaxeCAS", "TaxeFDU", "TaxeONA", "VacancesPayees", "CongeSansSolde",
        "CumulPaiements", "PrelevementPourcentage", "PrelevementMontant",
        "PrelevementAvance", "PrelevementType", "TypeSalaire", "NombreSeances",
        "TauxParSeance", "Devise", "PieceJointe"
      ];
      for (const col of optionalCols) {
        delete payloadCopy[col];
      }
      const retry = await supabaseAdmin
        .from("tblPayroll")
        .update(payloadCopy)
        .eq("Id", parseInt(id, 10))
        .select("*");
      if (!retry.error) {
        return { success: true, data: retry.data };
      }
      return { success: false, error: error.message || String(error) };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function deletePayrollAdmin(id: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  try {
    const { error } = await supabaseAdmin
      .from("tblPayroll")
      .delete()
      .eq("Id", parseInt(id, 10));
    if (error) return { success: false, error: error.message || String(error) };
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function getSystemStatsAction() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  const tables = [
    { key: "joueurs", table: "tblEtudiants", label: "Joueurs" },
    { key: "statuts_speciaux", table: "player_status", label: "Statuts Spéciaux" },
    { key: "paiements", table: "tblPaiements", label: "Paiements" },
    { key: "factures", table: "tblFacture", label: "Factures" },
    { key: "inscriptions", table: "tblInscriptions", label: "Inscriptions" },
    { key: "sessions", table: "tblSessions", label: "Sessions / Saisons" },
    { key: "employes", table: "tblEmployes", label: "Employés" },
    { key: "payroll", table: "tblPayroll", label: "Fiches de paie" },
    { key: "rubriques", table: "tblRubriques", label: "Rubriques tarifaires" },
    { key: "effectifs", table: "tblEffectifs", label: "Effectifs / Matchs" },
    { key: "evenements", table: "tblEvenements", label: "Événements" },
    { key: "demandes", table: "player_registrations", label: "Demandes d'inscription" },
    { key: "detections", table: "detection_registrations", label: "Demandes de détection" },
    { key: "profils", table: "profiles", label: "Comptes d'accès" },
    { key: "alumni", table: "tblAlumni", label: "Alumni" },
    { key: "parents", table: "tblParents", label: "Parents" },
    { key: "staff", table: "tblStaff", label: "Staff" },
    { key: "coachs", table: "tblCoaches", label: "Coachs" },
    { key: "programmes", table: "tblProgrammes", label: "Programmes" },
    { key: "presences", table: "tblPresences", label: "Présences" },
  ];

  const counts: Record<string, { label: string; count: number; table: string }> = {};
  let total = 0;

  await Promise.all(
    tables.map(async (t) => {
      try {
        let { count, error } = await supabaseAdmin
          .from(t.table)
          .select("*", { count: "exact", head: true });
        
        // Fallback for tables with singular/plural variants
        if ((error || count === null) && t.table === "tblPaiements") {
          const fallback = await supabaseAdmin.from("tblPaiement").select("*", { count: "exact", head: true });
          if (!fallback.error && fallback.count !== null) {
            count = fallback.count;
            error = null;
          }
        }

        const countVal = (!error && count !== null) ? count : 0;
        counts[t.key] = { label: t.label, count: countVal, table: t.table };
        total += countVal;
      } catch {
        counts[t.key] = { label: t.label, count: 0, table: t.table };
      }
    })
  );

  return { success: true, counts, total };
}

export async function exportFullSystemBackupAction(userEmail?: string) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  const tableList = [
    "tblEtudiants",
    "player_status",
    "tblPaiements",
    "tblFacture",
    "tblInscriptions",
    "tblSessions",
    "tblEmployes",
    "tblPayroll",
    "tblRubriques",
    "tblEffectifs",
    "tblEvenements",
    "player_registrations",
    "detection_registrations",
    "profiles",
    "tblAlumni",
    "tblParents",
    "tblStaff",
    "tblCoaches",
    "tblProgrammes",
    "tblPresences"
  ];

  const fetchTableData = async (tableName: string) => {
    const pageSize = 1000;
    let from = 0;
    const allRows: any[] = [];
    while (true) {
      try {
        let { data, error } = await supabaseAdmin
          .from(tableName)
          .select("*")
          .range(from, from + pageSize - 1);

        // Fallback if table name is tblPaiement without s
        if (error && tableName === "tblPaiements") {
          const fallback = await supabaseAdmin.from("tblPaiement").select("*").range(from, from + pageSize - 1);
          if (!fallback.error) {
            data = fallback.data;
            error = null;
          }
        }

        if (error) {
          console.warn(`[Backup] Note sur la table ${tableName}:`, error.message);
          break;
        }
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      } catch (err: any) {
        console.warn(`[Backup] Erreur lors de l'extraction de ${tableName}:`, err?.message);
        break;
      }
    }
    return allRows;
  };

  try {
    const backupData: Record<string, any[]> = {};
    const summary: Record<string, number> = {};
    let totalRecords = 0;

    for (const table of tableList) {
      const rows = await fetchTableData(table);
      backupData[table] = rows;
      summary[table] = rows.length;
      totalRecords += rows.length;
    }

    const payload = {
      metadata: {
        appName: "FC TORO Management System",
        version: "2.0",
        timestamp: new Date().toISOString(),
        exportedBy: userEmail || "Superadmin",
        totalRecords,
        tablesCount: tableList.length,
        summary,
      },
      data: backupData,
    };

    return { success: true, payload };
  } catch (error: any) {
    console.error("[Backup] Erreur globale export:", error);
    return { success: false, error: error?.message || "Erreur lors de l'exportation du backup." };
  }
}

export async function restoreFullSystemBackupAction(backupPayload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };

  if (!backupPayload || !backupPayload.data || typeof backupPayload.data !== "object") {
    return { success: false, error: "Fichier de sauvegarde invalide ou corrompu." };
  }

  const { data: tablesData } = backupPayload;
  const restorationReport: Record<string, { total: number; restored: number; error?: string }> = {};

  // Table order for foreign keys safety
  const orderedTables = [
    "profiles",
    "tblRubriques",
    "tblSessions",
    "tblParents",
    "tblStaff",
    "tblEmployes",
    "tblCoaches",
    "tblEtudiants",
    "player_status",
    "tblInscriptions",
    "tblPaiements",
    "tblPaiement",
    "tblFacture",
    "tblPayroll",
    "tblAlumni",
    "tblEvenements",
    "tblEffectifs",
    "tblProgrammes",
    "player_registrations",
    "detection_registrations",
    "tblPresences"
  ];

  for (const tableName of orderedTables) {
    const rows = tablesData[tableName];
    if (!Array.isArray(rows) || rows.length === 0) {
      restorationReport[tableName] = { total: 0, restored: 0 };
      continue;
    }

    const batchSize = 100;
    let restoredCount = 0;
    let tableError: string | undefined;

    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      try {
        const { error } = await supabaseAdmin
          .from(tableName)
          .upsert(batch, { ignoreDuplicates: false });

        if (error) {
          // If upsert fails, attempt sequential insert ignoring errors
          tableError = error.message;
          for (const item of batch) {
            try {
              const { error: singleErr } = await supabaseAdmin
                .from(tableName)
                .upsert(item);
              if (!singleErr) restoredCount++;
            } catch {}
          }
        } else {
          restoredCount += batch.length;
        }
      } catch (batchErr: any) {
        tableError = batchErr?.message;
      }
    }

    restorationReport[tableName] = {
      total: rows.length,
      restored: restoredCount,
      error: tableError,
    };
  }

  return {
    success: true,
    report: restorationReport,
    timestamp: new Date().toISOString(),
  };
}

// --- AQUA SPACE SERVER ACTIONS ---

export async function fetchAquaSpaceMembersAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("aqua_space_members")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function createAquaSpaceMemberAdmin(payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("aqua_space_members")
    .insert([payload])
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function updateAquaSpaceMemberAdmin(id: string | number, updates: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("aqua_space_members")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function deleteAquaSpaceMemberAdmin(id: string | number) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("aqua_space_members")
    .delete()
    .eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchAquaSpacePaymentsAdmin() {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("aqua_space_payments")
    .select("*")
    .order("date_paiement", { ascending: false });
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function createAquaSpacePaymentAdmin(payload: any) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { data, error } = await supabaseAdmin
    .from("aqua_space_payments")
    .insert([payload])
    .select()
    .single();
  if (error) return { success: false, error: error.message };
  return { success: true, data };
}

export async function deleteAquaSpacePaymentAdmin(id: string | number) {
  if (!supabaseAdmin) return { success: false, error: "Service role Supabase indisponible." };
  const { error } = await supabaseAdmin
    .from("aqua_space_payments")
    .delete()
    .eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}



