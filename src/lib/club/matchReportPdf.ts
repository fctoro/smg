import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { Effectif, Player } from "@/types/club";
import { getPlayerFullName } from "@/lib/club/metrics";
import { FC_TORO_LOGO } from "@/lib/club/pdfAssets";
import { getTacticalPlan, getCategoryTeamSize } from "@/lib/club/tactics";

export function extractMatchTeams(title: string) {
  if (!title) return { toroTeam: "FC TORO", oppTeam: "ADVERSAIRE", isToroHome: true };
  const lower = title.toLowerCase();
  if (lower.startsWith("fc toro vs") || lower.startsWith("fc toro -") || lower.startsWith("fc toro contre")) {
    const match = title.match(/(?:vs\.?|contre|-)\s*(.*)/i);
    return {
      toroTeam: "FC TORO",
      oppTeam: match && match[1]?.trim() ? match[1].trim() : "ADVERSAIRE",
      isToroHome: true,
    };
  } else if (lower.includes("vs fc toro") || lower.includes("contre fc toro") || lower.includes("- fc toro")) {
    const parts = title.split(/(?:vs\.?|contre|-)\s*fc toro/i);
    return {
      toroTeam: "FC TORO",
      oppTeam: parts[0]?.trim() || "ADVERSAIRE",
      isToroHome: false,
    };
  }
  const match = title.match(/(?:vs\.?|contre|-)\s*(.*)/i);
  if (match && match[1]?.trim()) {
    return {
      toroTeam: "FC TORO",
      oppTeam: match[1].trim(),
      isToroHome: true,
    };
  }
  const cleaned = title.replace(/^FC Toro\s*/i, "").trim();
  return {
    toroTeam: "FC TORO",
    oppTeam: cleaned || "ADVERSAIRE",
    isToroHome: true,
  };
}

function formatFrenchDate(dateStr?: string): string {
  if (!dateStr) return "-";
  try {
    const parts = dateStr.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
    }
    return dateStr;
  } catch {
    return dateStr;
  }
}

/**
 * Génère le document PDF officiel du rapport de match du FC Toro.
 */
