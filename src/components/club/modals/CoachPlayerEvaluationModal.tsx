"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Modal } from "@/components/ui/modal";
import { Player } from "@/types/club";
import { getPlayerFullName } from "@/lib/club/metrics";
import { supabase } from "@/lib/supabaseClient";
import { getCurrentSeason } from "@/lib/club/season";
import { useUserRole } from "@/context/UserRoleContext";
import { useConfirm } from "@/hooks/useConfirm";
import { useClubData } from "@/context/ClubDataContext";
import {
  FullEvaluationData,
  EvaluationFormType,
  U8EvaluationRatings,
  FieldU10U18Ratings,
  GoalkeeperRatings,
  U8EvaluationTests,
  AdvancedTests,
  PlayerEvaluationRecord,
  parseEvaluationComments,
  determineEvaluationType,
} from "@/types/evaluation";
import { OfficialEvaluationSheet } from "@/components/club/evaluations/OfficialEvaluationSheet";
import { FOOTBALL_POSITIONS, ALL_POSTE_VALUES } from "@/config/dashboard.config";

interface CoachPlayerEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  player: Player | null;
  onSuccess?: () => void;
  initialEvaluationId?: string | null;
  initialEvaluationData?: FullEvaluationData | null;
}

const DEFAULT_U8_RATINGS: U8EvaluationRatings = {
  aspectMental: 2,
  jeuPreSportif: 2,
  presentation: 2,
  jonglerieRebonds: 2,
  jonglerieSansRebonds: 2,
  contactBallon: 2,
  contactPlat: 2,
  contactInterieurExterieur: 2,
  contactCourt: 2,
  contactPointe: 2,
  contactTalon: 2,
};

const DEFAULT_FIELD_RATINGS: FieldU10U18Ratings = {
  competencesTechniques: 2,
  competencesTactiques: 2,
  competencesAttaque: 2,
  jeuFitnessConditionnement: 2,
  aspectMental: 2,
  presentation: 2,
  techniqueFinition: 2,
  passesPrecises: 2,
  equilibreVision: 2,
  dribblesFeintes: 2,
  passesLongues: 2,
  courirApresBallon: 2,
  techniqueDegagement: 2,
  positionnement: 2,
  competencesTackles: 2,
  canalisationRetard: 2,
  comprehensionDefensive1v1: 2,
  comprehensionPrincipes: 2,
};

const DEFAULT_GK_RATINGS: GoalkeeperRatings = {
  priseDeBalle: 2,
  ramassageGauche: 2,
  ramassageDroit: 2,
  demiSaut: 2,
  priseAerienne: 2,
  saut: 2,
  detente: 2,
  positionDeBase: 2,
  reactionAuSol: 2,
  anticipationBalleAuSol: 2,
  reflexe: 2,
  passeLongue: 2,
  techniqueDegagement: 2,
  comprehensionPrincipes: 2,
};

const DEFAULT_U8_TESTS: U8EvaluationTests = {
  motriciteSecondes: "",
  slalomSecondes: "",
};

const DEFAULT_ADVANCED_TESTS: AdvancedTests = {
  jonglagePiedFort: "",
  jonglagePiedFaible: "",
  jonglageAlterne: "",
  jonglageCuisseGauche: "",
  jonglageCuisseDroite: "",
  jonglageCuisseAlternee: "",
  vivacite: "",
  vitesse10M: "",
  vitesse20M: "",
  vitesse30M: "",
  vitesse40M: "",
};

