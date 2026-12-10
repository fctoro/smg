"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import Badge from "@/components/ui/badge/Badge";
import Pagination from "@/components/tables/Pagination";
import { EyeIcon, PencilIcon, TrashBinIcon } from "@/icons";
import { Player } from "@/types/club";
import { PlayerColumnKey, DEFAULT_CATEGORIES } from "@/config/dashboard.config";
import {
  formatClubCurrency,
  formatClubDate,
  getPlayerFullName,
} from "@/lib/club/metrics";
import {
  colorFromPlayerStatus,
  paymentStatusLabel,
  playerStatusLabel,
} from "@/lib/club/status";

const defaultColumns: PlayerColumnKey[] = [
  "avatarNom",
  "poste",
  "sexe",
  "statut",
  "categorie",
  "saison",
  "actions",
];

import { useClubData } from "@/context/ClubDataContext";
import { getDynamicSeasonOptions, generatePlayerMatricule } from "@/lib/club/season";
import { TableBodySkeleton } from "@/components/ui/skeleton/Skeleton";
import { fetchProgrammes } from "@/lib/club/programmes";

interface PlayerTableProps {
  players: Player[];
  columns?: PlayerColumnKey[];
  title?: string;
  showToolbar?: boolean;
  pageSize?: number;
  emptyMessage?: string;
  onViewPlayer?: (player: Player) => void;
  onEditPlayer?: (player: Player) => void;
  onEvaluatePlayer?: (player: Player) => void;
  onDeletePlayer?: (player: Player) => void;
  onAddPaymentForPlayer?: (player: Player) => void;
  actionButton?: React.ReactNode;
  exportButton?: React.ReactNode | ((filteredPlayers: Player[]) => React.ReactNode);
  availableCategories?: string[];
  playerMatchCounts?: Map<string, number>;
  hideStatusFilter?: boolean;
}

