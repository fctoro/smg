"use client";

import { getSeasonCode, generatePlayerMatricule, getCurrentSeason } from "@/lib/club/season";
import { getCategoryFromBirthDate } from "@/lib/club/metrics";
import { cleanCommentIdentifie } from "@/lib/club/player-form";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import {
  mockAlumni,
  mockEmployees,
  mockEvents,
  mockParents,
  mockPayments,
  mockPlayers,
  mockStaff,
} from "@/data/club/mock-data";
import {
  Alumni,
  ClubEvent,
  Employee,
  Parent,
  Payment,
  PaymentMethod,
  PaymentStatus,
  Player,
  PlayerStatus,
  StaffMember,
  Invoice,
  PayrollRecord,
  PricingItem,
} from "@/types/club";
import { supabase } from "@/lib/supabaseClient";
import { groupParentsByFamily } from "@/lib/club/parents";
import {
  fetchRubriquesFromSupabase,
  addRubriqueToSupabase,
  updateRubriqueInSupabase,
  deleteRubriqueInSupabase,
  DEFAULT_PRICING_ITEMS,
} from "@/lib/club/supabase-crud";
import { getPaiementsAdmin } from "@/app/actions/club";

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

interface ClubDataContextValue {
  players: Player[];
  setPlayers: SetState<Player[]>;
  parents: Parent[];
  setParents: SetState<Parent[]>;
  employees: Employee[];
  setEmployees: SetState<Employee[]>;
  staff: StaffMember[];
  setStaff: SetState<StaffMember[]>;
  alumni: Alumni[];
  setAlumni: SetState<Alumni[]>;
  events: ClubEvent[];
  setEvents: SetState<ClubEvent[]>;
  payments: Payment[];
  setPayments: SetState<Payment[]>;
  invoices: Invoice[];
  setInvoices: SetState<Invoice[]>;
  payrollRecords: PayrollRecord[];
  setPayrollRecords: SetState<PayrollRecord[]>;
  rubriques: PricingItem[];
  setRubriques: SetState<PricingItem[]>;
  refreshRubriques: () => Promise<PricingItem[] | undefined>;
  addRubrique: (data: Omit<PricingItem, "id"> & { id?: string }) => Promise<PricingItem>;
  updateRubrique: (id: string, data: Partial<PricingItem>) => Promise<void>;
  deleteRubrique: (id: string) => Promise<void>;
  hydrated: boolean;
}

const ClubDataContext = createContext<ClubDataContextValue | null>(null);

const STORAGE_KEYS = {
  players: "club-data-players-v1",
  parents: "club-data-parents-v1",
  employees: "club-data-employees-v1",
  staff: "club-data-staff-v1",
  alumni: "club-data-alumni-v1",
  events: "club-data-events-v1",
  payments: "club-data-payments-v1",
  invoices: "club-data-invoices-v1",
  payrollRecords: "club-data-payroll-v3",
};

const parseStoredArray = <T,>(value: string | null, fallback: T[]): T[] => {
  if (!value) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(value) as T[];
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const safeSetItem = (key: string, value: any) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`LocalStorage error for key "${key}":`, err);
  }
};

const generateMockPayrollRecords = (empList: any[]): PayrollRecord[] => {
  const records: PayrollRecord[] = [];
  const startYear = 2024;
  const now = new Date();
  const currentYearActual = now.getFullYear() || 2026;
  const currentMonthActual = now.getMonth() + 1; // 7 for July

  const years = Array.from({ length: currentYearActual - startYear + 1 }, (_, i) => currentYearActual - i);

  years.forEach((yearNum) => {
    const yearStr = String(yearNum);
    // For past years: months 1..12. For current year: only up to current month (1..currentMonthActual)
    const maxMonth = yearNum === currentYearActual ? currentMonthActual : 12;

    for (let m = 1; m <= maxMonth; m++) {
      const monthStr = String(m).padStart(2, "0");
      const mIdx = m;

      (empList || []).forEach((emp: any, index: number) => {
        const baseSalary = emp.salaire || emp.Salaire || 400 + (index % 5) * 120;
        const bonus = (index + mIdx) % 3 === 0 ? 50 : 0;
        const prelevementPourcentage = 2;
        const prelevementMontant = Math.round(baseSalary * prelevementPourcentage) / 100;
        const deductions = 25 + prelevementMontant;
        const net = baseSalary + bonus - deductions;
        const mKey = `${yearStr}-${monthStr}`;

        const isCurrentMonth = yearNum === currentYearActual && m === currentMonthActual;
        const isPending = isCurrentMonth && index % 4 === 0;

        const empDevise: "US" | "HTG" = emp.devise || emp.Devise || (baseSalary >= 1000 ? "HTG" : "US");

        records.push({
          id: `pay-${emp.id || emp.EmployeId}-${mKey}`,
          employeId: String(emp.id || emp.EmployeId),
          employeNom: emp.nom || emp.Nom || "Nom",
          employePrenom: emp.prenom || emp.Prenom || "Prénom",
          fonction: emp.fonction || emp.Fonction || emp.role || emp.Profession || "Employé FC Toro",
          mois: mKey,
          salaireBase: baseSalary,
          typeSalaire: "fixe",
          bonus: bonus,
          deductions: deductions,
          prelevementPourcentage,
          prelevementMontant,
          vacancesPayees: 0,
          congeSansSolde: 0,
          cumulPaiements: net,
          netAPayer: net,
          devise: empDevise,
          statut: isPending ? "en_attente" : "paye",
          datePaiement: isPending ? undefined : `${mKey}-25`,
          modePaiement: index % 2 === 0 ? "virement" : "especes",
          notes: `Salaire mensuel (${mKey})`,
        });
      });
    }
  });
  return records;
};

