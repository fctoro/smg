import React, { useState, useEffect, useMemo } from "react";
import { Modal } from "@/components/ui/modal";
import { Effectif, Player } from "@/types/club";
import { updateEffectif } from "@/lib/club/effectifs";
import { syncMatchAttendance } from "@/lib/club/attendance";
import { getPlayerFullName } from "@/lib/club/metrics";
import { getTacticalPlan, getCategoryTeamSize } from "@/lib/club/tactics";
import Image from "next/image";
import { shareOrDownloadMatchReport } from "@/lib/club/matchReportPdf";

interface MatchEvent {
  id: string;
  type: "goal" | "yellow_card" | "red_card" | "opponent_goal" | "appearance";
  scorerId?: string; // Player who scored or got carded (FC Toro)
  scorerName?: string; // Opponent player name (free text)
  assistId?: string; // FC Toro assister player ID
  assistName?: string; // Opponent assister name (free text)
  minute?: number | string;
  team?: "toro" | "opponent";
  secondYellow?: boolean; // Vrai si ce carton rouge est la conséquence automatique d'un 2e carton jaune
  linkedRedCardId?: string; // Si 2e carton jaune, lien vers le carton rouge généré
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  effectif: Effectif;
  players: Player[];
  onSuccess: (updatedEffectif: Effectif) => void;
}

