"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useClubData } from "@/context/ClubDataContext";
import { useUserRole } from "@/context/UserRoleContext";
import { Player, Effectif } from "@/types/club";
import { getPlayerFullName } from "@/lib/club/metrics";
import { CoachPlayerStatusModal } from "../modals/CoachPlayerStatusModal";
import { PlayerViewModal } from "../modals/PlayerViewModal";
import { CoachPlayerEvaluationModal } from "../modals/CoachPlayerEvaluationModal";
import { ToastNotification } from "@/components/ui/toast/ToastNotification";
import { RosterFormModal } from "../modals/RosterFormModal";
import CoachMatchReportModal from "../modals/CoachMatchReportModal";
import { shareOrDownloadMatchReport } from "@/lib/club/matchReportPdf";
import { fetchEffectifsByCoach, deleteEffectif } from "@/lib/club/effectifs";
import { deleteMatchAttendance } from "@/lib/club/attendance";
import { convertRostersToCSV, downloadCSV } from "@/lib/club/rosterExport";
import { useConfirm } from "@/hooks/useConfirm";
import { PasswordConfirmModal } from "../modals/PasswordConfirmModal";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { TableSkeleton, CardSkeleton } from "@/components/ui/skeleton/Skeleton";
import Pagination from "@/components/tables/Pagination";
import PlayerTable from "@/components/club/PlayerTable";
import { PencilIcon, TrashBinIcon } from "@/icons";
import Badge from "@/components/ui/badge/Badge";
import { colorFromPlayerStatus, playerStatusLabel } from "@/lib/club/status";
import { generatePlayerMatricule } from "@/lib/club/season";

const getMonthLabel = (yearMonth: string) => {
  if (!yearMonth || !yearMonth.includes("-")) return yearMonth;
  const [year, monthStr] = yearMonth.split("-");
  const monthNames = [
    "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
    "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
  ];
  const idx = parseInt(monthStr, 10) - 1;
  if (idx >= 0 && idx < 12) {
    return `${monthNames[idx]} ${year}`;
  }
  return yearMonth;
};

interface CoachPlayersPageProps {
  initialTab?: "liste" | "effectifs";
}