export const ClubDataProvider = ({ children }: { children: React.ReactNode }) => {
  const [players, setPlayers] = useState<Player[]>([]);
  const [parents, setParents] = useState<Parent[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  // alumni is derived from players
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payrollRecords, setPayrollRecords] = useState<PayrollRecord[]>([]);
  const [rubriques, setRubriques] = useState<PricingItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const item = window.localStorage.getItem("club-data-rubriques-v1");
        if (item) {
          const parsed = JSON.parse(item);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (err) {
        console.warn("Rubriques initial cache parse error:", err);
      }
    }
    return DEFAULT_PRICING_ITEMS;
  });
  const [hydrated, setHydrated] = useState(false);

  const refreshRubriques = useCallback(async () => {
    try {
      const loadedRubriques = await fetchRubriquesFromSupabase();
      if (loadedRubriques && loadedRubriques.length > 0) {
        setRubriques(loadedRubriques);
        safeSetItem("club-data-rubriques-v1", loadedRubriques);
      }
      return loadedRubriques;
    } catch (err) {
      console.warn("Erreur chargement rapide des rubriques :", err);
    }
  }, []);

  useEffect(() => {
    refreshRubriques();
  }, [refreshRubriques]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const fetchData = async () => {
      try {
        // Fonction pour paginer et récupérer toutes les lignes d'une table (contourne la limite de 1000 de Supabase)
        const fetchAll = async (table: string) => {
          let allData: any[] = [];
          let from = 0;
          const step = 1000;
          while (true) {
            const { data, error } = await supabase.from(table).select("*").range(from, from + step - 1);
            if (error) {
              console.warn(`Information ${table}:`, error.message || error);
              break;
            }
            if (data && data.length > 0) {
              allData = [...allData, ...data];
              if (data.length < step) break; // Fin des résultats
              from += step;
            } else {
              break;
            }
          }
          return allData;
        };

          const fetchPaiements = async () => {
            try {
              const res = await getPaiementsAdmin();
              if (res.success && res.data && res.data.length > 0) return res.data;
            } catch (e) {
              console.warn("getPaiementsAdmin fallback error:", e);
            }
            return fetchAll("tblPaiements");
          };

          const [etudiantsData, paiementsData, inscriptionsData, sessionsData, facturesData, employesData, evenementsData, payrollData, playerStatusData] = await Promise.all([
            fetchAll("tblEtudiants"),
            fetchPaiements(),
            fetchAll("tblInscriptions"),
            fetchAll("tblSessions"),
            fetchAll("tblFacture"),
            fetchAll("tblEmployes"),
            fetchAll("tblEvenements").catch(() => []),
            fetchAll("tblPayroll").catch(() => []),
            fetchAll("player_status").catch(() => [])
          ]);

        console.log("[DEBUG ClubDataContext] etudiantsData length:", etudiantsData?.length);

        const sessionsMap = new Map();
        const studentToPrimaryIdMap = new Map<string, string>();
        if (sessionsData && sessionsData.length > 0) {
          sessionsData.forEach((s: any) => {
            if (s.Session && s.Session.trim() !== "") {
              sessionsMap.set(s.SessionId, s.Session.trim());
            } else if (s.DateDebut && s.DateFin) {
              const startYear = new Date(s.DateDebut).getFullYear();
              const endYear = new Date(s.DateFin).getFullYear();
              
              let seasonLabel = "";
              if (startYear === endYear) {
                const month = new Date(s.DateDebut).getMonth() + 1;
                if (month >= 7) {
                  seasonLabel = `${startYear}-${startYear + 1}`;
                } else {
                  seasonLabel = `${startYear - 1}-${startYear}`;
                }
              } else {
                seasonLabel = `${startYear}-${endYear}`;
              }
              
              sessionsMap.set(s.SessionId, seasonLabel);
            } else {
               sessionsMap.set(s.SessionId, "");
            }
          });
        }

        if (etudiantsData && etudiantsData.length > 0) {
          const paiements = paiementsData || [];
          const inscriptions = inscriptionsData || [];
          
          // Créer un Map des statuts depuis player_status
          const playerStatusMap = new Map<string, string>();
          if (playerStatusData && playerStatusData.length > 0) {
            playerStatusData.forEach((ps: any) => {
              playerStatusMap.set(String(ps.player_id), ps.status);
            });
          }
          
          // Filtrage global des étudiants invalides ("x", "xx", sans nom, sponsors)
          const validEtudiants = etudiantsData.filter((d: any) => {
            const nom = (d.Nom || "").toLowerCase().trim();
            const prenom = (d.Prenom || "").toLowerCase().trim();
            
            if (!nom) return false; // Pas de nom = invalide
            if (nom.includes("eugene") && prenom.includes("kensly")) return false;
            if (nom.includes("kensly") && prenom.includes("eugene")) return false;
            if (d.IsDeleted === 1 || d.IsDeleted === true || String(d.IsDeleted).toLowerCase() === "true") return false;
            if (nom.includes("sponsor")) return false; // Exclusion des sponsors
            if (/^x+$/i.test(nom)) return false; // Exclusion de "x", "xx", "xxx"...
            if (nom === "test") return false;
            if (/^x+$/i.test(prenom)) return false; // Exclusion si le prénom est juste "x" ou "xx"

            return true;
          });
          
          console.log("[DEBUG ClubDataContext] validEtudiants length:", validEtudiants?.length);

          // Regroupement et déduplication des joueurs par nom et prénom
          const nameGroups = new Map<string, any[]>();
          validEtudiants.forEach((d: any) => {
            const normNom = (d.Nom || "").trim().toLowerCase().replace(/\s+/g, " ");
            const normPrenom = (d.Prenom || "").trim().toLowerCase().replace(/\s+/g, " ");
            
            // Si le prénom est manquant, trop court (<2 lettres) ou identique au nom, ne pas fusionner pour éviter d'écraser des frères ou personnes distinctes
            let key = `${normNom}_${normPrenom}`;
            if (!normPrenom || normPrenom.length < 2 || normNom === normPrenom) {
              key = `id_${d.EtudiantID}`;
            }
            
            if (!nameGroups.has(key)) {
              nameGroups.set(key, []);
            }
            nameGroups.get(key)!.push(d);
          });

          const fetchedPlayers: Player[] = [];

          nameGroups.forEach((group) => {
            // Trier le groupe pour trouver l'entrée d'origine (la première inscription / création)
            const sortedGroup = [...group].sort((a, b) => {
              const dateA = a.DtCreation ? new Date(a.DtCreation).getTime() : Infinity;
              const dateB = b.DtCreation ? new Date(b.DtCreation).getTime() : Infinity;
              if (dateA !== dateB && !isNaN(dateA) && !isNaN(dateB)) {
                return dateA - dateB;
              }
              const idA = Number(a.EtudiantID) || 0;
              const idB = Number(b.EtudiantID) || 0;
              return idA - idB;
            });

            // Priorité à l'entrée possédant explicitement une saison initiale "2022-2023" ou la plus ancienne
            const recordWithSeason2223 = sortedGroup.find(g => g.Saison && String(g.Saison).includes("2022-2023"));
            const primaryRecord = recordWithSeason2223 || sortedGroup[0];
            const primaryId = String(primaryRecord.EtudiantID);

            // Récupérer tous les IDs liés à cette même personne et les mapper vers primaryId
            const allGroupIds = group.map((g) => g.EtudiantID);
            allGroupIds.forEach((gid) => {
              studentToPrimaryIdMap.set(String(gid), primaryId);
            });

            // Agrégation de tous les paiements des doublons
            const studentPayments = paiements.filter((p: any) => allGroupIds.includes(p.EtudiantId));
            // On isole strictement les cotisations de saison des programmes spécifiques (ex: Coupe Vertière, tournois, camps)
            const seasonPayments = studentPayments.filter((p: any) => !(p.Remarque || p.remarque || p.Description || "").includes("[PROGRAMME:"));
            // On additionne uniquement les montants USD (MntPayeUS) des cotisations de saison
            const totalPaid = seasonPayments.reduce((sum: number, p: any) => sum + (Number(p.MntPayeUS) || 0), 0);

            // Date de versement la plus récente pour la cotisation de saison
            const seasonDates: string[] = [];
            seasonPayments.forEach((p: any) => {
              if (p.DateTransact) seasonDates.push(p.DateTransact.split("T")[0]);
              const rem = p.Remarque || p.remarque || "";
              const versementMatches = rem.matchAll(/_DATE:(\d{4}-\d{2}-\d{2})/gi);
              for (const m of versementMatches) {
                if (m[1]) seasonDates.push(m[1]);
              }
              const genericMatches = rem.matchAll(/\[(?:DATE|SOLDE_DATE|DERNIER_VERSEMENT):(\d{4}-\d{2}-\d{2})\]/gi);
              for (const m of genericMatches) {
                if (m[1]) seasonDates.push(m[1]);
              }
            });
            seasonDates.sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
            const dernierPaiementDate = seasonDates.length > 0 ? seasonDates[0] : "";

            // Agrégation de toutes les inscriptions des doublons
            const studentInscriptions = inscriptions.filter((i: any) => allGroupIds.includes(i.EtudiantId));
            
            // Inscriptions triées par date croissante (pour identifier la PREMIÈRE saison d'entrée)
            const sortedInscriptionsAsc = [...studentInscriptions].sort((a: any, b: any) =>
              new Date(a.DateInscription || 0).getTime() - new Date(b.DateInscription || 0).getTime()
            );
            let firstSeasonStr = sortedInscriptionsAsc.length > 0 ? sessionsMap.get(sortedInscriptionsAsc[0].SessionId) : "";

            // Inscriptions triées par date décroissante (pour la saison actuelle d'affichage)
            const sortedInscriptionsDesc = [...studentInscriptions].sort((a: any, b: any) =>
              new Date(b.DateInscription || 0).getTime() - new Date(a.DateInscription || 0).getTime()
            );
            let latestSeasonStr = sortedInscriptionsDesc.length > 0 ? sessionsMap.get(sortedInscriptionsDesc[0].SessionId) : "";

            let entrySeason = firstSeasonStr || primaryRecord.Saison || "";
            if (!entrySeason && primaryRecord.DtCreation) {
              const dt = new Date(primaryRecord.DtCreation);
              if (!isNaN(dt.getTime())) {
                const y = dt.getFullYear();
                const m = dt.getMonth() + 1;
                let startYear, endYear;
                if (m >= 7) {
                  startYear = y;
                  endYear = y + 1;
                } else {
                  startYear = y - 1;
                  endYear = y;
                }
                entrySeason = `${startYear}-${endYear}`;
              }
            }

            // Génération du matricule PERMANENT basé sur la 1ère saison d'entrée (ex: FCT-2223-4129 ou DET-2223-4129)
            const isDetection = group.some(g => (g.Info1 && String(g.Info1).includes("DETECTION")) || String(g.sourceDetection) === "true");
            const matricule = generatePlayerMatricule(primaryRecord.EtudiantID, entrySeason, isDetection);

            // Priorité aux données non-vides les plus récentes du groupe
            const sortedByRecent = [...group].sort((a, b) => {
              const dateA = a.DtCreation ? new Date(a.DtCreation).getTime() : 0;
              const dateB = b.DtCreation ? new Date(b.DtCreation).getTime() : 0;
              if (dateA !== dateB && !isNaN(dateA) && !isNaN(dateB)) return dateB - dateA;
              return (Number(b.EtudiantID) || 0) - (Number(a.EtudiantID) || 0);
            });

            const findVal = (getter: (g: any) => any) => {
              for (const g of sortedByRecent) {
                const v = getter(g);
                if (v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "Choisir") {
                  return v;
                }
              }
              return undefined;
            };

            // Fusion des champs d'information
            const photoUrl = findVal(g => g.PhotoUrl && !g.PhotoUrl.includes("silhouette") ? g.PhotoUrl : undefined) 
              || findVal(g => g.PhotoIdentiteUrl && !g.PhotoIdentiteUrl.includes("silhouette") ? g.PhotoIdentiteUrl : undefined) 
              || primaryRecord.PhotoUrl 
              || "/images/user/silhouette.svg";
            const poste = findVal(g => g.Poste || g.poste) || "Joueur";
            const sexe = (findVal(g => g.Sexe) === "F") ? "Féminin" : "Masculin";
            const telephone = findVal(g => g.Telephone) || "";
            const email = findVal(g => g.Email) || "";
            const dateNaissance = findVal(g => g.DateNaissance) || "";
            const adresse = findVal(g => g.Adresse) || "";

            // Informations parents du joueur
            const parentNomRec = findVal(g => g.NomParent) || primaryRecord.NomParent || "";
            const parentPrenomRec = findVal(g => g.PrenomParent) || primaryRecord.PrenomParent || "";
            let parentNomPrenom = (parentNomRec || parentPrenomRec)
              ? `${parentNomRec} ${parentPrenomRec}`.trim()
              : (primaryRecord.NomParent || "");
              
            // Fallback si NomParent et PrenomParent sont vides
            if (!parentNomPrenom) {
              parentNomPrenom = findVal(g => g.EngagementFinancierNom || g.UrgenceNomPrenom || g.NomContact) 
                || primaryRecord.EngagementFinancierNom 
                || primaryRecord.UrgenceNomPrenom 
                || primaryRecord.NomContact 
                || "";
            }
            const parentTelephone = findVal(g => g.TelephoneParent) || primaryRecord.TelephoneParent || telephone;
            const parentEmail = findVal(g => g.EmailParent) || primaryRecord.EmailParent || email;
            const parentAdresse = findVal(g => g.AdresseParent) || primaryRecord.AdresseParent || adresse;
            const parentLien = findVal(g => g.LienParente) || "";

            const photoIdentiteUrl = findVal(g => g.PhotoIdentiteUrl) || primaryRecord.PhotoIdentiteUrl || "";
            const acteNaissanceUrl = findVal(g => g.ActeNaissanceUrl) || primaryRecord.ActeNaissanceUrl || "";
            const carteIdentiteParentUrl = findVal(g => g.CarteIdentiteParentUrl) || primaryRecord.CarteIdentiteParentUrl || "";
            const fiche9eUrl = findVal(g => g.Info2) || primaryRecord.Info2 || "";
            const carnetVaccinationUrl = findVal(g => g.Info3) || primaryRecord.Info3 || "";

            // Saison d'affichage réelle du joueur : Inscription récente -> Saison enregistrée -> Saison de création -> Saison actuelle
            const explicitSaison = findVal(g => g.Saison) ? String(findVal(g => g.Saison)).replace(/^saison\s*/i, "").trim() : "";
            let currentDisplaySeason = latestSeasonStr || explicitSaison || primaryRecord.Saison || entrySeason || getCurrentSeason();
            if (typeof currentDisplaySeason === 'string') {
              currentDisplaySeason = currentDisplaySeason.replace(/^saison\s*/i, "").trim();
            }

            // Détermination du statut réel du joueur
            const savedPlayerStatus = String(findVal(g => g.StatutJoueur) || primaryRecord.StatutJoueur || "").trim().toLowerCase();
            let playerStatus: PlayerStatus = "inactif";

            const isAlumni = group.some(g => g.EstAlumni === true || g.EstAlumni === 1 || String(g.EstAlumni).toLowerCase() === "true" || String(g.StatutJoueur).toLowerCase() === "alumni");
            const isAbandon = group.some(g => g.Abandon === true || g.Abandon === 1 || String(g.Abandon).toLowerCase() === "true" || String(g.StatutJoueur).toLowerCase().includes("abandon"));
            const isExplicitInactive = group.some(g => g.Actif === false || g.Actif === 0);
            const isBlesse = group.some(g => String(g.StatutJoueur).toLowerCase().includes("bless"));
            const isSuspendu = group.some(g => String(g.StatutJoueur).toLowerCase().includes("suspend"));

            const hasExplicitActif = group.some(g => {
              const s = String(g.StatutJoueur || "").trim().toLowerCase();
              return s === "actif" || s === "normal";
            });
            const hasExplicitInactif = group.some(g => String(g.StatutJoueur || "").trim().toLowerCase() === "inactif");

            let isCreatedIn2026 = false;
            if (primaryRecord.DtCreation) {
              const dt = new Date(primaryRecord.DtCreation);
              if (!isNaN(dt.getTime()) && dt.getFullYear() === 2026) {
                isCreatedIn2026 = true;
              }
            }

            if (isAlumni) {
              playerStatus = "alumni";
            } else if (isAbandon) {
              playerStatus = "abandonne";
            } else if (isBlesse) {
              playerStatus = "blesse";
            } else if (isSuspendu) {
              playerStatus = "suspendu";
            } else if (hasExplicitInactif || isExplicitInactive || savedPlayerStatus === "inactif") {
              playerStatus = "inactif";
            } else if (hasExplicitActif || savedPlayerStatus === "actif" || savedPlayerStatus === "normal" || explicitSaison === getCurrentSeason() || isCreatedIn2026 || studentInscriptions.length > 0) {
              playerStatus = "actif";
            } else {
              playerStatus = "inactif";
            }

            let finalStatutJoueur = (savedPlayerStatus && !["inactif", "actif", "normal", "aucun", "standard"].includes(savedPlayerStatus)) ? (findVal(g => g.StatutJoueur) || primaryRecord.StatutJoueur) : undefined;
            
            // Override explicite provenant de la table player_status (priorité absolue admin)
            for (const id of allGroupIds) {
              const st = playerStatusMap.get(String(id));
              if (st) {
                const stLower = st.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
                if (stLower === "normal" || stLower === "aucun" || stLower === "standard") {
                  finalStatutJoueur = undefined;
                } else if (["actif", "inactif", "blesse", "suspendu", "abandonne", "alumni"].includes(stLower)) {
                  playerStatus = stLower as PlayerStatus;
                  finalStatutJoueur = undefined;
                } else {
                  finalStatutJoueur = st;
                  playerStatus = "actif";
                }
              }
            }

            // Fallback pour le statut principal si finalStatutJoueur contenait un statut de base
            if (finalStatutJoueur) {
              const fLower = finalStatutJoueur.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
              if (["actif", "inactif", "blesse", "suspendu", "abandonne", "alumni", "normal", "aucun", "standard"].includes(fLower)) {
                if (["actif", "inactif", "blesse", "suspendu", "abandonne", "alumni"].includes(fLower)) {
                  playerStatus = fLower as PlayerStatus;
                }
                finalStatutJoueur = undefined;
              }
            }

            // Collecte complète et sans perte de toutes les saisons / tournois du joueur
            const allPlayerSeasonsSet = new Set<string>();

            const addSeasonWithYearExtraction = (str: string | null | undefined) => {
              if (!str) return;
              const trimmed = String(str).trim();
              if (!trimmed) return;
              const clean = trimmed.replace(/^saison\s*/i, "").trim();
              if (clean) allPlayerSeasonsSet.add(clean);
              allPlayerSeasonsSet.add(trimmed);

              // Extraction automatique du format AAAA-AAAA (ex: "2019-2020" dans "TI TORO 2019-2020")
              const match = trimmed.match(/\b\d{4}-\d{4}\b/);
              if (match) {
                allPlayerSeasonsSet.add(match[0]);
              }
            };

            studentInscriptions.forEach((i: any) => {
              const sess = sessionsMap.get(i.SessionId);
              if (sess) addSeasonWithYearExtraction(sess);
            });
            group.forEach((g: any) => {
              if (g.Saison) addSeasonWithYearExtraction(g.Saison);
            });
            if (entrySeason) addSeasonWithYearExtraction(entrySeason);
            if (explicitSaison) addSeasonWithYearExtraction(explicitSaison);
            if (currentDisplaySeason) addSeasonWithYearExtraction(currentDisplaySeason);
            if (playerStatus === "actif") {
              addSeasonWithYearExtraction(getCurrentSeason());
            }
            const allPlayerSeasons = Array.from(allPlayerSeasonsSet);

            // Contact d'urgence (recherche robuste sur toutes les colonnes et entrées du groupe par ordre récent)
            const findInGroup = (keys: string[]) => {
              for (const g of sortedByRecent) {
                for (const k of keys) {
                  if (g[k] !== undefined && g[k] !== null && String(g[k]).trim() !== "" && String(g[k]).trim() !== "Choisir") {
                    return String(g[k]).trim();
                  }
                }
              }
              return "";
            };

            const urgenceNomPrenom = findInGroup(["UrgenceNomPrenom", "NomUrgence", "UrgenceNom", "ContactUrgence", "PersonneUrgence", "EmergencyName", "emergency_name", "NomContact"]);
            let urgenceLien = findInGroup(["UrgenceLien", "LienUrgence", "LienParenteUrgence", "LienUrgent", "EmergencyRelation", "emergency_relation"]);
            
            // Priorité 2 : Si vide, on récupère dans LienParente (où la donnée glissait par erreur)
            if (!urgenceLien) {
              urgenceLien = findInGroup(["LienParente"]);
            }

            const urgenceTelephone = findInGroup(["UrgenceTelephone", "TelUrgence", "TelephoneUrgence", "UrgencePhone", "PhoneUrgence", "EmergencyPhone", "emergency_phone", "TelephoneContact"]);
            const urgenceEmail = findInGroup(["UrgenceEmail", "EmailUrgence", "EmergencyEmail", "emergency_email", "EmailContact"]);
            const urgenceAdresse = findInGroup(["UrgenceAdresse", "AdresseUrgence", "EmergencyAddress", "emergency_address", "AdresseContact"]);

            fetchedPlayers.push({
              id: primaryId,
              playerIds: allGroupIds,
              matricule: matricule,
              nom: findVal(g => g.Nom) || primaryRecord.Nom || "",
              prenom: findVal(g => g.Prenom) || primaryRecord.Prenom || "",
              photoUrl,
              photoIdentiteUrl,
              acteNaissanceUrl,
              carteIdentiteParentUrl,
              fiche9eUrl,
              carnetVaccinationUrl,
              poste,
              sexe,
              categorie: (() => {
                // 1. Calcul dynamique prioritaire basé sur l'année de naissance selon le barème officiel du club
                if (dateNaissance) {
                  const calculatedCat = getCategoryFromBirthDate(dateNaissance);
                  if (calculatedCat) return calculatedCat;
                }

                // 2. Fallback sur la catégorie enregistrée en base si pas de date de naissance
                const rawCat = (group.find(g => g.Categorie || g.categorie || g.Category || g.category)?.Categorie || primaryRecord.Categorie || "").toString().trim();
                const lowerCat = rawCat.toLowerCase();

                if (rawCat && lowerCat !== "default") {
                  if (/^u-?\d+$/i.test(lowerCat)) {
                    const num = lowerCat.replace(/[^\d]/g, "");
                    return `U${num}`;
                  }
                  return rawCat;
                }

                return "Senior";
              })(),
               statut: playerStatus,
              statutJoueur: finalStatutJoueur,
              sourceDetection: isDetection,
              cotisationDevise: primaryRecord.CotisationDevise || "US",
              telephone,
              email,
              dateInscription: primaryRecord.DtCreation ? primaryRecord.DtCreation.split("T")[0] : (primaryRecord.Saison ? `${primaryRecord.Saison.substring(0, 4)}-09-01` : ""),
              dateNaissance: dateNaissance ? dateNaissance.split("T")[0] : "",
              adresse,
              cotisationMontant: totalPaid,
              cotisationStatut: totalPaid > 0 ? "paid" : "pending",
              dernierPaiement: dernierPaiementDate,
              saison: (explicitSaison && explicitSaison.length > 3) ? explicitSaison : (playerStatus === "actif" ? getCurrentSeason() : currentDisplaySeason),
              saisons: allPlayerSeasons,
              entrySeason: entrySeason || explicitSaison || primaryRecord.Saison || getCurrentSeason(),
              parentNomPrenom,
              parentTelephone,
              parentEmail,
              parentAdresse,
              parentLien: parentLien || "",
              urgenceNomPrenom,
              urgenceLien,
              urgenceTelephone,
              urgenceEmail,
              urgenceAdresse,
              tailleHaut: findVal(g => g.TailleHaut || g.TailleMaillot) || primaryRecord.TailleHaut || primaryRecord.TailleMaillot || "Choisir",
              tailleShort: findVal(g => g.TailleShort) || primaryRecord.TailleShort || "Choisir",
              numerosPreferes: findVal(g => g.NumerosPreferes) || primaryRecord.NumerosPreferes || "",
              ecole: findVal(g => g.Ecole) || primaryRecord.Ecole || "",
              experienceSoccer: findVal(g => g.ExperienceFoot || g.Experience) || primaryRecord.ExperienceFoot || primaryRecord.Experience || "",
              // Ne pas associer une saison déduite au plan d'une autre fiche fusionnée.
              planSaisonExplicite: group.length === 1 && explicitSaison
                ? { saison: explicitSaison, plan: primaryRecord.PlanPaiement || primaryRecord.PaymentPlan || "" }
                : undefined,
              planPaiement: findVal(g => g.PlanPaiement || g.PaymentPlan) || primaryRecord.PlanPaiement || primaryRecord.PaymentPlan || "",
              modePaiementChoisi: findVal(g => g.MethodePaiement) || primaryRecord.MethodePaiement || "",
              programme: findVal(g => g.Programme) || primaryRecord.Programme || (
                (findVal(g => g.Categorie || g.categorie) || primaryRecord.Categorie || "").toLowerCase().includes("ti toro")
                  ? "Ti Toro"
                  : "FC Toro"
              ),
              commentIdentifie: (() => {
                const info1 = findVal(g => g.Info1) || "";
                const match = String(info1).match(/IDENTIFIE:([^|]+)/);
                return match ? cleanCommentIdentifie(match[1]) : "";
              })(),
              piedDominant: (() => {
                const info1 = findVal(g => g.Info1) || "";
                const match = String(info1).match(/PIED:([^|]+)/);
                return match ? match[1].trim() : "";
              })(),
              clubActuel: (() => {
                const info1 = findVal(g => g.Info1) || "";
                const match = String(info1).match(/CLUB:([^|]+)/);
                return match ? match[1].trim() : "";
              })(),
              postePrincipal: (() => {
                const info1 = findVal(g => g.Info1) || "";
                const match = String(info1).match(/POSTE_P:([^|]+)/);
                return match ? match[1].trim() : "";
              })(),
              posteSecondaire: (() => {
                const info1 = findVal(g => g.Info1) || "";
                const match = String(info1).match(/POSTE_S:([^|]+)/);
                return match ? match[1].trim() : "";
              })(),
            });
          });

          const fetchedParents: Parent[] = validEtudiants
            .filter((d: any) => d.NomParent || d.PrenomParent)
            .map((d: any) => {
              let tel = d.TelephoneParent || "";
              let mail = d.EmailParent || "";
              
              // Correction des erreurs de saisie dans la DB : Email saisi dans la case Téléphone
              if (tel.includes("@") && !mail) {
                mail = tel;
                tel = "";
              } else if (tel.includes("@") && mail) {
                const temp = mail;
                mail = tel;
                tel = temp; 
              }

              const parentPlayerId = studentToPrimaryIdMap.get(String(d.EtudiantID)) || String(d.EtudiantID);

              return {
                id: `pa-${d.EtudiantID}`,
                nom: d.NomParent || "",
                prenom: d.PrenomParent || "",
                telephone: tel,
                email: mail,
                lien: d.LienParente || "Parent",
                playerId: parentPlayerId,
              };
            });

          setPlayers(fetchedPlayers);
          setParents(groupParentsByFamily(fetchedParents));
          safeSetItem(STORAGE_KEYS.players, fetchedPlayers);
          safeSetItem(STORAGE_KEYS.parents, groupParentsByFamily(fetchedParents));

          // Charger les paiements depuis tblPaiements dans l'état payments
          if (paiementsData && paiementsData.length > 0) {
            const modeMap: Record<number, PaymentMethod> = {
              1: "especes",
              2: "carte",
              3: "virement",
              4: "mobile",
              5: "mobile",
              6: "cheque",
              7: "depot",
            };
            const fetchedPayments: Payment[] = paiementsData.map((p: any) => {
              const rawPid = String(p.EtudiantId);
              const resolvedPid = studentToPrimaryIdMap.get(rawPid) || rawPid;
              const mntUS = Number(p.MntPayeUS) || 0;
              const mntGd = Number(p.MntPayeGd) || 0;
              const devise: "US" | "HTG" = mntGd > 0 ? "HTG" : "US";
              const montant = mntGd > 0 ? mntGd : mntUS;
              
              let methode: PaymentMethod = "especes";
              if (typeof p.ModePaiement === "number") {
                methode = modeMap[p.ModePaiement] || "especes";
              } else if (typeof p.ModePaiement === "string") {
                const lower = p.ModePaiement.toLowerCase();
                if (lower.includes("depot") || lower.includes("dépôt") || lower === "7") methode = "depot";
                else if (lower.includes("vir") || lower === "3") methode = "virement";
                else if (lower.includes("cart") || lower === "2") methode = "carte";
                else if (lower.includes("cheq") || lower === "6") methode = "cheque";
                else if (lower.includes("mob") || lower.includes("moncash") || lower === "4" || lower === "5") methode = "mobile";
                else methode = "especes";
              }

              return {
                id: String(p.Id),
                playerId: resolvedPid,
                montant,
                montantUS: mntUS,
                montantHTG: mntGd,
                devise,
                taux: p.TauxChange || p.taux,
                statut: (p.Statut || "paid").toLowerCase() as PaymentStatus,
                periode: p.Periode || "",
                methode,
                datePaiement: p.DateTransact ? p.DateTransact.split("T")[0] : (p.DatePaiement ? p.DatePaiement.split("T")[0] : ""),
                remarque: p.Remarque || p.Description || "",
              };
            });
            setPayments(fetchedPayments);
            safeSetItem(STORAGE_KEYS.payments, fetchedPayments);
          } else {
            setPayments(parseStoredArray<Payment>(window.localStorage.getItem(STORAGE_KEYS.payments), []));
          }
        } else {
          // Fallback sur le storage local si pas de données
          setPlayers(
            parseStoredArray<Player>(
              window.localStorage.getItem(STORAGE_KEYS.players),
              []
            )
          );
          setParents(
            groupParentsByFamily(
              parseStoredArray<Parent>(
                window.localStorage.getItem(STORAGE_KEYS.parents),
                []
              )
            )
          );
          setPayments(
            parseStoredArray<Payment>(
              window.localStorage.getItem(STORAGE_KEYS.payments),
              []
            )
          );
        }

        if (facturesData && facturesData.length > 0) {
          const fetchedInvoices: Invoice[] = facturesData.map((f: any) => {
            const mntA = f.MntAPayer || 0;
            const mntP = f.MntPayeUS || f.MntPayeGd || 0;
            const mntUS = f.MntPayeUS || 0;
            const mntHTG = f.MntPayeGd || 0;
            const rawPid = String(f.EtudiantId);
            const resolvedPid = studentToPrimaryIdMap.get(rawPid) || rawPid;
            return {
              id: String(f.Id),
              noFacture: f.NoFacture || `FCT-XXXX-${String(f.Id).padStart(4, "0")}`,
              playerId: resolvedPid,
              sessionId: String(f.SessionId),
              remarque: f.Remarque || "",
              montantAPayer: mntA,
              montantPaye: mntP,
              devise: f.MntPayeGd ? "HTG" : "US",
              montantUS: mntUS,
              montantHTG: mntHTG,
              dateFacture: f.DateFacture ? f.DateFacture.split("T")[0] : "",
              datePaiement: f.DatePaiement ? f.DatePaiement.split("T")[0] : undefined,
              statut: mntP >= mntA ? "paid" : (mntP > 0 ? "pending" : "late"),
            };
          });
          setInvoices(fetchedInvoices);
        } else {
          setInvoices(
            parseStoredArray<Invoice>(
              window.localStorage.getItem(STORAGE_KEYS.invoices),
              []
            )
          );
        }

        let rawEmployesData = employesData;
        if (!rawEmployesData || rawEmployesData.length === 0) {
          try {
            const { getEmployeesAdmin } = await import("@/app/actions/club");
            const adminRes = await getEmployeesAdmin();
            if (adminRes.success && adminRes.data && adminRes.data.length > 0) {
              rawEmployesData = adminRes.data;
            }
          } catch (err) {
            console.warn("Erreur chargement fallback getEmployeesAdmin:", err);
          }
        }

        if (rawEmployesData && rawEmployesData.length > 0) {
          const fetchedEmployees: Employee[] = rawEmployesData
            .filter((e: any) => {
              const isDesactive = e.Desactive === 1 || e.Desactive === true || String(e.Desactive).toLowerCase() === "true";
              return !isDesactive;
            })
            .map((e: any) => {
              const rawDevise = (e.Devise || e.devise || "").toUpperCase();
              const salNum = Number(e.Salaire || 0);
              const devise: "US" | "HTG" = rawDevise === "HTG" || rawDevise === "GDES" || rawDevise === "GOURDES"
                ? "HTG"
                : rawDevise === "US" || rawDevise === "USD"
                ? "US"
                : (salNum >= 1000 ? "HTG" : "US");

              return {
                id: String(e.EmployeId || e.employeid),
                employeId: e.EmployeId || e.employeid,
                nom: e.Nom || "",
                prenom: e.Prenom || "",
                sexe: e.Sexe || "",
                fonction: e.Fonction || e.Profession || "Employé",
                role: e.Fonction || e.Profession || "Employé",
                typeSalaire: e.TypeSalaire || e.typesalaire || "fixe",
                tauxParSeance: e.TauxParSeance ? Number(e.TauxParSeance) : null,
                salaire: e.Salaire ? Number(e.Salaire) : null,
                devise,
                dateEmbauche: e.DateEmbauche ? e.DateEmbauche.split("T")[0] : "",
                dateDebut: e.DateEmbauche ? e.DateEmbauche.split("T")[0] : "",
                telephone: e.Telephone || "",
                email: e.Email || "",
                adresse: e.Adresse || "",
                niveauEtude: e.NiveauEtude || "",
                profession: e.Profession || "",
                photoUrl: e.Photo || "/images/user/silhouette.svg",
                desactive: false,
              };
            });
          setEmployees(fetchedEmployees);
          setStaff(fetchedEmployees);
        } else {
          const fallbackEmps = parseStoredArray<Employee>(
            window.localStorage.getItem(STORAGE_KEYS.employees),
            []
          );
          setEmployees(fallbackEmps);
          setStaff(fallbackEmps);
        }

        // Alumni is now derived from players, no need to process it here

        if (evenementsData && evenementsData.length > 0) {
          setEvents(evenementsData);
        } else {
          setEvents(
            parseStoredArray<ClubEvent>(
              window.localStorage.getItem(STORAGE_KEYS.events),
              []
            )
          );
        }
        
        let fetchedPayroll: PayrollRecord[] = [];
        if (payrollData && payrollData.length > 0) {
          fetchedPayroll = payrollData.map((p: any) => {
            const empIdStr = String(p.EmployeId || p.employeid || p.employe_id);
            const emp = employesData?.find((e: any) => String(e.EmployeId || e.employeid) === empIdStr);

            const rawNotes = String(p.Notes || p.notes || "");
            const snowizzMatch = rawNotes.match(/\[SNOWIZZ:([\d.]+)\]/i);
            const snowizzFromNotes = snowizzMatch ? parseFloat(snowizzMatch[1]) : 0;

            const iriMatch = rawNotes.match(/\[IRI:([\d.]+)\]/i);
            const iriFromNotes = iriMatch ? parseFloat(iriMatch[1]) : 0;

            const cfgdctMatch = rawNotes.match(/\[CFGDCT:([\d.]+)\]/i);
            const cfgdctFromNotes = cfgdctMatch ? parseFloat(cfgdctMatch[1]) : 0;

            const casMatch = rawNotes.match(/\[CAS:([\d.]+)\]/i);
            const casFromNotes = casMatch ? parseFloat(casMatch[1]) : 0;

            const fduMatch = rawNotes.match(/\[FDU:([\d.]+)\]/i);
            const fduFromNotes = fduMatch ? parseFloat(fduMatch[1]) : 0;

            const onaMatch = rawNotes.match(/\[ONA:([\d.]+)\]/i);
            const onaFromNotes = onaMatch ? parseFloat(onaMatch[1]) : 0;

            const ajustMatch = rawNotes.match(/\[AJUSTEMENT:([-\d.]+)\]/i);
            const ajustFromNotes = ajustMatch ? parseFloat(ajustMatch[1]) : 0;

            const cleanNotes = rawNotes.replace(/\[(SNOWIZZ|IRI|CFGDCT|CAS|FDU|ONA|AJUSTEMENT):[^\]]+\]/gi, "").trim();

            const baseSalary = p.SalaireBase || p.salairebase || p.salaire_base || (emp ? emp.Salaire : 0) || 0;
            const bonus = p.Bonus || p.bonus || 0;
            const deductions = p.Deductions || p.deductions || 0;
            const prelevementPourcentage = p.PrelevementPourcentage || p.prelevementpourcentage || p.prelevement_pourcentage || 2;
            const prelevementMontant =
              p.PrelevementMontant ||
              p.prelevementmontant ||
              p.prelevement_montant ||
              Math.round(baseSalary * prelevementPourcentage) / 100;
            const fallbackNet = baseSalary + bonus - deductions;

            const resolvedSnowizz = Number(
              p.PrelevementSnowizz ||
              snowizzFromNotes ||
              p.prelevementsnowizz ||
              p.prelevement_snowizz ||
              (p.PrelevementType === "avance" || p.prelevement_type === "avance" ? (p.PrelevementAvance || p.Avance) : 0) ||
              0
            );

            return {
              id: String(p.Id || p.id),
              employeId: empIdStr,
              employeNom: (emp ? (emp.Nom || emp.nom) : "") || p.EmployeNom || p.employenom || p.employe_nom || "",
              employePrenom: (emp ? (emp.Prenom || emp.prenom) : "") || p.EmployePrenom || p.employeprenom || p.employe_prenom || "",
              fonction: (emp ? (emp.Fonction || emp.Profession || emp.fonction) : "") || p.Fonction || p.fonction || "",
              mois: p.Mois || p.mois || "",
              salaireBase: baseSalary,
              typeSalaire: p.TypeSalaire || p.typesalaire || p.type_salaire || "fixe",
              nombreSeances: p.NombreSeances || p.nombreseances || p.nombre_seances || 0,
              tauxParSeance: p.TauxParSeance || p.tauxparseance || p.taux_par_seance || 0,
              bonus: bonus,
              deductions: deductions,
              prelevementPourcentage,
              prelevementMontant,
              prelevementAvance: p.PrelevementAvance || p.prelevementavance || p.prelevement_avance || 0,
              prelevementSnowizz: resolvedSnowizz,
              ajustement: p.Ajustement || ajustFromNotes || p.ajustement || 0,
              taxeIRI: p.TaxeIRI || iriFromNotes || p.taxeiri || p.taxe_iri || 0,
              taxeCFGDCT: p.TaxeCFGDCT || cfgdctFromNotes || p.taxecfgdct || p.taxe_cfgdct || 0,
              taxeCAS: p.TaxeCAS || casFromNotes || p.taxecas || p.taxe_cas || 0,
              taxeFDU: p.TaxeFDU || fduFromNotes || p.taxefdu || p.taxe_fdu || 0,
              taxeONA: p.TaxeONA || onaFromNotes || p.taxeona || p.taxe_ona || 0,
              prelevementType: p.PrelevementType || p.prelevementtype || p.prelevement_type || "taxe",
              vacancesPayees: p.VacancesPayees || p.vacancespayees || p.vacances_payees || 0,
              congeSansSolde: p.CongeSansSolde || p.congesanssolde || p.conge_sans_solde || 0,
              cumulPaiements: p.CumulPaiements || p.cumulpaiements || p.cumul_paiements || fallbackNet,
              netAPayer: p.NetAPayer || p.netapayer || p.net_a_payer || fallbackNet,
              devise: (() => {
                const rawD = p.Devise || p.devise;
                if (rawD) {
                  const dUpper = String(rawD).toUpperCase().trim();
                  if (dUpper === "US" || dUpper === "USD" || dUpper === "$") return "US";
                  if (dUpper === "HTG" || dUpper === "GDES" || dUpper === "GOURDES") return "HTG";
                }
                const empD = emp?.Devise || emp?.devise;
                if (empD) {
                  const eUpper = String(empD).toUpperCase().trim();
                  if (eUpper === "US" || eUpper === "USD" || eUpper === "$") return "US";
                  if (eUpper === "HTG" || eUpper === "GDES" || eUpper === "GOURDES") return "HTG";
                }
                return baseSalary >= 1000 ? "HTG" : "US";
              })() as "US" | "HTG",
              statut: p.Statut || p.statut || "en_attente",
              datePaiement: p.DatePaiement || p.datepaiement || p.date_paiement ? (p.DatePaiement || p.datepaiement || p.date_paiement).split("T")[0] : undefined,
              modePaiement: p.ModePaiement || p.modepaiement || p.mode_paiement || "especes",
              notes: cleanNotes,
              pieceJointe: p.PieceJointe || p.piecejointe || p.piece_jointe || "",
            };
          });
        }

        setPayrollRecords(fetchedPayroll);

        // Fetch Rubriques
        const loadedRubriques = await fetchRubriquesFromSupabase();
        setRubriques(loadedRubriques);
      } catch (err) {
        console.error("Erreur lors de la récupération des données", err);
      }

      setHydrated(true);
    };
    fetchData();

    // Auto-refresh when the user switches back to this tab
    window.addEventListener("focus", fetchData);
    return () => {
      window.removeEventListener("focus", fetchData);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.players, players);
  }, [hydrated, players]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.parents, parents);
  }, [hydrated, parents]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.employees, employees);
    safeSetItem(STORAGE_KEYS.staff, employees);
  }, [hydrated, employees]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.events, events);
  }, [hydrated, events]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.payments, payments);
  }, [hydrated, payments]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.invoices, invoices);
  }, [hydrated, invoices]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem(STORAGE_KEYS.payrollRecords, payrollRecords);
  }, [hydrated, payrollRecords]);

  useEffect(() => {
    if (!hydrated) return;
    safeSetItem("club-data-rubriques-v1", rubriques);
  }, [hydrated, rubriques]);

  const addRubrique = async (data: Omit<PricingItem, "id"> & { id?: string }) => {
    const created = await addRubriqueToSupabase(data);
    setRubriques((prev) => {
      const updated = [...prev.filter((r) => r.id !== created.id), created];
      safeSetItem("club-data-rubriques-v1", updated);
      return updated;
    });
    return created;
  };

  const updateRubrique = async (id: string, data: Partial<PricingItem>) => {
    await updateRubriqueInSupabase(id, data);
    setRubriques((prev) => {
      const updated = prev.map((r) => (r.id === id ? { ...r, ...data } : r));
      safeSetItem("club-data-rubriques-v1", updated);
      return updated;
    });
  };

  const deleteRubrique = async (id: string) => {
    await deleteRubriqueInSupabase(id);
    setRubriques((prev) => {
      const updated = prev.filter((r) => r.id !== id);
      safeSetItem("club-data-rubriques-v1", updated);
      return updated;
    });
  };

  const alumni = useMemo(() => players.filter(p => p.statut === "alumni"), [players]);

  return (
    <ClubDataContext.Provider
      value={{
        players,
        setPlayers,
        parents,
        setParents,
        employees,
        setEmployees,
        staff,
        setStaff,
        alumni,
        setAlumni: () => {}, 
        events,
        setEvents,
        payments,
        setPayments,
        invoices,
        setInvoices,
        payrollRecords,
        setPayrollRecords,
        rubriques,
        setRubriques,
        refreshRubriques,
        addRubrique,
        updateRubrique,
        deleteRubrique,
        hydrated,
      }}
    >
      {children}
    </ClubDataContext.Provider>
  );
};

export const useClubData = () => {
  const context = useContext(ClubDataContext);
  if (!context) {
    throw new Error("useClubData must be used inside ClubDataProvider");
  }
  return context;
};