export default function CoachMatchReportModal({ isOpen, onClose, effectif, players, onSuccess }: Props) {
  const [events, setEvents] = useState<MatchEvent[]>(effectif.match_events || []);
  const [strengths, setStrengths] = useState(effectif.coach_notes_strengths || "");
  const [weaknesses, setWeaknesses] = useState(effectif.coach_notes_weaknesses || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const isMatchRecorded = effectif.score_toro !== null && effectif.score_toro !== undefined;

  const handleShare = async (action: "auto" | "share" | "download" = "auto") => {
    setIsSharing(true);
    try {
      const res = await shareOrDownloadMatchReport({ effectif, players, action });
      if (res.method === "share") {
        setShareFeedback("Rapport partagé avec succès !");
      } else if (res.method === "download") {
        setShareFeedback("Rapport PDF téléchargé avec succès !");
      }
      setTimeout(() => setShareFeedback(null), 3500);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSharing(false);
    }
  };

  // Score calculé automatiquement et dynamiquement à partir des faits de jeu (buteurs)
  const scoreToro = useMemo(() => {
    return events.filter(e => e.type === "goal" && (e.team === "toro" || !e.team)).length;
  }, [events]);

  const scoreAdv = useMemo(() => {
    return events.filter(e => e.type === "opponent_goal" || e.team === "opponent").length;
  }, [events]);

  // Home / Away toggle state
  const [isToroHome, setIsToroHome] = useState(true);

  // Editable Opponent Name state
  const [opponentName, setOpponentName] = useState("ADVERSAIRE");

  // New Event creation popup state
  const [activeModalType, setActiveModalType] = useState<"goal" | "yellow_card" | "red_card" | "opponent_goal" | null>(null);
  const [newScorerId, setNewScorerId] = useState("");
  const [newAssistId, setNewAssistId] = useState("");
  const [newOpponentScorerName, setNewOpponentScorerName] = useState("");
  const [newOpponentAssistName, setNewOpponentAssistName] = useState("");
  const [newMinute, setNewMinute] = useState("");
  const [newOpponentMinute, setNewOpponentMinute] = useState("");
  const [playedPlayerIds, setPlayedPlayerIds] = useState<Set<string>>(new Set());

  const togglePlayerPlayed = (id: string) => {
    setPlayedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllPlayed = () => {
    setPlayedPlayerIds(new Set(effectif.joueurs || []));
  };

  const teamSize = getCategoryTeamSize(effectif?.categorie);

  const selectStartersOnly = () => {
    const dbTacticalEvent = (effectif.match_events || []).find((e: any) => e.type === "tactique_plan");
    const plan = effectif.tactique_plan || dbTacticalEvent || getTacticalPlan(effectif.tactique_id || effectif.id);
    const starters = plan && plan.assignments ? (Object.values(plan.assignments) as string[]) : [];
    if (starters.length > 0) {
      setPlayedPlayerIds(new Set(starters));
    } else {
      setPlayedPlayerIds(new Set((effectif.joueurs || []).slice(0, teamSize)));
    }
  };

  // Extract initial Opponent Name & Home/Away
  const extractOpponent = (title: string) => {
    if (!title) return { name: "ADVERSAIRE", isHome: true };
    const lower = title.toLowerCase();
    if (lower.startsWith("fc toro vs") || lower.startsWith("fc toro -")) {
      const match = title.match(/(?:vs\.?|contre|-)\s*(.*)/i);
      return { name: match && match[1]?.trim() ? match[1].trim() : "ADVERSAIRE", isHome: true };
    } else if (lower.includes("vs fc toro") || lower.includes("contre fc toro")) {
      const parts = title.split(/(?:vs\.?|contre)\s*fc toro/i);
      return { name: parts[0]?.trim() || "ADVERSAIRE", isHome: false };
    }
    const match = title.match(/(?:vs\.?|contre)\s*(.*)/i);
    if (match && match[1]?.trim()) {
      return { name: match[1].trim(), isHome: true };
    }
    const cleaned = title.replace(/^FC Toro\s*/i, "").trim();
    return { name: cleaned || "ADVERSAIRE", isHome: true };
  };

  // Reset form when effectif changes
  useEffect(() => {
    if (isOpen) {
      const rawEvents: MatchEvent[] = effectif.match_events || [];

      // Harmonisation automatique : si un joueur a >= 2 cartons jaunes sans carton rouge associé,
      // on lui associe automatiquement son carton rouge pour 2e carton jaune.
      const yellowCounts = new Map<string, number>();
      rawEvents.forEach((e) => {
        if (e.type === "yellow_card" && e.scorerId) {
          yellowCounts.set(e.scorerId, (yellowCounts.get(e.scorerId) || 0) + 1);
        }
      });

      let normalizedEvents = [...rawEvents];
      yellowCounts.forEach((count, pid) => {
        if (count >= 2) {
          const hasRed = normalizedEvents.some((e) => e.type === "red_card" && e.scorerId === pid);
          if (!hasRed) {
            normalizedEvents.push({
              id: `red-2y-${pid}-${Math.random().toString(36).substring(7)}`,
              type: "red_card",
              scorerId: pid,
              team: "toro",
              secondYellow: true,
            });
          }
        }
      });

      setEvents(normalizedEvents);
      setStrengths(effectif.coach_notes_strengths || "");
      setWeaknesses(effectif.coach_notes_weaknesses || "");
      setError(null);
      setActiveModalType(null);
      setNewOpponentScorerName("");
      setNewOpponentAssistName("");

      // Initialize playedPlayerIds from existing appearance events or pitch starters
      const existingAppearanceEvents = (effectif.match_events || []).filter((e: any) => e.type === "appearance");
      let initialPlayed = new Set<string>();
      if (existingAppearanceEvents.length > 0) {
        initialPlayed = new Set(existingAppearanceEvents.map((e: any) => e.scorerId || e.id.replace("app-", "")));
      } else {
        const dbTacticalEvent = (effectif.match_events || []).find((e: any) => e.type === "tactique_plan");
        const plan = effectif.tactique_plan || dbTacticalEvent || getTacticalPlan(effectif.tactique_id || effectif.id);
        const starters = plan && plan.assignments ? (Object.values(plan.assignments) as string[]) : [];
        if (starters.length > 0) {
          initialPlayed = new Set(starters);
        } else {
          const initialStarters = (effectif.joueurs || []).slice(0, teamSize);
          initialPlayed = new Set(initialStarters.length > 0 ? initialStarters : effectif.joueurs || []);
        }
      }

      // Inévitablement : Tout joueur avec un événement (buteur, passeur, carton) est forcément coché
      (effectif.match_events || []).forEach((ev: any) => {
        if (ev.team === "toro" || !ev.team) {
          if (ev.scorerId) initialPlayed.add(ev.scorerId);
          if (ev.assistId) initialPlayed.add(ev.assistId);
        }
      });
      setPlayedPlayerIds(initialPlayed);

      const parsed = extractOpponent(effectif.nom);
      setOpponentName(parsed.name);
      setIsToroHome(parsed.isHome);
    }
  }, [isOpen, effectif]);

  // Filter players in roster
  const rosterPlayers = useMemo(() => {
    return players.filter(p => effectif.joueurs?.includes(p.id));
  }, [players, effectif.joueurs]);

  // Filter players who played when match is already recorded
  const displayedParticipationPlayers = useMemo(() => {
    if (isMatchRecorded) {
      const played = rosterPlayers.filter(p => playedPlayerIds.has(p.id));
      return played.length > 0 ? played : rosterPlayers;
    }
    return rosterPlayers;
  }, [isMatchRecorded, rosterPlayers, playedPlayerIds]);

  // Grouped Scorers (FC Toro)
  const scorersList = useMemo(() => {
    const goalEvents = events.filter(e => e.type === "goal" && e.scorerId);
    const map = new Map<string, { player: Player; count: number; assists: string[]; minutes: (number | string)[]; eventIds: string[] }>();
    
    goalEvents.forEach(ev => {
      const p = players.find(player => player.id === ev.scorerId);
      if (!p) return;
      if (!map.has(p.id)) {
        map.set(p.id, { player: p, count: 0, assists: [], minutes: [], eventIds: [] });
      }
      const entry = map.get(p.id)!;
      entry.count += 1;
      entry.eventIds.push(ev.id);
      if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
        entry.minutes.push(ev.minute);
      }
      if (ev.assistId) {
        const assister = players.find(player => player.id === ev.assistId);
        if (assister) {
          entry.assists.push(getPlayerFullName(assister));
        }
      }
    });

    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [events, players]);

  // Grouped Scorers (Adversaire)
  const opponentScorersList = useMemo(() => {
    const oppGoalEvents = events.filter(e => e.type === "opponent_goal" || e.team === "opponent");
    const map = new Map<string, { name: string; count: number; assists: string[]; minutes: (number | string)[]; eventIds: string[] }>();

    oppGoalEvents.forEach(ev => {
      const name = ev.scorerName?.trim() || "Buteur adverse";
      if (!map.has(name)) {
        map.set(name, { name, count: 0, assists: [], minutes: [], eventIds: [] });
      }
      const entry = map.get(name)!;
      entry.count += 1;
      entry.eventIds.push(ev.id);
      if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
        entry.minutes.push(ev.minute);
      }
      if (ev.assistName?.trim()) {
        entry.assists.push(ev.assistName.trim());
      }
    });

    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [events]);

  // Grouped Assists
  const assistsList = useMemo(() => {
    const goalEvents = events.filter(e => e.type === "goal" && e.assistId);
    const map = new Map<string, { player: Player; count: number; eventIds: string[] }>();

    goalEvents.forEach(ev => {
      if (!ev.assistId) return;
      const p = players.find(player => player.id === ev.assistId);
      if (!p) return;
      if (!map.has(p.id)) {
        map.set(p.id, { player: p, count: 0, eventIds: [] });
      }
      const entry = map.get(p.id)!;
      entry.count += 1;
      entry.eventIds.push(ev.id);
    });

    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [events, players]);

  // Grouped Yellow Cards (avec détection du 1er vs 2e carton jaune pour chaque joueur)
  const yellowCardsList = useMemo(() => {
    const list = events.filter(e => e.type === "yellow_card").map(ev => ({
      ...ev,
      player: players.find(p => p.id === ev.scorerId)
    })).filter(ev => ev.player);

    const counts = new Map<string, number>();
    return list.map(ev => {
      const pid = ev.scorerId || "";
      const currentCount = (counts.get(pid) || 0) + 1;
      counts.set(pid, currentCount);
      return {
        ...ev,
        order: currentCount,
        isSecondYellow: currentCount >= 2,
      };
    });
  }, [events, players]);

  // Grouped Red Cards
  const redCardsList = useMemo(() => {
    return events.filter(e => e.type === "red_card").map(ev => ({
      ...ev,
      player: players.find(p => p.id === ev.scorerId)
    })).filter(ev => ev.player);
  }, [events, players]);

  const handleCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModalType) return;

    if (activeModalType === "opponent_goal") {
      const cleanedOppMinute = newOpponentMinute.trim().replace(/'/g, '');
      const newEvent: MatchEvent = {
        id: Math.random().toString(36).substring(7),
        type: "opponent_goal",
        scorerName: newOpponentScorerName.trim() || (opponentName ? `Joueur ${opponentName}` : "Buteur adverse"),
        assistName: newOpponentAssistName.trim() || undefined,
        minute: cleanedOppMinute || undefined,
        team: "opponent",
      };

      setEvents(prev => [...prev, newEvent]);
      setNewOpponentScorerName("");
      setNewOpponentAssistName("");
      setNewOpponentMinute("");
      setActiveModalType(null);
      return;
    }

    if (!newScorerId) return;

    if (activeModalType === "yellow_card") {
      const existingYellows = events.filter(ev => ev.type === "yellow_card" && ev.scorerId === newScorerId);
      const hasRedCard = events.some(ev => ev.type === "red_card" && ev.scorerId === newScorerId);

      // Un joueur déjà exclu ne peut pas recevoir d'autre carton
      if (hasRedCard || existingYellows.length >= 2) {
        setError("Ce joueur a déjà été exclu (carton rouge) et ne peut plus recevoir de carton.");
        return;
      }

      if (existingYellows.length === 1) {
        // C'est son 2e carton jaune : synonyme immédiat de carton rouge (expulsion) !
        const yellowId = Math.random().toString(36).substring(7);
        const redId = `red-2y-${yellowId}`;

        const secondYellowEvent: MatchEvent = {
          id: yellowId,
          type: "yellow_card",
          scorerId: newScorerId,
          team: "toro",
          linkedRedCardId: redId,
        };

        const autoRedEvent: MatchEvent = {
          id: redId,
          type: "red_card",
          scorerId: newScorerId,
          team: "toro",
          secondYellow: true,
        };

        setEvents(prev => [...prev, secondYellowEvent, autoRedEvent]);
      } else {
        // 1er carton jaune
        const newEvent: MatchEvent = {
          id: Math.random().toString(36).substring(7),
          type: "yellow_card",
          scorerId: newScorerId,
          team: "toro",
        };
        setEvents(prev => [...prev, newEvent]);
      }
    } else if (activeModalType === "red_card") {
      const hasRedCard = events.some(ev => ev.type === "red_card" && ev.scorerId === newScorerId);
      if (hasRedCard) {
        setError("Ce joueur a déjà reçu un carton rouge pour ce match.");
        return;
      }

      const newEvent: MatchEvent = {
        id: Math.random().toString(36).substring(7),
        type: "red_card",
        scorerId: newScorerId,
        team: "toro",
        secondYellow: false,
      };
      setEvents(prev => [...prev, newEvent]);
    } else {
      // Buts FC Toro
      const cleanedMinute = newMinute.trim().replace(/'/g, '');
      const newEvent: MatchEvent = {
        id: Math.random().toString(36).substring(7),
        type: activeModalType,
        scorerId: newScorerId,
        assistId: activeModalType === "goal" && newAssistId ? newAssistId : undefined,
        minute: cleanedMinute || undefined,
        team: "toro",
      };
      setEvents(prev => [...prev, newEvent]);
    }

    // Inévitablement : Cocher automatiquement le buteur, passeur ou joueur sanctionné comme ayant joué
    setPlayedPlayerIds(prev => {
      const next = new Set(prev);
      if (newScorerId) next.add(newScorerId);
      if (newAssistId) next.add(newAssistId);
      return next;
    });

    // Reset & close mini form
    setNewScorerId("");
    setNewAssistId("");
    setNewMinute("");
    setActiveModalType(null);
    setError(null);
  };

  const removeEvent = (id: string) => {
    const target = events.find(e => e.id === id);
    if (!target) return;

    if (target.type === "yellow_card") {
      // Vérifier le nombre de cartons jaunes restant pour ce joueur en retirant celui-ci
      const remainingYellows = events.filter(e => e.type === "yellow_card" && e.scorerId === target.scorerId && e.id !== id);

      // Si le joueur passe en dessous de 2 cartons jaunes, tout carton rouge issu d'un 2e carton jaune doit être automatiquement supprimé
      if (remainingYellows.length < 2) {
        setEvents(events.filter(e => {
          if (e.id === id) return false;
          if (
            e.type === "red_card" &&
            e.scorerId === target.scorerId &&
            (e.secondYellow || e.id.startsWith("red-2y-") || e.id === target.linkedRedCardId)
          ) {
            return false;
          }
          return true;
        }));
        return;
      }
    } else if (target.type === "red_card" && (target.secondYellow || target.id.startsWith("red-2y-"))) {
      // Si l'utilisateur retire le carton rouge généré automatiquement par un 2e carton jaune,
      // cela annule l'expulsion et donc le 2e carton jaune qui l'a provoquée !
      const playerYellows = events.filter(e => e.type === "yellow_card" && e.scorerId === target.scorerId);
      const lastYellow = playerYellows.length > 0 ? playerYellows[playerYellows.length - 1] : null;

      setEvents(events.filter(e => {
        if (e.id === id) return false;
        if (lastYellow && e.id === lastYellow.id) return false;
        return true;
      }));
      return;
    }

    setEvents(events.filter(e => e.id !== id));
  };

  const removeScorerLastGoal = (eventIds: string[]) => {
    if (eventIds.length === 0) return;
    const lastId = eventIds[eventIds.length - 1];
    removeEvent(lastId);
  };

  const removeOpponentLastGoal = (eventIds: string[]) => {
    if (eventIds.length === 0) return;
    const lastId = eventIds[eventIds.length - 1];
    removeEvent(lastId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const updatedNom = isToroHome 
      ? `FC Toro vs ${opponentName || "Adversaire"}` 
      : `${opponentName || "Adversaire"} vs FC Toro`;

    // Garantir inévitablement que tous les buteurs/passeurs/avertis sont dans la liste jouée
    const finalPlayedIds = new Set(playedPlayerIds);
    events.forEach((ev) => {
      if (ev.team === "toro" || !ev.team) {
        if (ev.scorerId) finalPlayedIds.add(ev.scorerId);
        if (ev.assistId) finalPlayedIds.add(ev.assistId);
      }
    });
    const finalPlayedArray = Array.from(finalPlayedIds);

    const nonAppearanceEvents = events.filter((e) => e.type !== "appearance");
    const appearanceEvents = finalPlayedArray.map((pid) => ({
      id: `app-${pid}`,
      type: "appearance" as const,
      scorerId: pid,
    }));

    // Conserver précieusement les données de plan tactique et staff technique existantes
    const systemEvents = (Array.isArray(effectif.match_events) ? effectif.match_events : []).filter(
      (e: any) => e.type === "tactique_plan" || e.type === "staff_list"
    );
    const cleanedNonAppearance = nonAppearanceEvents.filter(
      (e: any) => e.type !== "tactique_plan" && e.type !== "staff_list"
    );
    const allMatchEvents = [...cleanedNonAppearance, ...systemEvents, ...appearanceEvents];

    const updates = {
      nom: updatedNom,
      score_toro: scoreToro,
      score_adversaire: scoreAdv,
      match_events: allMatchEvents,
      coach_notes_strengths: strengths,
      coach_notes_weaknesses: weaknesses,
      ...(effectif.staff_technique ? { staff_technique: effectif.staff_technique } : {}),
      ...(effectif.tactique_plan ? { tactique_plan: effectif.tactique_plan } : {}),
    };

    try {
      const { data, error } = await updateEffectif(effectif.id, updates);
      if (error) throw new Error(error);

      // Synchroniser automatiquement les présences officielles aux matchs
      await syncMatchAttendance(
        effectif.date_match,
        effectif.periode || "",
        effectif.joueurs || [],
        finalPlayedArray,
        effectif.coach_email
      );
      
      onSuccess({ ...effectif, ...updates });
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Erreur lors de l'enregistrement du rapport.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} showCloseButton={false} className="max-w-5xl w-full p-0 overflow-hidden rounded-3xl bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 shadow-2xl">
      <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh]">
        {/* --- 1. PRO SCOREBOARD HEADER (LIGHT PATTERN BACKGROUND) --- */}
        <div 
          style={{ 
            backgroundImage: "url('/images/match-header-bg.png')",
            backgroundRepeat: "repeat",
            backgroundSize: "280px",
            backgroundColor: "#f8fafc"
          }} 
          className="text-gray-900 border-b border-gray-200 dark:border-gray-800 relative shadow-xs"
        >
          {/* Top metadata strip */}
          <div className="px-4 sm:px-6 py-2.5 border-b border-gray-200/80 bg-white/40 backdrop-blur-[2px] flex items-center justify-between text-xs text-gray-600">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-gray-900 tracking-wide uppercase">{effectif.categorie}</span>
              <span className="text-gray-400">•</span>
              <span className="font-semibold text-gray-700">{effectif.date_match}</span>
            </div>
            <div className="flex items-center gap-2">
              {isMatchRecorded && (
                <button
                  type="button"
                  onClick={() => handleShare("auto")}
                  disabled={isSharing}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-gray-800 dark:text-gray-100 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all shadow-xs cursor-pointer disabled:opacity-50"
                  title="Partager ou télécharger le rapport officiel en PDF"
                >
                  <svg className="w-3.5 h-3.5 text-gray-600 dark:text-gray-300 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                  </svg>
                  <span>{isSharing ? "Génération..." : "Partager PDF"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="text-gray-500 hover:text-gray-900 p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Main Scoreboard Arena */}
          <div className="px-6 py-6 sm:px-8 bg-white/30 backdrop-blur-[2px]">
            <div className="grid grid-cols-12 items-center gap-4">
              {/* Left Team */}
              <div className="col-span-5 min-w-0">
                {isToroHome ? (
                  <div>
                    <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 truncate">
                      FC TORO
                    </h3>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs">
                      Domicile
                    </span>
                  </div>
                ) : (
                  <div>
                    <input
                      type="text"
                      value={opponentName}
                      onChange={(e) => setOpponentName(e.target.value)}
                      placeholder="Nom de l'adversaire..."
                      className="w-full text-2xl sm:text-3xl font-black tracking-tight text-gray-900 bg-transparent border-none outline-none focus:outline-none focus:ring-0 p-0 placeholder:text-gray-400 placeholder:font-normal transition-all"
                    />
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-gray-100 text-gray-700 border border-gray-300 shadow-xs">
                      Domicile
                    </span>
                  </div>
                )}
              </div>

              {/* Center Score & Switch */}
              <div className="col-span-2 flex flex-col items-center justify-center shrink-0">
                <div
                  className="px-5 py-2 sm:px-6 sm:py-2.5 rounded-2xl bg-white/95 border border-gray-200 shadow-md flex items-center gap-2 sm:gap-3"
                  title="Score calculé automatiquement à partir des buteurs ajoutés (+ But)"
                >
                  <span className="w-10 sm:w-12 text-center text-3xl sm:text-4xl font-black text-gray-900 select-none">
                    {isToroHome ? scoreToro : scoreAdv}
                  </span>
                  <span className="text-2xl font-black text-gray-400 select-none">-</span>
                  <span className="w-10 sm:w-12 text-center text-3xl sm:text-4xl font-black text-gray-900 select-none">
                    {isToroHome ? scoreAdv : scoreToro}
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-gray-500 mt-1 select-none">
                  Score automatique (+ But)
                </span>

                {/* Inverser Button */}
                {!isMatchRecorded && (
                  <button
                    type="button"
                    onClick={() => setIsToroHome(!isToroHome)}
                    title="Inverser Domicile / Extérieur"
                    className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 hover:text-gray-900 transition-all shadow-xs cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                    </svg>
                    <span>Inverser</span>
                  </button>
                )}
              </div>

              {/* Right Team */}
              <div className="col-span-5 text-right min-w-0">
                {isToroHome ? (
                  <div>
                    <input
                      type="text"
                      value={opponentName}
                      onChange={(e) => setOpponentName(e.target.value)}
                      placeholder="Nom de l'adversaire..."
                      className="w-full text-right text-2xl sm:text-3xl font-black tracking-tight text-gray-900 bg-transparent border-none outline-none focus:outline-none focus:ring-0 p-0 placeholder:text-gray-400 placeholder:font-normal transition-all"
                    />
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-gray-100 text-gray-700 border border-gray-300 shadow-xs">
                      Extérieur
                    </span>
                  </div>
                ) : (
                  <div>
                    <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 truncate">
                      FC TORO
                    </h3>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs">
                      Extérieur
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sub-bar: Events Actions Toolbar or Read-only Status Strip */}
          {!isMatchRecorded ? (
            <div className="px-3 sm:px-6 py-2 sm:py-2.5 border-t border-gray-200/80 bg-white/60 backdrop-blur-[2px] flex items-center justify-between flex-wrap gap-2 sm:gap-3">
              {/* FC Toro actions */}
              <div className="flex items-center gap-1 sm:gap-1.5 flex-nowrap sm:flex-wrap">
                <span className="text-[11px] sm:text-xs font-bold text-gray-900 shrink-0">
                  <span className="hidden sm:inline">Faits de jeu </span>(FC Toro) :
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModalType("goal");
                    setNewScorerId("");
                    setNewAssistId("");
                  }}
                  className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 border border-blue-500 transition-all shadow-xs shrink-0 cursor-pointer active:scale-95 whitespace-nowrap"
                >
                  <span className="text-[11px]">⚽</span> <span>+ But</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModalType("yellow_card");
                    setNewScorerId("");
                  }}
                  className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold bg-amber-400 hover:bg-amber-300 text-neutral-950 border border-amber-300 transition-all shadow-xs shrink-0 cursor-pointer active:scale-95 whitespace-nowrap"
                >
                  + Carton jaune
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModalType("red_card");
                    setNewScorerId("");
                  }}
                  className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold bg-red-600 hover:bg-red-500 text-white border border-red-500 transition-all shadow-xs shrink-0 cursor-pointer active:scale-95 whitespace-nowrap"
                >
                  + Carton rouge
                </button>
              </div>

              {/* Opponent actions */}
              <div className="flex items-center gap-1 sm:gap-1.5 flex-nowrap sm:flex-wrap">
                <span className="text-[11px] sm:text-xs font-bold text-gray-800 shrink-0 truncate max-w-[130px]" title={opponentName || "Adversaire"}>
                  {opponentName ? opponentName : "Adversaire"} :
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModalType("opponent_goal");
                    setNewOpponentScorerName("");
                    setNewOpponentAssistName("");
                  }}
                  className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 border border-blue-500 transition-all shadow-xs shrink-0 cursor-pointer active:scale-95 whitespace-nowrap"
                  title={`Ajouter un but pour ${opponentName || "l'adversaire"}`}
                >
                  <span className="text-[11px]">⚽</span> <span>+ But</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="px-4 sm:px-6 py-2 border-t border-gray-200/80 bg-white/60 backdrop-blur-[2px] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white shadow-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-white"></span>
                  Rapport officiel enregistré
                </span>
                <span className="text-[11px] text-gray-500 font-medium hidden sm:inline">
                  Mode consultation • Résultat final validé
                </span>
              </div>
              <span className="text-xs font-extrabold text-gray-900 tracking-tight">
                Score final : {scoreToro} - {scoreAdv}
              </span>
            </div>
          )}
        </div>

        {/* --- INLINE EVENT CREATION POPOVER --- */}
        {activeModalType && (
          <div className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 p-4">
            {activeModalType === "opponent_goal" ? (
              <div className="max-w-xl mx-auto bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <span>⚽</span>
                    <span>Ajouter un but pour {opponentName || "l'adversaire"}</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveModalType(null)}
                    className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-3">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Buteur adverse (Nom ou N° de maillot) *
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={newOpponentScorerName}
                      onChange={(e) => setNewOpponentScorerName(e.target.value)}
                      placeholder="Ex: Jean-Baptiste, N°10..."
                      className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleCreateEvent(e);
                        }
                      }}
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Passeur décisif (Optionnel)
                    </label>
                    <input
                      type="text"
                      value={newOpponentAssistName}
                      onChange={(e) => setNewOpponentAssistName(e.target.value)}
                      placeholder="Ex: N°7, Stevenson..."
                      className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleCreateEvent(e);
                        }
                      }}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Minute (Optionnel)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={newOpponentMinute}
                        onChange={(e) => setNewOpponentMinute(e.target.value)}
                        placeholder="Ex: 24, 45, 90+2"
                        className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 pr-6 font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleCreateEvent(e);
                          }
                        }}
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                        &apos;
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-gray-400 mb-3">
                  Si le buteur n&apos;est pas renseigné, il sera noté &quot;Buteur adverse&quot;.
                </p>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModalType(null)}
                    className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateEvent}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-gray-900 rounded-lg"
                  >
                    Valider le but
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-w-2xl mx-auto bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    {activeModalType === "goal" ? "⚽ Ajouter un But (FC Toro)" : activeModalType === "yellow_card" ? "🟨 Ajouter un Carton jaune" : "🟥 Ajouter un Carton rouge"}
                  </h4>
                  <button type="button" onClick={() => setActiveModalType(null)} className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-3">
                  <div className={activeModalType === "goal" ? "sm:col-span-5" : "sm:col-span-12"}>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      {activeModalType === "goal" ? "Buteur FC Toro *" : "Joueur sanctionné *"}
                    </label>
                    <select
                      value={newScorerId}
                      onChange={e => {
                        setNewScorerId(e.target.value);
                        setError(null);
                      }}
                      required
                      className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 font-medium dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                    >
                      <option value="">-- Choisir le joueur --</option>
                      {rosterPlayers.map(p => {
                        const playerYellowCount = events.filter(e => e.type === "yellow_card" && e.scorerId === p.id).length;
                        const hasRedCard = events.some(e => e.type === "red_card" && e.scorerId === p.id);

                        let badgeText = "";
                        let isDisabled = false;

                        if (activeModalType === "yellow_card") {
                          if (hasRedCard || playerYellowCount >= 2) {
                            badgeText = " — ⛔ Déjà exclu (Carton rouge)";
                            isDisabled = true;
                          } else if (playerYellowCount === 1) {
                            badgeText = " — ⚠️ Déjà 1 jaune (Le 2e sera Rouge !)";
                          }
                        } else if (activeModalType === "red_card") {
                          if (hasRedCard) {
                            badgeText = " — ⛔ Déjà exclu (Carton rouge)";
                            isDisabled = true;
                          }
                        }

                        return (
                          <option key={p.id} value={p.id} disabled={isDisabled}>
                            {getPlayerFullName(p)} ({p.poste || "Poste inconnu"}){badgeText}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {activeModalType === "goal" && (
                    <>
                      <div className="sm:col-span-4">
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          Passeur décisif (Optionnel)
                        </label>
                        <select
                          value={newAssistId}
                          onChange={e => setNewAssistId(e.target.value)}
                          className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 font-medium dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                        >
                          <option value="">-- Aucun (action individuelle) --</option>
                          {rosterPlayers.filter(p => p.id !== newScorerId).map(p => (
                            <option key={p.id} value={p.id}>
                              {getPlayerFullName(p)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          Minute (Optionnel)
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={newMinute}
                            onChange={e => setNewMinute(e.target.value)}
                            placeholder="Ex: 24, 45, 90+2"
                            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-xs p-2 pr-6 font-medium dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                          />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none">
                            &apos;
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Avertissement 2e carton jaune ou carton rouge direct */}
                {activeModalType === "yellow_card" && newScorerId && (() => {
                  const currentCount = events.filter(e => e.type === "yellow_card" && e.scorerId === newScorerId).length;
                  if (currentCount === 1) {
                    return (
                      <div className="mb-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                        <span className="text-base shrink-0">⚠️</span>
                        <span>
                          <strong>2ᵉ carton jaune :</strong> Ce joueur a déjà un avertissement. Valider cette action lui attribuera un second carton jaune et un <strong>carton rouge automatique (expulsion)</strong>.
                        </span>
                      </div>
                    );
                  }
                  return null;
                })()}

                {activeModalType === "red_card" && newScorerId && (
                  <div className="mb-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                    <span className="text-base shrink-0">🟥</span>
                    <span>
                      <strong>Carton rouge direct :</strong> Le joueur sera expulsé immédiatement de la rencontre.
                    </span>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModalType(null)}
                    className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateEvent}
                    disabled={!newScorerId}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-gray-900 rounded-lg disabled:opacity-50"
                  >
                    Valider
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- 2. MAIN DASHBOARD CONTENT AREA --- */}
        <div className="p-5 sm:p-7 space-y-6 overflow-y-auto custom-scrollbar flex-1 bg-gray-50/50 dark:bg-gray-950">
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 rounded-xl text-xs font-medium border border-red-200 dark:border-red-800">
              {error}
            </div>
          )}

          {/* SECTION PARTICIPATION AU MATCH (TEMPS DE JEU) */}
          <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 dark:border-gray-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Participation au match (Joueurs ayant joué)
                  </h4>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                    {isMatchRecorded 
                      ? `${displayedParticipationPlayers.length} joueurs ont joué` 
                      : `${playedPlayerIds.size} / ${rosterPlayers.length} ont joué`}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {isMatchRecorded
                    ? "Liste officielle des joueurs ayant pris part à la rencontre (Verrouillée)."
                    : "Cochez uniquement les joueurs ayant foulé la pelouse. Les remplaçants restés sur le banc ne recevront pas de match joué."}
                </p>
              </div>

              {!isMatchRecorded && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectStartersOnly}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                  >
                    {teamSize} Titulaires
                  </button>
                  <button
                    type="button"
                    onClick={selectAllPlayed}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                  >
                    Tout cocher ({rosterPlayers.length})
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {displayedParticipationPlayers.length === 0 ? (
                <p className="col-span-full text-xs text-gray-400 dark:text-gray-500 italic py-3 text-center">
                  Aucun joueur sélectionné comme ayant joué.
                </p>
              ) : (
                displayedParticipationPlayers.map((p) => {
                  const hasPlayed = playedPlayerIds.has(p.id);
                  const isEnPret = (p.categorie || "").trim().toLowerCase() !== (effectif.categorie || "").trim().toLowerCase();

                  if (isMatchRecorded) {
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold text-xs flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-800">
                            ✓
                          </div>
                          <div className="min-w-0 flex flex-col">
                            <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                              {getPlayerFullName(p)}
                            </span>
                            <div className="flex items-center gap-1.5 text-[10px] text-gray-500 dark:text-gray-400">
                              <span>{p.poste || "Joueur"}</span>
                              {isEnPret && (
                                <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                  {p.categorie} (En prêt)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          A joué
                        </span>
                      </div>
                    );
                  }

                  return (
                    <label
                      key={p.id}
                      className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition-all ${
                        hasPlayed
                          ? "bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-700 shadow-xs"
                          : "bg-gray-50/50 dark:bg-gray-800/30 border-gray-200 dark:border-gray-800 opacity-60"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={hasPlayed}
                          onChange={() => togglePlayerPlayed(p.id)}
                          className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500 shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0 flex flex-col">
                          <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                            {getPlayerFullName(p)}
                          </span>
                          <div className="flex items-center gap-1.5 text-[10px] text-gray-500 dark:text-gray-400">
                            <span>{p.poste || "Joueur"}</span>
                            {isEnPret && (
                              <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                {p.categorie} (En prêt)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          hasPlayed
                            ? "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700"
                            : "bg-gray-100/70 text-gray-400 dark:bg-gray-800/40 dark:text-gray-500"
                        }`}
                      >
                        {hasPlayed ? "A joué" : "Banc"}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* ROW 1: Buteurs FC Toro & Buteurs Adversaire (avec passeurs sous chaque buteur) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Buts Card (FC Toro) */}
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                  Buteurs FC Toro
                </h4>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700">
                  {scorersList.reduce((acc, s) => acc + s.count, 0)} {scorersList.reduce((acc, s) => acc + s.count, 0) > 1 ? "buts au total" : "but au total"}
                </span>
              </div>

              {scorersList.length === 0 ? (
                <div className="p-6 text-center border border-dashed rounded-xl border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30">
                  <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    Aucun but enregistré pour FC Toro.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 divide-y divide-gray-100 dark:divide-gray-800">
                  {scorersList.map(({ player, count, assists, minutes, eventIds }) => (
                    <div key={player.id} className="pt-3 first:pt-0 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {player.photoUrl && !player.photoUrl.includes("silhouette") && !player.photoUrl.includes("user-01") ? (
                          <Image
                            src={player.photoUrl}
                            alt={getPlayerFullName(player)}
                            width={38}
                            height={38}
                            className="h-9.5 w-9.5 rounded-full object-cover border border-gray-200 dark:border-gray-700 shrink-0"
                            unoptimized
                          />
                        ) : (
                          <div className="h-9.5 w-9.5 rounded-full bg-slate-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                            {player.numeroMaillot || `${player.prenom?.charAt(0)}${player.nom?.charAt(0)}`}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">
                              {getPlayerFullName(player)}
                            </span>
                            {minutes && minutes.length > 0 && (
                              <div className="inline-flex items-center gap-1 flex-wrap">
                                {minutes.map((m, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                  >
                                    ⚽ {String(m).includes("'") ? m : `${m}'`}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {assists.length > 0 ? (
                              <span>Passeurs : {assists.join(", ")}</span>
                            ) : (
                              <span className="italic text-gray-400">Action individuelle</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700">
                          {count} {count > 1 ? "buts" : "but"}
                        </span>
                        {!isMatchRecorded && (
                          <button
                            type="button"
                            onClick={() => removeScorerLastGoal(eventIds)}
                            className="text-gray-400 hover:text-red-500 p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            title="Supprimer un but de ce joueur"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Buts Card (Adversaire) */}
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                  Buteurs {opponentName || "Adversaire"}
                </h4>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                  {opponentScorersList.reduce((acc, s) => acc + s.count, 0)} {opponentScorersList.reduce((acc, s) => acc + s.count, 0) > 1 ? "buts au total" : "but au total"}
                </span>
              </div>

              {opponentScorersList.length === 0 ? (
                <div className="p-6 text-center border border-dashed rounded-xl border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30">
                  <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    Aucun but adverse enregistré.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 divide-y divide-gray-100 dark:divide-gray-800">
                  {opponentScorersList.map(({ name, count, assists, minutes, eventIds }) => (
                    <div key={name} className="pt-3 first:pt-0 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-9.5 w-9.5 rounded-full bg-neutral-900 text-amber-400 font-bold text-xs flex items-center justify-center shrink-0 border border-neutral-700">
                          ⚽
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                            {name}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {assists.length > 0 ? (
                              <span>Passeurs : {assists.join(", ")}</span>
                            ) : (
                              <span className="italic text-gray-400">Action individuelle</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700">
                          {count} {count > 1 ? "buts" : "but"}
                        </span>
                        {!isMatchRecorded && (
                          <button
                            type="button"
                            onClick={() => removeOpponentLastGoal(eventIds)}
                            className="text-gray-400 hover:text-red-500 p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            title="Supprimer un but de ce joueur"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ROW 2: Cartons Jaunes & Cartons Rouges */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Cartons Jaunes */}
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="h-4 w-3 bg-amber-400 rounded-xs inline-block" />
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Cartons jaunes
                  </h4>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700">
                  {yellowCardsList.length}
                </span>
              </div>

              {yellowCardsList.length === 0 ? (
                <p className="text-xs text-gray-400 py-3 italic">Aucun carton jaune pour ce match.</p>
              ) : (
                <div className="space-y-2">
                  {yellowCardsList.map(ev => (
                    <div
                      key={ev.id}
                      className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                        ev.isSecondYellow
                          ? "border-amber-300 dark:border-amber-700/60 bg-amber-50/60 dark:bg-amber-950/20"
                          : "border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/40"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
                          {getPlayerFullName(ev.player!)}
                        </span>
                        {ev.isSecondYellow ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400 border border-red-200 dark:border-red-800 shrink-0">
                            <span>2ᵉ jaune</span>
                            <span>➔</span>
                            <span className="h-2.5 w-1.5 bg-red-600 rounded-2xs inline-block" />
                            <span>Rouge</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium text-amber-700 dark:text-amber-400 bg-amber-100/60 dark:bg-amber-950/40 shrink-0">
                            1ᵉʳ jaune
                          </span>
                        )}
                      </div>
                      {!isMatchRecorded && (
                        <button
                          type="button"
                          onClick={() => removeEvent(ev.id)}
                          className="text-gray-400 hover:text-red-500 text-xs px-1.5 transition-colors shrink-0"
                          title="Supprimer ce carton"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Cartons Rouges */}
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="h-4 w-3 bg-red-600 rounded-xs inline-block" />
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                    Cartons rouges
                  </h4>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700">
                  {redCardsList.length}
                </span>
              </div>

              {redCardsList.length === 0 ? (
                <p className="text-xs text-gray-400 py-3 italic">Aucun carton rouge pour ce match.</p>
              ) : (
                <div className="space-y-2">
                  {redCardsList.map(ev => {
                    const isFromSecondYellow = ev.secondYellow || ev.id.startsWith("red-2y-");
                    return (
                      <div
                        key={ev.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                          isFromSecondYellow
                            ? "border-red-200 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/20"
                            : "border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/40"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
                            {getPlayerFullName(ev.player!)}
                          </span>
                          {isFromSecondYellow ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0">
                              <span className="flex items-center gap-0.5">
                                <span className="h-2.5 w-1.5 bg-amber-400 rounded-2xs inline-block" />
                                <span className="h-2.5 w-1.5 bg-amber-400 rounded-2xs inline-block" />
                              </span>
                              <span>2ᵉ carton jaune</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300 border border-red-300 dark:border-red-700 shrink-0">
                              <span className="h-2.5 w-1.5 bg-red-600 rounded-2xs inline-block" />
                              <span>Rouge direct</span>
                            </span>
                          )}
                        </div>
                        {!isMatchRecorded && (
                          <button
                            type="button"
                            onClick={() => removeEvent(ev.id)}
                            className="text-gray-400 hover:text-red-500 text-xs px-1.5 transition-colors shrink-0"
                            title="Supprimer ce carton rouge"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ROW 3: Analyse du Coach */}
          <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-xs space-y-4">
            <h4 className="text-sm font-bold text-gray-900 dark:text-white">
              Analyse du coach
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Points Forts */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Points forts
                </label>
                <textarea
                  rows={4}
                  readOnly={isMatchRecorded}
                  value={strengths}
                  onChange={e => !isMatchRecorded && setStrengths(e.target.value)}
                  placeholder="Ce qui a bien fonctionné pendant le match..."
                  className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs p-3 text-gray-900 dark:text-white focus:border-gray-500 focus:outline-none focus:ring-1 focus:ring-gray-500"
                />
              </div>

              {/* Points à travailler */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Points à travailler
                </label>
                <textarea
                  rows={4}
                  readOnly={isMatchRecorded}
                  value={weaknesses}
                  onChange={e => !isMatchRecorded && setWeaknesses(e.target.value)}
                  placeholder="Ce qui n'a pas fonctionné et doit être corrigé..."
                  className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs p-3 text-gray-900 dark:text-white focus:border-gray-500 focus:outline-none focus:ring-1 focus:ring-gray-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* --- 3. MODAL FOOTER BAR --- */}
        <div className="p-4 sm:px-7 border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          {shareFeedback && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-xs">
              <span>✓</span>
              <span>{shareFeedback}</span>
            </div>
          )}
          {!shareFeedback && <div className="hidden sm:block" />}

          {isMatchRecorded ? (
            <div className="flex items-center justify-end gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => handleShare("download")}
                disabled={isSharing}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-300 dark:border-gray-700 rounded-xl transition-all cursor-pointer shadow-xs disabled:opacity-50"
                title="Télécharger le fichier PDF sur votre appareil"
              >
                <svg className="w-4 h-4 text-gray-600 dark:text-gray-300 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                <span>Télécharger (PDF)</span>
              </button>

              <button
                type="button"
                onClick={() => handleShare("share")}
                disabled={isSharing}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-red-600 dark:hover:bg-red-700 rounded-xl transition-all cursor-pointer shadow-xs disabled:opacity-50"
                title="Partager le rapport (WhatsApp, Email, AirDrop...)"
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                </svg>
                <span>{isSharing ? "Génération..." : "Partager"}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-xs font-bold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-300 dark:border-gray-700 rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                Fermer le rapport
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300 transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 text-xs font-bold text-white bg-red-600 rounded-xl hover:bg-red-700 disabled:opacity-50 shadow-md transition-all cursor-pointer"
              >
                {isSubmitting ? "Enregistrement..." : "Enregistrer le rapport"}
              </button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

