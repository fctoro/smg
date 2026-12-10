"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { Modal } from "@/components/ui/modal";
import { useClubData } from "@/context/ClubDataContext";
import { PaymentMethod, PaymentStatus, Player } from "@/types/club";
import { getPlayerFullName } from "@/lib/club/metrics";
import { addPaymentToSupabase, addInvoiceToSupabase, updatePlayerInSupabase } from "@/lib/club/supabase-crud";
import { getCurrentSeason, SEASON_MONTHS, getCoveredSeasonMonths, formatCoveredMonthsLabel, extractPlayerPaidMonths, getNextUnpaidMonths } from "@/lib/club/season";
import { MonthSelector } from "@/components/club/MonthSelector";
import { validatePaymentPhotoFile, getPaymentPhotoPreviewUrl, uploadPaymentPhotosToSupabase, isPdfProof, filesToBase64 } from "@/lib/club/payment-photo-utils";
import { calculateDiscountedAmount } from "@/lib/club/payment-reduction-utils";
import { generateReceiptPDFBase64 } from "@/lib/club/pdf-generator";
import { ToastNotification } from "@/components/ui/toast/ToastNotification";
import { fetchProgrammes } from "@/lib/club/programmes";
import { ProgrammeMatch } from "@/types/club";

const inputClassName =
  "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90";

const selectClassName =
  "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90";

const currentPeriod = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

interface PricingItem {
  id: string;
  rubrique: string;
  montant: number;
  devise: "US" | "HTG";
  precision: string;
  categorie?: string;
  estAdhesion?: boolean;
  actif?: boolean;
  programmeId?: string;
  programmeNom?: string;
}

interface PaymentPlan {
  id: string;
  plan: string;
  modalites: string;
  montantFCToro: number;
  montantTIToro: number;
  avantage: string;
  nombreVersements: number;
}

const pricingItems: PricingItem[] = [
  {
    id: "inscription",
    rubrique: "Frais d'inscription / réinscription",
    montant: 75,
    devise: "US",
    precision: "Applicables à tous les joueurs, nouveaux et anciens",
  },
  {
    id: "adhesion-fc",
    rubrique: "Adhésion annuelle - FC TORO",
    montant: 1350,
    devise: "US",
    precision: "Catégories École de Football / Académie / Élite, hors uniformes",
    categorie: "FC TORO",
  },
  {
    id: "adhesion-ti",
    rubrique: "Adhésion annuelle - TI TORO",
    montant: 1000,
    devise: "US",
    precision: "Catégorie Ti Toro / U6-U8, hors uniformes",
    categorie: "TI TORO",
  },
  {
    id: "uniforme-jeux1",
    rubrique: "Uniforme – Jeux 1",
    montant: 80,
    devise: "US",
    precision: "Jeux Entrainement - Obligatoire",
  },
  {
    id: "uniforme-jeux2",
    rubrique: "Uniforme – Jeux 2",
    montant: 100,
    devise: "US",
    precision: "Jeux Match 1 - Obligatoire",
  },
  {
    id: "uniforme-jeux3",
    rubrique: "Uniforme – Jeux 3",
    montant: 100,
    devise: "US",
    precision: "Jeux Match 2 - Obligatoire",
  },
  {
    id: "tracksuit",
    rubrique: "Tracksuit",
    montant: 150,
    devise: "US",
    precision: "Jacket & Jogger – Facultatif",
  },
  {
    id: "backpack",
    rubrique: "Backpack",
    montant: 90,
    devise: "US",
    precision: "Sac à dos – Facultatif",
  },
];

const paymentPlans: PaymentPlan[] = [
  {
    id: "annuel",
    plan: "Annuel",
    modalites: "Un versement unique à l'inscription",
    montantFCToro: 1215,
    montantTIToro: 900,
    avantage: "10% de rabais",
    nombreVersements: 1,
  },
  {
    id: "semestriel",
    plan: "Semestriel",
    modalites: "2 versements égaux : inscription & janvier",
    montantFCToro: 641.25,
    montantTIToro: 475,
    avantage: "5% de rabais",
    nombreVersements: 2,
  },
  {
    id: "mensuel",
    plan: "Mensuel",
    modalites: "9 versements, de septembre à mai, payables avant le 10 de chaque mois",
    montantFCToro: 155,
    montantTIToro: 115,
    avantage: "Mensualité",
    nombreVersements: 9,
  },
];

const isPlayerTiToro = (player: Player | null | undefined): boolean => {
  if (!player) return false;
  const prog = (player.programme || "").toLowerCase().trim();
  const cat = (player.categorie || "").toLowerCase().trim();
  if (prog.includes("ti toro") || prog === "ti" || prog === "ti-toro" || prog === "titoro") return true;
  if (cat.includes("ti toro") || cat === "ti" || cat === "ti-toro" || cat === "titoro") return true;
  if (["u6", "u7", "u8"].includes(cat)) return true;
  return false;
};

const getAdhesionIdForPlayer = (player: Player, options: PricingItem[]): string => {
  const isTi = isPlayerTiToro(player);
  if (isTi) {
    const tiItem = options.find(
      (r) =>
        r.id === "adhesion-ti" ||
        (r.estAdhesion && (r.rubrique.toLowerCase().includes("ti toro") || r.categorie?.toLowerCase().includes("ti")))
    );
    return tiItem?.id || "adhesion-ti";
  } else {
    const fcItem = options.find(
      (r) =>
        r.id === "adhesion-fc" ||
        (r.estAdhesion && (r.rubrique.toLowerCase().includes("fc toro") || r.categorie?.toLowerCase().includes("fc")))
    );
    return fcItem?.id || "adhesion-fc";
  }
};

const applyAutoAdhesionForPlayer = (
  player: Player,
  currentPricing: string[],
  options: PricingItem[]
): string[] => {
  const sLower = (player.statutJoueur || "").toLowerCase();
  const isBoursier = (sLower.includes("bourse") && !sLower.includes("demi")) || (sLower.includes("sponsor") && !sLower.includes("2500") && !sLower.includes("2 500"));
  const isDemiBoursier = sLower.includes("demi") || (sLower.includes("sponsor") && (sLower.includes("2500") || sLower.includes("2 500")));
  if (isBoursier || isDemiBoursier) return currentPricing;

  const targetAdhesionId = getAdhesionIdForPlayer(player, options);
  const otherAdhesionIds = options
    .filter((r) => r.estAdhesion || r.id === "adhesion-fc" || r.id === "adhesion-ti")
    .map((r) => r.id);

  const filteredPricing = currentPricing.filter((id) => !otherAdhesionIds.includes(id));
  return [...filteredPricing, targetAdhesionId];
};

interface PaymentAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlayerId?: string;
  initialProgrammeNom?: string;
}