export default function PlayerTable({
  players,
  columns = defaultColumns,
  title = "Joueurs",
  showToolbar = true,
  pageSize = 100,
  emptyMessage = "Aucun joueur trouvé.",
  onViewPlayer,
  onEditPlayer,
  onEvaluatePlayer,
  onDeletePlayer,
  onAddPaymentForPlayer,
  actionButton,
  exportButton,
  availableCategories,
  playerMatchCounts,
  hideStatusFilter = false,
}: PlayerTableProps) {
  const { hydrated, payments } = useClubData();

  const playerFinMap = useMemo(() => {
    const map = new Map<string, { totalPaid: number; balance: number; devise: "US" | "HTG"; isPaidInFull: boolean; hasPayments: boolean }>();
    const grouped = new Map<string, any[]>();

    (payments || []).forEach((p) => {
      // Isoler strictement les cotisations de saison des programmes spécifiques (ex: Coupe Vertière)
      if ((p.remarque || "").includes("[PROGRAMME:")) return;
      const pid = String(p.playerId);
      if (!grouped.has(pid)) grouped.set(pid, []);
      grouped.get(pid)!.push(p);
    });

    grouped.forEach((pList, pid) => {
      const uniquePayments: any[] = [];
      const seenKeys = new Set<string>();
      pList.forEach((p) => {
        const key = `${p.montant}_${p.datePaiement}_${(p.remarque || "").trim()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniquePayments.push(p);
        }
      });

      const hasHTG = uniquePayments.some(p => p.devise === "HTG" || (p.montantHTG && p.montantHTG > 0));
      const mainDevise: "US" | "HTG" = hasHTG ? "HTG" : "US";

      let totalPaid = 0;
      if (mainDevise === "HTG") {
        totalPaid = uniquePayments.reduce((acc, p) => {
          if (p.devise === "HTG" || (p.montantHTG && p.montantHTG > 0)) {
            return acc + (p.montantHTG || p.montant || 0);
          }
          const taux = p.taux || 130;
          return acc + ((p.montantUS || p.montant || 0) * taux);
        }, 0);
      } else {
        totalPaid = uniquePayments.reduce((acc, p) => {
          if (p.devise === "US" || (p.montantUS && p.montantUS > 0)) {
            return acc + (p.montantUS || p.montant || 0);
          }
          const taux = p.taux || 130;
          return acc + (taux > 0 ? (p.montantHTG || p.montant || 0) / taux : 0);
        }, 0);
      }

      let dossierTotalDueUSD = 0;
      pList.forEach((p) => {
        const remark = p.remarque || "";
        const match = remark.match(/\[TOTAL_DUE:\s*([\d.]+)\s*\]/i);
        if (match && match[1]) {
          const due = parseFloat(match[1]);
          if (!isNaN(due) && due > dossierTotalDueUSD) {
            dossierTotalDueUSD = due;
          }
        }
      });

      let taux = 130;
      const htgPayment = uniquePayments.find(p => p.devise === "HTG" || (p.montantHTG && p.montantHTG > 0));
      if (htgPayment) {
        taux = htgPayment.taux || 0;
        if (taux <= 1) {
          const tauxMatch = (htgPayment.remarque || "").match(/\[TAUX:\s*([\d.]+)\s*\]/i);
          taux = tauxMatch ? parseFloat(tauxMatch[1]) : 130;
        }
      }

      let balance = 0;
      let balanceDevise: "US" | "HTG" = "US";

      const totalPaidUSD = uniquePayments.reduce((acc, p) => {
        if (p.devise === "US" || (p.montantUS && p.montantUS > 0)) {
          return acc + (p.montantUS || p.montant || 0);
        }
        const pTaux = p.taux && p.taux > 1 ? p.taux : taux;
        return acc + (pTaux > 0 ? (p.montantHTG || p.montant || 0) / pTaux : 0);
      }, 0);

      const plObj = (players || []).find((pl) => String(pl.id) === String(pid));
      const plStatus = ((plObj?.statutJoueur || "") + " " + (plObj?.statut || "")).toLowerCase();
      const isSpecial = plStatus.includes("bourse") || plStatus.includes("demi");

      if (dossierTotalDueUSD > 0) {
        if (isSpecial && mainDevise === "HTG") {
          balanceDevise = "HTG";
          const dossierTotalDueHTG = dossierTotalDueUSD * taux;
          balance = Math.max(0, dossierTotalDueHTG - totalPaid);
        } else {
          balanceDevise = "US";
          balance = Math.max(0, dossierTotalDueUSD - totalPaidUSD);
        }
      }

      const isPaidInFull = dossierTotalDueUSD > 0 ? balance <= 0.01 : false;

      map.set(pid, {
        totalPaid: Math.round((balanceDevise === "HTG" ? totalPaid : totalPaidUSD) * 100) / 100,
        balance: Math.round(balance * 100) / 100,
        devise: balanceDevise,
        isPaidInFull,
        hasPayments: pList.length > 0,
      });
    });

    return map;
  }, [payments]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedSeason, setSelectedSeason] = useState("all");
  const [selectedProgramme, setSelectedProgramme] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [currentPageSize, setCurrentPageSize] = useState(pageSize);
  const [dbProgrammes, setDbProgrammes] = useState<string[]>([]);

  useEffect(() => {
    fetchProgrammes().then((data) => {
      if (data && data.length > 0) {
        setDbProgrammes(data.map((p) => p.nom));
      }
    });
  }, []);

  const visibleColumnSet = useMemo(
    () => new Set(columns.length > 0 ? columns : defaultColumns),
    [columns],
  );

  const categories = useMemo(() => {
    if (availableCategories) {
      return availableCategories;
    }
    const customCats = players.map((player) => player.categorie).filter(Boolean);
    const combined = [...DEFAULT_CATEGORIES, ...customCats];
    const uniqueMap = new Map<string, string>();
    combined.forEach((cat) => {
      const key = cat.trim().toLowerCase();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, cat.trim());
      }
    });
    return Array.from(uniqueMap.values());
  }, [players, availableCategories]);

  const seasons = useMemo(() => {
    const customSeasons: string[] = [];
    players.forEach((player) => {
      if (player.saison) customSeasons.push(player.saison);
      if (player.saisons && Array.isArray(player.saisons)) {
        customSeasons.push(...player.saisons);
      }
    });
    const allOptions = Array.from(new Set([...getDynamicSeasonOptions(), ...customSeasons]));
    return allOptions.sort((a, b) => b.localeCompare(a));
  }, [players]);

  const programmes = useMemo(() => {
    const customProgrammes = players.map((player) => player.programme).filter(Boolean) as string[];
    const allOptions = Array.from(new Set([...customProgrammes, ...dbProgrammes]));
    return allOptions.sort();
  }, [players, dbProgrammes]);

  const filteredPlayers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const normalizeSeason = (s: string) => String(s || "").replace(/^saison\s*/i, "").trim().toLowerCase();
    const targetSeasonNorm = normalizeSeason(selectedSeason);

    return players
      .filter((player) => {
        const fullName = getPlayerFullName(player).toLowerCase();
        const reversedName = `${player.nom || ""} ${player.prenom || ""}`.toLowerCase();
        const searchStr = `${fullName} ${reversedName} ${player.matricule || ""} ${player.parentNomPrenom || ""} ${player.email || ""} ${player.parentEmail || ""} ${player.telephone || ""} ${player.parentTelephone || ""} ${player.adresse || ""} ${player.parentAdresse || ""} ${player.statutJoueur || ""} ${player.poste || ""}`.toLowerCase();

        const nameMatches = !query || searchStr.includes(query);
        const categoryMatches =
          selectedCategory === "all" ||
          (player.categorie || "").trim().toLowerCase() === selectedCategory.trim().toLowerCase();
        const seasonMatches =
          selectedSeason === "all" ||
          player.saison === selectedSeason ||
          (player.saison && normalizeSeason(player.saison) === targetSeasonNorm) ||
          (player.saisons && player.saisons.some(s => s === selectedSeason || normalizeSeason(s) === targetSeasonNorm));
        const programmeMatches =
          selectedProgramme === "all" || player.programme === selectedProgramme;
        const statusMatches =
          hideStatusFilter ||
          selectedStatus === "all" ||
          player.statut === selectedStatus;
        return nameMatches && categoryMatches && seasonMatches && programmeMatches && statusMatches;
      })
      .sort((a, b) => {
        // 1. Statut Actif en premier (priorité aux joueurs actifs)
        const isAActif = (a.statut || "").toLowerCase() === "actif";
        const isBActif = (b.statut || "").toLowerCase() === "actif";
        if (isAActif && !isBActif) return -1;
        if (!isAActif && isBActif) return 1;

        // 2. Ordre alphabétique A-Z (Nom de famille, puis Prénom)
        const nomA = (a.nom || "").trim();
        const nomB = (b.nom || "").trim();
        const nomCompare = nomA.localeCompare(nomB, "fr", { sensitivity: "base" });
        if (nomCompare !== 0) return nomCompare;

        const prenomA = (a.prenom || "").trim();
        const prenomB = (b.prenom || "").trim();
        return prenomA.localeCompare(prenomB, "fr", { sensitivity: "base" });
      });
  }, [players, searchQuery, selectedCategory, selectedSeason, selectedProgramme, selectedStatus, hideStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / currentPageSize));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, selectedSeason, selectedProgramme, selectedStatus, currentPageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const pagedPlayers = useMemo(() => {
    const start = (currentPage - 1) * currentPageSize;
    return filteredPlayers.slice(start, start + currentPageSize);
  }, [currentPage, filteredPlayers, currentPageSize]);

  const visibleColumnsCount = Math.max(1, visibleColumnSet.size);
  const minTableWidth = visibleColumnsCount >= 10 ? "min-w-[1100px]" : "min-w-[950px]";

  const getSafeAvatarSrc = (photoUrl?: string) => {
    const trimmed = (photoUrl || "").trim();
    if (trimmed.length > 0 && !trimmed.includes("user-01")) {
      return trimmed;
    }
    return "/images/user/silhouette.svg";
  };

  return (
    <div className="w-full max-w-full overflow-hidden rounded-2xl border border-gray-200 bg-white px-4 pb-3 pt-4 dark:border-gray-800 dark:bg-white/[0.03] sm:px-6">
      {/* En-tête avec Titre à gauche, Boutons d'action à droite */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between w-full max-w-full min-w-0">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">
            {title}
          </h3>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {!hydrated && players.length === 0 ? "Chargement..." : `${filteredPlayers.length} joueur(s)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
          {actionButton ? (
            <div className="shrink-0 max-w-full">{actionButton}</div>
          ) : null}
          {exportButton ? (
            <div className="shrink-0 max-w-full">
              {typeof exportButton === "function" ? exportButton(filteredPlayers) : exportButton}
            </div>
          ) : null}
        </div>
      </div>

      {/* Barre d'outils de filtres responsive */}
      {showToolbar ? (
        <div className={`mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 ${hideStatusFilter ? "xl:grid-cols-4" : "xl:grid-cols-5"} w-full max-w-full min-w-0`}>
          <div className="min-w-0 w-full max-w-full">
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Rechercher un joueur"
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
            />
          </div>
          <div className="min-w-0 w-full max-w-full">
            <select
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
            >
              <option value="all">Toutes catégories</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 w-full max-w-full">
            <select
              value={selectedSeason}
              onChange={(event) => setSelectedSeason(event.target.value)}
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
            >
              <option value="all">Toutes les saisons</option>
              {seasons.map((season) => (
                <option key={season} value={season}>
                  {String(season).toLowerCase().startsWith('saison') ? season : `Saison ${season}`}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 w-full max-w-full">
            <select
              value={selectedProgramme}
              onChange={(event) => setSelectedProgramme(event.target.value)}
              className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
            >
              <option value="all">Tous les programmes</option>
              {programmes.map((prog) => (
                <option key={prog} value={prog}>
                  {prog}
                </option>
              ))}
            </select>
          </div>
          {!hideStatusFilter && (
            <div className="min-w-0 w-full max-w-full">
              <select
                value={selectedStatus}
                onChange={(event) => setSelectedStatus(event.target.value)}
                className="h-11 w-full min-w-0 max-w-full truncate rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
              >
                <option value="all">Tous statuts</option>
                <option value="actif">Actif</option>
                <option value="inactif">Inactif</option>
              </select>
            </div>
          )}
        </div>
      ) : null}

      {/* Indicateur de défilement mobile */}
      <div className="flex sm:hidden items-center justify-between gap-1 text-[11px] text-gray-400 dark:text-gray-500 mb-2 px-1">
        <span className="flex items-center gap-1.5">
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
          </svg>
          Glissez pour voir toutes les colonnes
        </span>
        <span className="font-semibold text-brand-600 dark:text-brand-400">↔ Défilement</span>
      </div>

      <div className="max-w-full overflow-x-auto custom-scrollbar">
        <Table className={`w-full ${minTableWidth}`}>
          <TableHeader className="border-y border-gray-100 dark:border-gray-800">
            <TableRow>
              {visibleColumnSet.has("avatarNom") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[220px]"
                >
                  Photo + Nom
                </TableCell>
              ) : null}
              {visibleColumnSet.has("poste") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[90px]"
                >
                  Poste
                </TableCell>
              ) : null}
              {visibleColumnSet.has("sexe") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[80px]"
                >
                  Sexe
                </TableCell>
              ) : null}
              {visibleColumnSet.has("statut") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[100px]"
                >
                  Statut
                </TableCell>
              ) : null}
              {visibleColumnSet.has("categorie") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[110px]"
                >
                  Catégorie
                </TableCell>
              ) : null}
              {visibleColumnSet.has("cotisation") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[110px]"
                >
                  Cotisation
                </TableCell>
              ) : null}
              {visibleColumnSet.has("montant") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[100px]"
                >
                  Montant
                </TableCell>
              ) : null}
              {visibleColumnSet.has("dernierPaiement") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[130px]"
                >
                  Dernier paiement
                </TableCell>
              ) : null}
              {visibleColumnSet.has("saison") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[100px]"
                >
                  Saison
                </TableCell>
              ) : null}
              {visibleColumnSet.has("programme") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[120px]"
                >
                  Programme
                </TableCell>
              ) : null}
              {visibleColumnSet.has("matchsJoues") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[110px]"
                >
                  Matchs joués
                </TableCell>
              ) : null}
              {visibleColumnSet.has("actions") ? (
                <TableCell
                  isHeader
                  className="py-3 px-4 text-start text-theme-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[140px]"
                >
                  Actions
                </TableCell>
              ) : null}
            </TableRow>
          </TableHeader>

          <TableBody className="divide-y divide-gray-100 dark:divide-gray-800">
            {!hydrated && players.length === 0 ? (
              <TableBodySkeleton rows={10} columns={visibleColumnsCount} />
            ) : pagedPlayers.length === 0 ? (
              <TableRow>
                <TableCell
                  className="py-6 text-center text-theme-sm text-gray-500 dark:text-gray-400"
                  colSpan={visibleColumnsCount}
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              pagedPlayers.map((player) => {
                const fullName = getPlayerFullName(player);
                const safeAvatarSrc = getSafeAvatarSrc(player.photoIdentiteUrl || player.photoUrl);
                const safeMatricule = player.matricule && !player.matricule.includes("XXXX")
                  ? player.matricule
                  : generatePlayerMatricule(player.id, player.saison, player.sourceDetection);

                const pidStr = String(player.id);
                const finData = playerFinMap.get(pidStr);
                const playerStatusLower = ((player as any).statutJoueur || "").toLowerCase();
                const isSponsored2500 = playerStatusLower.includes("sponsor") && (playerStatusLower.includes("2500") || playerStatusLower.includes("2 500"));
                const isSponsored100 = playerStatusLower.includes("sponsor") && !isSponsored2500;
                const isBoursier = (playerStatusLower.includes("bourse") && !playerStatusLower.includes("demi")) || isSponsored100;
                const isDemiBoursier = playerStatusLower.includes("demi") || isSponsored2500;

                const displayMontant = finData ? finData.totalPaid : player.cotisationMontant;
                const displayDevise = finData ? finData.devise : (player.cotisationDevise || "US");
                const isPaidInFull = finData ? finData.isPaidInFull : player.cotisationStatut === "paid";
                const hasBalance = finData ? finData.balance > 0 : false;

                const statusLabel = isSponsored100
                  ? "Sponsorisé (100%)"
                  : isSponsored2500
                  ? (isPaidInFull ? "Sponsorisé (Payé)" : hasBalance ? "Sponsorisé (Solde)" : "Sponsorisé (2 500 HTG)")
                  : isBoursier
                  ? "Boursier"
                  : isDemiBoursier
                  ? (isPaidInFull ? "Demi-bourse (Payé)" : hasBalance ? "Demi-bourse (Solde)" : "Demi-bourse")
                  : isPaidInFull
                  ? "Payé"
                  : hasBalance
                  ? "Solde dû"
                  : paymentStatusLabel[player.cotisationStatut];

                const badgeBgClass = isBoursier
                  ? "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-400"
                  : isDemiBoursier
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400"
                  : isPaidInFull
                  ? "bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-500"
                  : hasBalance
                  ? "bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-orange-400"
                  : "bg-error-50 text-error-700 dark:bg-error-500/15 dark:text-error-500";

                return (
                <TableRow key={player.id}>
                  {visibleColumnSet.has("avatarNom") ? (
                    <TableCell className="py-3 px-4 whitespace-nowrap min-w-[220px]">
                      <div className="flex items-center gap-3">
                        <Image
                          width={40}
                          height={40}
                          src={safeAvatarSrc}
                          alt={fullName}
                          className="h-10 w-10 shrink-0 rounded-full object-cover shadow-xs border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 p-0.5"
                          unoptimized
                        />
                        <div className="min-w-0">
                          <p className="text-theme-sm font-medium text-gray-800 dark:text-white/90 whitespace-nowrap">
                            {fullName}
                          </p>
                          <p className="text-theme-xs font-semibold text-brand-600 dark:text-brand-400 mt-1 flex items-center gap-1.5 whitespace-nowrap">
                            <span className="flex h-1.5 w-1.5 rounded-full bg-brand-500 shrink-0"></span>
                            {safeMatricule}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("poste") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[90px]">
                      {player.poste}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("sexe") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[80px]">
                      {player.sexe}
                    </TableCell>
                  ) : null}
                    {visibleColumnSet.has("statut") ? (
                      <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[100px]">
                        <Badge size="sm" color={colorFromPlayerStatus(player.statut)}>
                          {playerStatusLabel[player.statut]}
                        </Badge>
                      </TableCell>
                    ) : null}
                  {visibleColumnSet.has("categorie") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[110px]">
                      {player.categorie}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("cotisation") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[110px]">
                      <span
                        className={`inline-flex items-center justify-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium ${badgeBgClass}`}
                      >
                        {statusLabel}
                      </span>
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("montant") ? (
                    <TableCell className="py-3 px-4 text-theme-sm font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap min-w-[100px]">
                      {formatClubCurrency(displayMontant, displayDevise)}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("dernierPaiement") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[130px]">
                      {formatClubDate(player.dernierPaiement)}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("saison") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[100px]">
                      {player.saison || "-"}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("programme") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[120px]">
                      {player.programme || "-"}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("matchsJoues") ? (
                    <TableCell className="py-3 px-4 text-theme-sm font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap min-w-[110px]">
                      {playerMatchCounts?.get(player.id) ?? (player as any).matchsJoues ?? 0}
                    </TableCell>
                  ) : null}
                  {visibleColumnSet.has("actions") ? (
                    <TableCell className="py-3 px-4 text-theme-sm text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[140px]">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          className="inline-flex items-center justify-center text-gray-500 transition hover:text-brand-500 dark:text-gray-400 dark:hover:text-brand-400 cursor-pointer"
                          onClick={() => onViewPlayer?.(player)}
                          aria-label="Voir"
                          title="Voir"
                        >
                          <EyeIcon className="size-5" />
                        </button>
                        {onAddPaymentForPlayer && (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center text-emerald-600 transition hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
                            onClick={() => onAddPaymentForPlayer(player)}
                            aria-label="Effectuer un paiement"
                            title="Effectuer un paiement pour ce joueur"
                          >
                            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <rect x="2" y="5" width="20" height="14" rx="2" strokeLinecap="round" strokeLinejoin="round" />
                              <line x1="2" y1="10" x2="22" y2="10" strokeLinecap="round" strokeLinejoin="round" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M7 15h3" />
                            </svg>
                          </button>
                        )}
                        {onEvaluatePlayer && (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center text-brand-500 transition hover:text-brand-600 dark:text-brand-400 dark:hover:text-brand-300 cursor-pointer"
                            onClick={() => onEvaluatePlayer(player)}
                            aria-label="Évaluer"
                            title="Évaluer le joueur"
                          >
                            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                            </svg>
                          </button>
                        )}
                        {onEditPlayer && (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center text-gray-500 transition hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer"
                            onClick={() => onEditPlayer(player)}
                            aria-label="Modifier"
                            title="Modifier"
                          >
                            <PencilIcon className="size-5" />
                          </button>
                        )}
                        {onDeletePlayer && (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center text-error-500 transition hover:text-error-600 dark:text-error-500 dark:hover:text-error-400 cursor-pointer"
                            onClick={() => onDeletePlayer(player)}
                            aria-label="Supprimer"
                            title="Supprimer"
                          >
                            <TrashBinIcon className="size-5" />
                          </button>
                        )}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="mt-4 flex justify-end">
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
          pageSize={currentPageSize}
          onPageSizeChange={setCurrentPageSize}
        />
      </div>
    </div>
  );
}