function normalizeToStandardPoste(val?: string) {
  const trimmed = (val || "").trim();
  if (!trimmed) return "Milieu";
  const matched = ALL_POSTE_VALUES.find(
    (v) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") === trimmed.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  );
  return matched || trimmed;
}

const ALL_SYSTEM_CATEGORIES = [
  "ti toro",
  "U8",
  "U10",
  "U11",
  "U12",
  "U13",
  "U14",
  "U15",
  "U16",
  "U17",
  "U18",
  "U19",
  "U20",
  "fc toro",
  "Senior",
];



export const CoachPlayerEvaluationModal: React.FC<CoachPlayerEvaluationModalProps> = ({
  isOpen,
  onClose,
  player,
  onSuccess,
  initialEvaluationId = null,
  initialEvaluationData = null,
}) => {
  const { userEmail, isAdmin } = useUserRole();
  const { confirm, ConfirmComponent } = useConfirm();

  // Mode: "history" (list) | "create" (form) | "view" (full printable sheet)
  const [viewMode, setViewMode] = useState<"history" | "create" | "view">("history");
  const [evaluations, setEvaluations] = useState<PlayerEvaluationRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedSheetData, setSelectedSheetData] = useState<FullEvaluationData | null>(null);
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);
  const [editingEvaluationId, setEditingEvaluationId] = useState<string | null>(null);
  const [evaluationsLoaded, setEvaluationsLoaded] = useState(false);
  const initialEditHandled = React.useRef<string | null>(null);

  const handleDeleteEvaluation = (evaluationId: string) => {
    if (!isAdmin) return;

    confirm({
      title: "Supprimer la fiche d'évaluation",
      message: "Voulez-vous vraiment supprimer définitivement cette fiche d'évaluation ? Cette action est irréversible.",
      isDestructive: true,
      confirmText: "Supprimer",
      cancelText: "Annuler",
      onConfirm: async () => {
        try {
          const { error } = await supabase
            .from("player_evaluations")
            .delete()
            .eq("id", evaluationId);

          if (error) {
            console.error("Erreur suppression évaluation:", error);
            alert("Erreur lors de la suppression de la fiche d'évaluation.");
            return;
          }

          setEvaluations((prev) => {
            const updated = prev.filter((item) => item.id !== evaluationId);
            if (updated.length === 0) {
              setViewMode("create");
            } else if (viewMode === "view" && selectedSheetId === evaluationId) {
              setViewMode("history");
            }
            return updated;
          });

          if (selectedSheetId === evaluationId) {
            setSelectedSheetData(null);
            setSelectedSheetId(null);
          }

          if (onSuccess) {
            onSuccess();
          }
        } catch (err) {
          console.error("Erreur suppression évaluation:", err);
        }
      },
    });
  };

  const { players: allPlayers } = useClubData();

  // Form states (Pre-filled from player, editable, isolated)
  const [headerPlayerName, setHeaderPlayerName] = useState("");
  const [headerCategory, setHeaderCategory] = useState("U8");
  const [headerPoste, setHeaderPoste] = useState("Milieu");
  const [headerDate, setHeaderDate] = useState("");
  const [presencesCount, setPresencesCount] = useState("0");
  const [presencesTotal, setPresencesTotal] = useState("0");
  const [matchsCount, setMatchsCount] = useState("0");
  const [matchsTotal, setMatchsTotal] = useState("0");
  const [loadingStats, setLoadingStats] = useState(false);

  const availableFormCategories = useMemo(() => {
    const fromPlayers = (allPlayers || []).map((p) => p.categorie).filter(Boolean);
    const set = new Set([...ALL_SYSTEM_CATEGORIES, ...fromPlayers]);
    if (headerCategory && !set.has(headerCategory)) set.add(headerCategory);
    return Array.from(set);
  }, [allPlayers, headerCategory]);


  // Ratings per form type
  const [ratingsU8, setRatingsU8] = useState<U8EvaluationRatings>(DEFAULT_U8_RATINGS);
  const [ratingsField, setRatingsField] = useState<FieldU10U18Ratings>(DEFAULT_FIELD_RATINGS);
  const [ratingsGK, setRatingsGK] = useState<GoalkeeperRatings>(DEFAULT_GK_RATINGS);

  // Category player IDs for calculating totals
  const categoryPlayerIds = useMemo(() => {
    if (!player?.categorie) return player ? [player.id] : [];
    const pCat = player.categorie.trim().toLowerCase();
    const ids = (allPlayers || [])
      .filter((p) => (p.categorie || "").trim().toLowerCase() === pCat)
      .flatMap((p) => [p.id, ...(p.playerIds || []).map(String)]);
    return Array.from(new Set(ids));
  }, [player, allPlayers]);

  const fetchPlayerSportsStats = useCallback(async (targetPlayer: Player) => {
    setLoadingStats(true);
    try {
      const targetIds = [targetPlayer.id, ...(targetPlayer.playerIds || []).map(String)];

      // 1. Fetch individual attendances
      const { data: playerAtts, error: pError } = await supabase
        .from("player_attendance")
        .select("event_type, status, date, saison")
        .in("player_id", targetIds);

      if (pError) console.error("Error fetching player attendance:", pError);

      // 2. Fetch team attendances for this category
      const catIds = categoryPlayerIds.length > 0 ? categoryPlayerIds : targetIds;
      const { data: teamAtts, error: tError } = await supabase
        .from("player_attendance")
        .select("event_type, date, saison")
        .in("player_id", catIds);

      if (tError) console.error("Error fetching team attendance:", tError);

      type AttRecord = { event_type?: string; status?: string; date?: string; saison?: string };
      const pList: AttRecord[] = (playerAtts as any) || [];
      const tList: AttRecord[] = (teamAtts as any) || [];

      // 1. Presences (Entraînements) - exact duplicate of PlayerSportsTracking logic
      const trainingAtts = pList.filter((a) => a.event_type === "Entraînement");
      let present = 0;
      const trainingDates = new Set<string>();
      trainingAtts.forEach((a) => {
        if (a.date) trainingDates.add(a.date);
        if (a.status === "Présent") present++;
      });
      setPresencesCount(present.toString());
      setPresencesTotal(trainingDates.size.toString());

      // 2. Fetch matches registered in tblEffectifs for this category
      const targetCat = (targetPlayer.categorie || "").trim().toLowerCase();
      const { data: effectifsData, error: effError } = await supabase
        .from("tblEffectifs")
        .select("id, date_match, categorie, periode");

      if (effError) console.error("Error fetching effectifs for category:", effError);

      const catEffectifs = (effectifsData || []).filter((eff: any) =>
        (eff.categorie || "").trim().toLowerCase() === targetCat
      );

      // Matches registered for this category in tblEffectifs
      const categoryMatchDates = new Set<string>();
      catEffectifs.forEach((eff: any) => {
        if (eff.date_match) categoryMatchDates.add(eff.date_match);
      });

      // Include legacy team attendances if any
      const teamMatches = tList.filter((a) => a.event_type === "Match");
      teamMatches.forEach((a) => {
        if (a.date) categoryMatchDates.add(a.date);
      });

      // Matches where the player actually played (validated via match report)
      const playerMatches = pList.filter(
        (a) => a.event_type === "Match" && (a.status === "Présent" || a.status === "present")
      );
      const careerPlayerDates = new Set(playerMatches.map((a) => a.date).filter(Boolean));

      const playedCount = careerPlayerDates.size;
      const totalMatches = Math.max(playedCount, categoryMatchDates.size);

      setMatchsCount(playedCount.toString());
      setMatchsTotal(totalMatches.toString());
    } catch (err) {
      console.error("Erreur calcul stats joueur pour évaluation:", err);
    } finally {
      setLoadingStats(false);
    }
  }, [categoryPlayerIds]);

  // Tests per form type
  const [testsU8, setTestsU8] = useState<U8EvaluationTests>(DEFAULT_U8_TESTS);
  const [testsAdvanced, setTestsAdvanced] = useState<AdvancedTests>(DEFAULT_ADVANCED_TESTS);
  const [vivaciteMin, setVivaciteMin] = useState("");
  const [vivaciteSec, setVivaciteSec] = useState("");

  type DistanceKey = "10M" | "20M" | "30M" | "40M";
  const [vitesseMin, setVitesseMin] = useState<Record<DistanceKey, string>>({
    "10M": "",
    "20M": "",
    "30M": "",
    "40M": "",
  });
  const [vitesseSec, setVitesseSec] = useState<Record<DistanceKey, string>>({
    "10M": "",
    "20M": "",
    "30M": "",
    "40M": "",
  });

  const syncVivaciteToAdvanced = (minStr: string, secStr: string) => {
    const cleanMin = (minStr || "").trim();
    const cleanSec = (secStr || "").replace(",", ".").trim();
    const m = parseInt(cleanMin, 10) || 0;

    let finalVal = "";
    if (m > 0) {
      finalVal = `${m} min ${cleanSec || "0"} s`;
    } else if (cleanSec) {
      finalVal = `${cleanSec} s`;
    }

    setTestsAdvanced((p) => ({ ...p, vivacite: finalVal }));
  };

  const handleVivaciteMinChange = (val: string) => {
    const cleaned = val.replace(/\D/g, "");
    setVivaciteMin(cleaned);
    syncVivaciteToAdvanced(cleaned, vivaciteSec);
  };

  const handleVivaciteSecChange = (val: string) => {
    const cleaned = val.replace(/[^0-9.,]/g, "");
    setVivaciteSec(cleaned);
    syncVivaciteToAdvanced(vivaciteMin, cleaned);
  };

  const handleVivaciteBalance = () => {
    const cleanSec = (vivaciteSec || "").replace(",", ".").trim();
    const cleanMin = (vivaciteMin || "").trim();

    if (!cleanSec) return;

    const numSec = parseFloat(cleanSec);
    if (!isNaN(numSec) && numSec >= 60) {
      const extraMin = Math.floor(numSec / 60);
      const remainingSec = +(numSec % 60).toFixed(2);
      const currentMin = parseInt(cleanMin || "0", 10) || 0;
      const totalMin = currentMin + extraMin;
      const finalSecStr = remainingSec === 0 ? "0" : remainingSec.toString();

      setVivaciteMin(totalMin.toString());
      setVivaciteSec(finalSecStr);
      syncVivaciteToAdvanced(totalMin.toString(), finalSecStr);
    } else {
      syncVivaciteToAdvanced(cleanMin, cleanSec);
    }
  };

  const syncVitesseToAdvanced = (dist: DistanceKey, minStr: string, secStr: string) => {
    const cleanMin = (minStr || "").trim();
    const cleanSec = (secStr || "").replace(",", ".").trim();
    const m = parseInt(cleanMin, 10) || 0;

    let finalVal = "";
    if (m > 0) {
      finalVal = `${m} min ${cleanSec || "0"} s`;
    } else if (cleanSec) {
      finalVal = `${cleanSec} s`;
    }

    const fieldMap: Record<DistanceKey, 'vitesse10M' | 'vitesse20M' | 'vitesse30M' | 'vitesse40M'> = {
      "10M": "vitesse10M",
      "20M": "vitesse20M",
      "30M": "vitesse30M",
      "40M": "vitesse40M",
    };

    setTestsAdvanced((p) => ({ ...p, [fieldMap[dist]]: finalVal }));
  };

  const handleVitesseMinChange = (dist: DistanceKey, val: string) => {
    const cleaned = val.replace(/\D/g, "");
    setVitesseMin((prev) => ({ ...prev, [dist]: cleaned }));
    syncVitesseToAdvanced(dist, cleaned, vitesseSec[dist]);
  };

  const handleVitesseSecChange = (dist: DistanceKey, val: string) => {
    const cleaned = val.replace(/[^0-9.,]/g, "");
    setVitesseSec((prev) => ({ ...prev, [dist]: cleaned }));
    syncVitesseToAdvanced(dist, vitesseMin[dist], cleaned);
  };

  const handleVitesseBalance = (dist: DistanceKey) => {
    const cleanSec = (vitesseSec[dist] || "").replace(",", ".").trim();
    const cleanMin = (vitesseMin[dist] || "").trim();

    if (!cleanSec) return;

    const numSec = parseFloat(cleanSec);
    if (!isNaN(numSec) && numSec >= 60) {
      const extraMin = Math.floor(numSec / 60);
      const remainingSec = +(numSec % 60).toFixed(2);
      const currentMin = parseInt(cleanMin || "0", 10) || 0;
      const totalMin = currentMin + extraMin;
      const finalSecStr = remainingSec === 0 ? "0" : remainingSec.toString();

      setVitesseMin((prev) => ({ ...prev, [dist]: totalMin.toString() }));
      setVitesseSec((prev) => ({ ...prev, [dist]: finalSecStr }));
      syncVitesseToAdvanced(dist, totalMin.toString(), finalSecStr);
    } else {
      syncVitesseToAdvanced(dist, cleanMin, cleanSec);
    }
  };

  const [observations, setObservations] = useState("");
  const [coachName, setCoachName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dynamic automatic form detection:
  // If Poste contains "gardien" -> GOALKEEPER
  // Else if Category is "U8" -> U8
  // Else -> FIELD_U10_U18
  const activeFormType: EvaluationFormType = useMemo(() => {
    return determineEvaluationType(headerCategory, headerPoste);
  }, [headerCategory, headerPoste]);

  const isU10 = useMemo(() => {
    const cat = (headerCategory || player?.categorie || "").trim().toLowerCase();
    return cat.includes("u10") || cat.includes("u-10");
  }, [headerCategory, player?.categorie]);

  // Load evaluations history
  const fetchEvaluations = async () => {
    if (!player) return;
    setLoadingHistory(true);
    try {
      const { data, error } = await supabase
        .from("player_evaluations")
        .select("*")
        .eq("player_id", player.id)
        .order("evaluation_date", { ascending: false });

      if (error) throw error;

      const mapped: PlayerEvaluationRecord[] = (data || []).map((row: any) => ({
        id: row.id,
        player_id: row.player_id,
        coach_id: row.coach_id,
        evaluation_date: row.evaluation_date,
        saison: row.saison,
        created_at: row.created_at,
        comments: row.comments,
        parsedData: parseEvaluationComments(row.comments),
      }));

      setEvaluations(mapped);
      setEvaluationsLoaded(true);

      if (!initialEvaluationId) {
        if (mapped.length === 0) {
          setViewMode("create");
        } else {
          setViewMode("history");
        }
      }
    } catch (err) {
      console.error("Erreur récupération évaluations:", err);
      setEvaluationsLoaded(true);
      if (!initialEvaluationId) setViewMode("create");
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (isOpen && player) {
      setEvaluationsLoaded(false);
      if (!initialEvaluationId) {
        const today = new Date().toISOString().split("T")[0];
        setHeaderPlayerName(getPlayerFullName(player));
        setHeaderCategory(player.categorie || "U10");
        setHeaderPoste(normalizeToStandardPoste(player.poste));
        setHeaderDate(today);

        const defaultCoach = userEmail
          ? userEmail.split("@")[0].replace(/[._-]/g, " ")
          : "Coach";
        setCoachName(defaultCoach);

        setRatingsU8(DEFAULT_U8_RATINGS);
        setRatingsField(DEFAULT_FIELD_RATINGS);
        setRatingsGK(DEFAULT_GK_RATINGS);
        setTestsU8(DEFAULT_U8_TESTS);
        setTestsAdvanced(DEFAULT_ADVANCED_TESTS);
        setVivaciteMin("");
        setVivaciteSec("");
        setVitesseMin({ "10M": "", "20M": "", "30M": "", "40M": "" });
        setVitesseSec({ "10M": "", "20M": "", "30M": "", "40M": "" });
        setObservations("");
        fetchPlayerSportsStats(player);
      }

      fetchEvaluations();
    }
  }, [isOpen, player, fetchPlayerSportsStats, initialEvaluationId]);

  const handleStartNewForm = () => {
    setEditingEvaluationId(null);
    const today = new Date().toISOString().split("T")[0];
    if (player) {
      setHeaderPlayerName(getPlayerFullName(player));
      setHeaderCategory(player.categorie || "U10");
      setHeaderPoste(normalizeToStandardPoste(player.poste));
      setHeaderDate(today);
      fetchPlayerSportsStats(player);
    }
    setRatingsU8(DEFAULT_U8_RATINGS);
    setRatingsField(DEFAULT_FIELD_RATINGS);
    setRatingsGK(DEFAULT_GK_RATINGS);
    setTestsU8(DEFAULT_U8_TESTS);
    setTestsAdvanced(DEFAULT_ADVANCED_TESTS);
    setVivaciteMin("");
    setVivaciteSec("");
    setVitesseMin({ "10M": "", "20M": "", "30M": "", "40M": "" });
    setVitesseSec({ "10M": "", "20M": "", "30M": "", "40M": "" });
    setPresencesCount("0");
    setPresencesTotal("0");
    setMatchsCount("0");
    setMatchsTotal("0");
    setObservations("");
    setViewMode("create");
  };

  const splitDuration = (value?: string) => {
    const text = (value || "").trim();
    const minutes = text.match(/(\d+)\s*min/i)?.[1] || "";
    const seconds = text.match(/([\d.,]+)\s*s(?:ec)?/i)?.[1] || "";
    return { minutes, seconds };
  };

  const handleEditEvaluation = (evaluation: PlayerEvaluationRecord) => {
    const data = evaluation.parsedData;
    if (!data) {
      alert("Cette ancienne fiche ne peut pas être modifiée depuis ce formulaire.");
      return;
    }

    const header = data.header || ({} as FullEvaluationData["header"]);
    const [presenceCount = "0", presenceTotal = "0"] = (data.presences || header.presences || "0/0").split("/");
    const [matchCount = "0", matchTotal = "0"] = (data.matchsJoues || header.matchsJoues || "0/0").split("/");
    setEditingEvaluationId(evaluation.id);
    setSelectedSheetId(evaluation.id);
    setSelectedSheetData(data);
    setHeaderPlayerName(header.playerName || getPlayerFullName(player));
    setHeaderCategory(header.categorie || data.category || player.categorie || "U10");
    setHeaderPoste(normalizeToStandardPoste(header.poste || data.poste));
    setHeaderDate(header.evaluationDate || evaluation.evaluation_date || "");
    setPresencesCount(presenceCount);
    setPresencesTotal(presenceTotal);
    setMatchsCount(matchCount);
    setMatchsTotal(matchTotal);
    setRatingsU8({ ...DEFAULT_U8_RATINGS, ...data.ratingsU8 });
    setRatingsField({ ...DEFAULT_FIELD_RATINGS, ...data.ratingsField });
    setRatingsGK({ ...DEFAULT_GK_RATINGS, ...data.ratingsGK });
    setTestsU8({ ...DEFAULT_U8_TESTS, ...data.testsU8 });
    setTestsAdvanced({ ...DEFAULT_ADVANCED_TESTS, ...data.testsAdvanced });
    const vivacite = splitDuration(data.testsAdvanced?.vivacite);
    setVivaciteMin(vivacite.minutes);
    setVivaciteSec(vivacite.seconds);
    const distances = ["10M", "20M", "30M", "40M"] as const;
    const minutes: Record<DistanceKey, string> = { "10M": "", "20M": "", "30M": "", "40M": "" };
    const seconds: Record<DistanceKey, string> = { ...minutes };
    distances.forEach((distance) => {
      const key = `vitesse${distance}` as keyof AdvancedTests;
      const split = splitDuration(data.testsAdvanced?.[key]);
      minutes[distance] = split.minutes;
      seconds[distance] = split.seconds;
    });
    setVitesseMin(minutes);
    setVitesseSec(seconds);
    setObservations(data.observations || "");
    setCoachName(data.signatures?.coachName || data.evaluator_name || "Coach");
    setViewMode("create");
  };

  useEffect(() => {
    if (!initialEvaluationId) {
      initialEditHandled.current = null;
      return;
    }
    if (!isOpen || !player || initialEditHandled.current === initialEvaluationId) return;

    if (initialEvaluationData) {
      initialEditHandled.current = initialEvaluationId;
      handleEditEvaluation({
        id: initialEvaluationId,
        player_id: player.id,
        coach_id: initialEvaluationData.evaluator_name,
        evaluation_date: initialEvaluationData.header?.evaluationDate || "",
        saison: "",
        created_at: "",
        comments: JSON.stringify(initialEvaluationData),
        parsedData: initialEvaluationData,
      });
      return;
    }
    if (!evaluationsLoaded) return;

    const evaluation = evaluations.find((item) => item.id === initialEvaluationId);
    if (evaluation) {
      initialEditHandled.current = initialEvaluationId;
      handleEditEvaluation(evaluation);
    }
  }, [initialEvaluationId, initialEvaluationData, isOpen, player, evaluationsLoaded, evaluations]);

  if (!player) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const payload: FullEvaluationData = {
        version: 1,
        formType: activeFormType,
        category: headerCategory,
        poste: headerPoste,
        evaluator_name: coachName || "Coach",
        evaluator_role: "coach",
        header: {
          playerName: headerPlayerName,
          categorie: headerCategory,
          poste: headerPoste,
          evaluationDate: headerDate,
          presences: `${presencesCount || "0"}/${presencesTotal || "0"}`,
          matchsJoues: `${matchsCount || "0"}/${matchsTotal || "0"}`,
        },
        presences: `${presencesCount || "0"}/${presencesTotal || "0"}`,
        matchsJoues: `${matchsCount || "0"}/${matchsTotal || "0"}`,
        ratingsU8: activeFormType === "U8" ? ratingsU8 : undefined,
        ratingsField: activeFormType === "FIELD_U10_U18" ? ratingsField : undefined,
        ratingsGK: activeFormType === "GOALKEEPER" ? ratingsGK : undefined,
        testsU8: activeFormType === "U8" ? testsU8 : undefined,
        testsAdvanced: activeFormType !== "U8"
          ? (isU10 ? { ...testsAdvanced, vitesse30M: "", vitesse40M: "" } : testsAdvanced)
          : undefined,
        observations,
        signatures: {
          coachName: coachName || "Coach",
          date: headerDate,
        },
      };

      const finalComments = JSON.stringify(payload);

      const evaluationDate = headerDate || new Date().toISOString().split("T")[0];
      const record = {
        player_id: player.id,
        comments: finalComments,
        saison: getCurrentSeason(),
        evaluation_date: evaluationDate,
        coach_id: userEmail || "coach",
      };
      if (editingEvaluationId) {
        const { data: updated, error } = await supabase
          .from("player_evaluations")
          .update({ comments: finalComments, evaluation_date: evaluationDate })
          .eq("id", editingEvaluationId)
          .select("id")
          .maybeSingle();

        if (error) throw error;
        if (!updated) {
          throw new Error("Aucune fiche n'a été modifiée. Vérifiez vos droits de modification ou rechargez l'historique.");
        }
      } else {
        const { error } = await supabase.from("player_evaluations").insert([record]);
        if (error) throw error;
      }

      setObservations("");
      if (onSuccess) {
        onSuccess();
      }
      if (editingEvaluationId) {
        setEvaluations((previous) => previous.map((evaluation) => evaluation.id === editingEvaluationId
          ? { ...evaluation, comments: finalComments, evaluation_date: evaluationDate, parsedData: payload }
          : evaluation));
        setSelectedSheetId(editingEvaluationId);
        setSelectedSheetData(payload);
        setEditingEvaluationId(null);
        if (initialEvaluationId) onClose();
        else setViewMode("view");
      } else onClose();
    } catch (err: any) {
      console.error("Erreur enregistrement évaluation:", err);
      alert("Erreur lors de l'enregistrement : " + (err.message || "Erreur serveur"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderRatingRow = (
    label: string,
    currentVal: number,
    onChange: (val: number) => void
  ) => {
    return (
      <div className="flex items-center justify-between py-2 px-1 hover:bg-gray-50/50 dark:hover:bg-gray-800/30 rounded-md transition-colors">
        <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
          {label}
        </span>
        <div className="flex items-center gap-2.5 shrink-0">
          {[1, 2, 3, 4, 5].map((score) => {
            const isSelected = currentVal === score;
            return (
              <button
                type="button"
                key={score}
                onClick={() => onChange(score)}
                className={`w-7 h-7 rounded-full text-xs font-bold transition-all flex items-center justify-center ${
                  isSelected
                    ? "bg-[#ef233c] text-white shadow-sm ring-2 ring-[#ef233c]/30 scale-105"
                    : "bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-gray-400 hover:text-gray-900"
                }`}
              >
                {score}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className={`${viewMode === "view" ? "max-w-4xl" : "max-w-5xl"} mx-auto w-full`}
    >
      <div className="p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
        {/* Modal Top Header */}
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-gray-200 dark:border-gray-800">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-[#0a2347] text-white">
                {headerCategory || player.categorie || "Club"}
              </span>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                Évaluation de {getPlayerFullName(player)}
              </h3>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Saison {getCurrentSeason()}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {viewMode !== "history" && evaluations.length > 0 && (
              <button
                type="button"
                onClick={() => setViewMode("history")}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 transition-colors"
              >
                ← Historique ({evaluations.length})
              </button>
            )}

            {viewMode === "history" && (
              <button
                type="button"
                onClick={handleStartNewForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-brand-500 hover:bg-brand-600 text-white shadow-sm transition-colors"
              >
                <span>+</span> Nouveau formulaire
              </button>
            )}
          </div>
        </div>

        {/* VIEW 1: HISTORY OF EVALUATIONS */}
        {viewMode === "history" && (
          <div className="space-y-4">
            {loadingHistory ? (
              <div className="py-12 text-center text-sm text-gray-500">
                Chargement...
              </div>
            ) : evaluations.length === 0 ? (
              <div className="py-12 text-center bg-gray-50 dark:bg-gray-800/40 rounded-xl border border-dashed border-gray-200 dark:border-gray-800">
                <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                  Aucun formulaire enregistré pour ce joueur
                </p>
                <p className="text-xs text-gray-500 mt-1 mb-4">
                  Commencez le suivi de ce joueur en remplissant son premier formulaire d'évaluation.
                </p>
                <button
                  type="button"
                  onClick={handleStartNewForm}
                  className="px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-xs font-bold uppercase tracking-wider shadow-sm transition-colors"
                >
                  Remplir la fiche d'évaluation
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3">
                  {evaluations.map((ev) => {
                    const parsed = ev.parsedData;
                    const dateFormatted = new Date(
                      ev.evaluation_date
                    ).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    });

                    const labelType =
                      parsed?.formType === "GOALKEEPER"
                        ? "Gardien de But"
                        : parsed?.formType === "FIELD_U10_U18"
                        ? `Joueur de champ (${parsed.category || "U10-U18"})`
                        : `Catégorie ${parsed?.category || "U8"}`;

                    return (
                      <div
                        key={ev.id}
                        className="p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-brand-500/40 transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-[#0a2347] text-white">
                              {labelType}
                            </span>
                            <span className="text-xs font-bold text-gray-900 dark:text-white">
                              Évalué le {dateFormatted}
                            </span>
                            <span className="text-[11px] text-gray-400">
                              (Saison {ev.saison})
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-400">
                            Par : <strong className="text-gray-600 dark:text-gray-300">{parsed?.evaluator_name || ev.coach_id}</strong>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {parsed && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSheetData(parsed);
                                setSelectedSheetId(ev.id);
                                setViewMode("view");
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0a2347] hover:bg-[#0d2d62] text-white rounded-lg text-xs font-bold transition-colors shadow-xs"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                              </svg>
                              Ouvrir
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteEvaluation(ev.id)}
                              title="Supprimer la fiche d'évaluation"
                              className="inline-flex items-center justify-center p-1.5 rounded-lg text-red-600 hover:text-white hover:bg-red-600 bg-red-50 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-600 dark:hover:text-white transition-colors shadow-xs"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: FORM MODE */}
        {viewMode === "create" && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* 1. INFORMATIONS DU JOUEUR (Modifiable & Isolé) */}
            <div className="space-y-3 pb-5 border-b border-gray-200 dark:border-gray-800">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Nom & Prénom
                  </label>
                  <input
                    type="text"
                    required
                    value={headerPlayerName}
                    onChange={(e) => setHeaderPlayerName(e.target.value)}
                    className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Catégorie
                  </label>
                  <select
                    value={headerCategory}
                    onChange={(e) => setHeaderCategory(e.target.value)}
                    className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500 cursor-pointer"
                  >
                    {availableFormCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Poste
                  </label>
                  <select
                    value={headerPoste}
                    onChange={(e) => setHeaderPoste(e.target.value)}
                    className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500 cursor-pointer"
                  >
                    {headerPoste && !ALL_POSTE_VALUES.includes(headerPoste) && (
                      <option value={headerPoste}>{headerPoste}</option>
                    )}
                    {FOOTBALL_POSITIONS.map((group) => (
                      <optgroup key={group.group} label={group.group}>
                        {group.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Date Évaluation
                  </label>
                  <input
                    type="date"
                    required
                    value={headerDate}
                    onChange={(e) => setHeaderDate(e.target.value)}
                    className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              {/* Ligne 2 : Présences & Matchs Joués au format compact [ X ] / [ Total ] */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1">
                {/* PRÉSENCES (Aligné sous Nom & Prénom) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Présences
                  </label>
                  <div className="flex items-center gap-1.5 max-w-[170px]">
                    {/* Nombre joueur */}
                    <div className="relative flex-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={presencesCount}
                        onChange={(e) => setPresencesCount(e.target.value.replace(/\D/g, ""))}
                        className="w-full text-center text-xs font-mono font-bold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 py-1.5 pl-6 pr-1 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                      />
                      <div className="absolute left-2 top-1/2 -translate-y-1/2 text-emerald-600 pointer-events-none">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    </div>

                    {/* Barre fixe ineffaçable */}
                    <span className="text-gray-400 font-extrabold text-sm select-none">/</span>

                    {/* Total automatique */}
                    <div className="relative flex-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={presencesTotal}
                        onChange={(e) => setPresencesTotal(e.target.value.replace(/\D/g, ""))}
                        className="w-full text-center text-xs font-mono font-bold rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/50 py-1.5 px-1 text-gray-700 dark:text-gray-300 outline-none focus:border-brand-500 shadow-xs"
                        title="Total des entraînements (renseigné automatiquement par le système)"
                      />
                    </div>
                  </div>
                </div>

                {/* MATCHS JOUÉS (Aligné sous Catégorie) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                    Matchs Joués
                  </label>
                  <div className="flex items-center gap-1.5 max-w-[170px]">
                    {/* Nombre joueur */}
                    <div className="relative flex-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={matchsCount}
                        onChange={(e) => setMatchsCount(e.target.value.replace(/\D/g, ""))}
                        className="w-full text-center text-xs font-mono font-bold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 py-1.5 pl-6 pr-1 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                      />
                      <div className="absolute left-2 top-1/2 -translate-y-1/2 text-blue-600 pointer-events-none">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                    </div>

                    {/* Barre fixe ineffaçable */}
                    <span className="text-gray-400 font-extrabold text-sm select-none">/</span>

                    {/* Total automatique */}
                    <div className="relative flex-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={matchsTotal}
                        onChange={(e) => setMatchsTotal(e.target.value.replace(/\D/g, ""))}
                        className="w-full text-center text-xs font-mono font-bold rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/50 py-1.5 px-1 text-gray-700 dark:text-gray-300 outline-none focus:border-brand-500 shadow-xs"
                        title="Total des matchs de l'équipe (renseigné automatiquement par le système)"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Scale Legend */}
            <div className="flex flex-wrap items-center justify-between text-xs font-semibold text-gray-600 dark:text-gray-400 py-1.5 border-b border-gray-200 dark:border-gray-800">
              <span><strong className="text-gray-900 dark:text-white">1 :</strong> Besoin de dév.</span>
              <span><strong className="text-gray-900 dark:text-white">2 :</strong> Bien</span>
              <span><strong className="text-gray-900 dark:text-white">3 :</strong> Très Bien</span>
              <span><strong className="text-gray-900 dark:text-white">4 :</strong> Excellent</span>
              <span><strong className="text-gray-900 dark:text-white">5 :</strong> Supérieur</span>
            </div>

            {/* ======================================================== */}
            {/* CASE 1: GOALKEEPER FORM */}
            {/* ======================================================== */}
            {activeFormType === "GOALKEEPER" && (
              <div className="space-y-6">
                {/* 1. ÉVALUATION GÉNÉRALE GARDIEN (12) */}
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Évaluation Générale (Gardien)
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Prise de balle", ratingsGK.priseDeBalle, (val) => setRatingsGK(p => ({ ...p, priseDeBalle: val })))}
                    {renderRatingRow("Ramassage Gauche", ratingsGK.ramassageGauche, (val) => setRatingsGK(p => ({ ...p, ramassageGauche: val })))}
                    {renderRatingRow("Ramassage Droit", ratingsGK.ramassageDroit, (val) => setRatingsGK(p => ({ ...p, ramassageDroit: val })))}
                    {renderRatingRow("Demi saut", ratingsGK.demiSaut, (val) => setRatingsGK(p => ({ ...p, demiSaut: val })))}
                    {renderRatingRow("Prise aérienne", ratingsGK.priseAerienne, (val) => setRatingsGK(p => ({ ...p, priseAerienne: val })))}
                    {renderRatingRow("Saut", ratingsGK.saut, (val) => setRatingsGK(p => ({ ...p, saut: val })))}
                    {renderRatingRow("Détente", ratingsGK.detente, (val) => setRatingsGK(p => ({ ...p, detente: val })))}
                    {renderRatingRow("Position de Base", ratingsGK.positionDeBase, (val) => setRatingsGK(p => ({ ...p, positionDeBase: val })))}
                    {renderRatingRow("Réaction au Sol", ratingsGK.reactionAuSol, (val) => setRatingsGK(p => ({ ...p, reactionAuSol: val })))}
                    {renderRatingRow("Anticipation de balle au sol", ratingsGK.anticipationBalleAuSol, (val) => setRatingsGK(p => ({ ...p, anticipationBalleAuSol: val })))}
                    {renderRatingRow("Reflexe", ratingsGK.reflexe, (val) => setRatingsGK(p => ({ ...p, reflexe: val })))}
                    {renderRatingRow("Passe Longue", ratingsGK.passeLongue, (val) => setRatingsGK(p => ({ ...p, passeLongue: val })))}
                  </div>
                </div>

                {/* 2. QUALITÉS TECHNIQUES GARDIEN (2) */}
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Qualités Techniques (Gardien)
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Technique de dégagement", ratingsGK.techniqueDegagement, (val) => setRatingsGK(p => ({ ...p, techniqueDegagement: val })))}
                    {renderRatingRow("Compréhension des principes", ratingsGK.comprehensionPrincipes, (val) => setRatingsGK(p => ({ ...p, comprehensionPrincipes: val })))}
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* CASE 2: FIELD PLAYER U10-U18 FORM */}
            {/* ======================================================== */}
            {activeFormType === "FIELD_U10_U18" && (
              <div className="space-y-6">
                {/* 1. ÉVALUATION GÉNÉRALE (6) */}
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Évaluation Générale
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Compétences Techniques", ratingsField.competencesTechniques, (val) => setRatingsField(p => ({ ...p, competencesTechniques: val })))}
                    {renderRatingRow("Compétences Tactiques", ratingsField.competencesTactiques, (val) => setRatingsField(p => ({ ...p, competencesTactiques: val })))}
                    {renderRatingRow("Compétences d'Attaque", ratingsField.competencesAttaque, (val) => setRatingsField(p => ({ ...p, competencesAttaque: val })))}
                    {renderRatingRow("Jeu Fitness et Conditionnement", ratingsField.jeuFitnessConditionnement, (val) => setRatingsField(p => ({ ...p, jeuFitnessConditionnement: val })))}
                    {renderRatingRow("Aspect Mental / Auto Discipline", ratingsField.aspectMental, (val) => setRatingsField(p => ({ ...p, aspectMental: val })))}
                    {renderRatingRow("Présentation et Propreté", ratingsField.presentation, (val) => setRatingsField(p => ({ ...p, presentation: val })))}
                  </div>
                </div>

                {/* 2. QUALITÉS D'ATTAQUE (6) */}
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Qualités d'Attaque
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Technique de finition / compétences", ratingsField.techniqueFinition, (val) => setRatingsField(p => ({ ...p, techniqueFinition: val })))}
                    {renderRatingRow("Passes précises", ratingsField.passesPrecises, (val) => setRatingsField(p => ({ ...p, passesPrecises: val })))}
                    {renderRatingRow("Équilibre et Vision sous pression", ratingsField.equilibreVision, (val) => setRatingsField(p => ({ ...p, equilibreVision: val })))}
                    {renderRatingRow("Compétences de dribbles et feintes", ratingsField.dribblesFeintes, (val) => setRatingsField(p => ({ ...p, dribblesFeintes: val })))}
                    {renderRatingRow("Passes longues / Transversales", ratingsField.passesLongues, (val) => setRatingsField(p => ({ ...p, passesLongues: val })))}
                    {renderRatingRow("Courir après le ballon", ratingsField.courirApresBallon, (val) => setRatingsField(p => ({ ...p, courirApresBallon: val })))}
                  </div>
                </div>

                {/* 3. QUALITÉS DÉFENSIVES (6) */}
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Qualités Défensives
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Technique de dégagement", ratingsField.techniqueDegagement, (val) => setRatingsField(p => ({ ...p, techniqueDegagement: val })))}
                    {renderRatingRow("Positionnement", ratingsField.positionnement, (val) => setRatingsField(p => ({ ...p, positionnement: val })))}
                    {renderRatingRow("Compétences de tackles", ratingsField.competencesTackles, (val) => setRatingsField(p => ({ ...p, competencesTackles: val })))}
                    {renderRatingRow("Capacité de canalisation / retard", ratingsField.canalisationRetard, (val) => setRatingsField(p => ({ ...p, canalisationRetard: val })))}
                    {renderRatingRow("Compréhension défensive 1v1", ratingsField.comprehensionDefensive1v1, (val) => setRatingsField(p => ({ ...p, comprehensionDefensive1v1: val })))}
                    {renderRatingRow("Compréhension des principes", ratingsField.comprehensionPrincipes, (val) => setRatingsField(p => ({ ...p, comprehensionPrincipes: val })))}
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* CASE 3: U8 FORM */}
            {/* ======================================================== */}
            {activeFormType === "U8" && (
              <div className="space-y-6">
                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Évaluation Générale
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Aspect Mental / Auto Discipline", ratingsU8.aspectMental, (val) => setRatingsU8(p => ({ ...p, aspectMental: val })))}
                    {renderRatingRow("Jeu pré-sportif", ratingsU8.jeuPreSportif, (val) => setRatingsU8(p => ({ ...p, jeuPreSportif: val })))}
                    {renderRatingRow("Présentation et Propreté", ratingsU8.presentation, (val) => setRatingsU8(p => ({ ...p, presentation: val })))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Initiation à la Base Technique
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Jonglerie avec rebonds", ratingsU8.jonglerieRebonds, (val) => setRatingsU8(p => ({ ...p, jonglerieRebonds: val })))}
                    {renderRatingRow("Jonglerie sans rebonds", ratingsU8.jonglerieSansRebonds, (val) => setRatingsU8(p => ({ ...p, jonglerieSansRebonds: val })))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      Connaissance de la Surface de Contact
                    </h4>
                  </div>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {renderRatingRow("Contact avec ballon", ratingsU8.contactBallon, (val) => setRatingsU8(p => ({ ...p, contactBallon: val })))}
                    {renderRatingRow("Contact avec plat du pied", ratingsU8.contactPlat, (val) => setRatingsU8(p => ({ ...p, contactPlat: val })))}
                    {renderRatingRow("Contact intérieur et extérieur du pied", ratingsU8.contactInterieurExterieur, (val) => setRatingsU8(p => ({ ...p, contactInterieurExterieur: val })))}
                    {renderRatingRow("Contact court du pied", ratingsU8.contactCourt, (val) => setRatingsU8(p => ({ ...p, contactCourt: val })))}
                    {renderRatingRow("Contact pointe du pied", ratingsU8.contactPointe, (val) => setRatingsU8(p => ({ ...p, contactPointe: val })))}
                    {renderRatingRow("Contact talon du pied", ratingsU8.contactTalon, (val) => setRatingsU8(p => ({ ...p, contactTalon: val })))}
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* TESTS SECTION */}
            {/* ======================================================== */}
            {activeFormType === "U8" ? (
              /* U8 SIMPLE TESTS */
              <div className="space-y-2 pt-2">
                <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                    Résultats TEST
                  </h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Test de motricité (secondes)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 12.4"
                      value={testsU8.motriciteSecondes}
                      onChange={(e) => setTestsU8(p => ({ ...p, motriciteSecondes: e.target.value }))}
                      className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Test Slalom (secondes)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 15.1"
                      value={testsU8.slalomSecondes}
                      onChange={(e) => setTestsU8(p => ({ ...p, slalomSecondes: e.target.value }))}
                      className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* ADVANCED TESTS (U10-U18 & GOALKEEPER) */
              <div className="space-y-4 pt-2">
                <div className="border-b border-gray-200 dark:border-gray-800 pb-1.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                    Résultats TEST :
                  </h4>
                </div>

                {/* 1. Jonglage */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 block">
                    Test de Jonglage
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Pied fort</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglagePiedFort}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglagePiedFort: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Pied faible</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglagePiedFaible}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglagePiedFaible: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Alterné</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglageAlterne}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglageAlterne: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Cuisse gauche</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglageCuisseGauche}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglageCuisseGauche: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Cuisse droite</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglageCuisseDroite}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglageCuisseDroite: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500 mb-1">Cuisse alternée</label>
                      <input
                        type="text"
                        value={testsAdvanced.jonglageCuisseAlternee}
                        onChange={(e) => setTestsAdvanced(p => ({ ...p, jonglageCuisseAlternee: e.target.value }))}
                        className="w-full text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Vivacité & Vitesse */}
                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                    {/* Test de vivacité format [ 0 min ] : [ 00.00 s ] */}
                    <div className="md:col-span-12 lg:col-span-3">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5 h-4">
                        Test de vivacité
                      </span>
                      <div>
                        <div className="flex items-center justify-between mb-1 h-4 max-w-[190px]">
                          <label className="block text-[11px] font-semibold text-gray-500">
                            Chrono
                          </label>
                        </div>
                        <div className="flex items-center gap-1.5 max-w-[190px]">
                          {/* Case Minutes */}
                          <div className="relative w-20">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={vivaciteMin}
                              onChange={(e) => handleVivaciteMinChange(e.target.value)}
                              onBlur={handleVivaciteBalance}
                              className="w-full text-center text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 pl-1 pr-6 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                            />
                            <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px] font-bold text-gray-400 pointer-events-none">
                              min
                            </span>
                          </div>

                          <span className="text-gray-400 font-bold text-xs">:</span>

                          {/* Case Secondes */}
                          <div className="relative w-24">
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="00.00"
                              value={vivaciteSec}
                              onChange={(e) => handleVivaciteSecChange(e.target.value)}
                              onBlur={handleVivaciteBalance}
                              className="w-full text-center text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 pl-1 pr-5 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-gray-400 pointer-events-none">
                              s
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Test de vitesse - MÊME FORMAT [ 0 min ] : [ 00.00 s ] pour chaque distance */}
                    <div className="md:col-span-12 lg:col-span-9">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1.5 h-4">
                        Test de vitesse
                      </span>
                      <div className={`grid gap-3 ${isU10 ? "grid-cols-2 max-w-sm" : "grid-cols-2 sm:grid-cols-2 xl:grid-cols-4"}`}>
                        {(isU10 ? (["10M", "20M"] as DistanceKey[]) : (["10M", "20M", "30M", "40M"] as DistanceKey[])).map((dist) => (
                          <div key={dist} className="min-w-0">
                            <label className="block text-[11px] font-semibold text-center text-gray-500 mb-1 h-4">
                              {dist}
                            </label>
                            <div className="flex items-center gap-1 justify-center max-w-[170px] mx-auto">
                              {/* Case Minutes */}
                              <div className="relative flex-1 min-w-[50px]">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="0"
                                  value={vitesseMin[dist]}
                                  onChange={(e) => handleVitesseMinChange(dist, e.target.value)}
                                  onBlur={() => handleVitesseBalance(dist)}
                                  className="w-full text-center text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 pl-1 pr-5 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                                />
                                <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-gray-400 pointer-events-none">
                                  min
                                </span>
                              </div>

                              <span className="text-gray-400 font-bold text-xs">:</span>

                              {/* Case Secondes */}
                              <div className="relative flex-[1.3] min-w-[62px]">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="00.00"
                                  value={vitesseSec[dist]}
                                  onChange={(e) => handleVitesseSecChange(dist, e.target.value)}
                                  onBlur={() => handleVitesseBalance(dist)}
                                  className="w-full text-center text-xs font-mono font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 pl-1 pr-5 py-1.5 text-gray-900 dark:text-white outline-none focus:border-brand-500 shadow-xs"
                                />
                                <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-gray-400 pointer-events-none">
                                  s
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* OBSERVATIONS DU JOUEUR */}
            <div className="space-y-1.5 pt-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                Observations pour le joueur :
              </label>
              <textarea
                rows={4}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Écrivez ici vos remarques et conseils..."
                className="w-full text-xs rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 p-3 text-gray-900 dark:text-white outline-none focus:border-brand-500"
              />
            </div>

            {/* SIGNATURE COACH (PDG HIDDEN FOR COACH) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  Nom du Coach (Signature)
                </label>
                <input
                  type="text"
                  required
                  value={coachName}
                  onChange={(e) => setCoachName(e.target.value)}
                  className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  Date officielle
                </label>
                <input
                  type="date"
                  required
                  value={headerDate}
                  onChange={(e) => setHeaderDate(e.target.value)}
                  className="w-full text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-gray-900 dark:text-white outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-800">
              <button
                type="button"
                onClick={() => {
                  if (editingEvaluationId) setViewMode("view");
                  else if (evaluations.length > 0) setViewMode("history");
                  else onClose();
                }}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold uppercase tracking-wider shadow-sm transition-colors disabled:opacity-50"
              >
                {isSubmitting ? "Enregistrement..." : editingEvaluationId ? "Enregistrer les modifications" : "Enregistrer la fiche"}
              </button>
            </div>
          </form>
        )}

        {/* VIEW 3: FULL OFFICIAL SHEET (READ-ONLY / PRINT) */}
        {viewMode === "view" && selectedSheetData && (
          <OfficialEvaluationSheet
            data={selectedSheetData}
            showPdgSignature={true}
            isAdmin={isAdmin}
            onDelete={isAdmin && selectedSheetId ? () => handleDeleteEvaluation(selectedSheetId) : undefined}
            onClose={() => setViewMode("history")}
            onEdit={() => {
              const evaluation = evaluations.find((item) => item.id === selectedSheetId);
              if (evaluation) handleEditEvaluation(evaluation);
            }}
          />
        )}
      </div>

      <ConfirmComponent />
    </Modal>
  );
};