export default function CoachPlayersPage({ initialTab }: CoachPlayersPageProps = {}) {
  const { players: allPlayers, setPlayers, hydrated } = useClubData();
  const { userCategories, userEmail } = useUserRole();
  const searchParams = useSearchParams();
  const queryTab = searchParams?.get("tab") || searchParams?.get("subtab");
  const defaultTab = initialTab || (queryTab === "effectifs" ? "effectifs" : "liste");

  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [selectedViewPlayer, setSelectedViewPlayer] = useState<Player | null>(null);
  const [selectedEvalPlayer, setSelectedEvalPlayer] = useState<Player | null>(null);
  const [evalSuccessMessage, setEvalSuccessMessage] = useState<string | null>(null);
  const [playerMatchCounts, setPlayerMatchCounts] = useState<Map<string, number>>(new Map());
  const [isExportOpen, setIsExportOpen] = useState(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (isExportOpen && !(e.target as HTMLElement)?.closest("#coach-export-menu")) {
        setIsExportOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isExportOpen]);

  const fetchMatchCounts = useCallback(async () => {
    try {
      // 1. Récupérer toutes les dates de matchs existants dans tblEffectifs
      const { data: effectifs } = await supabase
        .from("tblEffectifs")
        .select("id, date_match");

      const validDates = new Set((effectifs || []).map((e: any) => e.date_match).filter(Boolean));

      // 2. Récupérer les présences aux matchs
      const { data, error } = await supabase
        .from("player_attendance")
        .select("id, player_id, date, saison")
        .eq("event_type", "Match")
        .eq("status", "Présent");

      if (error) {
        console.error("Error fetching match counts:", error);
        return;
      }

      if (data) {
        // Nettoyer automatiquement les présences orphelines dont le match a été supprimé
        const orphanIds = data
          .filter((row: any) => row.date && !validDates.has(row.date))
          .map((row: any) => row.id);

        if (orphanIds.length > 0) {
          supabase
            .from("player_attendance")
            .delete()
            .in("id", orphanIds)
            .then(() => {})
            .catch(console.error);
        }

        // Ne compter que les présences de matchs réellement existants
        const validRows = data.filter((row: any) => row.date && validDates.has(row.date));

        const datesByPlayer = new Map<string, Set<string>>();
        validRows.forEach((row: any) => {
          if (!row.player_id) return;
          if (!datesByPlayer.has(row.player_id)) {
            datesByPlayer.set(row.player_id, new Set());
          }
          if (row.date) {
            datesByPlayer.get(row.player_id)!.add(row.date);
          }
        });

        const map = new Map<string, number>();
        datesByPlayer.forEach((dates, pid) => {
          map.set(pid, dates.size);
        });
        setPlayerMatchCounts(map);
      }
    } catch (err) {
      console.error("Error loading player match counts:", err);
    }
  }, []);

  useEffect(() => {
    fetchMatchCounts();
  }, [fetchMatchCounts]);

  // Active Tab derived directly from initialTab or queryTab
  const activeTab: "liste" | "effectifs" =
    initialTab === "effectifs" || queryTab === "effectifs" || queryTab === "effectifs-match"
      ? "effectifs"
      : "liste";

  useEffect(() => {
    if (activeTab === "liste") {
      fetchMatchCounts();
    }
  }, [activeTab, fetchMatchCounts]);

  useEffect(() => {
    if (evalSuccessMessage) {
      const timer = setTimeout(() => {
        setEvalSuccessMessage(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [evalSuccessMessage]);
  const [selectedCategory, setSelectedCategory] = useState<string>("");

  // Rosters State
  const [rosters, setRosters] = useState<Effectif[]>([]);
  const [loadingRosters, setLoadingRosters] = useState(false);
  const [isRosterModalOpen, setIsRosterModalOpen] = useState(false);
  const [selectedRoster, setSelectedRoster] = useState<Effectif | null>(null);
  const [selectedReportRoster, setSelectedReportRoster] = useState<Effectif | null>(null);
  const [rosterToDelete, setRosterToDelete] = useState<Effectif | null>(null);
  const [rosterToEdit, setRosterToEdit] = useState<Effectif | null>(null);
  const [rosterPeriodFilter, setRosterPeriodFilter] = useState("all");
  const [rosterMonthFilter, setRosterMonthFilter] = useState("all");

  // Pagination
  const [pagePerCategory, setPagePerCategory] = useState<Record<string, number>>({});
  const [playersPerPage, setPlayersPerPage] = useState(100);

  const handlePageChange = (category: string, newPage: number) => {
    setPagePerCategory(prev => ({ ...prev, [category]: newPage }));
  };

  const { confirm, ConfirmComponent } = useConfirm();

  const coachEmail = userEmail || "";

  useEffect(() => {
    if (activeTab === "effectifs" && coachEmail) {
      loadRosters();
    }
  }, [activeTab, coachEmail]);

  const loadRosters = async () => {
    setLoadingRosters(true);
    const data = await fetchEffectifsByCoach(coachEmail);
    setRosters(data);
    setLoadingRosters(false);
  };

  const categoriesToDisplay = userCategories || [];

  useEffect(() => {
    if (categoriesToDisplay.length > 0 && !selectedCategory) {
      setSelectedCategory(categoriesToDisplay[0]);
    }
  }, [categoriesToDisplay, selectedCategory]);

  // Categories logic: coach only deals with active players (must be called before any early return)
  const coachPlayers = useMemo(() => {
    return allPlayers.filter((p) => {
      const isActive = (p.statut || "").toLowerCase() === "actif";
      if (!isActive) return false;
      if (!userCategories || userCategories.length === 0) return true;
      const playerCat = (p.categorie || "").trim().toLowerCase();
      return userCategories.some((c) => (c || "").trim().toLowerCase() === playerCat);
    });
  }, [allPlayers, userCategories]);

  const allActivePlayers = useMemo(() => {
    return allPlayers.filter((p) => (p.statut || "").toLowerCase() === "actif");
  }, [allPlayers]);

  if (!hydrated) {
    return (
      <div className="space-y-6">
        <div className="p-6 bg-white rounded-2xl border border-gray-200 dark:border-gray-800 dark:bg-gray-900">
          <TableSkeleton rows={6} columns={4} />
        </div>
      </div>
    );
  }

  const playersByCategory = coachPlayers.reduce((acc, player) => {
    const cat = player.categorie || "Sans Catégorie";
    if (!acc[cat]) {
      acc[cat] = [];
    }
    acc[cat].push(player);
    return acc;
  }, {} as Record<string, Player[]>);

  const handleSuccessUpdate = (updatedPlayer: Player) => {
    setPlayers((prev) =>
      prev.map((p) => (p.id === updatedPlayer.id ? updatedPlayer : p))
    );
  };

  // Rosters logic
  const filteredRosters = rosterPeriodFilter === "all" 
    ? rosters 
    : rosters.filter(r => r.periode === rosterPeriodFilter);

  const uniquePeriods = Array.from(new Set(rosters.map(r => r.periode))).filter(Boolean);

  const handleRosterSuccess = (newRoster: Effectif) => {
    loadRosters();
  };

  const confirmDeleteRoster = async () => {
    if (!rosterToDelete) return;
    await deleteEffectif(rosterToDelete.id);
    if (rosterToDelete.date_match) {
      // Purger toutes les présences de match associées à cette date
      await deleteMatchAttendance(rosterToDelete.date_match);
    }
    await loadRosters();
    await fetchMatchCounts();
    setRosterToDelete(null);
  };

  const handleExportRoster = (roster: Effectif) => {
    const playersMap = coachPlayers.reduce((acc, p) => { acc[p.id] = p; return acc; }, {} as Record<string, Player>);
    const csvContent = convertRostersToCSV([roster], playersMap);
    downloadCSV(csvContent, `Effectif_${roster.nom}.csv`);
  };

  const [isSharingReport, setIsSharingReport] = useState(false);

  const handleQuickShare = async (roster: Effectif) => {
    setIsSharingReport(true);
    try {
      const res = await shareOrDownloadMatchReport({ effectif: roster, players: allPlayers, action: "auto" });
      if (res.method === "share") {
        setEvalSuccessMessage("Rapport de match partagé avec succès !");
      } else if (res.method === "download") {
        setEvalSuccessMessage("Rapport PDF téléchargé avec succès !");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSharingReport(false);
    }
  };

  const handleExportAllRosters = () => {
    const playersMap = coachPlayers.reduce((acc, p) => { acc[p.id] = p; return acc; }, {} as Record<string, Player>);
    const csvContent = convertRostersToCSV(filteredRosters, playersMap);
    const periodSuffix = rosterPeriodFilter === "all" ? "ToutesPeriodes" : rosterPeriodFilter;
    const monthSuffix = rosterMonthFilter === "all" ? "" : `_${rosterMonthFilter}`;
    downloadCSV(csvContent, `Effectifs_${periodSuffix}${monthSuffix}.csv`);
  };

  const handleExportExcel = (exportData: Player[]) => {
    setIsExportOpen(false);
    confirm({
      title: "Exporter la liste des joueurs",
      message: `Voulez-vous exporter la liste de ${exportData.length} joueur(s) au format Excel (.xls) avec les statistiques de matchs joués ?`,
      confirmText: "Exporter en Excel",
      onConfirm: () => {
        const dateStr = new Date().toLocaleDateString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        const headers = [
          "Matricule",
          "Nom",
          "Prénom",
          "Catégorie",
          "Saison",
          "Poste",
          "Sexe",
          "Statut",
          "Nombre de matchs joués",
          "Date de Naissance",
          "Téléphone",
        ];

        const thead = headers
          .map((h) => {
            const isMatchCol = h === "Nombre de matchs joués";
            const bg = isMatchCol ? "#0284c7" : "#107C41";
            const align = isMatchCol ? "center" : "left";
            return `<th style="background-color: ${bg}; color: #ffffff; font-weight: bold; padding: 10px 12px; border: 1px solid #cccccc; text-align: ${align};">${h}</th>`;
          })
          .join("");

        const tbody = exportData
          .map((p) => {
            const matricule =
              p.matricule && !p.matricule.includes("XXXX")
                ? p.matricule
                : generatePlayerMatricule(p.id, p.saison, p.sourceDetection);
            const matchCount = playerMatchCounts.get(p.id) ?? (p as any).matchsJoues ?? 0;

            const row = [
              matricule || "-",
              p.nom || "-",
              p.prenom || "-",
              p.categorie || "-",
              p.saison || "-",
              p.poste || "-",
              p.sexe || "-",
              playerStatusLabel[p.statut] || p.statut || "-",
              matchCount,
              p.dateNaissance || "-",
              p.telephone || "-",
            ];

            return `<tr>${row
              .map((field, idx) => {
                const isMatchCol = idx === 8;
                const align = isMatchCol
                  ? "text-align: center; font-weight: bold; color: #0284c7;"
                  : "text-align: left;";
                return `<td style="border: 1px solid #e5e7eb; padding: 8px 10px; ${align}">${String(
                  field
                )
                  .replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;")}</td>`;
              })
              .join("")}</tr>`;
          })
          .join("");

        const htmlContent = `
          <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
          <head>
            <meta charset="utf-8" />
            <style>
              body { font-family: 'Segoe UI', Calibri, Arial, sans-serif; }
              table { border-collapse: collapse; width: 100%; font-size: 13px; }
              th { font-family: 'Segoe UI', Calibri, Arial, sans-serif; font-size: 13px; }
              td { font-family: 'Segoe UI', Calibri, Arial, sans-serif; font-size: 12px; }
              tr:nth-child(even) { background-color: #f9fafb; }
            </style>
          </head>
          <body>
            <table>
              <tr>
                <td colspan="${headers.length}" style="background-color: #0a2347; color: #ffffff; font-size: 16px; font-weight: bold; text-align: center; padding: 14px; border: 1px solid #0a2347;">
                  FC TORO — EFFECTIF JOUEURS (ESPACE COACH)
                </td>
              </tr>
              <tr>
                <td colspan="${headers.length}" style="background-color: #f3f4f6; color: #4b5563; font-size: 11px; text-align: center; padding: 6px; border: 1px solid #e5e7eb;">
                  Document officiel généré le ${dateStr} • Total : ${exportData.length} joueur(s)
                </td>
              </tr>
              <thead><tr>${thead}</tr></thead>
              <tbody>${tbody}</tbody>
            </table>
          </body>
          </html>
        `;

        const blob = new Blob([htmlContent], {
          type: "application/vnd.ms-excel;charset=utf-8;",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `effectif_joueurs_coach_${new Date().toISOString().split("T")[0]}.xls`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      },
    });
  };

  const handleExportCSV = (exportData: Player[]) => {
    setIsExportOpen(false);
    confirm({
      title: "Exporter la liste des joueurs",
      message: `Voulez-vous exporter la liste de ${exportData.length} joueur(s) au format CSV ?`,
      confirmText: "Exporter en CSV",
      onConfirm: () => {
        const headers = [
          "Matricule",
          "Nom",
          "Prénom",
          "Catégorie",
          "Saison",
          "Poste",
          "Sexe",
          "Statut",
          "Nombre de matchs joués",
          "Date de Naissance",
          "Téléphone",
        ];
        let csvContent = "\uFEFF" + headers.join(",") + "\n";

        exportData.forEach((p) => {
          const matricule =
            p.matricule && !p.matricule.includes("XXXX")
              ? p.matricule
              : generatePlayerMatricule(p.id, p.saison, p.sourceDetection);
          const matchCount = playerMatchCounts.get(p.id) ?? (p as any).matchsJoues ?? 0;

          const row = [
            matricule || "-",
            p.nom || "-",
            p.prenom || "-",
            p.categorie || "-",
            p.saison || "-",
            p.poste || "-",
            p.sexe || "-",
            playerStatusLabel[p.statut] || p.statut || "-",
            matchCount,
            p.dateNaissance || "-",
            p.telephone || "-",
          ];
          const csvRow = row.map((field) => `"${(field ?? "").toString().replace(/"/g, '""')}"`);
          csvContent += csvRow.join(",") + "\n";
        });

        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute(
          "download",
          `effectif_joueurs_coach_${new Date().toISOString().split("T")[0]}.csv`
        );
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      },
    });
  };

  const parseTeams = (nom: string) => {
    const clean = nom || "";
    const parts = clean.split(/\s+vs\.?\s+/i);
    if (parts.length === 2) {
      return {
        team1: parts[0].trim(),
        team2: parts[1].trim(),
        isToroHome: parts[0].toLowerCase().includes("toro"),
      };
    }
    return {
      team1: "FC Toro",
      team2: clean.replace(/^FC Toro\s*/i, "").trim() || "Adversaire",
      isToroHome: true,
    };
  };

  const getScorers = (roster: Effectif) => {
    const events = (roster as any).match_events || [];
    const goalEvents = events.filter((e: any) => e.type === "goal");
    const scorersMap = new Map<string, { name: string; count: number; minutes: (number | string)[] }>();
    goalEvents.forEach((ev: any) => {
      const p = coachPlayers.find(pl => pl.id === ev.scorerId) || allPlayers.find(pl => pl.id === ev.scorerId);
      const name = p ? (p.nom ? `${p.prenom ? p.prenom.charAt(0) + '. ' : ''}${p.nom}` : p.prenom || "Joueur") : "Joueur";
      const cur = scorersMap.get(ev.scorerId) || { name, count: 0, minutes: [] as (number | string)[] };
      cur.count += 1;
      if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
        cur.minutes.push(ev.minute);
      }
      scorersMap.set(ev.scorerId, cur);
    });
    return Array.from(scorersMap.values());
  };

  const getOpponentScorers = (roster: Effectif) => {
    const events = (roster as any).match_events || [];
    const oppGoals = events.filter((e: any) => e.type === "opponent_goal" || e.team === "opponent");
    const scorersMap = new Map<string, { name: string; count: number; minutes: (number | string)[] }>();
    oppGoals.forEach((ev: any) => {
      const name = ev.scorerName?.trim() || "Buteur adverse";
      const cur = scorersMap.get(name) || { name, count: 0, minutes: [] as (number | string)[] };
      cur.count += 1;
      if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
        cur.minutes.push(ev.minute);
      }
      scorersMap.set(name, cur);
    });
    return Array.from(scorersMap.values());
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            {activeTab === "effectifs" ? "Matchs" : "Liste Globale"}
          </h1>
          <p className="text-gray-500 dark:text-gray-400">
            {activeTab === "effectifs"
              ? "Gérez vos feuilles de match, compositions et rapports de match."
              : "Consultez et gérez la liste globale de vos joueurs et leurs statistiques."}
          </p>
        </div>
        
        {/* Controls when in effectifs tab */}
        {activeTab === "effectifs" && (
          <div className="flex items-center gap-3">
            <select
              value={rosterPeriodFilter}
              onChange={(e) => setRosterPeriodFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
            >
              <option value="all">Toutes les Périodes</option>
              {uniquePeriods.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            

            
            <button
              onClick={() => {
                setSelectedRoster(null);
                setIsRosterModalOpen(true);
              }}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-500 px-4 text-sm font-medium text-white shadow-theme-xs hover:bg-brand-600 transition-colors"
            >
              + Nouveau Match
            </button>
          </div>
        )}
      </div>

      {activeTab === "liste" && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
          <PlayerTable
            players={coachPlayers}
            columns={["avatarNom", "poste", "sexe", "statut", "categorie", "saison", "matchsJoues", "actions"]}
            title="Liste Globale des Joueurs"
            showToolbar={true}
            hideStatusFilter={true}
            pageSize={10}
            availableCategories={userCategories}
            playerMatchCounts={playerMatchCounts}
            exportButton={(filteredList) => (
              <div className="relative" id="coach-export-menu">
                <button
                  type="button"
                  onClick={() => setIsExportOpen(!isExportOpen)}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-transparent bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 transition-colors cursor-pointer"
                  title="Exporter la liste des joueurs"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  <span>Exporter Excel / CSV</span>
                  <svg
                    className={`w-3.5 h-3.5 transition-transform ${isExportOpen ? "rotate-180" : ""}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {isExportOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-xl border border-gray-200 bg-white py-2 shadow-xl z-50 dark:border-gray-700 dark:bg-gray-800 animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-3 py-1.5 border-b border-gray-100 dark:border-gray-700">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                        Format d'export ({filteredList.length} joueurs)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExportExcel(filteredList)}
                      className="flex items-center gap-2.5 w-full px-4 py-2.5 text-left text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50 transition-colors cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span>Format Excel (.xls)</span>
                      <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold">Recommandé</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCSV(filteredList)}
                      className="flex items-center gap-2.5 w-full px-4 py-2.5 text-left text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50 transition-colors cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                      </svg>
                      <span>Format CSV (.csv)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            onViewPlayer={(player) => setSelectedViewPlayer(player)}
            onEditPlayer={(player) => setSelectedPlayer(player)}
            onEvaluatePlayer={(player) => setSelectedEvalPlayer(player)}
            emptyMessage="Aucun joueur trouvé pour vos catégories assignées."
          />
        </div>
      )}

      {activeTab === "effectifs" && (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          {loadingRosters ? (
            <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 md:gap-6">
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
            </div>
          ) : filteredRosters.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-gray-300 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900">
              <p className="text-gray-500">Aucun match trouvé pour ces critères.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 md:gap-6">
              {filteredRosters.map((roster) => {
                const { team1, team2, isToroHome } = parseTeams(roster.nom);
                const scorers = getScorers(roster);
                const oppScorers = getOpponentScorers(roster);
                const hasScore = roster.score_toro !== null && roster.score_toro !== undefined;
                const scoreLeft = isToroHome ? roster.score_toro : roster.score_adversaire;
                const scoreRight = isToroHome ? roster.score_adversaire : roster.score_toro;

                return (
                  <div key={roster.id} className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-3 sm:p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between">
                    <div>
                      {/* Top Date / Cat pill centered */}
                      <div className="flex justify-center mb-2 sm:mb-3">
                        <span
                          className="px-2 sm:px-3 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-center truncate max-w-full"
                          title={`${roster.date_match} • ${roster.categorie} • ${(roster.joueurs || []).length} joueurs`}
                        >
                          {roster.date_match} • {roster.categorie} • {(roster.joueurs || []).length} <span className="hidden sm:inline">joueurs</span><span className="sm:hidden">j.</span>
                        </span>
                      </div>

                      {/* Match Scoreboard Row */}
                      <div className="grid grid-cols-12 items-center gap-1 sm:gap-2 my-1.5 sm:my-2">
                        <div className="col-span-5 text-center min-w-0">
                          <span className="font-bold text-gray-900 dark:text-white text-xs sm:text-base block truncate" title={team1}>
                            {team1}
                          </span>
                        </div>

                        <div className="col-span-2 text-center min-w-0">
                          {hasScore ? (
                            <span className="font-black text-sm sm:text-xl text-gray-900 dark:text-white tracking-tight whitespace-nowrap">
                              {scoreLeft ?? 0} - {scoreRight ?? 0}
                            </span>
                          ) : (
                            <span className="font-bold text-[10px] sm:text-xs text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                              VS
                            </span>
                          )}
                        </div>

                        <div className="col-span-5 text-center min-w-0">
                          <span className="font-bold text-gray-900 dark:text-white text-xs sm:text-base block truncate" title={team2}>
                            {team2}
                          </span>
                        </div>
                      </div>

                      {/* Scorers Section */}
                      {(scorers.length > 0 || oppScorers.length > 0) && (
                        <div className="grid grid-cols-12 items-start gap-1 sm:gap-2 pt-1 pb-1.5 sm:pb-2 text-[10px] sm:text-xs text-gray-700 dark:text-gray-300">
                          {isToroHome ? (
                            <>
                              <div className="col-span-5 text-right space-y-0.5 min-w-0">
                                {scorers.map(s => {
                                  const minText = s.minutes.length > 0 ? ` (${s.minutes.map(m => String(m).includes("'") ? m : `${m}'`).join(", ")})` : (s.count > 1 ? ` (${s.count})` : "");
                                  return (
                                    <div key={s.name} className="font-medium truncate" title={`${s.name}${minText}`}>
                                      {s.name} <span className="font-normal text-[10px] opacity-80">{minText}</span>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="col-span-2 flex justify-center pt-0.5 min-w-0">
                                <span className="text-xs sm:text-sm leading-none">⚽</span>
                              </div>
                              <div className="col-span-5 text-left space-y-0.5 min-w-0">
                                {oppScorers.map(s => {
                                  const minText = s.minutes.length > 0 ? ` (${s.minutes.map(m => String(m).includes("'") ? m : `${m}'`).join(", ")})` : (s.count > 1 ? ` (${s.count})` : "");
                                  return (
                                    <div key={s.name} className="font-medium text-gray-600 dark:text-gray-400 truncate" title={`${s.name}${minText}`}>
                                      {s.name} <span className="font-normal text-[10px] opacity-80">{minText}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="col-span-5 text-right space-y-0.5 min-w-0">
                                {oppScorers.map(s => {
                                  const minText = s.minutes.length > 0 ? ` (${s.minutes.map(m => String(m).includes("'") ? m : `${m}'`).join(", ")})` : (s.count > 1 ? ` (${s.count})` : "");
                                  return (
                                    <div key={s.name} className="font-medium text-gray-600 dark:text-gray-400 truncate" title={`${s.name}${minText}`}>
                                      {s.name} <span className="font-normal text-[10px] opacity-80">{minText}</span>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="col-span-2 flex justify-center pt-0.5 min-w-0">
                                <span className="text-xs sm:text-sm leading-none">⚽</span>
                              </div>
                              <div className="col-span-5 text-left space-y-0.5 min-w-0">
                                {scorers.map(s => {
                                  const minText = s.minutes.length > 0 ? ` (${s.minutes.map(m => String(m).includes("'") ? m : `${m}'`).join(", ")})` : (s.count > 1 ? ` (${s.count})` : "");
                                  return (
                                    <div key={s.name} className="font-medium truncate" title={`${s.name}${minText}`}>
                                      {s.name} <span className="font-normal text-[10px] opacity-80">{minText}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {/* Statut Résultat & Fin de match */}
                      {hasScore ? (
                        <div className="my-1.5 flex justify-center">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white shadow-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-white"></span>
                            Enregistré
                          </span>
                        </div>
                      ) : (
                        <div className="my-1.5 flex justify-center">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            <svg className="w-3.5 h-3.5 text-amber-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            <span>En attente du résultat</span>
                          </span>
                        </div>
                      )}

                      {/* Statut Formation Tactique */}
                      {roster.tactique_id ? (
                        <div className="mt-2 mb-2 flex items-center justify-between text-[11px]">
                          <span className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                            <svg className="h-3.5 w-3.5 text-emerald-500 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                            </svg>
                            Formation officielle validée
                          </span>
                          <Link href={`/coach?tab=tactiques&planId=${roster.tactique_id}&effectifId=${roster.id}`} className="font-semibold underline text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200">
                            Voir le terrain
                          </Link>
                        </div>
                      ) : (
                        <div className="mt-2 mb-2 text-center">
                          <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                            <svg className="h-3.5 w-3.5 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            <span>Formation officielle non définie</span>
                          </div>
                          <Link href={`/coach?tab=tactiques&effectifId=${roster.id}`} className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 underline">
                            <span>Composer la formation</span> &rarr;
                          </Link>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 sm:gap-2 border-t border-gray-100 dark:border-gray-800 pt-2 sm:pt-3 mt-2 sm:mt-3">
                      {hasScore ? (
                        <button
                          onClick={() => setSelectedReportRoster(roster)}
                          className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 rounded-lg transition-colors border border-gray-200 dark:border-gray-700 shadow-xs cursor-pointer"
                        >
                          <svg className="w-3.5 h-3.5 shrink-0 text-gray-500 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                          <span>Voir le rapport</span>
                        </button>
                      ) : !roster.tactique_id ? (
                        <button
                          type="button"
                          disabled
                          className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-lg cursor-not-allowed shadow-xs"
                          title="La formation tactique doit être composée et validée avant de pouvoir saisir le score"
                        >
                          <svg className="w-3.5 h-3.5 shrink-0 text-gray-400 dark:text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                          <span>Saisir le score</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => setSelectedReportRoster(roster)}
                          className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors shadow-xs cursor-pointer active:scale-[0.98]"
                        >
                          <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                          <span>Saisir le score</span>
                        </button>
                      )}
                      
                      <div className="flex items-center justify-between sm:justify-end gap-1 sm:gap-1.5">
                        {hasScore && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickShare(roster);
                            }}
                            disabled={isSharingReport}
                            className="inline-flex items-center justify-center h-7 w-7 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200 transition-colors shadow-xs shrink-0 cursor-pointer disabled:opacity-50"
                            title="Partager ou télécharger le rapport officiel (PDF)"
                          >
                            <svg className="w-3.5 h-3.5 text-gray-600 dark:text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                            </svg>
                          </button>
                        )}
                        {!hasScore && (
                          <button
                            onClick={() => {
                              setSelectedRoster(roster);
                              setIsRosterModalOpen(true);
                            }}
                            className="inline-flex items-center justify-center h-7 w-7 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200 transition-colors shadow-xs shrink-0 cursor-pointer"
                            title="Modifier le match"
                          >
                            <svg className="w-3.5 h-3.5 text-gray-600 dark:text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                        )}
                        <button
                          onClick={() => setRosterToDelete(roster)}
                          className="inline-flex items-center justify-center h-7 w-7 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 dark:bg-red-900/30 dark:border-red-800 dark:text-red-400 transition-colors shadow-xs shrink-0 cursor-pointer"
                          title="Supprimer le match"
                        >
                          <svg className="w-3.5 h-3.5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <CoachPlayerStatusModal
        isOpen={!!selectedPlayer}
        onClose={() => setSelectedPlayer(null)}
        player={selectedPlayer}
        onSuccess={handleSuccessUpdate}
      />

      <PlayerViewModal
        isOpen={!!selectedViewPlayer}
        onClose={() => setSelectedViewPlayer(null)}
        player={selectedViewPlayer}
        hideParentsAndDocs={true}
      />

      <CoachPlayerEvaluationModal
        isOpen={!!selectedEvalPlayer}
        onClose={() => setSelectedEvalPlayer(null)}
        player={selectedEvalPlayer}
        onSuccess={() => {
          if (selectedEvalPlayer) {
            setEvalSuccessMessage(`Fiche d'évaluation enregistrée avec succès pour ${getPlayerFullName(selectedEvalPlayer)}.`);
          }
        }}
      />

      {evalSuccessMessage && (
        <ToastNotification
          message={evalSuccessMessage}
          type="success"
          onClose={() => setEvalSuccessMessage(null)}
        />
      )}

      <RosterFormModal
        isOpen={isRosterModalOpen}
        onClose={() => {
          setIsRosterModalOpen(false);
          setSelectedRoster(null);
        }}
        categories={categoriesToDisplay}
        players={coachPlayers}
        allPlayers={allActivePlayers}
        coachEmail={coachEmail}
        initialData={selectedRoster}
        onSuccess={handleRosterSuccess}
      />

      <ConfirmComponent />

      <PasswordConfirmModal
        isOpen={Boolean(rosterToDelete)}
        onClose={() => setRosterToDelete(null)}
        onConfirm={confirmDeleteRoster}
        title={`Supprimer le match ${rosterToDelete?.nom ? '"' + rosterToDelete.nom + '"' : ''}`}
        message="Attention : cette action est irréversible. La suppression de ce match supprimera définitivement tous les buts, passes décisives, cartons et statistiques associés à cette rencontre pour l'ensemble des joueurs."
        userEmail={userEmail}
        confirmText="Supprimer définitivement"
      />

      {selectedReportRoster && (
        <CoachMatchReportModal
          isOpen={!!selectedReportRoster}
          onClose={() => setSelectedReportRoster(null)}
          effectif={selectedReportRoster}
          players={allPlayers}
          onSuccess={(updatedRoster) => {
            setRosters(prev => prev.map(r => r.id === updatedRoster.id ? updatedRoster : r));
          }}
        />
      )}
    </div>
  );
}