export function PaymentAddModal({ isOpen, onClose, initialPlayerId, initialProgrammeNom }: PaymentAddModalProps) {
  const { players, setPlayers, payments, setPayments, rubriques, refreshRubriques } = useClubData();
  const [programmesList, setProgrammesList] = useState<ProgrammeMatch[]>([]);
  const [selectedProgrammeNom, setSelectedProgrammeNom] = useState<string>(initialProgrammeNom || "");

  useEffect(() => {
    if (isOpen) {
      if (refreshRubriques) refreshRubriques();
      setSelectedProgrammeNom(initialProgrammeNom || "");
      fetchProgrammes().then((res) => {
        setProgrammesList(res || []);
      }).catch((err) => {
        console.warn("Erreur chargement programmes:", err);
      });
    }
  }, [isOpen, refreshRubriques, initialProgrammeNom]);

  const rubricOptions = useMemo(() => {
    const allActive = (rubriques || []).filter((item) => item.actif !== false && item.categorie !== "Payroll");
    if (selectedProgrammeNom) {
      const progFiltered = allActive.filter(
        (item) => (item.programmeNom || "").toLowerCase().trim() === selectedProgrammeNom.toLowerCase().trim()
      );
      return progFiltered.length > 0 ? progFiltered : allActive;
    }
    return allActive.filter((item) => !item.programmeNom);
  }, [rubriques, selectedProgrammeNom]);

  const adhesionOptions = useMemo(() => {
    return rubricOptions.filter(
      (item) => item.estAdhesion || item.id === "adhesion-fc" || item.id === "adhesion-ti"
    );
  }, [rubricOptions]);

  const [playerId, setPlayerId] = useState("");
  const [playerSearch, setPlayerSearch] = useState("");

  useEffect(() => {
    if (isOpen && initialPlayerId) {
      setPlayerId(initialPlayerId);
      const player = players.find((p) => p.id === initialPlayerId);
      if (player && !selectedProgrammeNom) {
        setSelectedPricing((current) => applyAutoAdhesionForPlayer(player, current, rubricOptions));
      }
    }
  }, [isOpen, initialPlayerId, players, rubricOptions, selectedProgrammeNom]);
  const [showPlayerDropdown, setShowPlayerDropdown] = useState(false);
  const [montantDuManuel, setMontantDuManuel] = useState<number | "">("");
  const [montantDonne, setMontantDonne] = useState<number | "">("");
  const [devise, setDevise] = useState<"US" | "HTG">("US");
  const [taux, setTaux] = useState(0);
  const [description, setDescription] = useState("");
  const [periode, setPeriode] = useState(currentPeriod());
  const [statut, setStatut] = useState<PaymentStatus>("pending");
  const [methode, setMethode] = useState<PaymentMethod>("virement");
  const [datePaiement, setDatePaiement] = useState(() => new Date().toISOString().split("T")[0]);
  const [selectedPricing, setSelectedPricing] = useState<string[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string>("");
  const [nombreDeMois, setNombreDeMois] = useState<number>(1);
  const [selectedMonthNames, setSelectedMonthNames] = useState<string[]>([]);
  const [rabaisPercent, setRabaisPercent] = useState<number>(0);
  const [isUserEditedMontantDonne, setIsUserEditedMontantDonne] = useState(false);
  const [isUserEditedMontantDu, setIsUserEditedMontantDu] = useState(false);
  const [paymentPhotos, setPaymentPhotos] = useState<File[]>([]);
  const [paymentPhotoPreviews, setPaymentPhotoPreviews] = useState<{ file: File; url: string; name: string; isPdf: boolean }[]>([]);
  const [paymentPhotoError, setPaymentPhotoError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type?: "success" | "error" | "info" } | null>(null);
  const [showAllClubPlayers, setShowAllClubPlayers] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement>(null);

  const selectedProgrammeObj = useMemo(() => {
    if (!selectedProgrammeNom) return null;
    return (
      programmesList.find(
        (p) => (p.nom || "").toLowerCase().trim() === selectedProgrammeNom.toLowerCase().trim()
      ) || null
    );
  }, [selectedProgrammeNom, programmesList]);

  const programmeParticipatingPlayers = useMemo(() => {
    if (!selectedProgrammeNom) return [];
    const enrolledIds = new Set((selectedProgrammeObj?.joueurs || []).map((id) => String(id).trim()));

    return players.filter((player) => {
      if (enrolledIds.has(String(player.id).trim())) return true;
      if (player.playerIds && player.playerIds.some((pid) => enrolledIds.has(String(pid).trim()))) return true;
      if (player.programme && player.programme.toLowerCase().trim() === selectedProgrammeNom.toLowerCase().trim()) return true;
      return false;
    });
  }, [selectedProgrammeNom, selectedProgrammeObj, players]);

  const selectedPlayer = useMemo(
    () => players.find((p) => p.id === playerId) ?? null,
    [players, playerId]
  );

  const filteredPlayers = useMemo(() => {
    const query = playerSearch.trim().toLowerCase();
    const sourceList =
      selectedProgrammeNom && !showAllClubPlayers && programmeParticipatingPlayers.length > 0
        ? programmeParticipatingPlayers
        : players;

    if (!query) {
      return selectedProgrammeNom && !showAllClubPlayers && programmeParticipatingPlayers.length > 0
        ? sourceList
        : sourceList.slice(0, 20);
    }
    return sourceList.filter((player) => {
      const fullName = getPlayerFullName(player).toLowerCase();
      const matricule = (player.matricule || "").toLowerCase();
      return fullName.includes(query) || matricule.includes(query);
    });
  }, [players, playerSearch, selectedProgrammeNom, showAllClubPlayers, programmeParticipatingPlayers]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowPlayerDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const resetForm = () => {
    setPlayerId("");
    setPlayerSearch("");
    setShowPlayerDropdown(false);
    setShowAllClubPlayers(false);
    setSelectedProgrammeNom(initialProgrammeNom || "");
    setMontantDuManuel("");
    setMontantDonne("");
    setDevise("US");
    setTaux(0);
    setDescription("");
    setPeriode(currentPeriod());
    setStatut("pending");
    setMethode("virement");
    setDatePaiement(new Date().toISOString().split("T")[0]);
    setSelectedPricing([]);
    setSelectedPlan("");
    setRabaisPercent(0);
    setNombreDeMois(1);
    setSelectedMonthNames([]);
    setIsUserEditedMontantDonne(false);
    setIsUserEditedMontantDu(false);
    paymentPhotoPreviews.forEach((p) => {
      if (p.url.startsWith("blob:")) URL.revokeObjectURL(p.url);
    });
    setPaymentPhotos([]);
    setPaymentPhotoPreviews([]);
    setPaymentPhotoError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    const playerStatusLower = (selectedPlayer?.statutJoueur || "").toLowerCase();
    const isSponsoredPlayer = playerStatusLower.includes("sponsor");
    const isSponsored2500Player = isSponsoredPlayer && (playerStatusLower.includes("2500") || playerStatusLower.includes("2 500"));
    const isBoursierPlayer = !selectedProgrammeNom && !!(selectedPlayer && ((playerStatusLower.includes("bourse") && !playerStatusLower.includes("demi")) || (isSponsoredPlayer && !isSponsored2500Player)));
    const isDemiBoursierPlayer = !selectedProgrammeNom && !!(selectedPlayer && (playerStatusLower.includes("demi") || isSponsored2500Player));
    const isDemiBoursier2500Player = !!(isDemiBoursierPlayer && (playerStatusLower.includes("2500") || playerStatusLower.includes("2 500")));

    if (!playerId || !periode) {
      setToast({ message: "Veuillez remplir le joueur et la période.", type: "error" });
      return;
    }

    if (!isBoursierPlayer && !selectedProgrammeNom) {
      // Validations uniquement pour les joueurs non-boursiers (100%) hors programme
      if (montantDonne === "" || Number(montantDonne) <= 0 || (devise === "HTG" && taux <= 0 && !isDemiBoursier2500Player)) {
        setToast({ message: "Veuillez remplir le montant payé et le taux de change.", type: "error" });
        return;
      }
      if (!isDemiBoursierPlayer && !selectedPlan) {
        setToast({ message: "Veuillez obligatoirement sélectionner un plan de paiement.", type: "error" });
        return;
      }
    } else if (selectedProgrammeNom) {
      if (montantDonne === "" || Number(montantDonne) <= 0 || (devise === "HTG" && taux <= 0)) {
        setToast({ message: "Veuillez remplir le montant payé et le taux de change.", type: "error" });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const selectedAdhesionItem = selectedPricingItems.find((item) => item.estAdhesion || item.id === "adhesion-fc" || item.id === "adhesion-ti");
      const isTiToro = selectedAdhesionItem ? (selectedAdhesionItem.rubrique.toLowerCase().includes("ti toro") || selectedAdhesionItem.id === "adhesion-ti") : isPlayerTiToro(selectedPlayer);
      const plan = isBoursierPlayer || selectedProgrammeNom
        ? null
        : isDemiBoursierPlayer
          ? { id: "mensuel", plan: "Mensuel", modalites: isDemiBoursier2500Player ? (isSponsoredPlayer ? "Sponsorisé (2 500 HTG)" : "Demi-bourse (2 500 HTG)") : "Demi-bourse (50%)", montantFCToro: isDemiBoursier2500Player ? 25 : 77.5, montantTIToro: isDemiBoursier2500Player ? 25 : 57.5, avantage: isDemiBoursier2500Player ? (isSponsoredPlayer ? "Sponsorisé (2 500 HTG)" : "Demi-bourse (2 500 HTG)") : "Demi-bourse (50%)", nombreVersements: 12 }
          : paymentPlans.find((item) => item.id === selectedPlan);
      const nonAdhesionSum = selectedPricingItems
        .filter((item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti")
        .reduce((sum, item) => sum + item.montant, 0);
      const demiMonthlyUSD = isTiToro ? 57.5 : 77.5;
      const actualMonthsCount = selectedMonthNames.length > 0 ? selectedMonthNames.length : (nombreDeMois || 1);
      const planBaseAmount = plan ? (isTiToro ? plan.montantTIToro : plan.montantFCToro) : 0;
      const finalPlanAmount = (plan && (selectedPlan === "mensuel" || isDemiBoursierPlayer)) ? planBaseAmount * actualMonthsCount : planBaseAmount;
      // Le total dû
      const boursierDefinedDue = Number(montantDuManuel) || Number(montantDonne) || 0;
      const totalDue = isBoursierPlayer
        ? boursierDefinedDue
        : isDemiBoursierPlayer
          ? (devise === "HTG" ? demiCurrentTotalHTG : (taux > 0 ? demiCurrentTotalUSD : demiCurrentTotalUSD))
          : baseTotalDue;
      
      const mDuManuelNum = isBoursierPlayer ? boursierDefinedDue : (Number(montantDuManuel) || totalDue);
      const mDonneNum = Number(montantDonne) || (isBoursierPlayer ? boursierDefinedDue : 0);
      
      const finalMontantAPayer = isBoursierPlayer ? boursierDefinedDue : mDuManuelNum;
      const paymentAmount = isBoursierPlayer ? mDonneNum : mDonneNum;
      const actualDevise = isBoursierPlayer ? (devise || "HTG") : (isDemiBoursier2500Player && !devise ? "HTG" : devise);
      const montantUS = actualDevise === "US" ? paymentAmount : (taux > 0 ? paymentAmount / taux : 0);
      const montantHTG = actualDevise === "HTG" ? paymentAmount : 0;
      const adhesionCode = isBoursierPlayer ? "BOURSE" : (selectedAdhesionItem ? (isTiToro ? "TI_TORO" : "FC_TORO") : (isDemiBoursierPlayer ? (isTiToro ? "TI_TORO" : "FC_TORO") : ""));
      const selectedRubricsLabel = selectedPricingItems
        .filter((item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti")
        .map((item) => item.rubrique)
        .filter(Boolean).join(", ");
      // TOTAL_DUE doit refléter le montant dû réel (avec rabais éventuel), converti en USD si HTG
      const totalDueInUSD = selectedProgrammeNom
        ? (isUserEditedMontantDu
            ? ((actualDevise === "HTG" && taux > 0) ? mDuManuelNum / taux : mDuManuelNum) + pastPaidUSD
            : baseTotalDue)
        : (actualDevise === "HTG" && taux > 0)
          ? mDuManuelNum / taux
          : actualDevise === "HTG"
            ? mDuManuelNum / 130
            : mDuManuelNum;
      const rabaisMarker = isDemiBoursierPlayer
        ? (isDemiBoursier2500Player ? " [REDUCTION:FIXED_2500_HTG]" : " [REDUCTION:HALF]")
        : (!isBoursierPlayer && rabaisPercent > 0) ? ` [RABAIS:${rabaisPercent}%]` : "";
      const tauxMarker = (actualDevise === "HTG" && taux > 0) ? ` [TAUX:${taux}]` : (isDemiBoursierPlayer && taux > 0 ? ` [TAUX:${taux}]` : "");
      
      const coveredSeasonMonths = selectedMonthNames.length > 0
        ? selectedMonthNames
        : getCoveredSeasonMonths(pastMonthsPaid, actualMonthsCount);
      const coveredMonthsLabel = formatCoveredMonthsLabel(coveredSeasonMonths);
      const actualRemainingMonths = Math.max(0, 12 - pastMonthsPaid - actualMonthsCount);
      const moisMarker = (isDemiBoursierPlayer || selectedPlan === "mensuel")
        ? ` [MOIS_PAYES:${actualMonthsCount}] [MOIS_NOMS:${coveredSeasonMonths.join(",")}] [MOIS_RESTANTS:${actualRemainingMonths}]`
        : "";
      const progMarker = selectedProgrammeNom ? ` [PROGRAMME:${selectedProgrammeNom}]` : "";
      const paymentMarkers = isBoursierPlayer && !selectedProgrammeNom
        ? `[ADHESION:BOURSE] [PLAN:BOURSIER]${tauxMarker} [STATUT:${statut.toUpperCase()}] [TOTAL_DUE:${Number(totalDueInUSD).toFixed(2)}]`
        : isDemiBoursierPlayer && !selectedProgrammeNom
          ? `${adhesionCode ? `[ADHESION:${adhesionCode}] ` : ""}[PLAN:MENSUEL]${moisMarker} [STATUT:${isDemiBoursier2500Player ? "DEMI-BOURSE-2500" : "DEMI-BOURSE"}]${rabaisMarker}${tauxMarker} [TOTAL_DUE:${Number(totalDueInUSD).toFixed(2)}]`
          : selectedProgrammeNom
            ? `[STATUT:${statut.toUpperCase()}]${rabaisMarker}${tauxMarker} [TOTAL_DUE:${Number(totalDueInUSD).toFixed(2)}]`
            : `${adhesionCode ? `[ADHESION:${adhesionCode}] ` : ""}[PLAN:${selectedPlan ? selectedPlan.toUpperCase() : "AUCUN"}]${(selectedPlan === "mensuel" ? ` [MOIS_PAYES:${actualMonthsCount}] [MOIS_NOMS:${coveredSeasonMonths.join(",")}]` : "")} [STATUT:${statut.toUpperCase()}]${rabaisMarker}${tauxMarker} [TOTAL_DUE:${Number(totalDueInUSD).toFixed(2)}]`;
      const adhesionLabel = isBoursierPlayer && !selectedProgrammeNom
        ? (isSponsoredPlayer ? "Sponsorisé (100% • Montant défini)" : "Bourse (Montant défini)")
        : isDemiBoursierPlayer && !selectedProgrammeNom
          ? (isDemiBoursier2500Player
              ? `${isSponsoredPlayer ? "Sponsorisé" : "Demi-bourse"}: ${actualMonthsCount} mois (${coveredMonthsLabel}) × 2,500 HTG (Reste: ${actualRemainingMonths} mois)${taux > 0 ? ` • $${((actualMonthsCount * 2500) / taux).toFixed(2)} USD` : ""}`
              : `Demi-bourse: ${actualMonthsCount} mois (${coveredMonthsLabel}) × $${demiMonthlyUSD.toFixed(2)} (50%) (Reste: ${actualRemainingMonths} mois)${taux > 0 ? ` • ${Math.round(demiMonthlyUSD * taux).toLocaleString()} HTG/mois` : ""}`)
          : (!selectedProgrammeNom && selectedAdhesionItem ? (isTiToro ? "Adhésion: TI TORO" : "Adhésion: FC TORO") : "");
      const progLabel = selectedProgrammeNom ? `Programme: ${selectedProgrammeNom}` : "";
      const rabaisTextLabel = selectedProgrammeNom && rabaisPercent > 0 ? ` (Rabais ${rabaisPercent}%)` : "";
      const finalRemarque = `${paymentMarkers}${progMarker} ${description.trim()} ${progLabel}${rabaisTextLabel} ${adhesionLabel}${selectedRubricsLabel ? ` | Rubriques: ${selectedRubricsLabel}` : ""}${plan && !isDemiBoursierPlayer && !selectedProgrammeNom ? ` Plan: ${plan.plan}${selectedPlan === "mensuel" ? ` (${coveredMonthsLabel})` : ""}` : ""}`.trim();
      
      const actualDatePaiement = datePaiement || new Date().toISOString().split("T")[0];
      const uploadPromise = paymentPhotos.length > 0 ? uploadPaymentPhotosToSupabase(paymentPhotos) : Promise.resolve([]);
      const invoiceData = {
        noFacture: `FAC-${Date.now()}`,
        playerId,
        sessionId: "1",
        remarque: finalRemarque,
        montantAPayer: finalMontantAPayer,
        montantPaye: paymentAmount,
        montantUS,
        montantHTG,
        devise,
        statut,
        dateFacture: new Date().toISOString(),
        datePaiement: actualDatePaiement,
      };

        const [paymentPhotoUrls] = await Promise.all([
          uploadPromise,
          addInvoiceToSupabase(invoiceData).catch((err) => {
            console.warn("Erreur lors de la création de la facture (silencieuse):", err);
            return null;
          })
        ]);
        
        const paymentPhotoNotes = (paymentPhotoUrls && paymentPhotoUrls.length > 0)
          ? paymentPhotoUrls.map((url) => ` [JUSTIFICATIF:${url}]`).join("")
          : paymentPhotos.map((p) => ` [JUSTIFICATIF:${p.name}]`).join("");
        const finalRemarqueWithPhoto = `${finalRemarque}${paymentPhotoNotes}`.trim();
        
        const dataToInsert = {
          playerId,
          montant: paymentAmount,
          montantUS,
          montantHTG,
          devise: actualDevise,
          taux: (!isBoursierPlayer && actualDevise === "HTG") ? taux : undefined,
          statut,
          periode,
          methode,
          remarque: finalRemarqueWithPhoto,
          datePaiement: actualDatePaiement,
        };

        const inserted = await addPaymentToSupabase(dataToInsert);
        if (!inserted) {
          throw new Error("Paiement non créé.");
        }

        const latestSeason = getCurrentSeason(new Date(actualDatePaiement));
        updatePlayerInSupabase(playerId, { saison: latestSeason }).catch((err) => {
          console.warn("Erreur mise à jour saison joueur:", err);
        });

        setPlayers((prevPlayers) =>
          prevPlayers.map((p) =>
            p.id === playerId ? { ...p, saison: latestSeason } : p
          )
        );

        setPayments((prevPayments) => [
          {
            id: inserted.Id.toString(),
            ...dataToInsert,
          },
          ...prevPayments,
        ]);
      // --- SEND EMAIL LOGIC ---
      try {
        if (selectedPlayer) {
          const paymentForPdf = {
            id: inserted.Id.toString(),
            ...dataToInsert,
          };

          const nomParts = (selectedPlayer.parentNomPrenom || "").split(" ");
          const parentNom = nomParts[0] || "";
          const parentPrenom = nomParts.slice(1).join(" ") || "";

          const proofBase64List = await filesToBase64(paymentPhotos);

          const isProgPayment = (paymentForPdf.remarque || "").includes("[PROGRAMME:");
          const progName = isProgPayment ? selectedProgrammeNom : null;
          const playerPastPaymentsForPdf = payments.filter((p) => {
            if (p.playerId !== selectedPlayer.id) return false;
            if (isProgPayment) {
              return progName
                ? (p.remarque || "").toLowerCase().includes(`[programme:${progName.toLowerCase()}]`)
                : (p.remarque || "").includes("[PROGRAMME:");
            }
            return !(p.remarque || "").includes("[PROGRAMME:");
          });
          const allPlayerPayments = [paymentForPdf, ...playerPastPaymentsForPdf];

          const receiptBase64 = await generateReceiptPDFBase64(
            selectedPlayer,
            [paymentForPdf],
            parentNom,
            parentPrenom,
            selectedPlayer.parentTelephone || "",
            selectedPlayer.parentEmail || selectedPlayer.email || "",
            selectedPlayer.parentAdresse || selectedPlayer.adresse || "",
            proofBase64List,
            false,
            discountedDue,
            allPlayerPayments
          );

          // Print the generated PDF receipt on the same page using a hidden iframe
          try {
            const base64Data = receiptBase64.includes("base64,") ? receiptBase64.split("base64,")[1] : receiptBase64;
            const byteCharacters = atob(base64Data);
            const byteNumbers = new Array(byteCharacters.length);
            for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            const byteArray = new Uint8Array(byteNumbers);
            const blob = new Blob([byteArray], {type: 'application/pdf'});
            const blobUrl = URL.createObjectURL(blob);

            const iframe = document.createElement("iframe");
            iframe.style.position = "fixed";
            iframe.style.right = "0";
            iframe.style.bottom = "0";
            iframe.style.width = "0";
            iframe.style.height = "0";
            iframe.style.border = "0";
            iframe.src = blobUrl;
            document.body.appendChild(iframe);

            iframe.onload = () => {
              setTimeout(() => {
                try {
                  iframe.contentWindow?.focus();
                  iframe.contentWindow?.print();
                } catch (e) {
                  console.error("Erreur lors de l'impression via iframe", e);
                }
              }, 300);
            };
          } catch (pdfErr) {
            console.error("Erreur lors de l'impression du PDF :", pdfErr);
          }

          const emailToSend = selectedPlayer.parentEmail || selectedPlayer.email;
          if (emailToSend) {
            const mntStr = devise === "HTG" ? `${mDonneNum} HTG` : `${mDonneNum} USD`;
            await fetch("/api/send-receipt", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                email: emailToSend,
                parentName: selectedPlayer.parentNomPrenom || getPlayerFullName(selectedPlayer),
                receiptBase64,
                receiptNumber: `FAC-${Date.now()}`,
                amount: mntStr,
              }),
            });
          }
        }
      } catch (err) {
        console.error("Erreur lors de l'envoi du recu par email:", err);
      }
      handleClose();
    } catch (error) {
      console.error(error);
      setToast({ message: "Erreur lors de l'ajout du paiement. Veuillez réessayer.", type: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectPlayer = (player: Player) => {
    setPlayerId(player.id);
    setPlayerSearch("");
    setShowPlayerDropdown(false);

    const s = (player.statutJoueur || "").toLowerCase();
    if (s.includes("2500") || s.includes("2 500") || (s.includes("bourse") && !s.includes("demi"))) {
      setDevise("HTG");
    }

    // Auto-select adhesion based on player category/programme if not in a special program
    if (!selectedProgrammeNom) {
      setSelectedPricing((current) => applyAutoAdhesionForPlayer(player, current, rubricOptions));
    }
  };

  const handlePricingChange = (itemId: string) => {
    setSelectedPricing((current) => {
      if (current.includes(itemId)) {
        return current.filter((value) => value !== itemId);
      }

      if (selectedProgrammeNom) {
        return [...current, itemId];
      }

      const clickedItem = rubricOptions.find((r) => r.id === itemId);
      const isAdhesion = clickedItem?.estAdhesion || itemId === "adhesion-fc" || itemId === "adhesion-ti";
      
      if (isAdhesion) {
        const otherAdhesionIds = rubricOptions
          .filter((r) => r.estAdhesion || r.id === "adhesion-fc" || r.id === "adhesion-ti")
          .map((r) => r.id);
        return [...current.filter((value) => !otherAdhesionIds.includes(value)), itemId];
      }

      return [...current, itemId];
    });
  };

  const selectedPricingItems = rubricOptions.filter((item) => selectedPricing.includes(item.id));
  const selectedAdhesionItem = selectedPricingItems.find((item) => item.estAdhesion || item.id === "adhesion-fc" || item.id === "adhesion-ti");

  const handlePlanChange = (planId: string) => {
    setSelectedPlan(planId);

    const plan = paymentPlans.find((p) => p.id === planId);
    if (plan && selectedPlayer && !selectedProgrammeNom) {
      setSelectedPricing((current) => applyAutoAdhesionForPlayer(selectedPlayer, current, rubricOptions));
    }
  };

  const selectedPlanData = paymentPlans.find((plan) => plan.id === selectedPlan);
  const isTiToro = selectedAdhesionItem
    ? (selectedAdhesionItem.rubrique.toLowerCase().includes("ti toro") || selectedAdhesionItem.id === "adhesion-ti")
    : isPlayerTiToro(selectedPlayer);

  const baseTotalDue = useMemo(() => {
    if (selectedProgrammeNom) {
      const rawProgSum = selectedPricingItems.reduce((sum, item) => sum + item.montant, 0);
      const extraRabaisDecimal = Math.max(0, Math.min(100, rabaisPercent || 0)) / 100;
      const discountedProgSum = Math.max(0, rawProgSum - (rawProgSum * extraRabaisDecimal));
      if (discountedProgSum > 0) return discountedProgSum;
      if (isUserEditedMontantDu && montantDuManuel !== "" && Number(montantDuManuel) > 0) {
        return (devise === "HTG" && taux > 0) ? Number(montantDuManuel) / taux : Number(montantDuManuel);
      }
      return 0;
    }

    const sLower = (selectedPlayer?.statutJoueur || "").toLowerCase();
    const isSponsored2500 = sLower.includes("sponsor") && (sLower.includes("2500") || sLower.includes("2 500"));
    const isDemi = sLower.includes("demi") || isSponsored2500;
    const isDemi2500 = isDemi && (sLower.includes("2500") || sLower.includes("2 500"));
    if (isDemi) {
      const nonAdhesionSum = selectedPricingItems
        .filter((item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti")
        .reduce((sum, item) => sum + item.montant, 0);

      if (isDemi2500) {
        const baseHTG = 2500 * (nombreDeMois || 1);
        return (taux > 0 ? baseHTG / taux : baseHTG / 132) + nonAdhesionSum;
      }

      const isTi = isPlayerTiToro(selectedPlayer);
      const demiMonthlyUSD = isTi ? 57.50 : 77.50;
      return (demiMonthlyUSD * (nombreDeMois || 1)) + nonAdhesionSum;
    }

    if (selectedPricingItems.length === 0 && !selectedPlan) {
      return 0;
    }

    const nonAdhesionSum = selectedPricingItems
      .filter((item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti")
      .reduce((sum, item) => sum + item.montant, 0);

    let adhesionBase = 0;
    if (selectedPlanData) {
      const isTi = selectedAdhesionItem
        ? (selectedAdhesionItem.rubrique.toLowerCase().includes("ti toro") || selectedAdhesionItem.id === "adhesion-ti")
        : ((selectedPlayer?.categorie || "").toLowerCase().includes("ti toro") || (selectedPlayer?.programme || "").toLowerCase().includes("ti toro"));
      
      const fullPlanYearUSD = isTi ? selectedPlanData.montantTIToro : selectedPlanData.montantFCToro;
      adhesionBase = (selectedPlanData.id === "semestriel" || selectedPlanData.id === "mensuel")
        ? fullPlanYearUSD * selectedPlanData.nombreVersements
        : fullPlanYearUSD;
    } else if (selectedAdhesionItem) {
      adhesionBase = selectedAdhesionItem.montant;
    } else if (selectedPricingItems.some((item) => item.estAdhesion || item.id === "adhesion-fc" || item.id === "adhesion-ti")) {
      adhesionBase = isTiToro ? 1000 : 1350;
    }

    // Additional discount applied on top of adhesionBase
    const extraRabaisDecimal = Math.max(0, Math.min(100, rabaisPercent || 0)) / 100;
    const extraRabaisAmount = adhesionBase * extraRabaisDecimal;
    const adhesionAfterExtraRabais = Math.max(0, adhesionBase - extraRabaisAmount);

    return adhesionAfterExtraRabais + nonAdhesionSum;
  }, [selectedProgrammeNom, selectedPlayer, nombreDeMois, selectedPricingItems, selectedPlan, selectedPlanData, isTiToro, selectedAdhesionItem, rabaisPercent, isUserEditedMontantDu, montantDuManuel, devise, taux]);

  // Filter past payments for selected player (isolating special program vs season)
  const playerPastPayments = useMemo(() => {
    if (!playerId) return [];
    const playerAll = (payments || []).filter(
      (p: any) => String(p.etudiantId) === String(playerId) || String(p.etudiant_id) === String(playerId) || String(p.playerId) === String(playerId)
    );
    if (selectedProgrammeNom) {
      const cleanProg = selectedProgrammeNom.trim().toLowerCase();
      return playerAll.filter((p: any) => (p.remarque || "").toLowerCase().includes(`[programme:${cleanProg}]`));
    }
    return playerAll.filter((p: any) => !(p.remarque || "").toLowerCase().includes("[programme:"));
  }, [payments, playerId, selectedProgrammeNom]);

  // Détection d'un rabais accordé antérieurement au joueur
  const detectedPastRabais = useMemo(() => {
    if (!playerId || playerPastPayments.length === 0) return 0;
    for (const p of playerPastPayments) {
      const remark = String(p.remarque || "");
      const match = remark.match(/\[RABAIS:\s*(\d+)%?\]/i) || remark.match(/\[REDUCTION_PERCENT:\s*(\d+)\]/i);
      if (match && match[1]) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > 0) return val;
      }
    }
    return 0;
  }, [playerId, playerPastPayments]);

  // Calculate cumulative paid in USD from past payments
  const pastPaidUSD = useMemo(() => {
    return playerPastPayments.reduce((sum: number, p: any) => {
      const pTaux = Number(p.taux) || 0;
      let valUS = 0;
      if (p.devise === "US" || p.montantUS || p.MntPayeUS) {
        valUS = Number(p.montantUS || p.MntPayeUS || p.montant || 0);
      } else if (p.devise === "HTG" || p.montantHTG || p.MntPayeGd) {
        const valHTG = Number(p.montantHTG || p.MntPayeGd || p.montant || 0);
        valUS = pTaux > 0 ? valHTG / pTaux : (taux > 0 ? valHTG / taux : 0);
      }
      return sum + valUS;
    }, 0);
  }, [playerPastPayments, taux]);

  // Balance remaining in USD BEFORE this current payment
  const currentSoldeDueUSD = useMemo(() => {
    return Math.max(0, baseTotalDue - pastPaidUSD);
  }, [baseTotalDue, pastPaidUSD]);

  // Solde converted to selected devise (US or HTG)
  const currentSoldeDueInSelectedDevise = useMemo(() => {
    if (devise === "HTG") {
      return taux > 0 ? currentSoldeDueUSD * taux : 0;
    }
    return currentSoldeDueUSD;
  }, [currentSoldeDueUSD, devise, taux]);

  // Amount paid TODAY converted to USD
  const amountGivenUSD = useMemo(() => {
    const mDonneNum = Number(montantDonne) || 0;
    if (devise === "HTG") {
      return taux > 0 ? mDonneNum / taux : 0;
    }
    return mDonneNum;
  }, [montantDonne, devise, taux]);

  // Balance remaining AFTER this current payment
  const soldeAfterPaymentUSD = useMemo(() => {
    return Math.max(0, currentSoldeDueUSD - amountGivenUSD);
  }, [currentSoldeDueUSD, amountGivenUSD]);

  const soldeAfterPaymentHTG = useMemo(() => {
    return taux > 0 ? soldeAfterPaymentUSD * taux : 0;
  }, [soldeAfterPaymentUSD, taux]);

  const discountedDue = baseTotalDue; // rétrocompatibilité interne

  const isBoursier = useMemo(() => {
    if (selectedProgrammeNom) return false;
    const s = (selectedPlayer?.statutJoueur || "").toLowerCase();
    return (s.includes("bourse") && !s.includes("demi")) || (s.includes("sponsor") && !s.includes("2500") && !s.includes("2 500"));
  }, [selectedPlayer, selectedProgrammeNom]);

  const isDemiBoursier = useMemo(() => {
    if (selectedProgrammeNom) return false;
    const s = (selectedPlayer?.statutJoueur || "").toLowerCase();
    return s.includes("demi") || (s.includes("sponsor") && (s.includes("2500") || s.includes("2 500")));
  }, [selectedPlayer, selectedProgrammeNom]);

  // Extraction des mois déjà payés par le joueur dans ses paiements passés
  const pastPaidMonthNames = useMemo<string[]>(() => {
    return extractPlayerPaidMonths(playerPastPayments);
  }, [playerPastPayments]);

  const pastMonthsPaid = pastPaidMonthNames.length;

  const totalSeasonMonths = 12;
  const currentTransactionMonths = selectedMonthNames.length > 0 ? selectedMonthNames.length : (nombreDeMois || 1);
  const totalMonthsPaidAfterCurrent = pastMonthsPaid + currentTransactionMonths;
  const remainingMonthsSeason = Math.max(0, totalSeasonMonths - totalMonthsPaidAfterCurrent);

  // Initialisation automatique des mois sélectionnés pour Plan Mensuel ou Demi-Bourse
  useEffect(() => {
    if (selectedPlan === "mensuel" || isDemiBoursier) {
      const pastSet = new Set(pastPaidMonthNames.map((m) => m.toLowerCase()));
      const hasUnpaidSelected = selectedMonthNames.some((m) => !pastSet.has(m.toLowerCase()));
      if (selectedMonthNames.length === 0 || !hasUnpaidSelected) {
        const next = getNextUnpaidMonths(pastPaidMonthNames, 1);
        setSelectedMonthNames(next);
        setNombreDeMois(next.length);
      }
    }
  }, [playerId, selectedPlan, isDemiBoursier, pastPaidMonthNames]);

  const handleSelectedMonthsChange = (months: string[]) => {
    setSelectedMonthNames(months);
    const count = months.length;
    setNombreDeMois(count);

    if (isDemiBoursier) {
      if (isDemiBoursier2500) {
        setMontantDonne(count * 2500);
        setIsUserEditedMontantDonne(true);
      } else if (devise === "HTG" && taux > 0) {
        setMontantDonne(Math.round(count * (isTiToro ? 57.5 : 77.5) * taux));
        setIsUserEditedMontantDonne(true);
      } else if (devise === "US") {
        setMontantDonne(Number((count * (isTiToro ? 57.5 : 77.5)).toFixed(2)));
        setIsUserEditedMontantDonne(true);
      }
    } else if (selectedPlan === "mensuel") {
      const monthlyRate = isTiToro ? 115 : 155;
      if (devise === "HTG" && taux > 0) {
        setMontantDonne(Math.round(count * monthlyRate * taux));
        setIsUserEditedMontantDonne(true);
      } else {
        setMontantDonne(count * monthlyRate);
        setIsUserEditedMontantDonne(true);
      }
    }
  };

  // Rubriques supplémentaires (ex: Jeux d'uniforme, kit...) hors adhésion
  const extraRubricOptions = useMemo(() => {
    return rubricOptions.filter(
      (item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti"
    );
  }, [rubricOptions]);

  const extraRubricsSumUSD = useMemo(() => {
    return selectedPricingItems
      .filter((item) => !item.estAdhesion && item.id !== "adhesion-fc" && item.id !== "adhesion-ti")
      .reduce((sum, item) => sum + item.montant, 0);
  }, [selectedPricingItems]);

  // Calculs financiers Demi-bourse
  const isDemiBoursier2500 = isDemiBoursier && ((selectedPlayer?.statutJoueur || "").toLowerCase().includes("2500") || (selectedPlayer?.statutJoueur || "").toLowerCase().includes("2 500"));
  const demiMonthlyUSD = isTiToro ? 57.50 : 77.50;
  const demiCurrentTotalUSD = useMemo(() => {
    if (isDemiBoursier2500) {
      const baseHTG = currentTransactionMonths * 2500;
      return (taux > 0 ? baseHTG / taux : baseHTG / 132) + extraRubricsSumUSD;
    }
    return (currentTransactionMonths * demiMonthlyUSD) + extraRubricsSumUSD;
  }, [isDemiBoursier2500, currentTransactionMonths, demiMonthlyUSD, extraRubricsSumUSD, taux]);

  const demiCurrentTotalHTG = useMemo(() => {
    if (isDemiBoursier2500) {
      const baseHTG = currentTransactionMonths * 2500;
      const extraHTG = taux > 0 ? extraRubricsSumUSD * taux : 0;
      return Math.round(baseHTG + extraHTG);
    }
    return taux > 0 ? Math.round(demiCurrentTotalUSD * taux) : 0;
  }, [isDemiBoursier2500, currentTransactionMonths, extraRubricsSumUSD, demiCurrentTotalUSD, taux]);

  const demiRemainingSeasonBalanceUSD = isDemiBoursier2500
    ? (taux > 0 ? (remainingMonthsSeason * 2500) / taux : (remainingMonthsSeason * 2500) / 132)
    : remainingMonthsSeason * demiMonthlyUSD;
  const demiRemainingSeasonBalanceHTG = isDemiBoursier2500
    ? remainingMonthsSeason * 2500
    : (taux > 0 ? Math.round(demiRemainingSeasonBalanceUSD * taux) : 0);

  const hasPricingItems = selectedPricingItems.length > 0 || !!selectedPlan || isDemiBoursier || isBoursier || (!!selectedProgrammeNom && ((montantDuManuel !== "" && Number(montantDuManuel) > 0) || (montantDonne !== "" && Number(montantDonne) > 0)));

  // Réinitialiser le verrou si la devise, le taux, ou le solde change
  useEffect(() => {
    setIsUserEditedMontantDu(false);
  }, [devise, taux, baseTotalDue, currentSoldeDueInSelectedDevise]);

  useEffect(() => {
    if (isBoursier) {
      if (!isUserEditedMontantDu) {
        const extra = extraRubricsSumUSD > 0
          ? (devise === "HTG" && taux > 0 ? Math.round(extraRubricsSumUSD * taux) : extraRubricsSumUSD)
          : "";
        setMontantDuManuel(extra);
      }
      return;
    }

    if (isDemiBoursier) {
      const due = devise === "HTG" ? demiCurrentTotalHTG : demiCurrentTotalUSD;
      if (!isUserEditedMontantDu) {
        setMontantDuManuel(due);
      }
      return;
    }

    if (hasPricingItems) {
      if (!isUserEditedMontantDu) {
        setMontantDuManuel(currentSoldeDueInSelectedDevise);
      }
    } else {
      if (!isUserEditedMontantDu) setMontantDuManuel("");
      if (!isUserEditedMontantDonne) setMontantDonne("");
    }
  }, [isBoursier, isDemiBoursier, extraRubricsSumUSD, demiCurrentTotalUSD, demiCurrentTotalHTG, hasPricingItems, currentSoldeDueInSelectedDevise, devise, taux, isUserEditedMontantDonne, isUserEditedMontantDu]);

  const remainingAmount = Math.max(0, (Number(montantDuManuel) || 0) - (Number(montantDonne) || 0));

  const getPlayerStatusInfo = (status: string | null | undefined) => {
    const baseClassName =
      "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold";

    if (!status?.trim()) {
      return {
        label: "Aucun statut",
        className: `${baseClassName} border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400`,
      };
    }

    const normalizedStatus = status.toLowerCase();

    if (normalizedStatus.includes("sponsor")) {
      if (normalizedStatus.includes("2500") || normalizedStatus.includes("2 500")) {
        return {
          label: "Sponsorisé (2 500 HTG)",
          className: `${baseClassName} border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/20 dark:bg-cyan-500/10 dark:text-cyan-400`,
        };
      }
      return {
        label: "Sponsorisé (100%)",
        className: `${baseClassName} border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-500/20 dark:bg-teal-500/10 dark:text-teal-400`,
      };
    }

    if (normalizedStatus.includes("demi")) {
      if (normalizedStatus.includes("2500") || normalizedStatus.includes("2 500")) {
        return {
          label: "Demi-bourse (2 500 HTG)",
          className: `${baseClassName} border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/20 dark:bg-cyan-500/10 dark:text-cyan-400`,
        };
      }
      return {
        label: "Demi-bourse (50%)",
        className: `${baseClassName} border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-400`,
      };
    }

    if (normalizedStatus.includes("bourse") || normalizedStatus.includes("boursier")) {
      return {
        label: "Bourse (100%)",
        className: `${baseClassName} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400`,
      };
    }

    if (normalizedStatus === "inactif" || normalizedStatus === "normal" || normalizedStatus === "aucun") {
      return {
        label: normalizedStatus === "aucun" ? "Aucun statut" : status,
        className: `${baseClassName} border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400`,
      };
    }

    return {
      label: status,
      className: `${baseClassName} border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-500/20 dark:bg-purple-500/10 dark:text-purple-400`,
    };
  };

  const playerStatusInfo = getPlayerStatusInfo(selectedPlayer?.statutJoueur);



  const handlePaymentPhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length === 0) return;

    const newPreviews: { file: File; url: string; name: string; isPdf: boolean }[] = [];
    let hasError = false;

    for (const file of selectedFiles) {
      const validation = validatePaymentPhotoFile(file);
      if (!validation.valid) {
        setPaymentPhotoError(validation.error ?? "Erreur de validation d'un fichier.");
        hasError = true;
        break;
      }
      newPreviews.push({
        file,
        url: getPaymentPhotoPreviewUrl(file) || "",
        name: file.name,
        isPdf: isPdfProof(file.name),
      });
    }

    if (!hasError) {
      setPaymentPhotos((prev) => [...prev, ...selectedFiles]);
      setPaymentPhotoPreviews((prev) => [...prev, ...newPreviews]);
      setPaymentPhotoError(null);
    }
    event.target.value = "";
  };

  const handleRemovePhoto = (index: number) => {
    setPaymentPhotoPreviews((prev) => {
      const item = prev[index];
      if (item?.url?.startsWith("blob:")) URL.revokeObjectURL(item.url);
      return prev.filter((_, i) => i !== index);
    });
    setPaymentPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  useEffect(() => {
    return () => {
      paymentPhotoPreviews.forEach((p) => {
        if (p.url.startsWith("blob:")) URL.revokeObjectURL(p.url);
      });
    };
  }, [paymentPhotoPreviews]);

  return (
    <Modal isOpen={isOpen} onClose={handleClose} className="max-w-7xl">
      <div className="flex flex-col h-full max-h-[90vh]">
        <div className="p-5 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-900 z-10">
          <div>
            <h3 className="text-xl font-bold text-gray-900 dark:text-white">
              Ajouter un paiement
            </h3>
            <p className="text-sm text-gray-500 mt-1 font-medium">
              Saisissez les informations du nouveau paiement
            </p>
          </div>
        </div>

        {toast && (
          <ToastNotification message={toast.message} type={toast.type} onClose={() => setToast(null)} />
        )}

        <div className="p-6 overflow-y-auto custom-scrollbar space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Programme Spécifique (Optionnel) */}
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Programme / Tournoi spécifique (Optionnel)
              </label>
              <select
                value={selectedProgrammeNom}
                onChange={(event) => {
                  const val = event.target.value;
                  setSelectedProgrammeNom(val);
                  setSelectedPricing([]);
                  setSelectedPlan("");
                  setRabaisPercent(0);
                }}
                className={selectClassName}
              >
                <option value="">Aucun (Cotisation régulière de saison)</option>
                {programmesList.map((prog) => (
                  <option key={prog.id} value={prog.nom}>
                    {prog.nom} ({prog.saison || "Tous"})
                  </option>
                ))}
              </select>
              {selectedProgrammeNom ? (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-300/80 bg-amber-50 p-2.5 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                  <svg className="size-4 shrink-0 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 15a6 6 0 006-6V4H6v5a6 6 0 006 6zm0 0v4m-4 0h8M4 6H2v3a4 4 0 004 4h.34M20 6h2v3a4 4 0 01-4 4h-.34" />
                  </svg>
                  <span>Ce paiement est lié uniquement au programme <strong>{selectedProgrammeNom}</strong> (isolé des cotisations de saison).</span>
                </div>
              ) : null}
            </div>

            {/* Recherche / Sélection Joueur */}
            <div className="md:col-span-2">
              {selectedProgrammeNom && programmeParticipatingPlayers.length > 0 && !showAllClubPlayers ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-semibold text-gray-800 dark:text-white">
                      Joueur participant ({programmeParticipatingPlayers.length} inscrit{programmeParticipatingPlayers.length > 1 ? "s" : ""})
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAllClubPlayers(true)}
                      className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 hover:underline cursor-pointer"
                    >
                      🔍 Chercher un autre joueur du club
                    </button>
                  </div>

                  {/* Sélecteur direct déroulant des joueurs du programme */}
                  <select
                    value={playerId}
                    onChange={(event) => {
                      const targetPlayer = players.find((p) => p.id === event.target.value);
                      if (targetPlayer) {
                        handleSelectPlayer(targetPlayer);
                      } else {
                        setPlayerId("");
                        setPlayerSearch("");
                      }
                    }}
                    className={`${selectClassName} font-medium border-brand-300 dark:border-brand-500/40 bg-brand-50/20`}
                  >
                    <option value="">
                      -- Cliquez ici pour choisir parmi les {programmeParticipatingPlayers.length} joueurs de « {selectedProgrammeNom} » --
                    </option>
                    {programmeParticipatingPlayers.map((player) => (
                      <option key={player.id} value={player.id}>
                        {getPlayerFullName(player)} {player.matricule ? `(${player.matricule})` : ""} {player.categorie ? `— ${player.categorie}` : ""}
                      </option>
                    ))}
                  </select>

                  {/* Recherche rapide au sein des participants du programme */}
                  <div ref={searchContainerRef} className="relative mt-1">
                    <input
                      type="text"
                      value={playerSearch}
                      onChange={(event) => {
                        setPlayerSearch(event.target.value);
                        setShowPlayerDropdown(true);
                      }}
                      onFocus={() => setShowPlayerDropdown(true)}
                      placeholder={
                        selectedPlayer
                          ? `${getPlayerFullName(selectedPlayer)}${
                              selectedPlayer.matricule ? ` (${selectedPlayer.matricule})` : ""
                            }`
                          : `Ou filtrer parmi les ${programmeParticipatingPlayers.length} participants (nom, matricule)...`
                      }
                      className={inputClassName}
                    />
                    {showPlayerDropdown && (
                      <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900">
                        {filteredPlayers.length === 0 ? (
                          <div className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                            Aucun joueur trouvé parmi les inscrits.
                          </div>
                        ) : (
                          filteredPlayers.map((player) => (
                            <button
                              type="button"
                              key={player.id}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => handleSelectPlayer(player)}
                              className={`flex w-full flex-col items-start px-4 py-2.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer ${
                                player.id === playerId
                                  ? "bg-brand-50 dark:bg-brand-500/10 font-semibold"
                                  : ""
                              }`}
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className={`font-medium text-gray-800 dark:text-white/90 ${player.id === playerId ? "font-semibold" : ""}`}>
                                  {getPlayerFullName(player)}
                                </span>
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-brand-100 text-brand-800 dark:bg-brand-900/40 dark:text-brand-300">
                                  Inscrit
                                </span>
                              </div>
                              <span className="text-xs text-gray-500 dark:text-gray-400">
                                {player.matricule ? `Code: ${player.matricule}` : "Sans code"}
                                {` • ${player.categorie || "Sans catégorie"} • ${player.poste || ""}`}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                      {selectedProgrammeNom ? "Joueur" : "Rechercher un joueur"}
                    </label>
                    {selectedProgrammeNom && programmeParticipatingPlayers.length > 0 && showAllClubPlayers && (
                      <button
                        type="button"
                        onClick={() => setShowAllClubPlayers(false)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 hover:underline cursor-pointer"
                      >
                        <svg className="size-3.5 text-brand-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 15a6 6 0 006-6V4H6v5a6 6 0 006 6zm0 0v4m-4 0h8M4 6H2v3a4 4 0 004 4h.34M20 6h2v3a4 4 0 01-4 4h-.34" />
                        </svg>
                        <span>Revenir aux {programmeParticipatingPlayers.length} inscrits de « {selectedProgrammeNom} »</span>
                      </button>
                    )}
                  </div>

                  {selectedProgrammeNom && programmeParticipatingPlayers.length === 0 && (
                    <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
                      ℹ️ Aucun joueur n'a encore été associé à ce programme dans le module Programmes. Vous pouvez rechercher et sélectionner n'importe quel joueur du club ci-dessous :
                    </div>
                  )}

                  <div ref={searchContainerRef} className="relative">
                    <input
                      type="text"
                      value={playerSearch}
                      onChange={(event) => {
                        setPlayerSearch(event.target.value);
                        setShowPlayerDropdown(true);
                      }}
                      onFocus={() => setShowPlayerDropdown(true)}
                      placeholder={
                        selectedPlayer
                          ? `${getPlayerFullName(selectedPlayer)}${
                              selectedPlayer.matricule ? ` (${selectedPlayer.matricule})` : ""
                            }`
                          : "Rechercher un joueur (nom, prénom, matricule)..."
                      }
                      className={inputClassName}
                    />
                    {showPlayerDropdown && (
                      <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900">
                        {filteredPlayers.length === 0 ? (
                          <div className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                            Aucun joueur trouvé.
                          </div>
                        ) : (
                          filteredPlayers.map((player) => (
                            <button
                              type="button"
                              key={player.id}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => handleSelectPlayer(player)}
                              className={`flex w-full flex-col items-start px-4 py-2.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer ${
                                player.id === playerId
                                  ? "bg-brand-50 dark:bg-brand-500/10 font-semibold"
                                  : ""
                              }`}
                            >
                              <span className={`font-medium text-gray-800 dark:text-white/90 ${player.id === playerId ? "font-semibold" : ""}`}>
                                {getPlayerFullName(player)}
                              </span>
                              <span className="text-xs text-gray-500 dark:text-gray-400">
                                {player.matricule ? `Code: ${player.matricule}` : "Sans code"}
                                {` • ${player.categorie} • ${player.poste}`}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {selectedPlayer && (
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2.5 dark:border-brand-500/30 dark:bg-brand-500/10">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-brand-900 dark:text-brand-100">
                        {getPlayerFullName(selectedPlayer)}
                      </p>
                      {selectedProgrammeNom && (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                            (selectedProgrammeObj?.joueurs || []).map(String).includes(String(selectedPlayer.id))
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300"
                              : "bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {(selectedProgrammeObj?.joueurs || []).map(String).includes(String(selectedPlayer.id)) ? (
                            <>
                              <svg className="size-3 text-emerald-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              <span>Inscrit à {selectedProgrammeNom}</span>
                            </>
                          ) : (
                            <span>Hors liste officielle du programme</span>
                          )}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-brand-700 dark:text-brand-300 mt-0.5">
                      {selectedPlayer.matricule ? `Code: ${selectedPlayer.matricule}` : "Sans code"}
                      {` • Catégorie: ${selectedPlayer.categorie || "N/D"} • Poste: ${selectedPlayer.poste || "N/D"}`}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-brand-700 dark:text-brand-300">
                        Statut joueur:
                      </span>
                      <span className={playerStatusInfo.className}>
                        {playerStatusInfo.label}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayerId("");
                      setPlayerSearch("");
                      const otherAdhesionIds = rubricOptions
                        .filter((r) => r.estAdhesion || r.id === "adhesion-fc" || r.id === "adhesion-ti")
                        .map((r) => r.id);
                      setSelectedPricing((current) => current.filter((id) => !otherAdhesionIds.includes(id)));
                    }}
                    className="rounded-full p-1.5 text-brand-600 hover:bg-brand-100 dark:text-brand-300 dark:hover:bg-brand-500/20 cursor-pointer"
                    title="Changer de joueur"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              )}
            </div>

            {/* Rubriques */}
            {((!isBoursier && !isDemiBoursier) || !!selectedProgrammeNom) && (
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                    {selectedProgrammeNom ? `Rubriques liées à « ${selectedProgrammeNom} »` : "Rubriques"}
                  </label>
                  {selectedProgrammeNom && rubricOptions.length === 0 && (
                    <span className="text-xs text-amber-600 dark:text-amber-400">
                      Aucune rubrique n'est encore étiquetée pour ce programme.
                    </span>
                  )}
                </div>
                {rubricOptions.length > 0 && (
                  <div className="max-h-48 overflow-auto rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900">
                    {rubricOptions.map((item) => (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-start gap-3 border-b border-gray-100 px-4 py-2.5 last:border-b-0 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800"
                      >
                        <input
                          type="checkbox"
                          checked={selectedPricing.includes(item.id)}
                          onChange={() => handlePricingChange(item.id)}
                          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                        />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-gray-800 dark:text-white/90">
                              {item.rubrique}
                            </span>
                            <span className="text-sm font-semibold text-brand-600 dark:text-brand-400">
                              ${item.montant}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                            {item.precision}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
                {!selectedProgrammeNom && (
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    Choisissez une adhésion FC/TI et autant d'autres rubriques que nécessaire.
                  </p>
                )}
                {selectedPricingItems.length > 0 && (
                  <div className="mt-2 rounded-lg bg-brand-50 px-3 py-2 dark:bg-brand-500/10">
                    <p className="text-sm font-medium text-brand-900 dark:text-brand-100">
                      Sélection: {selectedPricingItems.map((item) => item.rubrique).join(", ")}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Rabais sur adhésion ou sur programme */}
            {!isBoursier && !isDemiBoursier && (
              <div className="md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                    {selectedProgrammeNom ? "Rabais accordé sur le programme (%)" : "Rabais additionnel (%)"}
                  </label>
                  {detectedPastRabais > 0 && (
                    rabaisPercent === detectedPastRabais ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700">
                        <svg className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                        Rabais de {detectedPastRabais}% appliqué
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRabaisPercent(detectedPastRabais)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-brand-50 text-brand-700 border border-brand-200 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300 dark:border-brand-800 transition cursor-pointer"
                        title="Cliquer pour appliquer le rabais antérieur"
                      >
                        Rabais antérieur ({detectedPastRabais}%) · Cliquer pour appliquer
                      </button>
                    )
                  )}
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="relative max-w-[140px]">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={rabaisPercent === 0 ? "" : rabaisPercent}
                      onChange={(event) => setRabaisPercent(event.target.value === "" ? 0 : Number(event.target.value))}
                      className={inputClassName}
                      placeholder="Ex: 10"
                    />
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3">
                      <span className="text-gray-500 font-medium sm:text-sm">%</span>
                    </div>
                  </div>
                  
                  {rabaisPercent > 0 && (() => {
                    if (selectedProgrammeNom) {
                      const baseProgVal = selectedPricingItems.reduce((sum, item) => sum + item.montant, 0);
                      const rabaisAmt = +(baseProgVal * rabaisPercent / 100).toFixed(2);
                      const afterRabais = +(baseProgVal - rabaisAmt).toFixed(2);
                      return (
                        <div className="flex items-center gap-3 pl-1">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/20">
                            <svg className="h-4 w-4 text-emerald-600 dark:text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          </div>
                          <div className="flex flex-col">
                            <span className="text-[13px] font-semibold text-gray-900 dark:text-white">
                              Nouveau montant programme : ${afterRabais}
                            </span>
                            <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                              Remise de ${rabaisAmt} <span className="ml-1 line-through opacity-70">${baseProgVal}</span>
                            </span>
                          </div>
                        </div>
                      );
                    }
                    const isTi = selectedAdhesionItem
                      ? (selectedAdhesionItem.rubrique.toLowerCase().includes("ti toro") || selectedAdhesionItem.id === "adhesion-ti")
                      : ((selectedPlayer?.categorie || "").toLowerCase().includes("ti toro") || (selectedPlayer?.programme || "").toLowerCase().includes("ti toro"));
                    const basePlanVal = selectedPlanData
                      ? (selectedPlanData.id === "semestriel" || selectedPlanData.id === "mensuel"
                          ? (isTi ? selectedPlanData.montantTIToro : selectedPlanData.montantFCToro) * selectedPlanData.nombreVersements
                          : (isTi ? selectedPlanData.montantTIToro : selectedPlanData.montantFCToro))
                      : (selectedAdhesionItem ? selectedAdhesionItem.montant : (isTi ? 1000 : 1350));
                    const rabaisAmt = +(basePlanVal * rabaisPercent / 100).toFixed(2);
                    const afterRabais = +(basePlanVal - rabaisAmt).toFixed(2);
                    return (
                      <div className="flex items-center gap-3 pl-1">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/20">
                          <svg className="h-4 w-4 text-emerald-600 dark:text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[13px] font-semibold text-gray-900 dark:text-white">
                            Nouveau tarif adhésion : ${afterRabais}
                          </span>
                          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                            Remise de ${rabaisAmt} <span className="ml-1 line-through opacity-70">${basePlanVal}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <p className="mt-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                  {selectedProgrammeNom
                    ? "Ce rabais s'applique directement sur le montant total des rubriques du programme."
                    : "Ce rabais additionnel (ex: 10% rabais de fratrie / promotion) s'applique en plus du tarif du plan sélectionné."}
                </p>
              </div>
            )}

            {/* Montant dû, montant versé, devise (masqués pour les boursiers et demi-boursiers) */}
            {!isBoursier && !isDemiBoursier && (
              <>
                <div className="md:col-span-2 rounded-xl border border-brand-200 bg-brand-50/40 p-4 dark:border-brand-900/40 dark:bg-brand-950/20 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-brand-100 dark:border-brand-900/30 pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-brand-900 dark:text-brand-300">
                      Calcul & Conversion du Solde
                    </span>
                    {pastPaidUSD > 0 && (
                      <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                        Historique déjà réglé : <strong className="text-emerald-600">${pastPaidUSD.toFixed(2)} USD</strong>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                        Devise du règlement actuel
                      </label>
                      <select
                        value={devise}
                        onChange={(event) => setDevise(event.target.value as "US" | "HTG")}
                        className={selectClassName}
                      >
                        <option value="US">Dollar US ($)</option>
                        <option value="HTG">Gourde HTG (Gdes)</option>
                      </select>
                    </div>

                    {devise === "HTG" ? (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                          Taux de change (ex: 132 HTG / 1$)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={taux || ""}
                          onChange={(event) => setTaux(event.target.value === "" ? 0 : parseFloat(event.target.value) || 0)}
                          placeholder="Ex: 132"
                          className={inputClassName}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col justify-end text-xs text-gray-500 pb-1">
                        <span>Paiement direct en Dollars US ($)</span>
                        <span className="font-semibold text-gray-700 dark:text-gray-300">Taux par défaut : 1 USD = 1 USD</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-brand-100 dark:border-brand-900/30 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="block text-gray-500">Solde avant ce paiement :</span>
                      <strong className="text-sm text-gray-900 dark:text-white">
                        {devise === "HTG" && taux > 0
                          ? `${(currentSoldeDueUSD * taux).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Gdes ($${currentSoldeDueUSD.toFixed(2)})`
                          : `$${currentSoldeDueUSD.toFixed(2)} USD`}
                      </strong>
                    </div>

                    {montantDonne !== "" && Number(montantDonne) > 0 && (
                      <div>
                        <span className="block text-gray-500">Solde restant APRÈS ce versement :</span>
                        <strong className={`text-sm ${soldeAfterPaymentUSD <= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                          {soldeAfterPaymentUSD <= 0
                            ? "RÉGLÉ EN TOTALITÉ (0.00)"
                            : (devise === "HTG" && taux > 0
                                ? `${soldeAfterPaymentHTG.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Gdes ($${soldeAfterPaymentUSD.toFixed(2)})`
                                : `$${soldeAfterPaymentUSD.toFixed(2)} USD`)}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                    Montant Dû
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={montantDuManuel === 0 ? "" : montantDuManuel}
                    onChange={(event) => {
                      const val = event.target.value;
                      setMontantDuManuel(val === "" ? 0 : Number(val));
                      setIsUserEditedMontantDu(true);
                    }}
                    placeholder="0.00"
                    className={inputClassName}
                  />
                </div>

                {devise === "HTG" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                          Montant Versé Aujourd'hui (Gourdes)
                        </label>
                        {(() => {
                          const soldeHTG = (taux > 0 && currentSoldeDueUSD > 0)
                            ? Math.round(currentSoldeDueUSD * taux)
                            : (montantDuManuel !== "" && Number(montantDuManuel) > 0 && devise === "HTG"
                                ? Number(montantDuManuel)
                                : 0);
                          if (soldeHTG <= 0) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setMontantDonne(soldeHTG);
                                setIsUserEditedMontantDonne(true);
                              }}
                              className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 underline cursor-pointer"
                              title="Remplir le solde restant dû"
                            >
                              Régler le solde ({soldeHTG.toLocaleString()} Gdes)
                            </button>
                          );
                        })()}
                      </div>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={montantDonne === 0 ? "" : montantDonne}
                        onChange={(event) => {
                          const val = event.target.value;
                          setMontantDonne(val === "" ? 0 : Number(val));
                          setIsUserEditedMontantDonne(true);
                        }}
                        placeholder="0.00"
                        className={inputClassName}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                        Équivalent (Dollars USD $)
                      </label>
                      <div className="h-11 w-full rounded-lg border border-emerald-300 bg-emerald-50/60 px-3 flex items-center text-sm font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                        {(() => {
                          const num = Number(montantDonne) || 0;
                          if (num <= 0 || taux <= 0) return "$0.00 USD";
                          const valUS = num / taux;
                          return `$${valUS.toFixed(2)} USD`;
                        })()}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                        Montant Versé Aujourd'hui (USD)
                      </label>
                      {(() => {
                        const soldeUSD = currentSoldeDueUSD > 0
                          ? Number(currentSoldeDueUSD.toFixed(2))
                          : (montantDuManuel !== "" && Number(montantDuManuel) > 0 && devise === "US"
                              ? Number(montantDuManuel)
                              : 0);
                        if (soldeUSD <= 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              setMontantDonne(soldeUSD);
                              setIsUserEditedMontantDonne(true);
                            }}
                            className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 underline cursor-pointer"
                            title="Remplir le solde restant dû"
                          >
                            Régler le solde (${soldeUSD.toFixed(2)})
                          </button>
                        );
                      })()}
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={montantDonne === 0 ? "" : montantDonne}
                      onChange={(event) => {
                        const val = event.target.value;
                        setMontantDonne(val === "" ? 0 : Number(val));
                        setIsUserEditedMontantDonne(true);
                      }}
                      placeholder="0.00"
                      className={inputClassName}
                    />
                  </div>
                )}
              </>
            )}

            {/* Description */}
            <div className={!isBoursier && !isDemiBoursier && devise === "HTG" ? "" : "md:col-span-2"}>
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Description
              </label>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Ex: Cotisation mensuelle, frais d'inscription..."
                className={inputClassName}
              />
            </div>

            {/* Periode & Statut */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Période (YYYY-MM)
              </label>
              <input
                value={periode}
                onChange={(event) => setPeriode(event.target.value)}
                className={inputClassName}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Statut
              </label>
              <select
                value={statut}
                onChange={(event) => setStatut(event.target.value as PaymentStatus)}
                className={selectClassName}
              >
                <option value="paid">Payé</option>
                <option value="pending">En attente</option>
                <option value="late">En retard</option>
              </select>
            </div>

            {/* Tarif Boursier Spécial OU Demi-bourse OU Plan standard */}
            {isBoursier ? (
              <div className="md:col-span-2 rounded-xl border-2 border-emerald-300/90 bg-emerald-50/70 p-4 shadow-sm dark:border-emerald-700/60 dark:bg-emerald-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="text-sm font-extrabold text-emerald-900 dark:text-emerald-300 uppercase tracking-wide">
                    {(selectedPlayer?.statutJoueur || "").toLowerCase().includes("sponsor")
                      ? "Joueur Sponsorisé (100%) — Montant à définir"
                      : "Joueur Boursier (100%) — Montant à définir"}
                  </h4>
                  <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-0.5 text-xs font-semibold dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700">
                    Bourse accordée • Montant fixé librement par l'administration
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Montant à régler (Défini pour ce joueur)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={montantDuManuel === "" ? "" : montantDuManuel}
                      onChange={(e) => {
                        setMontantDuManuel(e.target.value === "" ? "" : Number(e.target.value));
                        setIsUserEditedMontantDu(true);
                      }}
                      placeholder="Ex: 5000"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Devise du montant
                    </label>
                    <select
                      value={devise}
                      onChange={(e) => setDevise(e.target.value as "US" | "HTG")}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500"
                    >
                      <option value="HTG">Gourdes (HTG)</option>
                      <option value="US">Dollars (USD)</option>
                    </select>
                  </div>
                </div>

                {/* Rubriques ou articles supplémentaires optionnels */}
                {extraRubricOptions.length > 0 && (
                  <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white/95 p-3 dark:border-slate-700 dark:bg-gray-800/80">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        Articles & Rubriques supplémentaires (Optionnel)
                      </label>
                      {extraRubricsSumUSD > 0 && (
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          +${extraRubricsSumUSD} USD {taux > 0 ? `(+${Math.round(extraRubricsSumUSD * taux).toLocaleString()} HTG)` : ""}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
                      {extraRubricOptions.map((item) => (
                        <label
                          key={item.id}
                          className={`flex items-center justify-between p-2 rounded-md border text-xs cursor-pointer transition-colors ${
                            selectedPricing.includes(item.id)
                              ? "border-slate-500 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white font-semibold"
                              : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={selectedPricing.includes(item.id)}
                              onChange={() => handlePricingChange(item.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                            />
                            <span className="truncate">{item.rubrique}</span>
                          </div>
                          <span className="shrink-0 ml-2 font-bold">${item.montant}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : isDemiBoursier ? (
              <div className="md:col-span-2 rounded-xl border-2 border-slate-300/90 bg-slate-100/90 p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="text-sm font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
                    {isDemiBoursier2500
                      ? ((selectedPlayer?.statutJoueur || "").toLowerCase().includes("sponsor")
                          ? "Tarif Sponsorisé (2 500 HTG / mois)"
                          : "Tarif Demi-bourse (2 500 HTG / mois)")
                      : "Tarif Demi-bourse (50% du montant mensuel)"}
                  </h4>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="inline-flex items-center rounded-full bg-slate-200 text-slate-800 border border-slate-300 px-2.5 py-0.5 text-xs font-semibold dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600">
                      {isDemiBoursier2500 ? "Montant fixe 2 500 HTG/mois" : `${isTiToro ? "Ti Toro" : "FC Toro"} • 50% de ${isTiToro ? "$115" : "$155"}`}
                    </span>
                    <span className="inline-flex items-center rounded-full bg-slate-200 text-slate-800 border border-slate-300 px-2.5 py-0.5 text-xs font-semibold dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600">
                      Saison sur 12 mois • {pastMonthsPaid > 0 ? `${pastMonthsPaid}/12 déjà payés` : "Nouveau départ"}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {/* Mensualité */}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      {isDemiBoursier2500 ? "Mensualité Fixe HTG" : "Mensualité USD (50%)"}
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={isDemiBoursier2500 ? "2,500.00 HTG / mois" : `$${(isTiToro ? 57.5 : 77.5).toFixed(2)} USD / mois`}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100"
                    />
                  </div>

                  {/* Champ Taux de change */}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Taux de change (HTG / 1$)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={taux || ""}
                      onChange={(e) => setTaux(e.target.value === "" ? 0 : parseFloat(e.target.value) || 0)}
                      placeholder="Ex: 132"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500"
                    />
                  </div>

                  {/* Valeur calculée dans l'autre devise */}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      {isDemiBoursier2500 ? "Équivalent USD (estimé)" : "Mensualité en Gourdes (HTG)"}
                    </label>
                    <div className="h-10 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 flex items-center text-sm font-semibold text-slate-800 dark:border-slate-700 dark:bg-gray-800 dark:text-slate-200">
                      {isDemiBoursier2500
                        ? (taux > 0 ? `$${(2500 / taux).toFixed(2)} USD / mois` : "Saisissez un taux")
                        : (taux > 0 ? `${((isTiToro ? 57.5 : 77.5) * taux).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} HTG / mois` : "Saisissez un taux")}
                    </div>
                  </div>
                </div>

                {/* Sélecteur interactif des mois payés */}
                <div className="mt-3">
                  <MonthSelector
                    pastPaidMonths={pastPaidMonthNames}
                    selectedMonths={selectedMonthNames}
                    onChange={handleSelectedMonthsChange}
                    monthlyAmount={isDemiBoursier2500 ? 2500 : (isTiToro ? 57.5 : 77.5)}
                    currency={isDemiBoursier2500 ? "HTG" : (devise || "US")}
                    taux={taux}
                  />
                </div>

                {/* Rubriques ou articles supplémentaires optionnels */}
                {extraRubricOptions.length > 0 && (
                  <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white/95 p-3 dark:border-slate-700 dark:bg-gray-800/80">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        Articles & Rubriques supplémentaires (Optionnel)
                      </label>
                      {extraRubricsSumUSD > 0 && (
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          +${extraRubricsSumUSD} USD {taux > 0 ? `(+${Math.round(extraRubricsSumUSD * taux).toLocaleString()} HTG)` : ""}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
                      {extraRubricOptions.map((item) => (
                        <label
                          key={item.id}
                          className={`flex items-center justify-between p-2 rounded-md border text-xs cursor-pointer transition-colors ${
                            selectedPricing.includes(item.id)
                              ? "border-slate-500 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white font-semibold"
                              : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={selectedPricing.includes(item.id)}
                              onChange={() => handlePricingChange(item.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                            />
                            <span className="truncate">{item.rubrique}</span>
                          </div>
                          <span className="shrink-0 ml-2 font-bold">${item.montant}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bilan récapitulatif Demi-bourse */}
                <div className="mt-3 rounded-lg bg-slate-200/90 p-3 space-y-2 text-xs border border-slate-300/90 dark:bg-slate-800 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      Total dû pour ce paiement :
                    </span>
                    <div className="flex items-center gap-2 sm:gap-3">
                      {isDemiBoursier2500 ? (
                        <>
                          <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {demiCurrentTotalHTG.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} HTG
                          </span>
                          {taux > 0 && (
                            <span className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                              • ${demiCurrentTotalUSD.toFixed(2)} USD
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                            ${demiCurrentTotalUSD.toFixed(2)} USD
                          </span>
                          {taux > 0 && (
                            <span className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                              • {demiCurrentTotalHTG.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} HTG
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                    <span>
                      Mois réglés sur l'année : <strong>{totalMonthsPaidAfterCurrent} / 12 mois</strong>
                    </span>
                    <span>
                      Reste à payer : <strong className={remainingMonthsSeason > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}>{remainingMonthsSeason} mois</strong> ({isDemiBoursier2500 ? `${demiRemainingSeasonBalanceHTG.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} HTG` : `$${demiRemainingSeasonBalanceUSD.toFixed(2)} USD${taux > 0 ? ` • ${demiRemainingSeasonBalanceHTG.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} HTG` : ""}`})
                    </span>
                  </div>
                </div>

                {/* Devise et montant versé pour demi-bourse */}
                <div className="mt-3 pt-3 border-t border-slate-300 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Devise du versement
                    </label>
                    {isDemiBoursier2500 ? (
                      <input
                        type="text"
                        readOnly
                        value="Gourde HTG (Gdes)"
                        className="h-10 w-full rounded-lg border border-slate-300 bg-slate-200/80 px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100 cursor-not-allowed"
                      />
                    ) : (
                      <select
                        value={devise}
                        onChange={(e) => setDevise(e.target.value as "US" | "HTG")}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100"
                      >
                        <option value="US">Dollar US ($)</option>
                        <option value="HTG">Gourde HTG (Gdes)</option>
                      </select>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                        Montant versé aujourd'hui ({isDemiBoursier2500 || devise === "HTG" ? "Gdes" : "$ USD"})
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const fullAmt = (isDemiBoursier2500 || devise === "HTG") ? demiCurrentTotalHTG : demiCurrentTotalUSD;
                          setMontantDonne(fullAmt);
                          setIsUserEditedMontantDonne(true);
                        }}
                        className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                      >
                        Régler totalité ({isDemiBoursier2500 || devise === "HTG" ? `${demiCurrentTotalHTG.toLocaleString()} HTG` : `$${demiCurrentTotalUSD.toFixed(2)}`})
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={montantDonne === "" ? "" : montantDonne}
                      onChange={(e) => {
                        setMontantDonne(e.target.value === "" ? "" : Number(e.target.value));
                        setIsUserEditedMontantDonne(true);
                      }}
                      placeholder={(isDemiBoursier2500 || devise === "HTG") ? `${demiCurrentTotalHTG}` : `${demiCurrentTotalUSD.toFixed(2)}`}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-gray-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>
              </div>
            ) : selectedProgrammeNom ? null : (
              <div>
                <label className="mb-1.5 flex items-center justify-between text-sm font-medium text-gray-700 dark:text-gray-400">
                  <span>Plan de paiement <span className="text-red-500 font-bold">*</span></span>
                  {!selectedPlan && <span className="text-xs text-red-500 font-medium">Obligatoire</span>}
                </label>
                <select
                  value={selectedPlan}
                  onChange={(event) => handlePlanChange(event.target.value)}
                  className={`${selectClassName} ${!selectedPlan ? "border-amber-300 dark:border-amber-700" : ""}`}
                >
                  <option value="">Sélectionner un plan (Obligatoire)</option>
                  {paymentPlans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.plan} - {plan.avantage}
                    </option>
                  ))}
                </select>

                {selectedPlan === "mensuel" && (
                  <div className="mt-3">
                    <MonthSelector
                      pastPaidMonths={pastPaidMonthNames}
                      selectedMonths={selectedMonthNames}
                      onChange={handleSelectedMonthsChange}
                      monthlyAmount={isTiToro ? 115 : 155}
                      currency={devise}
                      taux={taux}
                    />
                  </div>
                )}

                {selectedPlanData && selectedPlan !== "annuel" && (
                  <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
                    <div className="flex items-center gap-3 border-b border-gray-100 bg-gray-50/50 px-4 py-3 dark:border-gray-800/60 dark:bg-gray-800/20">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                      <div className="flex flex-col">
                        <h4 className="text-[13px] font-semibold text-gray-900 dark:text-white">{selectedPlanData.plan}</h4>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">{selectedPlanData.modalites}</p>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4 px-4 py-4">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                          {selectedPlan === "mensuel" ? "Mensualité" : "Acompte requis"}
                        </p>
                        <p className="mt-1 text-xl font-bold text-gray-900 dark:text-white">
                          {devise === "HTG" 
                            ? `${(selectedPlan === "mensuel" ? (Number(montantDuManuel) || 0) / 9 : (Number(montantDuManuel) || 0) / 2).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} HTG`
                            : `$${(selectedPlan === "mensuel" ? (Number(montantDuManuel) || 0) / 9 : (Number(montantDuManuel) || 0) / 2).toFixed(2)}`}
                        </p>
                        <span className="mt-1.5 inline-flex items-center rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 border border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700">
                          {selectedPlanData.avantage}
                        </span>
                      </div>
                      
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                          Dette Annuelle
                        </p>
                        <p className="mt-1 text-xl font-bold text-gray-900 dark:text-white">
                          {devise === "HTG"
                            ? `${(Number(montantDuManuel) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} HTG`
                            : `$${(Number(montantDuManuel) || 0).toFixed(2)}`}
                        </p>
                        <span className="mt-1.5 block text-[10px] text-gray-400 dark:text-gray-500">
                          {selectedPlan === "mensuel" ? "Total sur 9 mois" : "Total sur 2 versements"}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Méthode de paiement
              </label>
              <select
                value={methode}
                onChange={(event) => setMethode(event.target.value as PaymentMethod)}
                className={selectClassName}
              >
                <option value="virement">Virement bancaire</option>
                <option value="depot">Dépôt bancaire</option>
                <option value="especes">Espèces / Cash</option>
                <option value="cheque">Chèque</option>
                <option value="carte">Carte bancaire</option>
                <option value="mobile">MonCash / Mobile</option>
              </select>
            </div>


            {/* Date Paiement */}
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
                Date de paiement
              </label>
              <input
                type="date"
                value={datePaiement}
                onChange={(event) => setDatePaiement(event.target.value)}
                className={inputClassName}
              />
            </div>
          </div>

          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/40">
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
                Pièces justificatives / documents scannés (JPG, PNG, PDF... max 10 Mo par fichier)
              </label>
              {paymentPhotoPreviews.length > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/20 dark:text-brand-400">
                  {paymentPhotoPreviews.length} pièce{paymentPhotoPreviews.length > 1 ? "s" : ""}
                </span>
              )}
            </div>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
              onChange={handlePaymentPhotoChange}
              className="block w-full text-sm text-gray-600 file:mr-4 file:rounded-lg file:border-0 file:bg-brand-500 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-brand-600 cursor-pointer"
            />
            {paymentPhotoError && <p className="mt-2 text-sm text-red-600">{paymentPhotoError}</p>}
            
            {paymentPhotoPreviews.length > 0 && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {paymentPhotoPreviews.map((item, idx) => (
                  <div key={idx} className="relative flex items-center gap-2.5 p-2 rounded-xl border border-gray-200 bg-white shadow-xs dark:border-gray-700 dark:bg-gray-800">
                    {item.isPdf ? (
                      <div className="h-12 w-12 shrink-0 flex items-center justify-center rounded-lg bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/30 dark:border-red-900/40">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                        </svg>
                      </div>
                    ) : (
                      <img src={item.url} alt={item.name} className="h-12 w-12 shrink-0 rounded-lg object-cover border border-gray-200 dark:border-gray-700" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-gray-900 dark:text-white truncate" title={item.name}>
                        {item.name}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Pièce #{idx + 1} • {item.isPdf ? "PDF" : "Image"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(idx)}
                      className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      title="Supprimer cette pièce"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-white/[0.03]"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSubmit}
              className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {isSubmitting ? "Enregistrement..." : "Enregistrer"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
