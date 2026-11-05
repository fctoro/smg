import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Modal } from "@/components/ui/modal";
import { Player, Effectif } from "@/types/club";
import { getPlayerFullName } from "@/lib/club/metrics";
import { createEffectif, updateEffectif } from "@/lib/club/effectifs";
import { deleteMatchAttendance } from "@/lib/club/attendance";
import { DEFAULT_CATEGORIES } from "@/config/dashboard.config";
import { getCurrentSeason, getDynamicSeasonOptions } from "@/lib/club/season";

interface RosterFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: string[];
  players: Player[];
  allPlayers?: Player[];
  coachEmail: string;
  initialData?: Effectif | null;
  onSuccess: (effectif: Effectif) => void;
}

export function RosterFormModal({
  isOpen,
  onClose,
  categories,
  players,
  allPlayers,
  coachEmail,
  initialData,
  onSuccess,
}: RosterFormModalProps) {
  const currentSeason = useMemo(() => getCurrentSeason(), []);
  const getTodayIsoDate = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const [nom, setNom] = useState("");
  const [adversaire, setAdversaire] = useState("");
  const [isCustomNom, setIsCustomNom] = useState(false);
  const [dateMatch, setDateMatch] = useState(() => getTodayIsoDate());
  const [periode, setPeriode] = useState(() => getCurrentSeason());

  const seasonOptions = useMemo(() => {
    const list = getDynamicSeasonOptions(5, 0);
    if (initialData?.periode) {
      const cleanInit = initialData.periode.replace(/^saison\s*/i, "").trim();
      if (!list.includes(cleanInit) && !list.includes(initialData.periode)) {
        list.push(initialData.periode);
      }
    }
    return list;
  }, [initialData]);
  const [categorie, setCategorie] = useState(categories[0] || "");
  const [browseCategory, setBrowseCategory] = useState<string>(categories[0] || "");
  const [filterMode, setFilterMode] = useState<"available" | "selected">("available");
  const [tactiqueId, setTactiqueId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPlayers, setSelectedPlayers] = useState<Set<string>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Helper to reliably check if player is in selected set (supporting string/number and alias IDs)
  const isPlayerSelected = useCallback((p: Player, set: Set<string>) => {
    if (!p) return false;
    const pId = String(p.id).trim();
    if (set.has(pId)) return true;
    if (Array.isArray(p.playerIds)) {
      return p.playerIds.some((aliasId) => set.has(String(aliasId).trim()));
    }
    return false;
  }, []);

  // The complete player pool (only active players, or already selected players)
  const fullPlayerPool = useMemo(() => {
    const pool = allPlayers && allPlayers.length > 0 ? allPlayers : players;
    return pool.filter(
      (p) => (p.statut || "").toLowerCase() === "actif" || isPlayerSelected(p, selectedPlayers)
    );
  }, [allPlayers, players, selectedPlayers, isPlayerSelected]);

  // All unique available categories in the system
  const allAvailableCategories = useMemo(() => {
    const fromPool = fullPlayerPool.map((p) => p.categorie).filter(Boolean);
    const set = new Set([...categories, ...DEFAULT_CATEGORIES, ...fromPool]);
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );
  }, [categories, fullPlayerPool]);

  const extractAdversaire = (title: string) => {
    if (!title) return "";
    const match = title.match(/(?:vs\.?|contre)\s*(.*)/i);
    if (match && match[1]?.trim()) {
      return match[1].trim();
    }
    return title.replace(/^FC Toro\s*[-–—]?\s*/i, "").trim();
  };

  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        setNom(initialData.nom);
        const parsedAdv = extractAdversaire(initialData.nom);
        setAdversaire(parsedAdv);
        setIsCustomNom(!initialData.nom.toLowerCase().startsWith("fc toro vs"));
        setDateMatch(initialData.date_match || getTodayIsoDate());
        const rawP = (initialData.periode || "").trim();
        const cleanP = rawP.replace(/^saison\s*/i, "").trim();
        setPeriode(cleanP || currentSeason);
        setCategorie(initialData.categorie);
        setBrowseCategory(initialData.categorie);
        setTactiqueId(initialData.tactique_id || "");
        const sanitizedJoueurs = (initialData.joueurs || []).map((id) => String(id).trim());
        setSelectedPlayers(new Set(sanitizedJoueurs));
      } else {
        setNom("");
        setAdversaire("");
        setIsCustomNom(false);
        setDateMatch(getTodayIsoDate());
        setPeriode(currentSeason);
        const initialCat = categories[0] || "U10";
        setCategorie(initialCat);
        setBrowseCategory(initialCat);
        setTactiqueId("");
        setSelectedPlayers(new Set());
      }
      setFilterMode("available");
      setError("");
    }
  }, [isOpen, initialData, categories]);

  // Selected players breakdown
  const selectedPlayersList = useMemo(() => {
    return fullPlayerPool.filter((p) => isPlayerSelected(p, selectedPlayers));
  }, [fullPlayerPool, selectedPlayers, isPlayerSelected]);

  const countMainCategory = selectedPlayersList.filter(
    (p) => (p.categorie || "").trim().toLowerCase() === categorie.trim().toLowerCase()
  ).length;

  const countPrets = selectedPlayersList.filter(
    (p) => (p.categorie || "").trim().toLowerCase() !== categorie.trim().toLowerCase()
  ).length;

  // Players to display depending on filter mode
  const displayedPlayers = useMemo(() => {
    let list: Player[] = [];
    if (filterMode === "selected") {
      list = selectedPlayersList;
    } else {
      const activeBrowse = (browseCategory || categorie).trim().toLowerCase();
      list = fullPlayerPool.filter(
        (p) => (p.categorie || "").trim().toLowerCase() === activeBrowse
      );
    }

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter((p) => getPlayerFullName(p).toLowerCase().includes(q));
  }, [filterMode, browseCategory, categorie, fullPlayerPool, selectedPlayersList, searchQuery]);

  const togglePlayer = (id: string | number) => {
    const sId = String(id).trim();
    const next = new Set(selectedPlayers);
    if (next.has(sId)) {
      next.delete(sId);
    } else {
      next.add(sId);
    }
    setSelectedPlayers(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nom || !dateMatch || !periode || !categorie) {
      setError("Veuillez remplir tous les champs obligatoires.");
      return;
    }
    if (selectedPlayers.size < 11) {
      setError(`Veuillez sélectionner au moins 11 joueurs (actuellement ${selectedPlayers.size}).`);
      return;
    }

    setIsSubmitting(true);
    setError("");

    const newJoueurs = Array.from(selectedPlayers);
    const payload: any = {
      nom,
      date_match: dateMatch,
      periode,
      categorie,
      joueurs: newJoueurs,
      tactique_id: tactiqueId || undefined,
      coach_email: coachEmail,
    };

    let result;
    if (initialData) {
      // Nettoyer automatiquement les données des joueurs retirés de l'effectif
      const originalJoueurs = initialData.joueurs || [];
      const newJoueursSet = new Set(newJoueurs);
      const removedPlayerIds = originalJoueurs.filter(id => !newJoueursSet.has(id));

      if (removedPlayerIds.length > 0) {
        const removedSet = new Set(removedPlayerIds);
        const existingEvents = (initialData.match_events || []) as any[];

        // Compter les buts marqués par les joueurs retirés
        const removedGoalsCount = existingEvents.filter(
          (e: any) => e.type === "goal" && e.scorerId && removedSet.has(e.scorerId)
        ).length;

        // Filtrer les événements pour retirer les actions des joueurs retirés
        const cleanedEvents = existingEvents.filter((e: any) => {
          if (e.scorerId && removedSet.has(e.scorerId)) return false;
          if (e.playerId && removedSet.has(e.playerId)) return false;
          return true;
        }).map((e: any) => {
          if (e.assistId && removedSet.has(e.assistId)) {
            const { assistId, ...rest } = e;
            return rest;
          }
          return e;
        });

        payload.match_events = cleanedEvents;

        // Déduire les buts des joueurs retirés du score
        if (removedGoalsCount > 0 && initialData.score_toro !== null && initialData.score_toro !== undefined) {
          payload.score_toro = Math.max(0, initialData.score_toro - removedGoalsCount);
        }

        // Supprimer la présence match pour ces joueurs retirés
        if (initialData.date_match) {
          try {
            await deleteMatchAttendance(initialData.date_match, removedPlayerIds);
          } catch (err) {
            console.error("Erreur nettoyage attendance pour joueurs retirés:", err);
          }
        }
      }

      result = await updateEffectif(initialData.id, payload);
    } else {
      result = await createEffectif(payload);
    }

    setIsSubmitting(false);

    if (result.error) {
      setError(result.error);
    } else if (result.data) {
      onSuccess(result.data);
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      showCloseButton={false}
      className="max-w-4xl w-full p-0 !overflow-hidden rounded-3xl border border-gray-200 dark:border-gray-800 shadow-2xl"
    >
      <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh] overflow-hidden rounded-3xl bg-white dark:bg-gray-900">
        <div className="shrink-0 border-b border-gray-200 dark:border-gray-800 px-6 py-4 flex items-center justify-between bg-white dark:bg-gray-900">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              {initialData ? "Modifier le match" : "Nouveau Match"}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Composition de la feuille de match et convocation des joueurs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm border border-red-200 dark:bg-red-950/40 dark:border-red-900/50">
            {error}
          </div>
        )}

        {/* ADVERSAIRE */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Adversaire (Club opposé) *
            </label>
            <button
              type="button"
              onClick={() => setIsCustomNom(!isCustomNom)}
              className="text-xs text-brand-600 dark:text-brand-400 hover:underline"
            >
              {isCustomNom ? "Mode standard (FC Toro vs ...)" : "Personnaliser le titre complet"}
            </button>
          </div>

          <div className="space-y-2">
            <div className="relative">
              <input
                type="text"
                list="opponents-list"
                value={adversaire}
                onChange={(e) => {
                  const val = e.target.value;
                  setAdversaire(val);
                  if (!isCustomNom) {
                    setNom(val ? `FC Toro vs ${val}` : "");
                  }
                }}
                placeholder="ex: Champion, Violette AC, Shana..."
                className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 text-sm font-semibold text-gray-900 dark:text-white placeholder:font-normal focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
              />
              <datalist id="opponents-list">
                <option value="Champion" />
                <option value="Shana" />
                <option value="Violette AC" />
                <option value="Don Bosco FC" />
                <option value="Real Hope FA" />
                <option value="Tempête FC" />
                <option value="Cavaly AS" />
                <option value="Baltimore SC" />
                <option value="FICA" />
                <option value="Racing Club Haïtien" />
                <option value="AS Capoise" />
                <option value="Ouanaminthe FC" />
                <option value="Juventus des Cayes" />
                <option value="Triomphe Liancourt" />
                <option value="America des Cayes" />
              </datalist>
            </div>

            {isCustomNom ? (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Titre personnalisé du match *</label>
                <input
                  type="text"
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="ex: Tournoi d'été - FC Toro vs ..."
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-2 text-sm text-gray-900 dark:text-white"
                />
              </div>
            ) : (
              <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                <span>🏆 Titre généré :</span>
                <span className="font-bold text-red-600 dark:text-red-400">{nom || "FC Toro vs [Adversaire]"}</span>
              </div>
            )}
          </div>
        </div>

        {/* DATE, SAISON & CATÉGORIE DU MATCH */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Date du match *
            </label>
            <input
              type="date"
              value={dateMatch}
              onChange={(e) => setDateMatch(e.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 text-sm text-gray-900 dark:text-white focus:border-brand-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Période / Saison *
            </label>
            <select
              value={periode}
              onChange={(e) => setPeriode(e.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 text-sm font-semibold text-gray-900 dark:text-white focus:border-brand-500 cursor-pointer"
            >
              {seasonOptions.map((s) => {
                const clean = s.replace(/^saison\s*/i, "").trim();
                const isCurrent = clean === currentSeason;
                return (
                  <option key={clean} value={clean}>
                    Saison {clean}{isCurrent ? " (En cours)" : ""}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Catégorie du match *
            </label>
            <select
              value={categorie}
              onChange={(e) => {
                const nextCat = e.target.value;
                setCategorie(nextCat);
                setBrowseCategory(nextCat);
              }}
              disabled={!!initialData}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-2.5 text-sm font-semibold text-gray-900 dark:text-white disabled:opacity-50 cursor-pointer"
            >
              {allAvailableCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {/* SECTION SÉLECTION DES JOUEURS & PRÊT */}
        <div className="space-y-3 pt-2">
          {/* Header Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-800 pb-2">
            <div>
              <div className="flex items-center gap-2">
                <label className="text-sm font-bold text-gray-900 dark:text-white">
                  Joueurs convoqués
                </label>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                Au moins 11 joueurs requis (11 titulaires + remplaçants).
              </p>
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center gap-1.5 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setFilterMode("available");
                  setSearchQuery("");
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors ${filterMode === "available" ? "bg-brand-500 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"}`}
              >
                Parcourir
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMode("selected");
                  setSearchQuery("");
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors ${filterMode === "selected" ? "bg-brand-500 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"}`}
              >
                Sélectionnés ({selectedPlayers.size})
              </button>
            </div>
          </div>

          {/* Controls: Browse Category (for Prêt) & Search */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-gray-50 dark:bg-gray-900/60 p-3 rounded-xl border border-gray-200 dark:border-gray-800">
            {filterMode === "available" ? (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                  Effectif à parcourir :
                </label>
                <select
                  value={browseCategory}
                  onChange={(e) => setBrowseCategory(e.target.value)}
                  className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500 cursor-pointer"
                >
                  <option value={categorie}>
                    ⚽ {categorie} (Catégorie officielle du match)
                  </option>
                  <optgroup label="Joueurs en prêt (Autres catégories du club)">
                    {allAvailableCategories
                      .filter((c) => c !== categorie)
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>
            ) : (
              <div className="flex items-center text-xs text-gray-500 dark:text-gray-400">
                Liste des {selectedPlayers.size} joueurs retenus sur cette feuille.
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                Rechercher un joueur :
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Nom ou prénom..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 py-1.5 pl-8 pr-3 text-xs text-gray-900 dark:text-white"
                />
                <svg className="w-4 h-4 text-gray-400 absolute left-2.5 top-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
            </div>
          </div>

          {/* Player List */}
          <div className="max-h-72 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-xl divide-y divide-gray-100 dark:divide-gray-800 bg-white dark:bg-gray-900">
            {displayedPlayers.length === 0 ? (
              <p className="p-4 text-xs text-gray-500 text-center italic">
                {filterMode === "selected"
                  ? searchQuery
                    ? `Aucun joueur sélectionné ne correspond à "${searchQuery}".`
                    : "Aucun joueur sélectionné pour le moment."
                  : searchQuery
                  ? `Aucun joueur trouvé pour "${searchQuery}".`
                  : `Aucun joueur dans la catégorie ${browseCategory}.`}
              </p>
            ) : (
              displayedPlayers.map((p) => {
                const isSelected = isPlayerSelected(p, selectedPlayers);
                const isEnPret = (p.categorie || "").trim().toLowerCase() !== categorie.trim().toLowerCase();

                return (
                  <label
                    key={p.id}
                    className={`flex items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer transition-colors ${isSelected ? "bg-brand-50/40 dark:bg-brand-950/20" : ""}`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => togglePlayer(p.id)}
                        className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                      />
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-gray-900 dark:text-white">
                            {getPlayerFullName(p)}
                          </span>
                          {isEnPret && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                              {p.categorie || "Autre"} • En prêt
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-gray-500 dark:text-gray-400">
                          {p.poste || "Poste non défini"}
                        </span>
                      </div>
                    </div>

                    <span className={`text-[11px] font-semibold ${isSelected ? "text-brand-600 dark:text-brand-400" : "text-gray-400"}`}>
                      {isSelected ? "Sélectionné" : "Non retenu"}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        </div>

        {/* MODAL ACTIONS FOOTER (Pinned) */}
        <div className="shrink-0 px-6 py-4 border-t border-gray-200 dark:border-gray-800 flex justify-end gap-3 bg-white dark:bg-gray-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2 text-xs font-bold uppercase tracking-wider text-white bg-brand-500 rounded-lg hover:bg-brand-600 shadow-sm transition-colors disabled:opacity-50"
          >
            {isSubmitting ? "Sauvegarde..." : "Sauvegarder le match"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
