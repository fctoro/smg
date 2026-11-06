"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import Image from "next/image";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { Modal } from "@/components/ui/modal";
import { toPng, toBlob } from "html-to-image";
import { useClubData } from "@/context/ClubDataContext";
import {
  defaultFifaFormationId,
  fifaFormations,
  TacticalFormation,
  TacticalRole,
} from "@/data/club/coach-formations";
import { getPlayerFullName } from "@/lib/club/metrics";
import { getTacticalPlan, getSavedPlans, SavedTacticalPlan, StaffMember, getCategoryTeamSize } from "@/lib/club/tactics";
import { fetchEffectifById, updateEffectif, fetchEffectifsByCoach } from "@/lib/club/effectifs";
import { Player, Effectif } from "@/types/club";
import { useRouter } from "next/navigation";
import { useUserRole } from "@/context/UserRoleContext";
import { useConfirm } from "@/hooks/useConfirm";

type SlotRole = TacticalRole | "GK";

type FormationSlot = {
  id: string;
  role: SlotRole;
  label: string;
  x: number;
  y: number;
};

export { getCategoryTeamSize };

const fallbackFormation = fifaFormations[0];

if (!fallbackFormation) {
  throw new Error("fifaFormations must not be empty.");
}

const lineXLayouts: Record<number, number[]> = {
  1: [50],
  2: [34, 66],
  3: [20, 50, 80],
  4: [14, 38, 62, 86],
  5: [10, 30, 50, 70, 90],
  6: [8, 24, 40, 60, 76, 92],
};