export async function generateMatchReportPDF(effectif: Effectif, players: Player[]): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = 210;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm

  // Palette FC Toro
  const colorRed = [220, 38, 38]; // #DC2626
  const colorNavy = [15, 23, 42]; // #0F172A
  const colorMuted = [100, 116, 139]; // #64748B
  const colorBorder = [226, 232, 240]; // #E2E8F0
  const colorBgLight = [248, 250, 252]; // #F8FAFC
  const colorEmerald = [5, 150, 105]; // #059669
  const colorAmber = [217, 119, 6]; // #D97706

  // 1. --- EN-TÊTE DU DOCUMENT ---
  try {
    doc.addImage(FC_TORO_LOGO, "PNG", marginX, 12, 20, 20);
  } catch (e) {
    console.warn("Logo non disponible pour le PDF", e);
  }

  // Nom Club & Titre
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text("FC TORO", 38, 18);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(colorRed[0], colorRed[1], colorRed[2]);
  doc.text("RAPPORT OFFICIEL DE MATCH", 38, 24);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
  doc.text("Académie de Football & Équipes de Compétition", 38, 29);

  // Bloc métadonnées (droite)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text(`Date : ${formatFrenchDate(effectif.date_match)}`, pageWidth - marginX, 18, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
  doc.text(`Catégorie : ${effectif.categorie || "Équipe première"}`, pageWidth - marginX, 23.5, { align: "right" });
  doc.text(effectif.periode || "Saison 2026-2027", pageWidth - marginX, 28.5, { align: "right" });

  // Ligne de séparation en-tête
  doc.setDrawColor(colorBorder[0], colorBorder[1], colorBorder[2]);
  doc.setLineWidth(0.4);
  doc.line(marginX, 35, pageWidth - marginX, 35);

  // 2. --- TABLEAU DES SCORES & BANDEAU DU MATCH ---
  const { oppTeam, isToroHome } = extractMatchTeams(effectif.nom);
  const homeTeamName = isToroHome ? "FC TORO" : oppTeam.toUpperCase();
  const awayTeamName = isToroHome ? oppTeam.toUpperCase() : "FC TORO";
  const homeScore = isToroHome ? (effectif.score_toro ?? 0) : (effectif.score_adversaire ?? 0);
  const awayScore = isToroHome ? (effectif.score_adversaire ?? 0) : (effectif.score_toro ?? 0);

  const bannerY = 39;
  const bannerHeight = 22;

  // Boîte bandeau
  doc.setFillColor(colorBgLight[0], colorBgLight[1], colorBgLight[2]);
  doc.setDrawColor(colorBorder[0], colorBorder[1], colorBorder[2]);
  doc.roundedRect(marginX, bannerY, contentWidth, bannerHeight, 2, 2, "FD");

  // Équipe Domicile (Gauche)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text(homeTeamName, marginX + 8, bannerY + 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
  doc.text("DOMICILE", marginX + 8, bannerY + 16.5);

  // Score au centre
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(colorRed[0], colorRed[1], colorRed[2]);
  doc.text(`${homeScore}  -  ${awayScore}`, pageWidth / 2, bannerY + 12.5, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(colorEmerald[0], colorEmerald[1], colorEmerald[2]);
  doc.text("RÉSULTAT OFFICIEL VALIDÉ", pageWidth / 2, bannerY + 17.5, { align: "center" });

  // Équipe Extérieur (Droite)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text(awayTeamName, pageWidth - marginX - 8, bannerY + 11, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
  doc.text("EXTÉRIEUR", pageWidth - marginX - 8, bannerY + 16.5, { align: "right" });

  let currentY = bannerY + bannerHeight + 6;

  // 3. --- EXTRACTION DES ÉVÉNEMENTS (BUTEURS, PASSEURS, CARTONS) ---
  const events: any[] = effectif.match_events || [];

  // Groupement des buteurs FC Toro
  const toroGoalMap = new Map<string, { player: Player; count: number; minutes: (number | string)[]; assists: string[] }>();
  events.filter((e) => e.type === "goal" && (e.team === "toro" || !e.team)).forEach((ev) => {
    const p = players.find((x) => x.id === ev.scorerId);
    const pid = p ? p.id : ev.scorerId || "unknown";
    if (!toroGoalMap.has(pid)) {
      toroGoalMap.set(pid, {
        player: p || ({ id: pid, nom: "Joueur", prenom: "Inconnu" } as Player),
        count: 0,
        minutes: [],
        assists: [],
      });
    }
    const entry = toroGoalMap.get(pid)!;
    entry.count += 1;
    if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
      entry.minutes.push(ev.minute);
    }
    if (ev.assistId) {
      const assister = players.find((x) => x.id === ev.assistId);
      if (assister) entry.assists.push(getPlayerFullName(assister));
    }
  });

  // Groupement des buteurs Adversaires
  const oppGoalMap = new Map<string, { name: string; count: number; minutes: (number | string)[]; assists: string[] }>();
  events.filter((e) => e.type === "opponent_goal" || e.team === "opponent").forEach((ev) => {
    const name = ev.scorerName?.trim() || "Buteur adverse";
    if (!oppGoalMap.has(name)) {
      oppGoalMap.set(name, { name, count: 0, minutes: [], assists: [] });
    }
    const entry = oppGoalMap.get(name)!;
    entry.count += 1;
    if (ev.minute !== undefined && ev.minute !== null && ev.minute !== "") {
      entry.minutes.push(ev.minute);
    }
    if (ev.assistName?.trim()) {
      entry.assists.push(ev.assistName.trim());
    }
  });

  // Cartons Jaunes et Rouges
  const yellowCards = events.filter((e) => e.type === "yellow_card" && (e.team === "toro" || !e.team));
  const redCards = events.filter((e) => e.type === "red_card" && (e.team === "toro" || !e.team));

  // Tableau des Buteurs
  const goalRows: any[][] = [];
  toroGoalMap.forEach(({ player, count, minutes, assists }) => {
    const minText = minutes.length > 0 ? minutes.map((m) => (String(m).includes("'") ? m : `${m}'`)).join(", ") : "-";
    const assistText = assists.length > 0 ? assists.join(", ") : "Action individuelle";
    goalRows.push(["FC TORO", getPlayerFullName(player), `${count} but(s)`, minText, assistText]);
  });
  oppGoalMap.forEach(({ name, count, minutes, assists }) => {
    const minText = minutes.length > 0 ? minutes.map((m) => (String(m).includes("'") ? m : `${m}'`)).join(", ") : "-";
    const assistText = assists.length > 0 ? assists.join(", ") : "Action individuelle";
    goalRows.push([oppTeam.toUpperCase(), name, `${count} but(s)`, minText, assistText]);
  });

  // SECTION HEADER : FAITS DE MATCH & BUTEURS
  doc.setFillColor(colorRed[0], colorRed[1], colorRed[2]);
  doc.rect(marginX, currentY, 2.5, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text("FAITS DE MATCH & BUTEURS", marginX + 5, currentY + 3.2);

  currentY += 6;

  autoTable(doc, {
    startY: currentY,
    head: [["ÉQUIPE", "BUTEUR", "TOTAL", "MINUTE(S)", "PASSEUR DÉCISIF"]],
    body: goalRows.length > 0 ? goalRows : [["-", "Aucun but inscrit au cours de ce match", "-", "-", "-"]],
    margin: { left: marginX, right: marginX },
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 7.5,
    },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 28 },
      1: { cellWidth: 50 },
      2: { cellWidth: 20, halign: "center" },
      3: { cellWidth: 34 },
      4: { fontStyle: "italic", cellWidth: 50 },
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 4. --- DISCIPLINE (CARTONS) ---
  const cardRows: any[][] = [];
  yellowCards.forEach((ev) => {
    const p = players.find((x) => x.id === ev.scorerId);
    const pName = p ? getPlayerFullName(p) : "Joueur";
    const is2nd = ev.isSecondYellow || ev.secondYellow;
    cardRows.push([
      pName,
      is2nd ? "Carton Jaune (2e)" : "Carton Jaune (1er)",
      is2nd ? "2e avertissement du match (Entraîne l'expulsion)" : "Avertissement de jeu",
    ]);
  });
  redCards.forEach((ev) => {
    const p = players.find((x) => x.id === ev.scorerId);
    const pName = p ? getPlayerFullName(p) : "Joueur";
    const isFrom2nd = ev.secondYellow || ev.id.startsWith("red-2y-");
    cardRows.push([
      pName,
      isFrom2nd ? "Carton Rouge (Cumul)" : "Carton Rouge Direct",
      isFrom2nd ? "Expulsion suite à un 2e carton jaune" : "Expulsion directe du terrain",
    ]);
  });

  doc.setFillColor(colorAmber[0], colorAmber[1], colorAmber[2]);
  doc.rect(marginX, currentY, 2.5, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text(`DISCIPLINE & CARTONS (${cardRows.length})`, marginX + 5, currentY + 3.2);

  currentY += 6;

  autoTable(doc, {
    startY: currentY,
    head: [["JOUEUR", "SANCTION", "DÉTAILS DE L'AVERTISSEMENT"]],
    body: cardRows.length > 0 ? cardRows : [["Tous les joueurs", "Aucun carton", "Match disputé dans un esprit exemplaire de fair-play"]],
    margin: { left: marginX, right: marginX },
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 7.5,
    },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 55 },
      1: { cellWidth: 45 },
      2: { cellWidth: 82 },
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 5. --- FEUILLE DE MATCH (JOUEURS AYANT PARTICIPÉ) ---
  const rosterIds: string[] = effectif.joueurs || [];
  const rosterPlayers = players.filter((p) => rosterIds.includes(p.id));

  // Récupérer le plan tactique depuis la base de données (tactique_plan ou match_events) avec fallback localStorage
  const dbTacticalEvent = events.find((e: any) => e.type === "tactique_plan");
  const tacticalPlan = effectif.tactique_plan || dbTacticalEvent || getTacticalPlan(effectif.tactique_id || effectif.id);

  // Récupérer le staff technique depuis la base de données (staff_technique ou match_events) avec fallback localStorage
  const dbStaffEvent = events.find((e: any) => e.type === "staff_list");
  const staffList = (Array.isArray(effectif.staff_technique) && effectif.staff_technique.length > 0)
    ? effectif.staff_technique
    : (Array.isArray(dbStaffEvent?.staff) && dbStaffEvent.staff.length > 0)
    ? dbStaffEvent.staff
    : (Array.isArray(tacticalPlan?.staff) && tacticalPlan.staff.length > 0)
    ? tacticalPlan.staff
    : [];

  // Joueurs ayant joué
  let playedIds = new Set<string>();
  if (effectif.joueurs_ayant_joue && effectif.joueurs_ayant_joue.length > 0) {
    playedIds = new Set(effectif.joueurs_ayant_joue);
  } else {
    const appearanceEvents = events.filter((e) => e.type === "appearance");
    if (appearanceEvents.length > 0) {
      playedIds = new Set(appearanceEvents.map((e) => e.scorerId || e.id.replace("app-", "")));
    } else {
      const teamSize = getCategoryTeamSize(effectif.categorie);
      const starters = tacticalPlan && tacticalPlan.assignments ? (Object.values(tacticalPlan.assignments) as string[]) : [];
      playedIds = new Set(starters.length > 0 ? starters : rosterIds.slice(0, teamSize));
    }
  }

  // Tout joueur impliqué dans un fait de jeu a joué
  events.forEach((ev) => {
    if (ev.team === "toro" || !ev.team) {
      if (ev.scorerId) playedIds.add(ev.scorerId);
      if (ev.assistId) playedIds.add(ev.assistId);
    }
  });

  // Titulaires déterminés par la tactique ou les premiers selon la catégorie
  const teamSize = getCategoryTeamSize(effectif.categorie);
  const starterIds = new Set<string>(tacticalPlan && tacticalPlan.assignments ? (Object.values(tacticalPlan.assignments) as string[]) : rosterIds.slice(0, teamSize));

  const playerRows: any[][] = [];
  rosterPlayers.forEach((p, idx) => {
    const isStarter = starterIds.has(p.id);
    const hasPlayed = playedIds.has(p.id);
    const isLoan = (p.categorie || "").trim().toLowerCase() !== (effectif.categorie || "").trim().toLowerCase();

    const role = isStarter ? "Titulaire" : "Remplaçant";
    const status = hasPlayed ? (isStarter ? "A joué (Titulaire)" : "A joué (Entré en jeu)") : "Banc (Non entré)";
    const remarks = isLoan ? `En prêt (${p.categorie})` : "-";

    const customNum = tacticalPlan?.customJerseyNumbers && tacticalPlan.customJerseyNumbers[p.id];
    const displayNum = customNum ? `#${customNum}` : (p.numeroMaillot ? `#${p.numeroMaillot}` : `${idx + 1}`);

    playerRows.push([
      displayNum,
      getPlayerFullName(p),
      p.poste || "Joueur",
      role,
      status,
      remarks,
    ]);
  });

  const totalPlayed = rosterPlayers.filter((p) => playedIds.has(p.id)).length;

  doc.setFillColor(colorEmerald[0], colorEmerald[1], colorEmerald[2]);
  doc.rect(marginX, currentY, 2.5, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text(`FEUILLE DE MATCH (${totalPlayed} / ${rosterPlayers.length} JOUEURS ONT JOUÉ)`, marginX + 5, currentY + 3.2);

  currentY += 6;

  autoTable(doc, {
    startY: currentY,
    head: [["N°", "NOM & PRÉNOM", "POSTE", "RÔLE", "PARTICIPATION", "REMARQUES"]],
    body: playerRows.length > 0 ? playerRows : [["-", "Aucun joueur convoqué", "-", "-", "-", "-"]],
    margin: { left: marginX, right: marginX },
    styles: {
      font: "helvetica",
      fontSize: 7.5,
      cellPadding: 1.8,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 7.5,
    },
    columnStyles: {
      0: { cellWidth: 12, halign: "center", fontStyle: "bold" },
      1: { cellWidth: 54, fontStyle: "bold" },
      2: { cellWidth: 26 },
      3: { cellWidth: 26 },
      4: { cellWidth: 36 },
      5: { cellWidth: 28, fontStyle: "italic" },
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
    didParseCell: (data) => {
      // Colorer le statut "A joué" en vert et "Non entré" en gris
      if (data.section === "body" && data.column.index === 4) {
        const text = String(data.cell.raw || "");
        if (text.includes("A joué")) {
          data.cell.styles.textColor = [5, 150, 105];
          data.cell.styles.fontStyle = "bold";
        } else {
          data.cell.styles.textColor = [148, 163, 184];
        }
      }
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 6;

  // 6. --- ANALYSE DU COACH ---
  // Si l'espace restant est inférieur à 35mm, sauter sur une nouvelle page pour éviter de couper la boîte
  if (currentY > 240) {
    doc.addPage();
    currentY = 20;
  }

  doc.setFillColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.rect(marginX, currentY, 2.5, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
  doc.text("ANALYSE TECHNIQUE & COMMENTAIRES DU COACH", marginX + 5, currentY + 3.2);

  currentY += 6;

  const boxWidth = (contentWidth - 4) / 2;
  const strengthsText = effectif.coach_notes_strengths?.trim() || "Aucune observation particulière enregistrée.";
  const weaknessesText = effectif.coach_notes_weaknesses?.trim() || "Aucune observation particulière enregistrée.";

  // Calcul dynamique de la hauteur des textes
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  const strengthsLines = doc.splitTextToSize(strengthsText, boxWidth - 6);
  const weaknessesLines = doc.splitTextToSize(weaknessesText, boxWidth - 6);
  const textHeight = Math.max(strengthsLines.length, weaknessesLines.length) * 3.8;
  const analysisBoxHeight = Math.max(22, textHeight + 9);

  // Boîte Points Forts
  doc.setFillColor(240, 253, 244); // light green bg
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(marginX, currentY, boxWidth, analysisBoxHeight, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(21, 128, 61); // green-700
  doc.text("POINTS FORTS & ACQUIS", marginX + 3, currentY + 5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text(strengthsLines, marginX + 3, currentY + 10);

  // Boîte Points à Travailler
  doc.setFillColor(254, 242, 242); // light red/amber bg
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(marginX + boxWidth + 4, currentY, boxWidth, analysisBoxHeight, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(185, 28, 28); // red-700
  doc.text("POINTS À TRAVAILLER & CORRECTIONS", marginX + boxWidth + 7, currentY + 5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text(weaknessesLines, marginX + boxWidth + 7, currentY + 10);

  if (staffList && staffList.length > 0) {
    const staffText = staffList.map((s: any) => `${s.role} : ${s.name}`).join("   •   ");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(colorNavy[0], colorNavy[1], colorNavy[2]);
    doc.text(`Staff technique : `, marginX, currentY + analysisBoxHeight + 5.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
    doc.text(staffText, marginX + 24, currentY + analysisBoxHeight + 5.5);
  }

  // 7. --- NUMÉROTATION DES PAGES ET PIED DE PAGE UNIFIÉ ---
  const totalPages = (doc.internal as any).getNumberOfPages();
  const generationDate = new Date().toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(colorBorder[0], colorBorder[1], colorBorder[2]);
    doc.setLineWidth(0.3);
    doc.line(marginX, 285, pageWidth - marginX, 285);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(colorMuted[0], colorMuted[1], colorMuted[2]);
    doc.text(`FC TORO • Rapport Officiel de Match • Généré le ${generationDate}`, marginX, 290);
    doc.text(`Page ${i} sur ${totalPages}`, pageWidth - marginX, 290, { align: "right" });
  }

  return doc;
}

/**
 * Déclenche le téléchargement du PDF ou le partage natif (Web Share API).
 */
export async function shareOrDownloadMatchReport({
  effectif,
  players,
  action = "auto",
}: {
  effectif: Effectif;
  players: Player[];
  action?: "auto" | "share" | "download";
}): Promise<{ success: boolean; method: "share" | "download" | "error"; error?: any }> {
  try {
    const doc = await generateMatchReportPDF(effectif, players);
    const cleanNom = (effectif.nom || "Match").replace(/[^a-zA-Z0-9_-]/g, "_");
    const cleanDate = (effectif.date_match || "").replace(/-/g, "");
    const fileName = `Rapport_Match_${cleanNom}_${cleanDate || Date.now()}.pdf`;

    if (action === "download") {
      doc.save(fileName);
      return { success: true, method: "download" };
    }

    const pdfBlob = doc.output("blob");
    const pdfFile = new File([pdfBlob], fileName, { type: "application/pdf" });

    // Tentative de partage avec Web Share API (mobile iOS, Android, macOS...)
    if (
      typeof navigator !== "undefined" &&
      navigator.canShare &&
      navigator.canShare({ files: [pdfFile] })
    ) {
      try {
        await navigator.share({
          title: `Rapport de Match - ${effectif.nom}`,
          text: `Rapport officiel du match ${effectif.nom} (${effectif.categorie || ""}) - Score: ${effectif.score_toro ?? 0} - ${effectif.score_adversaire ?? 0}`,
          files: [pdfFile],
        });
        return { success: true, method: "share" };
      } catch (err: any) {
        if (err?.name === "AbortError") {
          // L'utilisateur a fermé le menu de partage sans erreur
          return { success: true, method: "share" };
        }
        // En cas de refus ou d'échec du partage natif, on bascule sur le téléchargement direct
        doc.save(fileName);
        return { success: true, method: "download" };
      }
    } else {
      // Navigateur ne supportant pas le partage de fichiers via l'API Web Share -> Téléchargement direct
      doc.save(fileName);
      return { success: true, method: "download" };
    }
  } catch (error) {
    console.error("Erreur lors de la génération / partage du rapport :", error);
    return { success: false, method: "error", error };
  }
}