const roleChipStyles: Record<SlotRole, string> = {
  GK: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  DEF: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  MID: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  ATT: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

const markerStyles: Record<SlotRole, string> = {
  GK: "border-amber-200 bg-amber-500",
  DEF: "border-sky-200 bg-sky-500",
  MID: "border-emerald-200 bg-emerald-500",
  ATT: "border-rose-200 bg-rose-500",
};

const roleLabel: Record<SlotRole, string> = {
  GK: "Gardien",
  DEF: "Defense",
  MID: "Milieu",
  ATT: "Attaque",
};

const SwapArrowsIcon = ({ className = "h-4 w-4" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <path
      d="M5 7h11.5m0 0-3-3m3 3-3 3"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M19 17H7.5m0 0 3 3m-3-3 3-3"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const byPlayerName = (a: Player, b: Player) =>
  getPlayerFullName(a).localeCompare(getPlayerFullName(b), "fr");

const normalizePlayerRole = (poste: string): SlotRole => {
  const normalizedPoste = poste.toLowerCase();

  if (normalizedPoste.includes("gard")) {
    return "GK";
  }
  if (normalizedPoste.includes("def")) {
    return "DEF";
  }
  if (normalizedPoste.includes("mil")) {
    return "MID";
  }
  if (normalizedPoste.includes("attaq")) {
    return "ATT";
  }

  return "MID";
};

const getLineXPositions = (count: number) => {
  const preset = lineXLayouts[count];
  if (preset) {
    return preset;
  }

  if (count <= 1) {
    return [50];
  }

  const step = 80 / (count - 1);
  return Array.from({ length: count }, (_, index) => 10 + index * step);
};

const getDefenderLabels = (count: number) => {
  if (count === 1) {
    return ["CB"];
  }
  if (count === 2) {
    return ["LCB", "RCB"];
  }
  if (count === 3) {
    return ["LCB", "CB", "RCB"];
  }
  if (count === 4) {
    return ["LB", "LCB", "RCB", "RB"];
  }
  if (count === 5) {
    return ["LWB", "LCB", "CB", "RCB", "RWB"];
  }
  return Array.from({ length: count }, (_, index) => `D${index + 1}`);
};

const getMidfieldLabels = (count: number, y: number) => {
  const zone = y >= 60 ? "DM" : y >= 42 ? "CM" : "AM";

  if (count === 1) {
    return [`${zone}`];
  }
  if (count === 2) {
    return [`L${zone}`, `R${zone}`];
  }
  if (count === 3) {
    return [`L${zone}`, `${zone}`, `R${zone}`];
  }
  if (count === 4) {
    return [`L${zone}`, `LC${zone}`, `RC${zone}`, `R${zone}`];
  }
  if (count === 5) {
    return [`L${zone}`, `LC${zone}`, `${zone}`, `RC${zone}`, `R${zone}`];
  }
  return Array.from({ length: count }, (_, index) => `M${index + 1}`);
};

const getAttackerLabels = (count: number) => {
  if (count === 1) {
    return ["ST"];
  }
  if (count === 2) {
    return ["LS", "RS"];
  }
  if (count === 3) {
    return ["LW", "ST", "RW"];
  }
  if (count === 4) {
    return ["LW", "LS", "RS", "RW"];
  }
  return Array.from({ length: count }, (_, index) => `A${index + 1}`);
};

const getLineLabels = (role: TacticalRole, count: number, y: number) => {
  if (role === "DEF") {
    return getDefenderLabels(count);
  }
  if (role === "MID") {
    return getMidfieldLabels(count, y);
  }
  return getAttackerLabels(count);
};

const createFormationSlots = (formation: TacticalFormation): FormationSlot[] => {
  const defensiveLineY = 72;
  const attackingLineY = 18;
  const totalLines = formation.lines.length;

  const slots: FormationSlot[] = [
    {
      id: "slot-gk",
      role: "GK",
      label: "GK",
      x: 50,
      y: 87,
    },
  ];

  formation.lines.forEach((line, lineIndex) => {
    const progression = totalLines === 1 ? 0.5 : lineIndex / (totalLines - 1);
    const y = defensiveLineY - progression * (defensiveLineY - attackingLineY);
    const lineXPositions = getLineXPositions(line.count);
    const lineLabels = getLineLabels(line.role, line.count, y);

    lineXPositions.forEach((x, index) => {
      slots.push({
        id: `slot-${line.role}-${lineIndex}-${index}`,
        role: line.role,
        label: lineLabels[index] ?? `${line.role}${index + 1}`,
        x,
        y,
      });
    });
  });

  return slots;
};

const buildAutoAssignments = (slots: FormationSlot[], players: Player[]) => {
  const availablePlayers = [...players]
    .filter((player) => player.statut === "actif")
    .sort(byPlayerName);

  const pools: Record<SlotRole, Player[]> = {
    GK: [],
    DEF: [],
    MID: [],
    ATT: [],
  };

  availablePlayers.forEach((player) => {
    pools[normalizePlayerRole(player.poste)].push(player);
  });

  const usedPlayerIds = new Set<string>();
  const assignments: Record<string, string> = {};

  const pickFallback = () =>
    availablePlayers.find((player) => !usedPlayerIds.has(player.id));

  slots.forEach((slot) => {
    const preferred = pools[slot.role].find(
      (player) => !usedPlayerIds.has(player.id),
    );
    const selectedPlayer = preferred ?? pickFallback();

    if (!selectedPlayer) {
      return;
    }

    assignments[slot.id] = selectedPlayer.id;
    usedPlayerIds.add(selectedPlayer.id);
  });

  return assignments;
};

export default function CoachTacticsPage({ planId, effectifId }: { planId?: string | null, effectifId?: string | null }) {
  const router = useRouter();
  const { confirm, ConfirmComponent } = useConfirm();
  const { players, hydrated } = useClubData();
  const [formationId, setFormationId] = useState(
    defaultFifaFormationId || fallbackFormation.id,
  );
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [squadIds, setSquadIds] = useState<string[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [searchRemainingQuery, setSearchRemainingQuery] = useState("");
  const [searchBenchQuery, setSearchBenchQuery] = useState("");
  const [selectedStarterSlotId, setSelectedStarterSlotId] = useState<string | null>(
    null,
  );
  const [selectedBenchPlayerId, setSelectedBenchPlayerId] = useState<string | null>(
    null,
  );
  const [pendingSwap, setPendingSwap] = useState<{
    slotId: string;
    benchPlayerId: string;
  } | null>(null);
  
  // Custom manual positioning state
  const [customPositions, setCustomPositions] = useState<Record<string, {x: number, y: number}>>({});
  const [draggingSlotId, setDraggingSlotId] = useState<string | null>(null);
  const pitchRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ id: null as string | null, hasMoved: false, startX: 0, startY: 0 });

  // Effectif state
  const [effectif, setEffectif] = useState<Effectif | null>(null);
  const [isEffectifModified, setIsEffectifModified] = useState(false);
  const [isSavingEffectif, setIsSavingEffectif] = useState(false);
  const originalSquadIds = useRef<string[]>([]);
  const originalAssignments = useRef<Record<string, string>>({});

  const isMatchRecorded = Boolean(effectif && effectif.score_toro !== null && effectif.score_toro !== undefined);

  // Checks whether the effectif has unsaved changes or needs initial official save
  const isDirty = useMemo(() => {
    if (isMatchRecorded) {
      return false;
    }
    if (!effectif) {
      return hasUnsavedChanges;
    }
    // If effectif has never had an official tactic saved, it needs an initial save
    if (!effectif.tactique_id) {
      return true;
    }
    return Boolean(
      hasUnsavedChanges ||
      isEffectifModified ||
      JSON.stringify(assignments) !== JSON.stringify(originalAssignments.current) ||
      JSON.stringify(squadIds) !== JSON.stringify(originalSquadIds.current)
    );
  }, [isMatchRecorded, effectif, hasUnsavedChanges, isEffectifModified, assignments, squadIds]);

  const [isPlanLoaded, setIsPlanLoaded] = useState(false);
  const { userEmail, userCategories } = useUserRole();
  const [coachRosters, setCoachRosters] = useState<Effectif[]>([]);
  const [loadingCoachRosters, setLoadingCoachRosters] = useState(false);

  // Export match sheet state
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [copiedExportText, setCopiedExportText] = useState(false);
  const [copiedExportImage, setCopiedExportImage] = useState(false);
  const [customJerseyNumbers, setCustomJerseyNumbers] = useState<Record<string, string>>({});
  const exportCardRef = useRef<HTMLDivElement>(null);

  // Staff technique state
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [isAddingStaff, setIsAddingStaff] = useState(false);
  const [newStaffRole, setNewStaffRole] = useState("Entraîneur");
  const [customStaffRole, setCustomStaffRole] = useState("");
  const [newStaffName, setNewStaffName] = useState("");

  // Category filter state
  const availableCategories = useMemo(() => {
    let cats = userCategories && userCategories.length > 0 ? [...userCategories] : [];
    if (cats.length === 0) {
      cats = Array.from(new Set(players.map((p) => p.categorie).filter(Boolean)));
    }
    coachRosters.forEach((r) => {
      if (r.categorie && !cats.includes(r.categorie)) {
        cats.push(r.categorie);
      }
    });
    if (effectif?.categorie && !cats.includes(effectif.categorie)) {
      cats.push(effectif.categorie);
    }
    return Array.from(new Set(cats)).sort();
  }, [userCategories, players, coachRosters, effectif]);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filteredCoachRosters = useMemo(() => {
    if (!selectedCategory || selectedCategory === "all") return coachRosters;
    const cat = selectedCategory.trim().toLowerCase();
    return coachRosters.filter((r) => (r.categorie || "").trim().toLowerCase() === cat);
  }, [coachRosters, selectedCategory]);

  useEffect(() => {
    if (userCategories && userCategories.length > 0) {
      setSelectedCategory((prev) => (prev === "all" ? userCategories[0] : prev));
    }
  }, [userCategories]);

  useEffect(() => {
    if (userEmail) {
      setLoadingCoachRosters(true);
      fetchEffectifsByCoach(userEmail).then(data => {
        setCoachRosters(data || []);
        setLoadingCoachRosters(false);
      });
    }
  }, [userEmail, effectif]);

  useEffect(() => {
    if (effectifId) {
      fetchEffectifById(effectifId).then(data => {
        if (data) {
          setEffectif(data);
          if (data.categorie) {
            setSelectedCategory(data.categorie);
          }
          setSquadIds(data.joueurs || []);
          originalSquadIds.current = data.joueurs || [];
          
          const planKey = data.tactique_id || effectifId;
          
          // 1. Détecter le plan tactique depuis la base de données (tactique_plan ou match_events) avec fallback localStorage
          const dbTacticalEvent = (Array.isArray(data.match_events) ? data.match_events : []).find(
            (e: any) => e.type === "tactique_plan"
          );
          const rawPlan = data.tactique_plan || dbTacticalEvent || getTacticalPlan(planKey);

          // 2. Détecter le staff technique depuis la base de données (staff_technique ou match_events) avec fallback localStorage
          const dbStaffEvent = (Array.isArray(data.match_events) ? data.match_events : []).find(
            (e: any) => e.type === "staff_list"
          );
          let loadedStaff: StaffMember[] = [];
          if (Array.isArray(data.staff_technique) && data.staff_technique.length > 0) {
            loadedStaff = data.staff_technique;
          } else if (Array.isArray(dbStaffEvent?.staff) && dbStaffEvent.staff.length > 0) {
            loadedStaff = dbStaffEvent.staff;
          } else if (rawPlan?.staff && Array.isArray(rawPlan.staff) && rawPlan.staff.length > 0) {
            loadedStaff = rawPlan.staff;
          } else {
            const cached = localStorage.getItem(`fctoro_coach_staff_${planKey}`);
            try {
              loadedStaff = cached ? JSON.parse(cached) : [];
            } catch (e) {
              loadedStaff = [];
            }
          }
          setStaffMembers(loadedStaff);

          if (rawPlan) {
            if (rawPlan.formationId) setFormationId(rawPlan.formationId);
            if (rawPlan.assignments) {
              setAssignments(rawPlan.assignments);
              originalAssignments.current = rawPlan.assignments;
            } else {
              originalAssignments.current = {};
            }
            if (rawPlan.customJerseyNumbers) {
              setCustomJerseyNumbers(rawPlan.customJerseyNumbers);
            }

            // Synchroniser vers localStorage pour un accès instantané hors-ligne
            try {
              const storedPlans = getSavedPlans();
              const existingIdx = storedPlans.findIndex((p: SavedTacticalPlan) => p.id === planKey);
              const consolidatedPlan: SavedTacticalPlan = {
                id: planKey,
                name: data.nom || "Plan",
                formationId: rawPlan.formationId || "4-3-3",
                assignments: rawPlan.assignments || {},
                benchIds: rawPlan.benchIds || [],
                staff: loadedStaff,
                customJerseyNumbers: rawPlan.customJerseyNumbers,
                createdAt: rawPlan.createdAt || new Date().toISOString(),
              };
              if (existingIdx !== -1) {
                storedPlans[existingIdx] = consolidatedPlan;
              } else {
                storedPlans.push(consolidatedPlan);
              }
              localStorage.setItem("fctoro_coach_plans", JSON.stringify(storedPlans));
            } catch (e) {}
          } else {
            originalAssignments.current = {};
          }
          setIsPlanLoaded(true);
        }
      });
    } else if (planId) {
      const plan = getTacticalPlan(planId);
      if (plan) {
        setFormationId(plan.formationId);
        setAssignments(plan.assignments);
        originalAssignments.current = plan.assignments || {};
        const starterIds = Object.values(plan.assignments);
        const savedBenchIds = (plan as any).benchIds || [];
        const restoredSquad = [...new Set([...starterIds, ...savedBenchIds])];
        setSquadIds(restoredSquad);
        originalSquadIds.current = restoredSquad;
        if (plan.staff && Array.isArray(plan.staff)) {
          setStaffMembers(plan.staff);
        } else {
          const cached = localStorage.getItem(`fctoro_coach_staff_${planId}`);
          try {
            setStaffMembers(cached ? JSON.parse(cached) : []);
          } catch (e) {
            setStaffMembers([]);
          }
        }
      } else {
        originalAssignments.current = {};
        originalSquadIds.current = [];
        const cached = localStorage.getItem(`fctoro_coach_staff_${planId}`);
        try {
          setStaffMembers(cached ? JSON.parse(cached) : []);
        } catch (e) {
          setStaffMembers([]);
        }
      }
      setIsPlanLoaded(true);
    } else {
      originalAssignments.current = {};
      originalSquadIds.current = [];
      setIsPlanLoaded(true);
    }
  }, [planId, effectifId]);

  const availablePlayers = useMemo(
    () => {
      // Allow players that are either active OR part of the current effectif roster
      const rosterIds = new Set(effectif?.joueurs || []);
      let validPlayers = [...players].filter((player) => player.statut === "actif" || rosterIds.has(player.id));
      
      // Filter by selected category
      if (selectedCategory && selectedCategory !== "all") {
        const targetCat = selectedCategory.trim().toLowerCase();
        validPlayers = validPlayers.filter((p) => (p.categorie || "").trim().toLowerCase() === targetCat || rosterIds.has(p.id));
      } else if (userCategories && userCategories.length > 0) {
        validPlayers = validPlayers.filter((p) => userCategories.includes(p.categorie) || rosterIds.has(p.id));
      }

      const uniquePlayers = [];
      const seen = new Set();
      for (const p of validPlayers) {
        if (!seen.has(p.id)) {
          seen.add(p.id);
          uniquePlayers.push(p);
        }
      }
      return uniquePlayers.sort(byPlayerName);
    },
    [players, effectif, selectedCategory, userCategories],
  );

  const unavailablePlayers = useMemo(
    () => {
      const rosterIds = new Set(effectif?.joueurs || []);
      return [...players]
        .filter((player) => player.statut !== "actif" && !rosterIds.has(player.id))
        .sort(byPlayerName);
    },
    [players, effectif],
  );

  const availableFormations = useMemo(() => {
    const targetSize = getCategoryTeamSize(selectedCategory);
    const filtered = fifaFormations.filter(f => f.size === targetSize);
    return filtered.length > 0 ? filtered : fifaFormations.filter(f => f.size === 11);
  }, [selectedCategory]);

  const selectedFormation = useMemo(
    () =>
      availableFormations.find((formation) => formation.id === formationId) ??
      availableFormations[0] ??
      fallbackFormation,
    [formationId, availableFormations],
  );

  // Auto-switch formation if the selected one is no longer available in this category
  useEffect(() => {
    if (availableFormations.length > 0 && !availableFormations.some(f => f.id === formationId)) {
      setFormationId(availableFormations[0].id);
      setAssignments({}); // Clear assignments since they don't match the new formation
      setCustomPositions({}); // Reset custom positions
    }
  }, [availableFormations, formationId]);

  const slots = useMemo(
    () => createFormationSlots(selectedFormation),
    [selectedFormation],
  );

  const hasAutoAssigned = useRef(false);

  useEffect(() => {
    // Only auto-assign ONCE when plan is loaded
    if (!isPlanLoaded || hasAutoAssigned.current) return;

    if (effectif) {
      // Auto-assign starters from effectif players only if no assignments exist yet
      if (Object.keys(assignments).length === 0) {
        const rosterPlayerIds = effectif.joueurs || [];
        const newAssignments: Record<string, string> = {};
        const starters = rosterPlayerIds.slice(0, slots.length);
        
        starters.forEach((pid, index) => {
          if (slots[index]) {
            newAssignments[slots[index].id] = pid;
          }
        });
        setAssignments(newAssignments);
      }
      hasAutoAssigned.current = true;
    } else {
      // General tactics page with no effectif (no action taking place):
      // Keep all positions as "Libre" (assignments = {}), do not auto-populate.
      hasAutoAssigned.current = true;
    }
  }, [slots, players, effectif, planId, isPlanLoaded]);

  const playerById = useMemo(
    () => new Map(players.map((player) => [player.id, player])),
    [players],
  );

  const starters = useMemo(
    () =>
      slots.map((slot) => ({
        slot,
        player: playerById.get(assignments[slot.id]) ?? null,
      })),
    [slots, playerById, assignments],
  );

  const selectedPlayerIds = useMemo(
    () => new Set(Object.values(assignments)),
    [assignments],
  );

  const benchPlayers = useMemo(() => {
    let bench = players.filter(p => squadIds.includes(p.id) && !selectedPlayerIds.has(p.id));
    if (searchBenchQuery) {
      const lower = searchBenchQuery.toLowerCase();
      bench = bench.filter(
        (p) =>
          p.nom.toLowerCase().includes(lower) ||
          p.prenom.toLowerCase().includes(lower) ||
          (p.poste && p.poste.toLowerCase().includes(lower))
      );
    }
    return bench.sort(byPlayerName);
  }, [players, squadIds, selectedPlayerIds, searchBenchQuery]);

  const remainingPlayers = useMemo(() => {
    let pool = availablePlayers.filter(p => !squadIds.includes(p.id));
    if (effectif) {
      const targetCat = (effectif.categorie || "").trim().toLowerCase();
      pool = pool.filter(p => (p.categorie || "").trim().toLowerCase() === targetCat);
    }
    if (searchRemainingQuery) {
      const lower = searchRemainingQuery.toLowerCase();
      pool = pool.filter(p =>
        p.nom.toLowerCase().includes(lower) ||
        p.prenom.toLowerCase().includes(lower) ||
        (p.poste && p.poste.toLowerCase().includes(lower))
      );
    }
    return pool.sort(byPlayerName);
  }, [availablePlayers, squadIds, effectif, searchRemainingQuery]);

  // --- Squad Management ---

  const addToBench = (playerId: string) => {
    if (isMatchRecorded) return;
    if (squadIds.length >= 25) { alert("Limite de 25 joueurs au total."); return; }
    if (!squadIds.includes(playerId)) {
      setSquadIds(prev => [...prev, playerId]);
      setHasUnsavedChanges(true);
      if (effectif) setIsEffectifModified(true);
    }
  };

  const removeFromSquad = (playerId: string) => {
    if (isMatchRecorded) return;
    setSquadIds(prev => prev.filter(id => id !== playerId));
    setAssignments(prev => {
      const next = { ...prev };
      Object.entries(next).forEach(([slotId, pId]) => { if (pId === playerId) delete next[slotId]; });
      return next;
    });
    setHasUnsavedChanges(true);
    if (effectif) setIsEffectifModified(true);
  };

  const handleRemovePlayerWithConfirm = (player: any) => {
    if (isMatchRecorded) return;
    confirm({
      title: "Retirer le joueur",
      message: (
        <div className="space-y-2">
          <p>
            Voulez-vous vraiment retirer <strong className="text-gray-900 dark:text-white">{getPlayerFullName(player)}</strong> du banc / de la composition ?
          </p>
          <p className="text-amber-600 dark:text-amber-400 font-semibold text-xs flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-2 rounded-lg">
            <span>⚠️</span>
            <span>Attention : si vous le retirez, vous serez obligé de recommencer la composition.</span>
          </p>
        </div>
      ),
      confirmText: "Retirer",
      cancelText: "Annuler",
      isDestructive: true,
      onConfirm: () => removeFromSquad(player.id),
    });
  };

  const clearField = () => {
    if (isMatchRecorded) return;
    if (Object.keys(assignments).length === 0) return;
    if (window.confirm("Voulez-vous vraiment retirer tous les joueurs du terrain ?")) {
      setAssignments({});
      setHasUnsavedChanges(true);
      if (effectif) setIsEffectifModified(true);
    }
  };

  const autoBenchRemaining = () => {
    if (isMatchRecorded) return;
    if (remainingPlayers.length === 0) return;
    const currentCount = squadIds.length;
    const spaceLeft = 25 - currentCount;
    if (spaceLeft <= 0) {
      alert("Limite de 25 joueurs déjà atteinte.");
      return;
    }
    const playersToAdd = remainingPlayers.slice(0, spaceLeft).map(p => p.id);
    setSquadIds(prev => [...prev, ...playersToAdd]);
    setHasUnsavedChanges(true);
    if (effectif) setIsEffectifModified(true);
  };

  const handleDragStart = (e: React.DragEvent, playerId: string) => {
    if (isMatchRecorded) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("playerId", playerId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnBench = (e: React.DragEvent) => {
    e.preventDefault();
    if (isMatchRecorded) return;
    const playerId = e.dataTransfer.getData("playerId");
    if (!playerId) return;
    setAssignments(prev => {
      const next = { ...prev };
      Object.entries(next).forEach(([sId, pId]) => { if (pId === playerId) delete next[sId]; });
      return next;
    });
    if (!squadIds.includes(playerId)) addToBench(playerId);
    else { setHasUnsavedChanges(true); if (effectif) setIsEffectifModified(true); }
  };

  const handleDropOnSlot = (e: React.DragEvent, targetSlotId: string) => {
    e.preventDefault();
    if (isMatchRecorded) return;
    const playerId = e.dataTransfer.getData("playerId");
    if (!playerId) return;
    if (squadIds.length >= 25 && !squadIds.includes(playerId)) { alert("Limite de 25 joueurs."); return; }
    setAssignments(prev => {
      const next = { ...prev };
      Object.entries(next).forEach(([sId, pId]) => { if (pId === playerId) delete next[sId]; });
      next[targetSlotId] = playerId;
      return next;
    });
    if (!squadIds.includes(playerId)) setSquadIds(prev => [...prev, playerId]);
    setHasUnsavedChanges(true);
    if (effectif) setIsEffectifModified(true);
  };

  const handleDropOnRemaining = (e: React.DragEvent) => {
    e.preventDefault();
    if (isMatchRecorded) return;
    const playerId = e.dataTransfer.getData("playerId");
    if (!playerId) return;
    removeFromSquad(playerId);
  };

  const selectedStarterEntry = useMemo(
    () =>
      starters.find((entry) => entry.slot.id === selectedStarterSlotId) ?? null,
    [starters, selectedStarterSlotId],
  );

  const selectedBenchPlayer = useMemo(
    () =>
      selectedBenchPlayerId ? playerById.get(selectedBenchPlayerId) ?? null : null,
    [selectedBenchPlayerId, playerById],
  );

  const pendingSwapStarter = useMemo(
    () =>
      pendingSwap
        ? playerById.get(assignments[pendingSwap.slotId]) ?? null
        : null,
    [pendingSwap, playerById, assignments],
  );

  const pendingSwapBench = useMemo(
    () =>
      pendingSwap ? playerById.get(pendingSwap.benchPlayerId) ?? null : null,
    [pendingSwap, playerById],
  );

  const pendingSwapSlot = useMemo(
    () =>
      pendingSwap ? slots.find((slot) => slot.id === pendingSwap.slotId) ?? null : null,
    [pendingSwap, slots],
  );

  useEffect(() => {
    if (!selectedStarterSlotId) {
      return;
    }

    const slotStillExists = slots.some((slot) => slot.id === selectedStarterSlotId);
    if (!slotStillExists) {
      setSelectedStarterSlotId(null);
    }
  }, [selectedStarterSlotId, slots]);

  useEffect(() => {
    if (!selectedBenchPlayerId) {
      return;
    }

    if (selectedPlayerIds.has(selectedBenchPlayerId)) {
      setSelectedBenchPlayerId(null);
    }
  }, [selectedBenchPlayerId, selectedPlayerIds]);

  const filledSlots = starters.filter((entry) => entry.player !== null).length;
  const roleFitCount = starters.filter((entry) => {
    if (!entry.player) {
      return false;
    }
    return normalizePlayerRole(entry.player.poste) === entry.slot.role;
  }).length;

  const totalSlots = slots.length || 1;
  const coverageRate = Math.round((filledSlots / totalSlots) * 100);
  const chemistryRate = Math.round((roleFitCount / totalSlots) * 100);

  const resetAutoAssignments = () => {
    setAssignments(buildAutoAssignments(slots, players));
    setSelectedStarterSlotId(null);
    setSelectedBenchPlayerId(null);
  };

  const saveEffectifMatch = async () => {
    if (!effectif || isMatchRecorded) return;
    
    const isDirty = 
      hasUnsavedChanges || 
      isEffectifModified || 
      JSON.stringify([...squadIds].sort()) !== JSON.stringify([...originalSquadIds.current].sort()) ||
      JSON.stringify(assignments) !== JSON.stringify(originalAssignments.current);
    if (!isDirty) {
      alert("Aucune modification à sauvegarder.");
      return;
    }

    confirm({
      title: "Sauvegarder les modifications",
      message: "Voulez-vous vraiment sauvegarder les modifications apportées à cet effectif ?",
      confirmText: "Sauvegarder",
      cancelText: "Annuler",
      onConfirm: async () => {
        setIsSavingEffectif(true);

        // Save ALL squad members (terrain + bench), max 25
        const newJoueurs: string[] = [...new Set(squadIds)].slice(0, 25);

        // 1. Save tactical plan to localStorage under effectif.id
        const tacticalPlanPayload: SavedTacticalPlan = {
          id: effectif.id,
          name: effectif.nom,
          formationId: formationId,
          assignments: assignments,
          benchIds: benchPlayers.map((p) => p.id),
          staff: staffMembers,
          customJerseyNumbers: customJerseyNumbers,
          createdAt: new Date().toISOString(),
        };

        const stored = localStorage.getItem("fctoro_coach_plans");
        let plans = [];
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) plans = parsed;
          } catch (e) {}
        }
        plans = plans.filter((p: any) => p.id !== effectif.id);
        plans.push(tacticalPlanPayload);
        localStorage.setItem("fctoro_coach_plans", JSON.stringify(plans));
        localStorage.setItem(`fctoro_coach_staff_${effectif.id}`, JSON.stringify(staffMembers));

        // 2. Prepare match_events preserving match report events and updating tactical plan & staff
        const existingEvents = Array.isArray(effectif.match_events) ? effectif.match_events : [];
        const cleanedEvents = existingEvents.filter(
          (e: any) => e.type !== "tactique_plan" && e.type !== "staff_list"
        );
        const updatedMatchEvents = [
          ...cleanedEvents,
          {
            type: "tactique_plan",
            formationId: formationId,
            assignments: assignments,
            benchIds: benchPlayers.map((p) => p.id),
            staff: staffMembers,
            customJerseyNumbers: customJerseyNumbers,
          },
          {
            type: "staff_list",
            staff: staffMembers,
          },
        ];

        // 3. Save roster players, tactical plan, staff to Supabase
        const { error } = await updateEffectif(effectif.id, { 
          joueurs: newJoueurs,
          tactique_id: effectif.id,
          match_events: updatedMatchEvents,
          staff_technique: staffMembers,
          tactique_plan: tacticalPlanPayload,
        });

        setIsSavingEffectif(false);
        if (!error) {
          setIsEffectifModified(false);
          setHasUnsavedChanges(false);
          setEffectif({ 
            ...effectif, 
            joueurs: newJoueurs, 
            tactique_id: effectif.id,
            match_events: updatedMatchEvents,
            staff_technique: staffMembers,
            tactique_plan: tacticalPlanPayload,
          });
          originalSquadIds.current = newJoueurs;
          originalAssignments.current = assignments;
          alert("Effectif, composition tactique et staff enregistrés avec succès dans la base de données !");
        } else {
          alert("Erreur lors de la sauvegarde.");
        }
      }
    });
  };

  const handleAddStaff = () => {
    if (!newStaffName.trim()) return;
    const finalRole = newStaffRole === "Autre" ? customStaffRole.trim() || "Staff" : newStaffRole;
    const newMember: StaffMember = {
      id: `staff_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      role: finalRole,
      name: newStaffName.trim(),
    };
    const updated = [...staffMembers, newMember];
    setStaffMembers(updated);
    setNewStaffName("");
    setCustomStaffRole("");
    setIsAddingStaff(false);

    const key = effectif?.id || planId || "default";
    localStorage.setItem(`fctoro_coach_staff_${key}`, JSON.stringify(updated));

    const stored = localStorage.getItem("fctoro_coach_plans");
    if (stored) {
      try {
        let plans = JSON.parse(stored);
        if (Array.isArray(plans)) {
          const idx = plans.findIndex((p: any) => p.id === key);
          if (idx !== -1) {
            plans[idx].staff = updated;
            localStorage.setItem("fctoro_coach_plans", JSON.stringify(plans));
          }
        }
      } catch (e) {}
    }

    if (effectif?.id) {
      const existingEvents = Array.isArray(effectif.match_events) ? effectif.match_events : [];
      const cleanedEvents = existingEvents.filter((e: any) => e.type !== "staff_list");
      const updatedEvents = [...cleanedEvents, { type: "staff_list", staff: updated }];
      updateEffectif(effectif.id, {
        staff_technique: updated,
        match_events: updatedEvents,
      });
      setEffectif((prev) => prev ? {
        ...prev,
        staff_technique: updated,
        match_events: updatedEvents,
      } : prev);
    }
  };

  const handleRemoveStaff = (staffId: string) => {
    const updated = staffMembers.filter((s) => s.id !== staffId);
    setStaffMembers(updated);

    const key = effectif?.id || planId || "default";
    localStorage.setItem(`fctoro_coach_staff_${key}`, JSON.stringify(updated));

    const stored = localStorage.getItem("fctoro_coach_plans");
    if (stored) {
      try {
        let plans = JSON.parse(stored);
        if (Array.isArray(plans)) {
          const idx = plans.findIndex((p: any) => p.id === key);
          if (idx !== -1) {
            plans[idx].staff = updated;
            localStorage.setItem("fctoro_coach_plans", JSON.stringify(plans));
          }
        }
      } catch (e) {}
    }

    if (effectif?.id) {
      const existingEvents = Array.isArray(effectif.match_events) ? effectif.match_events : [];
      const cleanedEvents = existingEvents.filter((e: any) => e.type !== "staff_list");
      const updatedEvents = [...cleanedEvents, { type: "staff_list", staff: updated }];
      updateEffectif(effectif.id, {
        staff_technique: updated,
        match_events: updatedEvents,
      });
      setEffectif((prev) => prev ? {
        ...prev,
        staff_technique: updated,
        match_events: updatedEvents,
      } : prev);
    }
  };

  const applySwap = (slotId: string, benchPlayerId: string) => {
    setAssignments((previous) => {
      const nextAssignments = { ...previous };
      const currentStarterId = nextAssignments[slotId];

      if (currentStarterId === benchPlayerId) {
        return nextAssignments;
      }

      Object.keys(nextAssignments).forEach((key) => {
        if (key !== slotId && nextAssignments[key] === benchPlayerId) {
          delete nextAssignments[key];
        }
      });

      nextAssignments[slotId] = benchPlayerId;
      return nextAssignments;
    });
    setSelectedStarterSlotId(null);
    setSelectedBenchPlayerId(null);
    setPendingSwap(null);
    if (effectif) setIsEffectifModified(true);
  };

  const swapStarterPositions = (firstSlotId: string, secondSlotId: string) => {
    if (firstSlotId === secondSlotId) {
      return;
    }

    setAssignments((previous) => {
      const nextAssignments = { ...previous };
      const firstPlayerId = nextAssignments[firstSlotId];
      const secondPlayerId = nextAssignments[secondSlotId];

      if (secondPlayerId) {
        nextAssignments[firstSlotId] = secondPlayerId;
      } else {
        delete nextAssignments[firstSlotId];
      }

      if (firstPlayerId) {
        nextAssignments[secondSlotId] = firstPlayerId;
      } else {
        delete nextAssignments[secondSlotId];
      }

      return nextAssignments;
    });
    setSelectedStarterSlotId(null);
    setPendingSwap(null);
    if (effectif) setIsEffectifModified(true);
  };

  const openSwapModal = (slotId: string, benchPlayerId: string) => {
    setPendingSwap({ slotId, benchPlayerId });
  };

  const closeSwapModal = () => {
    setPendingSwap(null);
    setSelectedStarterSlotId(null);
    setSelectedBenchPlayerId(null);
  };

  const requestSwapWithStarter = (slot: FormationSlot) => {
    if (isMatchRecorded) return;
    if (!selectedBenchPlayerId) {
      if (!selectedStarterSlotId) {
        setSelectedStarterSlotId(slot.id);
        return;
      }

      if (selectedStarterSlotId === slot.id) {
        setSelectedStarterSlotId(null);
        return;
      }

      swapStarterPositions(selectedStarterSlotId, slot.id);
      return;
    }

    setSelectedStarterSlotId(slot.id);

    const benchPlayer = playerById.get(selectedBenchPlayerId);
    if (!benchPlayer) {
      return;
    }

    openSwapModal(slot.id, benchPlayer.id);
  };

  const requestSwapWithBenchPlayer = (benchPlayerId: string) => {
    if (isMatchRecorded) return;
    if (!selectedStarterSlotId) {
      setSelectedBenchPlayerId((previous) =>
        previous === benchPlayerId ? null : benchPlayerId,
      );
      setPendingSwap(null);
      return;
    }

    setSelectedBenchPlayerId(benchPlayerId);
    openSwapModal(selectedStarterSlotId, benchPlayerId);
  };

  const handleSwapButtonClick = () => {
    if (!selectedBenchPlayer || !selectedStarterEntry) {
      return;
    }

    openSwapModal(selectedStarterEntry.slot.id, selectedBenchPlayer.id);
  };

  const confirmPendingSwap = () => {
    if (!pendingSwap) {
      return;
    }
    applySwap(pendingSwap.slotId, pendingSwap.benchPlayerId);
  };

  const handleDownloadExportImage = async () => {
    if (!exportCardRef.current) return;
    try {
      setIsExportingImage(true);
      const dataUrl = await toPng(exportCardRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: "#0b1329",
        cacheBust: true,
        filter: (node: any) => {
          if (node instanceof HTMLElement && node.getAttribute("data-export-ignore") === "true") {
            return false;
          }
          return true;
        },
      });
      const link = document.createElement("a");
      const safeName = (effectif?.nom || "compo_match").replace(/[^a-zA-Z0-9_-]/g, "_");
      link.download = `FC_TORO_${safeName}_${selectedCategory || "match"}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error("Erreur lors de l'export image :", err);
      alert("Erreur lors de la génération de l'image.");
    } finally {
      setIsExportingImage(false);
    }
  };

  const handleCopyExportImage = async () => {
    if (!exportCardRef.current) return;
    try {
      setIsExportingImage(true);
      const blob = await toBlob(exportCardRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: "#0b1329",
        cacheBust: true,
        filter: (node: any) => {
          if (node instanceof HTMLElement && node.getAttribute("data-export-ignore") === "true") {
            return false;
          }
          return true;
        },
      });
      if (!blob) throw new Error("Impossible de générer le blob");

      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setCopiedExportImage(true);
      setTimeout(() => setCopiedExportImage(false), 3000);
    } catch (err) {
      console.error("Erreur copie image :", err);
      // Fallback: download the image if clipboard write isn't supported
      handleDownloadExportImage();
    } finally {
      setIsExportingImage(false);
    }
  };

  const handleCopyExportText = () => {
    const lines: string[] = [
      "⚽ *FC TORO - CONVOCATION & COMPOSITION*",
      `📋 *Match :* ${effectif?.nom || "Match"}`,
      `🏷️ *Catégorie :* ${effectif?.categorie || (selectedCategory !== "all" ? selectedCategory : "Toutes")}`,
      `📐 *Formation :* ${selectedFormation.label} (${selectedFormation.style || ""})`,
      ...(effectif?.date_match ? [`📅 *Date :* ${new Date(effectif.date_match).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}`] : []),
      "",
      selectedFormation.size === 11 ? "🟢 *XI DE DÉPART (TITULAIRES)*" : `🟢 *TITULAIRES (${selectedFormation.size})*`,
    ];

    starters.forEach(({ slot, player }) => {
      if (player) {
        lines.push(`• [${slot.label}] ${getPlayerFullName(player)}${player.numeroMaillot ? ` (#${player.numeroMaillot})` : ""}`);
      } else {
        lines.push(`• [${slot.label}] Libre`);
      }
    });

    lines.push("");
    lines.push("🟡 *REMPLAÇANTS (BANC)*");
    if (benchPlayers.length > 0) {
      benchPlayers.forEach((p, idx) => {
        lines.push(`${idx + 1}. ${getPlayerFullName(p)} (${p.poste || "—"}${p.numeroMaillot ? ` #${p.numeroMaillot}` : ""})`);
      });
    } else {
      lines.push("_Aucun remplaçant_");
    }

    if (staffMembers.length > 0) {
      lines.push("");
      lines.push("👔 *STAFF TECHNIQUE*");
      staffMembers.forEach((s) => {
        lines.push(`• ${s.role} : ${s.name}`);
      });
    }

    lines.push("");
    lines.push("🔴 *Allez FC Toro !* 🐂🔥");

    navigator.clipboard.writeText(lines.join("\n"));
    setCopiedExportText(true);
    setTimeout(() => setCopiedExportText(false), 3000);
  };

  return (
    <div className="space-y-6">
      <ConfirmComponent />
      <PageBreadcrumb pageTitle="Tactiques & Terrain" />

      <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,760px)_360px] xl:items-start xl:justify-start xl:gap-5">
        <div className="order-2 xl:order-2 space-y-5">
          {/* BANC DES REMPLACANTS */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/60 p-5 dark:border-gray-700 dark:bg-white/[0.02]">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
                Banc <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">{benchPlayers.length}</span>
              </h3>
              <div className="flex items-center gap-3">
                {Object.keys(assignments).length > 0 && !isMatchRecorded && (
                  <button type="button" onClick={clearField} className="text-xs font-semibold text-error-500 hover:text-error-600 transition-colors">
                    Vider le terrain
                  </button>
                )}
                <span className="text-xs text-gray-400">{squadIds.length}/25</span>
              </div>
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">Cliquez pour sélectionner puis cliquer un poste sur le terrain. Glissez vers les restants.</p>
            <div className="relative mb-3">
              <input type="text" placeholder="Rechercher..." value={searchBenchQuery}
                onChange={(e) => setSearchBenchQuery(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 pl-9 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
              <svg className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            </div>
            <div className="min-h-[80px] max-h-[280px] overflow-y-auto space-y-1.5 rounded-xl border-2 border-dashed border-gray-200 dark:border-gray-700 p-2 hover:border-brand-300 transition-all"
              onDragOver={(e) => e.preventDefault()} onDrop={handleDropOnBench}
            >
              {benchPlayers.length > 0 ? benchPlayers.map((player) => {
                const targetCat = (effectif?.categorie || (selectedCategory !== "all" ? selectedCategory : "")).trim().toLowerCase();
                const playerCat = (player.categorie || "").trim().toLowerCase();
                const isLoan = Boolean(targetCat && playerCat && targetCat !== playerCat);

                return (
                <div key={player.id} draggable={!isMatchRecorded}
                  onDragStart={(e) => handleDragStart(e, player.id)}
                  onClick={() => !isMatchRecorded && requestSwapWithBenchPlayer(player.id)}
                  className={`group flex items-center justify-between rounded-xl border p-2 pl-2.5 transition-all ${
                    isMatchRecorded ? "cursor-default" : "cursor-pointer"
                  } ${
                    selectedBenchPlayerId === player.id
                      ? "border-brand-400 bg-brand-50 shadow-sm ring-2 ring-brand-300 dark:border-brand-500 dark:bg-brand-500/15 dark:ring-brand-500/40"
                      : "border-gray-100 bg-white hover:border-brand-200 hover:bg-brand-50/30 dark:border-gray-800 dark:bg-gray-800/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`h-9 w-9 shrink-0 rounded-full bg-gradient-to-br text-white font-bold text-[11px] flex items-center justify-center transition-all ${
                      selectedBenchPlayerId === player.id
                        ? "from-brand-600 to-brand-800 ring-2 ring-brand-400 ring-offset-1"
                        : "from-brand-500 to-brand-700"
                    }`}>
                      {player.prenom?.charAt(0)}{player.nom?.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{getPlayerFullName(player)}</p>
                        {isLoan && (
                          <span className="shrink-0 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                            En prêt
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5 mt-0.5">
                        <span>{player.poste || "—"}</span>
                        {player.categorie && (
                          <span className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-bold ${
                            isLoan
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60"
                              : "bg-gray-200/80 dark:bg-gray-700 text-gray-700 dark:text-gray-300"
                          }`}>
                            {player.categorie}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {!isMatchRecorded && (
                    <button type="button" onClick={(e) => { e.stopPropagation(); handleRemovePlayerWithConfirm(player); }} title="Retirer du banc"
                      className="opacity-0 group-hover:opacity-100 ml-2 shrink-0 h-7 w-7 rounded-full bg-error-50 hover:bg-error-100 text-error-500 flex items-center justify-center transition-all"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M20 12H4"/></svg>
                    </button>
                  )}
                </div>
              );
              }) : (
                <p className="text-center text-sm text-gray-400 py-5">Banc vide — glissez un joueur ici</p>
              )}
            </div>
          </div>

          {/* JOUEURS RESTANTS - Masqué si un effectif/match est ouvert */}
          {!effectif && (
          <div className="rounded-2xl border border-gray-200 bg-gray-50/60 p-5 dark:border-gray-700 dark:bg-white/[0.02]">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-semibold text-gray-800 dark:text-white/90 flex items-center gap-1.5">
                <span>Restants</span>
                {selectedCategory !== "all" ? (
                  <span className="text-xs font-medium text-brand-600 dark:text-brand-400">({selectedCategory})</span>
                ) : null}
                <span className="ml-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600 dark:bg-gray-700 dark:text-gray-300">{remainingPlayers.length}</span>
              </h3>
              {remainingPlayers.length > 0 && squadIds.length < 25 && (
                <button type="button" onClick={autoBenchRemaining} className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 transition-colors">
                  Banc auto
                </button>
              )}
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">Cliquez + pour ajouter au banc, ou glissez sur le terrain.</p>
            <div className="relative mb-3">
              <input type="text" placeholder="Rechercher..." value={searchRemainingQuery}
                onChange={(e) => setSearchRemainingQuery(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 pl-9 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
              <svg className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            </div>
            <div className="min-h-[80px] max-h-[280px] overflow-y-auto space-y-1.5 rounded-xl border-2 border-dashed border-gray-200 dark:border-gray-700 p-2 hover:border-brand-300 transition-all"
              onDragOver={(e) => e.preventDefault()} onDrop={handleDropOnRemaining}
            >
              {remainingPlayers.length > 0 ? remainingPlayers.map((player) => (
                <div key={player.id} draggable onDragStart={(e) => handleDragStart(e, player.id)}
                  className="group flex items-center justify-between rounded-xl border border-gray-100 bg-white p-2 pl-2.5 cursor-grab opacity-70 hover:opacity-100 hover:border-brand-200 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-800/40 transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-gray-300 to-gray-400 text-white font-bold text-[11px] flex items-center justify-center">
                      {player.prenom?.charAt(0)}{player.nom?.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-500 group-hover:text-gray-900 dark:text-gray-400 dark:group-hover:text-white/90 transition-colors">{getPlayerFullName(player)}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1.5 mt-0.5">
                        <span>{player.poste || "—"}</span>
                        {player.categorie && (
                          <span className="inline-block px-1.5 py-0.2 rounded bg-gray-200/80 dark:bg-gray-700 text-[10px] font-bold text-gray-700 dark:text-gray-300">
                            {player.categorie}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={() => addToBench(player.id)} title="Ajouter au banc"
                    className="opacity-0 group-hover:opacity-100 ml-2 shrink-0 h-7 w-7 rounded-full bg-brand-50 hover:bg-brand-100 text-brand-600 flex items-center justify-center transition-all"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4"/></svg>
                  </button>
                </div>
              )) : (
                <p className="text-center text-sm text-gray-400 py-5">Aucun joueur disponible</p>
              )}
            </div>
          </div>
          )}

          {/* VOS EFFECTIFS */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/60 p-5 dark:border-gray-700 dark:bg-white/[0.02]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                </svg>
                <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
                  Vos Effectifs {selectedCategory !== "all" && (
                    <span className="text-xs font-normal text-brand-600 dark:text-brand-400">({selectedCategory})</span>
                  )}
                </h3>
              </div>
              <span className="rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white shadow-sm">
                {filteredCoachRosters.length}
              </span>
            </div>
            
            <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
              {loadingCoachRosters ? (
                <div className="flex items-center justify-center py-6">
                  <svg className="animate-spin h-5 w-5 text-brand-500" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>
                </div>
              ) : filteredCoachRosters.length > 0 ? (
                filteredCoachRosters.map((r) => {
                  const isActive = effectif?.id === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        const isDirty = 
                          hasUnsavedChanges || 
                          isEffectifModified || 
                          JSON.stringify([...squadIds].sort()) !== JSON.stringify([...originalSquadIds.current].sort()) ||
                          JSON.stringify(assignments) !== JSON.stringify(originalAssignments.current);
                        if (isDirty) {
                          confirm({
                            title: "Modifications non sauvegardées",
                            message: "Voulez-vous vraiment charger un autre effectif ? Vos modifications non sauvegardées sur l'effectif actuel seront perdues.",
                            confirmText: "Annuler les modifications",
                            cancelText: "Retour",
                            isDestructive: true,
                            onConfirm: () => {
                              setIsEffectifModified(false);
                              setHasUnsavedChanges(false);
                              hasAutoAssigned.current = false;
                              router.push(`/coach?tab=tactiques&effectifId=${r.id}`);
                            }
                          });
                          return;
                        }
                        
                        hasAutoAssigned.current = false;
                        router.push(`/coach?tab=tactiques&effectifId=${r.id}`);
                      }}
                      className={`w-full group relative flex items-center justify-between p-4 rounded-xl border transition-all duration-300 text-left ${
                        isActive
                          ? "border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-white/[0.04] shadow-xs"
                          : "border-gray-200/80 bg-white hover:border-brand-500/20 hover:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.06)] hover:-translate-y-0.5 dark:border-gray-800 dark:bg-gray-900/40 dark:hover:border-brand-500/30"
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p className={`text-[13px] font-bold tracking-tight truncate ${
                          isActive ? "text-gray-900 dark:text-white" : "text-slate-800 dark:text-slate-200 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors duration-200"
                        }`}>
                          {r.nom}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-2">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider border ${
                            isActive
                              ? "bg-slate-100 text-slate-700 border-slate-200/50 dark:bg-slate-800 dark:text-slate-350 dark:border-slate-700/50"
                              : "bg-slate-100 text-slate-650 border-transparent dark:bg-slate-850 dark:text-slate-400"
                          }`}>
                            {r.categorie}
                          </span>
                          {r.date_match && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 flex items-center gap-1 font-medium">
                              <svg className="w-3.5 h-3.5 text-slate-350 dark:text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                              </svg>
                              {new Date(r.date_match).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center shrink-0 ml-2">
                        {isActive ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[9px] font-extrabold tracking-wider bg-brand-600 text-white dark:bg-brand-500/20 dark:text-brand-300 shadow-[0_1px_3px_rgba(185,28,28,0.15)] uppercase">
                            ACTIF
                          </span>
                        ) : (
                          <div className="h-7 w-7 rounded-full flex items-center justify-center bg-slate-50 text-slate-400 border border-slate-100 group-hover:bg-brand-500 group-hover:text-white group-hover:border-brand-500 transition-all duration-300">
                            <svg className="w-3.5 h-3.5 transform group-hover:translate-x-0.5 transition-transform duration-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                            </svg>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="text-center py-6 border border-dashed border-gray-200 dark:border-gray-700 rounded-xl">
                  <p className="text-xs text-gray-400">
                    {selectedCategory && selectedCategory !== "all"
                      ? `Aucun effectif créé pour la catégorie ${selectedCategory}`
                      : "Aucun effectif créé"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

                <div className="order-1 xl:order-1">
          <div className="p-0">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex flex-wrap items-center gap-4">
                {/* Catégorie Selector */}
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
                    <span>Catégorie</span>
                    {effectif && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-amber-500 dark:bg-amber-600 px-2.5 py-0.5 rounded-full shadow-xs" title="La catégorie est verrouillée pour ce match">
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                        </svg>
                        Verrouillée (Match)
                      </span>
                    )}
                  </label>
                  <select
                    disabled={Boolean(effectif)}
                    value={effectif?.categorie || selectedCategory}
                    onChange={(event) => {
                      if (effectif) return;
                      const newCat = event.target.value;
                      setSelectedCategory(newCat);
                    }}
                    title={effectif ? `Catégorie ${effectif.categorie} verrouillée pour ce match` : undefined}
                    className="h-11 min-w-[160px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed dark:disabled:bg-gray-800 dark:disabled:text-gray-400 dark:disabled:border-gray-700"
                  >
                    {effectif ? (
                      <option value={effectif.categorie}>{effectif.categorie}</option>
                    ) : (
                      <>
                        {availableCategories.length > 1 && (
                          <option value="all">Toutes mes catégories</option>
                        )}
                        {availableCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                {/* Formation active */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Formation active
                  </label>
                  <select
                    disabled={isMatchRecorded}
                    value={formationId}
                    onChange={(event) => {
                      if (isMatchRecorded) return;
                      setFormationId(event.target.value);
                      if (effectif) setIsEffectifModified(true);
                    }}
                    title={isMatchRecorded ? "Match déjà enregistré : la formation ne peut plus être modifiée" : undefined}
                    className="h-11 min-w-[200px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed dark:disabled:bg-gray-800 dark:disabled:text-gray-400 dark:disabled:border-gray-700"
                  >
                    {availableFormations.map((formation) => (
                      <option key={formation.id} value={formation.id}>
                        {formation.label} - {formation.family}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const isDirty = 
                      hasUnsavedChanges || 
                      isEffectifModified || 
                      JSON.stringify([...squadIds].sort()) !== JSON.stringify([...originalSquadIds.current].sort()) ||
                      JSON.stringify(assignments) !== JSON.stringify(originalAssignments.current);
                    if (isDirty) {
                      confirm({
                        title: "Modifications non sauvegardées",
                        message: "Voulez-vous vraiment quitter ? Vos modifications non sauvegardées seront perdues.",
                        confirmText: "Annuler les modifications",
                        cancelText: "Retour",
                        isDestructive: true,
                        onConfirm: () => {
                          setIsEffectifModified(false);
                          setHasUnsavedChanges(false);
                          router.push('/coach?tab=effectifs');
                        }
                      });
                      return;
                    }
                    router.push('/coach?tab=effectifs');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 transition-all"
                >
                  <svg className="h-4 w-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                  </svg>
                  Quitter
                </button>
                {effectif && (
                  isMatchRecorded ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 shadow-xs" title="Ce match a été enregistré. La composition ne peut plus être modifiée.">
                      <svg className="w-4 h-4 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                      </svg>
                      <span>Match enregistré (Verrouillé)</span>
                    </div>
                  ) : isDirty ? (
                    <button
                      type="button"
                      onClick={saveEffectifMatch}
                      disabled={isSavingEffectif}
                      className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 shadow-sm transition-all"
                    >
                      {isSavingEffectif ? "Sauvegarde..." : "Sauvegarder"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-100 dark:border-gray-700 dark:bg-gray-800 px-4 py-2.5 text-sm font-semibold text-gray-400 dark:text-gray-500 cursor-not-allowed shadow-xs"
                      title="Toutes les modifications sont enregistrées"
                    >
                      <svg className="w-4 h-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      <span>Enregistré</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {isMatchRecorded && (
              <div className="mt-4 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white font-bold text-[11px]">
                  ✓
                </span>
                <span>
                  <strong>Match terminé et enregistré</strong> : La composition tactique est définitivement verrouillée en consultation. En cas d&apos;erreur, supprimez le match depuis la liste des effectifs et recommencez.
                </span>
              </div>
            )}

            <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
              {selectedFormation.label} - {selectedFormation.style}
            </p>

            <div className="mt-5">
              <div 
                ref={pitchRef}
                className="relative mr-auto aspect-[3/4] w-full overflow-hidden rounded-3xl border-2 border-emerald-300/80 shadow-2xl dark:border-emerald-500/40 touch-none"
              >
                <div className="absolute inset-0 bg-gradient-to-b from-emerald-500 via-emerald-600 to-emerald-800" />
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.22),transparent_58%)]" />
                <div className="absolute inset-0 bg-[repeating-linear-gradient(to_bottom,transparent,transparent_54px,rgba(255,255,255,0.12)_55px,transparent_56px)]" />

                <div className="absolute left-0 right-0 top-1/2 border-t border-white/70" />
                <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/70" />
                <div className="absolute left-1/2 top-0 h-20 w-44 -translate-x-1/2 border-x border-b border-white/70" />
                <div className="absolute left-1/2 top-0 h-9 w-20 -translate-x-1/2 border-x border-b border-white/70" />
                <div className="absolute left-1/2 bottom-0 h-20 w-44 -translate-x-1/2 border-x border-t border-white/70" />
                <div className="absolute left-1/2 bottom-0 h-9 w-20 -translate-x-1/2 border-x border-t border-white/70" />

                {starters.map(({ slot, player }) => {
                  const pos = customPositions[slot.id] || { x: slot.x, y: slot.y };
                  const isDraggingThis = draggingSlotId === slot.id;
                  
                  return (
                  <div
                    key={slot.id}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 ${isDraggingThis ? "z-50 drop-shadow-2xl" : "z-10"}`}
                    style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                    onPointerDown={(e) => {
                      if (isMatchRecorded) return;
                      // Only allow left click / touch
                      if (e.button !== 0 && e.pointerType === 'mouse') return;
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragState.current = { id: slot.id, hasMoved: false, startX: e.clientX, startY: e.clientY };
                    }}
                    onPointerMove={(e) => {
                      if (dragState.current.id === slot.id && pitchRef.current) {
                        const dist = Math.hypot(e.clientX - dragState.current.startX, e.clientY - dragState.current.startY);
                        if (dist > 5) {
                          dragState.current.hasMoved = true;
                          if (draggingSlotId !== slot.id) {
                            setDraggingSlotId(slot.id);
                          }
                        }
                        if (dragState.current.hasMoved) {
                          const rect = pitchRef.current.getBoundingClientRect();
                          const x = ((e.clientX - rect.left) / rect.width) * 100;
                          const y = ((e.clientY - rect.top) / rect.height) * 100;
                          setCustomPositions(prev => ({
                            ...prev,
                            [slot.id]: { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) }
                          }));
                        }
                      }
                    }}
                    onPointerUp={(e) => {
                      if (dragState.current.id === slot.id) {
                        if (!dragState.current.hasMoved) {
                          requestSwapWithStarter(slot);
                        } else {
                          setHasUnsavedChanges(true);
                          if (effectif) setIsEffectifModified(true);
                        }
                      }
                      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch(err) {}
                      dragState.current = { id: null, hasMoved: false, startX: 0, startY: 0 };
                      setDraggingSlotId(null);
                    }}
                  >
                    <button
                      type="button"
                      className={`mx-auto flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border-2 text-[10px] font-semibold text-white shadow-lg transition ${markerStyles[slot.role]} ${
                        selectedStarterSlotId === slot.id || isDraggingThis
                          ? "ring-2 ring-white ring-offset-2 ring-offset-emerald-700 scale-110"
                          : "hover:scale-105"
                      }`}
                      title={`${slot.label} - ${player ? getPlayerFullName(player) : "Libre"}`}
                    >
                      {player ? (
                        <Image
                          src={player.photoUrl}
                          alt={getPlayerFullName(player)}
                          width={48}
                          height={48}
                          className="h-full w-full object-cover"
                          unoptimized
                        />
                      ) : (
                        <span>{slot.label}</span>
                      )}
                    </button>
                    <p className={`mt-1 text-center text-[10px] font-semibold uppercase tracking-wide text-white ${isDraggingThis ? "drop-shadow-md" : ""}`}>
                      {slot.label}
                    </p>
                    <p className={`max-w-[84px] truncate text-center text-[10px] text-white/90 ${isDraggingThis ? "drop-shadow-md" : ""}`}>
                      {player ? player.prenom : "Libre"}
                    </p>
                  </div>
                )})}
              </div>

              {/* BOUTON DE PARTAGE EN DESSOUS DU TERRAIN */}
              <div className="mt-4 flex justify-center">
                {effectif && isDirty ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-400 dark:text-gray-500 px-7 py-3 text-sm font-bold cursor-not-allowed transition-all"
                    title="Veuillez sauvegarder la formation pour pouvoir la partager"
                  >
                    <svg className="h-5 w-5 text-gray-400 dark:text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                    </svg>
                    <span>Partager (Sauvegarde requise)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsExportModalOpen(true)}
                    className="inline-flex w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-7 py-3 text-sm font-bold shadow-lg shadow-emerald-600/30 active:scale-[0.98] transition-all cursor-pointer"
                    title="Partager la feuille de match et la composition"
                  >
                    <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                    </svg>
                    <span>Partager</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>


      <Modal
        isOpen={Boolean(pendingSwap)}
        onClose={closeSwapModal}
        className="mx-4 max-w-[560px]"
      >
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-gray-900 via-slate-900 to-gray-950 p-6 sm:p-7">
          <div className="pointer-events-none absolute -top-16 right-0 h-40 w-40 rounded-full bg-brand-500/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 left-0 h-40 w-40 rounded-full bg-error-500/20 blur-3xl" />

          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-300">
            Confirmation d&apos;echange
          </p>
          <h3 className="mt-2 text-2xl font-semibold text-white">
            Valider le changement ?
          </h3>
          <p className="mt-1 text-sm text-slate-300">
            Cette action remplacera le titulaire selectionne sur le terrain.
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
            <div className="rounded-2xl border border-white/15 bg-white/8 p-3">
              {pendingSwapBench ? (
                <div className="flex items-center gap-3">
                  <Image
                    src={pendingSwapBench.photoUrl}
                    alt={getPlayerFullName(pendingSwapBench)}
                    width={44}
                    height={44}
                    className="h-11 w-11 rounded-full border border-white/30 object-cover"
                    unoptimized
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {getPlayerFullName(pendingSwapBench)}
                    </p>
                    <p className="text-xs text-slate-300">
                      Remplacant - {pendingSwapBench.poste}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-200">Remplacant non disponible</p>
              )}
            </div>

            <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-error-500 text-white">
              <SwapArrowsIcon className="h-5 w-5" />
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/8 p-3">
              {pendingSwapStarter ? (
                <div className="flex items-center gap-3">
                  <Image
                    src={pendingSwapStarter.photoUrl}
                    alt={getPlayerFullName(pendingSwapStarter)}
                    width={44}
                    height={44}
                    className="h-11 w-11 rounded-full border border-white/30 object-cover"
                    unoptimized
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {getPlayerFullName(pendingSwapStarter)}
                    </p>
                    <p className="text-xs text-slate-300">
                      Titulaire - {pendingSwapSlot?.label ?? "Poste"}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-200">
                  Poste cible: {pendingSwapSlot?.label ?? "non defini"}
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={closeSwapModal}
              className="rounded-lg border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/15"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={confirmPendingSwap}
              disabled={!pendingSwap}
              className="inline-flex items-center gap-2 rounded-lg bg-error-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-error-600 disabled:cursor-not-allowed disabled:bg-error-400"
            >
              <SwapArrowsIcon className="h-4 w-4" />
              Confirmer l&apos;echange
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        className="mx-2 sm:mx-auto max-w-3xl p-0 overflow-hidden bg-transparent border-0 shadow-2xl"
      >
        <div className="flex flex-col max-h-[92vh] bg-[#091122] text-white rounded-2xl overflow-hidden relative border border-white/10 shadow-2xl">
          {/* Close button top right directly on poster */}
          <button
            type="button"
            onClick={() => setIsExportModalOpen(false)}
            className="absolute top-3 right-3 z-30 p-2 rounded-full bg-black/40 hover:bg-black/70 text-slate-300 hover:text-white backdrop-blur-md transition border border-white/10"
            title="Fermer"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>

          {/* Visual sheet to capture - Full width & height */}
          <div className="overflow-y-auto flex-1 min-h-0 flex flex-col justify-center">
            <div
              ref={exportCardRef}
              className="w-full h-full bg-gradient-to-br from-[#060a14] via-[#0b1329] to-[#040710] p-6 sm:p-8 relative overflow-hidden text-white flex flex-col justify-between border border-white/10"
            >
              {/* Grand logo FC Toro en filigrane central/droit (Watermark) avec lueur */}
              <div className="absolute -right-16 -bottom-14 w-[420px] h-[420px] opacity-20 pointer-events-none select-none flex items-center justify-center">
                <Image
                  src="/images/logo/fc-toro.png"
                  alt="FC Toro Watermark"
                  width={450}
                  height={450}
                  className="w-full h-full object-contain filter drop-shadow-[0_0_50px_rgba(239,68,68,0.2)]"
                  unoptimized
                />
              </div>

              {/* EN-TÊTE OFFICIEL ULTRA NET ET PROPRE */}
              <div className="flex items-center justify-between pb-4 border-b border-white/10 relative z-10">
                <div className="flex items-center gap-4">
                  {/* Logo net avec fond sombre et bordure fine */}
                  <div className="h-14 w-14 rounded-xl bg-slate-950 p-1.5 flex items-center justify-center border border-white/20 shadow-md shrink-0">
                    <Image
                      src="/images/logo/fc-toro.png"
                      alt="FC Toro Logo"
                      width={50}
                      height={50}
                      className="h-full w-full object-contain"
                      unoptimized
                    />
                  </div>

                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-2xl sm:text-3xl font-black tracking-wider text-white uppercase font-serif drop-shadow-md">
                        FC TORO
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-gradient-to-r from-red-600 to-red-700 text-white shadow-sm shadow-red-900/50 border border-red-400/30">
                        {effectif?.categorie || (selectedCategory !== "all" ? selectedCategory : "U18")}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      <p className="text-xs font-black text-amber-400 italic tracking-wider font-serif uppercase">
                        &quot;Mache sou yo !&quot;
                      </p>
                      {effectif?.nom && (
                        <span className="text-xs text-slate-400 font-medium">
                          • {effectif.nom}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 shadow-inner backdrop-blur-md">
                    <span className="text-amber-400 font-bold text-xs">⚽</span>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      {selectedFormation.label}
                    </span>
                  </div>
                  {effectif?.date_match && (
                    <p className="text-[11px] text-slate-400 mt-1 font-medium tracking-wide">
                      {new Date(effectif.date_match).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" })}
                    </p>
                  )}
                </div>
              </div>

              {/* CORPS PRINCIPAL : LE 11 DE DÉPART (STYLE MATCHDAY STARTERS) */}
              <div className="py-4 relative z-10 flex-1 flex flex-col justify-center">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
                  {starters.map(({ slot, player }, index) => {
                    const defaultNum = player?.numeroMaillot ? `${player.numeroMaillot}` : `${index + 1}`;
                    const currentNum =
                      player && customJerseyNumbers[player.id] !== undefined
                        ? customJerseyNumbers[player.id]
                        : defaultNum;

                    return (
                      <div
                        key={slot.id}
                        className="group flex items-center gap-3 px-2.5 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.05] hover:border-white/15 transition-all duration-200 shadow-sm"
                      >
                        {/* Numéro de dossard stylisé avec effet badge doré */}
                        {player ? (
                          <div className="relative shrink-0 flex items-center justify-center">
                            <input
                              type="text"
                              value={currentNum}
                              title="Cliquez pour modifier le dossard"
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomJerseyNumbers((prev) => ({
                                  ...prev,
                                  [player.id]: val,
                                }));
                              }}
                              className="w-8 h-7 text-center font-serif italic font-black text-amber-300 text-sm bg-gradient-to-br from-amber-400/20 to-amber-600/10 hover:from-amber-400/30 hover:to-amber-600/20 focus:bg-slate-900 border border-amber-400/30 focus:border-amber-400 rounded-lg transition-all outline-none shadow-sm cursor-pointer"
                            />
                          </div>
                        ) : (
                          <div className="w-8 h-7 rounded-lg bg-white/5 border border-dashed border-white/20 flex items-center justify-center shrink-0">
                            <span className="font-serif italic font-bold text-slate-500 text-xs">
                              {index + 1}
                            </span>
                          </div>
                        )}

                        {/* Nom du joueur */}
                        <div className="flex-1 min-w-0 flex items-center justify-between">
                          <span className="truncate text-xs sm:text-[13px] font-bold text-slate-100 tracking-wide group-hover:text-white transition">
                            {player ? getPlayerFullName(player) : <span className="text-slate-500 italic font-normal">Poste libre</span>}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SECTION REMPLAÇANTS & STAFF TECHNIQUE (STYLE VIP BENCH) */}
              <div className="pt-3.5 border-t border-white/10 relative z-10 bg-slate-950/40 -mx-6 -mb-6 sm:-mx-8 sm:-mb-8 p-4 sm:p-5 rounded-b-2xl backdrop-blur-md space-y-3">
                {/* 1. Banc des Remplaçants */}
                <div className="flex items-start gap-4">
                  <div className="shrink-0 pt-0.5">
                    <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/30 text-[9px] font-black uppercase tracking-widest text-amber-300 block font-serif">
                      BANC ({benchPlayers.length})
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    {benchPlayers.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        {benchPlayers.map((p, idx) => {
                          const defaultNum = p.numeroMaillot ? `${p.numeroMaillot}` : `${idx + 1}`;
                          const currentNum =
                            customJerseyNumbers[p.id] !== undefined
                              ? customJerseyNumbers[p.id]
                              : defaultNum;

                          return (
                            <span key={p.id} className="inline-flex items-center gap-1 text-xs text-slate-300 bg-white/[0.04] px-2 py-0.5 rounded-lg border border-white/5 hover:border-white/15 transition">
                              <input
                                type="text"
                                value={currentNum}
                                title="Modifier dossard"
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCustomJerseyNumbers((prev) => ({
                                    ...prev,
                                    [p.id]: val,
                                  }));
                                }}
                                className="w-5 h-4 text-center font-serif italic font-bold text-amber-300 text-[11px] bg-transparent hover:bg-white/10 focus:bg-slate-900 border-b border-amber-400/40 focus:border-amber-400 outline-none"
                              />
                              <span className="font-semibold text-slate-100">{getPlayerFullName(p)}</span>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">Aucun remplaçant désigné</p>
                    )}
                  </div>
                </div>

                {/* 2. Staff Technique */}
                <div className="pt-2.5 border-t border-white/10 flex items-start gap-4">
                  <div className="shrink-0 pt-0.5">
                    <span className="px-2 py-0.5 rounded bg-blue-500/20 border border-blue-400/40 text-[9px] font-black uppercase tracking-widest text-blue-300 block font-serif">
                      STAFF ({staffMembers.length})
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {staffMembers.map((member) => (
                        <span
                          key={member.id}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-200 bg-white/[0.05] px-2.5 py-1 rounded-lg border border-white/10"
                        >
                          <span className="text-[10px] font-bold text-blue-300 uppercase tracking-wider">
                            {member.role} :
                          </span>
                          <span className="font-semibold text-slate-100">
                            {member.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveStaff(member.id)}
                            className="text-slate-400 hover:text-red-400 ml-0.5 transition-colors p-0.5 cursor-pointer"
                            title="Retirer ce membre du staff"
                            data-export-ignore="true"
                          >
                            ✕
                          </button>
                        </span>
                      ))}

                      {staffMembers.length === 0 && !isAddingStaff && (
                        <p className="text-xs text-slate-400 italic py-0.5">Aucun membre du staff technique défini</p>
                      )}

                      {!isAddingStaff && (
                        <button
                          type="button"
                          onClick={() => setIsAddingStaff(true)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-300 hover:text-blue-200 bg-blue-500/20 hover:bg-blue-500/30 px-2.5 py-1 rounded-lg border border-blue-400/30 transition shadow-xs cursor-pointer"
                          data-export-ignore="true"
                        >
                          <span className="text-xs font-bold">+</span>
                          <span>Ajouter staff</span>
                        </button>
                      )}
                    </div>

                    {/* Formulaire d'ajout rapide de membre du staff */}
                    {isAddingStaff && (
                      <div className="mt-2.5 p-3 rounded-xl bg-slate-900/95 border border-blue-500/40 flex flex-wrap items-center gap-2.5 shadow-md" data-export-ignore="true">
                        <select
                          value={newStaffRole}
                          onChange={(e) => setNewStaffRole(e.target.value)}
                          className="h-8 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 px-2 focus:border-blue-400 focus:outline-none"
                        >
                          <option value="Entraîneur">Entraîneur</option>
                          <option value="Entraîneur Adjoint">Entraîneur Adjoint</option>
                          <option value="Préparateur Physique">Préparateur Physique</option>
                          <option value="Médecin / Soigneur">Médecin / Soigneur</option>
                          <option value="Dirigeant / Délégué">Dirigeant / Délégué</option>
                          <option value="Autre">Autre rôle...</option>
                        </select>

                        {newStaffRole === "Autre" && (
                          <input
                            type="text"
                            placeholder="Rôle personnalisé..."
                            value={customStaffRole}
                            onChange={(e) => setCustomStaffRole(e.target.value)}
                            className="h-8 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 px-2.5 focus:border-blue-400 focus:outline-none"
                          />
                        )}

                        <input
                          type="text"
                          placeholder="Nom et prénom..."
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddStaff();
                            }
                          }}
                          className="h-8 flex-1 min-w-[150px] rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 px-2.5 focus:border-blue-400 focus:outline-none placeholder:text-slate-500"
                        />

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleAddStaff}
                            disabled={!newStaffName.trim()}
                            className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer shadow-xs"
                          >
                            Ajouter
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddingStaff(false);
                              setNewStaffName("");
                            }}
                            className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Actions d'export (Téléchargement PNG direct + Copier Texte) */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-800 bg-slate-950 shrink-0">
            <button
              onClick={() => {
                const lines: string[] = [
                  "⚽ *FC TORO - CONVOCATION & COMPOSITION*",
                  `📋 *Match :* ${effectif?.nom || "Match"}`,
                  `🏷️ *Catégorie :* ${effectif?.categorie || (selectedCategory !== "all" ? selectedCategory : "Toutes")}`,
                  `📐 *Formation :* ${selectedFormation.label} (${selectedFormation.style || ""})`,
                  ...(effectif?.date_match ? [`📅 *Date :* ${new Date(effectif.date_match).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}`] : []),
                  "",
                  selectedFormation.size === 11 ? "🟢 *XI DE DÉPART (TITULAIRES)*" : `🟢 *TITULAIRES (${selectedFormation.size})*`,
                ];

                starters.forEach(({ player }, index) => {
                  if (player) {
                    const num = customJerseyNumbers[player.id] || player.numeroMaillot || `${index + 1}`;
                    lines.push(`${num}. ${getPlayerFullName(player)}`);
                  } else {
                    lines.push(`${index + 1}. Libre`);
                  }
                });

                lines.push("");
                lines.push("🟡 *REMPLAÇANTS (BANC)*");
                if (benchPlayers.length > 0) {
                  benchPlayers.forEach((p, idx) => {
                    const num = customJerseyNumbers[p.id] || p.numeroMaillot || `${idx + 1}`;
                    lines.push(`${num}. ${getPlayerFullName(p)}`);
                  });
                } else {
                  lines.push("_Aucun remplaçant_");
                }

                if (staffMembers.length > 0) {
                  lines.push("");
                  lines.push("👔 *STAFF TECHNIQUE*");
                  staffMembers.forEach((s) => {
                    lines.push(`• ${s.role} : ${s.name}`);
                  });
                }

                lines.push("");
                lines.push("🔴 *Mache sou yo !* 🐂🔥");

                navigator.clipboard.writeText(lines.join("\n"));
                setCopiedExportText(true);
                setTimeout(() => setCopiedExportText(false), 3000);
              }}
              type="button"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-slate-200 text-xs font-bold hover:bg-slate-700 transition"
            >
              {copiedExportText ? (
                <>
                  <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="text-emerald-400">Texte copié !</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                  </svg>
                  Copier le texte WhatsApp
                </>
              )}
            </button>

            <button
              onClick={handleDownloadExportImage}
              disabled={isExportingImage}
              type="button"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-lg shadow-brand-600/30 transition disabled:opacity-50"
            >
              {isExportingImage ? (
                <>
                  <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  Génération de l&apos;Affiche...
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Télécharger l&apos;Affiche PNG (HD)
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
