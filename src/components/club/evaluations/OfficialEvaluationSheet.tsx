"use client";

import React, { useRef, useState } from "react";
import { toCanvas } from "html-to-image";
import { jsPDF } from "jspdf";
import { ToastNotification } from "@/components/ui/toast/ToastNotification";
import { FullEvaluationData, EvaluationFormType } from "@/types/evaluation";

interface OfficialEvaluationSheetProps {
  data: FullEvaluationData;
  showPdgSignature?: boolean; // True for SuperAdmin view and official print
  onClose?: () => void;
  onEdit?: () => void;
  isAdmin?: boolean;
  onDelete?: () => void;
  parentEmail?: string;
  parentName?: string;
}

const formatChronoDisplay = (val?: string) => {
  if (!val || !val.trim()) return "—";
  const trimmed = val.trim();
  if (trimmed.endsWith("s") || trimmed.includes("min")) return trimmed;
  return `${trimmed} s`;
};

export const OfficialEvaluationSheet: React.FC<OfficialEvaluationSheetProps> = ({
  data,
  showPdgSignature = true,
  onClose,
  onEdit,
  isAdmin = false,
  onDelete,
  parentEmail,
  parentName,
}) => {
  const printRef = useRef<HTMLDivElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [isActionsOpen, setIsActionsOpen] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isEmailConfirmationOpen, setIsEmailConfirmationOpen] = useState(false);
  const [isPdfConfirmationOpen, setIsPdfConfirmationOpen] = useState(false);
  const [emailToast, setEmailToast] = useState("");

  React.useEffect(() => {
    if (!isActionsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsMenuRef.current?.contains(event.target)) {
        setIsActionsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsActionsOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isActionsOpen]);

  const handlePrint = () => {
    const printContent = document.getElementById("printable-evaluation-sheet");
    if (!printContent) {
      window.print();
      return;
    }

    // Create a hidden isolated iframe so modal scrolling/overflow never breaks print layout
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      return;
    }

    // Collect all stylesheets from head
    let stylesHtml = "";
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
      stylesHtml += node.outerHTML;
    });

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html lang="fr">
        <head>
          <meta charset="utf-8" />
          <title>Fiche d'Évaluation — FC TORO</title>
          ${stylesHtml}
          <style>
            @page {
              size: A4 portrait;
              margin: 6mm 8mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background: white !important;
              color: #0a1d3a !important;
              font-family: inherit;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            #printable-evaluation-sheet {
              width: 100% !important;
              max-width: 100% !important;
              box-shadow: none !important;
              border: none !important;
              padding: 0 !important;
              margin: 0 !important;
              background: white !important;
              page-break-inside: avoid !important;
              break-inside: avoid !important;
            }
            .print\\:hidden {
              display: none !important;
            }
          </style>
        </head>
        <body>
          <div id="printable-evaluation-sheet" class="relative bg-white text-[#0a1d3a]">
            ${printContent.innerHTML}
          </div>
        </body>
      </html>
    `);
    doc.close();

    // Trigger print
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    }, 400);
  };

  const handleDownloadPdf = async () => {
    const sheet = document.getElementById("printable-evaluation-sheet");
    if (!sheet) return;

    const canvas = await toCanvas(sheet, {
      backgroundColor: "#ffffff",
      pixelRatio: 2,
      skipFonts: false,
    });
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const margin = 8;
    const pageWidth = pdf.internal.pageSize.getWidth() - margin * 2;
    const pageHeight = pdf.internal.pageSize.getHeight() - margin * 2;
    const imageHeight = (canvas.height * pageWidth) / canvas.width;
    const image = canvas.toDataURL("image/png");

    if (imageHeight <= pageHeight) {
      pdf.addImage(image, "PNG", margin, margin, pageWidth, imageHeight);
    } else {
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = Math.floor((canvas.width * pageHeight) / pageWidth);
      const context = pageCanvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff";
      for (let offset = 0, page = 0; offset < canvas.height; offset += pageCanvas.height, page += 1) {
        context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        context.drawImage(canvas, 0, -offset);
        if (page > 0) pdf.addPage();
        pdf.addImage(pageCanvas.toDataURL("image/png"), "PNG", margin, margin, pageWidth, pageHeight);
      }
    }

    const playerName = (data.header?.playerName || "joueur").replace(/[^a-z0-9-_]+/gi, "_");
    pdf.save(`fiche-evaluation-${playerName}.pdf`);
  };

  const handleEmailPdf = async (): Promise<boolean> => {
    const sheet = document.getElementById("printable-evaluation-sheet");
    if (!sheet || !parentEmail) return false;
    setIsSendingEmail(true);
    setEmailToast("");
    try {
      const canvas = await toCanvas(sheet, { backgroundColor: "#ffffff", pixelRatio: 2 });
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const margin = 8;
      const width = pdf.internal.pageSize.getWidth() - margin * 2;
      const height = (canvas.height * width) / canvas.width;
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", margin, margin, width, height);
      const formData = new FormData();
      formData.set("email", parentEmail);
      formData.set("parentName", parentName || "");
      formData.set("playerName", data.header?.playerName || "Joueur");
      formData.set("pdf", pdf.output("blob"), `fiche-evaluation-${(data.header?.playerName || "joueur").replace(/[^a-z0-9-_]+/gi, "_")}.pdf`);
      const response = await fetch("/api/send-evaluation", { method: "POST", body: formData });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Échec de l’envoi du courriel.");
      setEmailToast("La fiche PDF a été envoyée par email au parent.");
      window.setTimeout(() => setEmailToast(""), 4000);
      return true;
    } catch (error) {
      console.error("Échec de l’envoi de la fiche d’évaluation:", error);
      return false;
    } finally {
      setIsSendingEmail(false);
    }
  };

  const formType: EvaluationFormType = data.formType || "U8";

  const renderRatingRow = (label: string, value?: number) => {
    return (
      <div className="flex items-center justify-between py-1 border-b border-gray-100 last:border-b-0 text-xs sm:text-[13px] leading-snug">
        <span className="font-medium text-gray-800 pr-2 truncate">{label}</span>
        <div className="flex items-center gap-2 shrink-0 font-mono">
          {[1, 2, 3, 4, 5].map((score) => {
            const isSelected = value === score;
            return (
              <span
                key={score}
                className={`w-6 h-6 flex items-center justify-center rounded-full text-xs font-bold transition-all ${
                  isSelected
                    ? "bg-[#ef233c] text-white shadow-xs ring-2 ring-[#ef233c]/30"
                    : "text-gray-400 bg-gray-50 border border-gray-200"
                }`}
              >
                {score}
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  const isU10 = (data.header?.categorie || data.category || "").trim().toLowerCase().includes("u10");

  const formTitle =
    formType === "GOALKEEPER"
      ? "Fiche d'Évaluation Technique — Gardien de But"
      : formType === "FIELD_U10_U18"
      ? "Fiche d'Évaluation Technique — Joueur de Champ (U10 à U18)"
      : "Fiche d'Évaluation Technique — Catégorie U8";

  const formBadge =
    formType === "GOALKEEPER"
      ? `Gardien • ${data.header?.categorie || data.category || "Club"}`
      : `Catégorie ${data.header?.categorie || data.category || "U8"}`;

  return (
    <div className="space-y-4">
      {/* Top Action Bar (hidden in print) */}
      <div className="flex items-end justify-between gap-3 py-2 print:hidden">
        <div>
          <h4 className="font-bold text-gray-900 text-sm">
            {data.header?.playerName || "Joueur"}
          </h4>
        </div>
        <div className="mr-8 flex items-center gap-2">
          {(onEdit || (isAdmin && onDelete) || onClose) && (
            <div ref={actionsMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsActionsOpen((open) => !open)}
                aria-expanded={isActionsOpen}
                className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Actions
              </button>
              {isActionsOpen && (
                <div className="absolute right-0 top-full z-20 mt-1 min-w-36 rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => { setIsActionsOpen(false); onEdit(); }}
                      className="block w-full rounded-md px-3 py-2 text-left text-xs font-semibold text-gray-700 hover:bg-gray-100"
                    >
                      Modifier
                    </button>
                  )}
                  {isAdmin && onDelete && (
                    <button
                      type="button"
                      onClick={() => { setIsActionsOpen(false); onDelete(); }}
                      className="block w-full rounded-md px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Supprimer
                    </button>
                  )}
                  {onClose && (
                    <button
                      type="button"
                      onClick={() => { setIsActionsOpen(false); onClose(); }}
                      className="block w-full rounded-md px-3 py-2 text-left text-xs font-semibold text-gray-700 hover:bg-gray-100"
                    >
                      Fermer
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsPdfConfirmationOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-red-600 bg-red-600 text-white text-[10px] font-bold uppercase tracking-wide hover:bg-red-700 hover:border-red-700 transition-colors"
          >
            Télécharger PDF
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black text-white text-[10px] font-bold uppercase tracking-wide hover:bg-gray-800 transition-colors shadow-sm"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
              />
            </svg>
            Imprimer la fiche
          </button>
          {isAdmin && (
            <button type="button" onClick={() => setIsEmailConfirmationOpen(true)} disabled={!parentEmail || isSendingEmail}
              title={parentEmail ? `Envoyer à ${parentEmail}` : "Email du parent non renseigné"}
              aria-label="Envoyer la fiche PDF au parent"
              className="inline-flex items-center justify-center rounded-lg bg-green-600 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Partager
            </button>
          )}
        </div>
      </div>
      {emailToast && <ToastNotification message={emailToast} type="success" onClose={() => setEmailToast("")} />}
      {isAdmin && isEmailConfirmationOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 print:hidden" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="email-evaluation-title" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 id="email-evaluation-title" className="text-base font-bold text-gray-900">Confirmer l’envoi</h3>
            <p className="mt-2 text-sm text-gray-600">Envoyer la fiche d’évaluation PDF de <strong>{data.header?.playerName || "ce joueur"}</strong> à :</p>
            <p className="mt-1 break-all text-sm font-semibold text-gray-900">{parentEmail}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isSendingEmail} onClick={() => setIsEmailConfirmationOpen(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50">Annuler</button>
              <button type="button" disabled={isSendingEmail} onClick={async () => { if (await handleEmailPdf()) setIsEmailConfirmationOpen(false); }} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{isSendingEmail ? "Envoi…" : "Confirmer l’envoi"}</button>
            </div>
          </section>
        </div>
      )}
      {isPdfConfirmationOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 print:hidden" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="download-evaluation-title" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 id="download-evaluation-title" className="text-base font-bold text-gray-900">Confirmer le téléchargement</h3>
            <p className="mt-2 text-sm text-gray-600">Télécharger la fiche d’évaluation PDF de <strong>{data.header?.playerName || "ce joueur"}</strong> ?</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setIsPdfConfirmationOpen(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">Annuler</button>
              <button type="button" onClick={async () => { await handleDownloadPdf(); setIsPdfConfirmationOpen(false); }} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Télécharger PDF</button>
            </div>
          </section>
        </div>
      )}

      {/* The Printable Official Document Sheet - Arranged cleanly to fit 1 single A4 page */}
      <div
        ref={printRef}
        id="printable-evaluation-sheet"
        className="relative bg-white text-[#0a1d3a] p-5 sm:p-6 rounded-2xl border border-gray-300 shadow-lg max-w-[850px] mx-auto overflow-hidden print:m-0 print:p-0 print:border-none print:shadow-none print:max-w-none print:w-full print:rounded-none"
      >
        {/* Subtle Watermark in background */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-[0.035] print:opacity-[0.045] select-none">
          <img
            src="/images/logo/fc-toro.png"
            alt="FC TORO Watermark"
            className="w-[360px] h-auto object-contain"
          />
        </div>

        {/* 1. Header (Logo + Title + Slogan) */}
        <div className="relative z-10 flex items-center justify-between pb-3 mb-3">
          <div className="flex items-center gap-3.5">
            <div className="relative w-16 h-16 sm:w-18 sm:h-18 shrink-0">
              <img
                src="/images/logo/fc-toro.png"
                alt="Logo FC TORO"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black uppercase tracking-tight text-[#0a2347] leading-none">
                FC TORO
              </h1>
              <p className="text-xs font-black tracking-widest text-[#ef233c] uppercase mt-1">
                Mache Sou Yo
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="inline-block bg-[#0a2347] text-white px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider mb-1">
              {formBadge}
            </div>
            <h2 className="text-xs sm:text-sm font-bold uppercase text-gray-700">
              {formTitle}
            </h2>
          </div>
        </div>

        {/* 2. Player Identification Block (Snapshot) */}
        <div className="relative z-10 bg-gray-50/90 rounded-xl border border-gray-200 p-3 mb-3 text-xs sm:text-sm">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Joueur
              </span>
              <span className="font-black text-[#0a2347] text-sm truncate block">
                {data.header?.playerName || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Catégorie
              </span>
              <span className="font-bold text-gray-800 text-xs sm:text-sm truncate block">
                {data.header?.categorie || data.category || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Poste
              </span>
              <span className="font-bold text-gray-800 text-xs sm:text-sm truncate block">
                {data.header?.poste || data.poste || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Présences
              </span>
              <span className="font-black text-emerald-700 font-mono text-xs sm:text-sm truncate block">
                {data.header?.presences || data.presences || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Matchs Joués
              </span>
              <span className="font-black text-blue-700 font-mono text-xs sm:text-sm truncate block">
                {data.header?.matchsJoues || data.matchsJoues || "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-0.5">
                Date Évaluation
              </span>
              <span className="font-bold text-gray-800 text-xs sm:text-sm truncate block">
                {data.header?.evaluationDate || data.signatures?.date || "—"}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Rating Legend Bar */}
        <div className="relative z-10 bg-[#0a2347]/5 border border-[#0a2347]/15 rounded-lg px-3 py-1.5 mb-3">
          <div className="flex flex-wrap items-center justify-between text-xs font-semibold text-gray-700 gap-2">
            <span><strong className="text-[#0a2347]">1 :</strong> Besoin de développement</span>
            <span><strong className="text-[#0a2347]">2 :</strong> Bien</span>
            <span><strong className="text-[#0a2347]">3 :</strong> Très Bien</span>
            <span><strong className="text-[#0a2347]">4 :</strong> Excellent</span>
            <span><strong className="text-[#0a2347]">5 :</strong> Supérieur</span>
          </div>
        </div>

        {/* 4. SECTIONS CONTENT BASED ON FORM TYPE */}
        <div className="relative z-10 space-y-3">
          
          {/* ======================================================== */}
          {/* CASE 1: GOALKEEPER FORM (14 criteria in 2 columns) */}
          {/* ======================================================== */}
          {formType === "GOALKEEPER" && (
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                Évaluation Spécifique Gardien de But
              </h3>
              <div className="grid grid-cols-2 gap-3.5 px-1">
                <div>
                  {renderRatingRow("Prise de balle", data.ratingsGK?.priseDeBalle)}
                  {renderRatingRow("Ramassage Gauche", data.ratingsGK?.ramassageGauche)}
                  {renderRatingRow("Ramassage Droit", data.ratingsGK?.ramassageDroit)}
                  {renderRatingRow("Demi saut", data.ratingsGK?.demiSaut)}
                  {renderRatingRow("Prise aérienne", data.ratingsGK?.priseAerienne)}
                  {renderRatingRow("Saut", data.ratingsGK?.saut)}
                  {renderRatingRow("Détente", data.ratingsGK?.detente)}
                </div>
                <div>
                  {renderRatingRow("Position de Base", data.ratingsGK?.positionDeBase)}
                  {renderRatingRow("Réaction au Sol", data.ratingsGK?.reactionAuSol)}
                  {renderRatingRow("Anticipation de balle au sol", data.ratingsGK?.anticipationBalleAuSol)}
                  {renderRatingRow("Reflexe", data.ratingsGK?.reflexe)}
                  {renderRatingRow("Passe Longue", data.ratingsGK?.passeLongue)}
                  {renderRatingRow("Technique de dégagement", data.ratingsGK?.techniqueDegagement)}
                  {renderRatingRow("Compréhension des principes", data.ratingsGK?.comprehensionPrincipes)}
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* CASE 2: FIELD PLAYER U10-U18 FORM */}
          {/* ======================================================== */}
          {formType === "FIELD_U10_U18" && (
            <>
              {/* ÉVALUATION GÉNÉRALE (6 in 2 columns) */}
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                  Évaluation Générale
                </h3>
                <div className="grid grid-cols-2 gap-3.5 px-1">
                  <div>
                    {renderRatingRow("Compétences Techniques", data.ratingsField?.competencesTechniques)}
                    {renderRatingRow("Compétences Tactiques", data.ratingsField?.competencesTactiques)}
                    {renderRatingRow("Compétences d'Attaque", data.ratingsField?.competencesAttaque)}
                  </div>
                  <div>
                    {renderRatingRow("Jeu Fitness et Conditionnement", data.ratingsField?.jeuFitnessConditionnement)}
                    {renderRatingRow("Aspect Mental / Auto Discipline", data.ratingsField?.aspectMental)}
                    {renderRatingRow("Présentation et Propreté", data.ratingsField?.presentation)}
                  </div>
                </div>
              </div>

              {/* QUALITÉS D'ATTAQUE (6) & QUALITÉS DÉFENSIVES (6) SIDE-BY-SIDE IN 2 COLUMNS */}
              <div className="grid grid-cols-2 gap-3.5">
                {/* QUALITÉS D'ATTAQUE (6) */}
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                    Qualités d'Attaque
                  </h3>
                  <div className="px-1">
                    {renderRatingRow("Technique de finition", data.ratingsField?.techniqueFinition)}
                    {renderRatingRow("Passes précises", data.ratingsField?.passesPrecises)}
                    {renderRatingRow("Équilibre et Vision sous pression", data.ratingsField?.equilibreVision)}
                    {renderRatingRow("Compétences de dribbles et feintes", data.ratingsField?.dribblesFeintes)}
                    {renderRatingRow("Passes longues / Transversales", data.ratingsField?.passesLongues)}
                    {renderRatingRow("Courir après le ballon", data.ratingsField?.courirApresBallon)}
                  </div>
                </div>

                {/* QUALITÉS DÉFENSIVES (6) */}
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                    Qualités Défensives
                  </h3>
                  <div className="px-1">
                    {renderRatingRow("Technique de dégagement", data.ratingsField?.techniqueDegagement)}
                    {renderRatingRow("Positionnement", data.ratingsField?.positionnement)}
                    {renderRatingRow("Compétences de tackles", data.ratingsField?.competencesTackles)}
                    {renderRatingRow("Capacité de canalisation / retard", data.ratingsField?.canalisationRetard)}
                    {renderRatingRow("Compréhension défensive 1v1", data.ratingsField?.comprehensionDefensive1v1)}
                    {renderRatingRow("Compréhension des principes", data.ratingsField?.comprehensionPrincipes)}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ======================================================== */}
          {/* CASE 3: U8 FORM */}
          {/* ======================================================== */}
          {formType === "U8" && (
            <>
              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                    Évaluation Générale
                  </h3>
                  <div className="px-1">
                    {renderRatingRow("Aspect Mental / Auto Discipline", data.ratingsU8?.aspectMental)}
                    {renderRatingRow("Jeu pré-sportif", data.ratingsU8?.jeuPreSportif)}
                    {renderRatingRow("Présentation et Propreté", data.ratingsU8?.presentation)}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                    Initiation à la Base Technique
                  </h3>
                  <div className="px-1">
                    {renderRatingRow("Jonglerie avec rebonds", data.ratingsU8?.jonglerieRebonds)}
                    {renderRatingRow("Jonglerie sans rebonds", data.ratingsU8?.jonglerieSansRebonds)}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] bg-gray-100 px-3 py-1 rounded mb-1.5">
                  Connaissance de la Surface de Contact
                </h3>
                <div className="grid grid-cols-2 gap-3.5 px-1">
                  <div>
                    {renderRatingRow("Contact avec ballon", data.ratingsU8?.contactBallon)}
                    {renderRatingRow("Contact avec plat du pied", data.ratingsU8?.contactPlat)}
                    {renderRatingRow("Contact intérieur et extérieur du pied", data.ratingsU8?.contactInterieurExterieur)}
                  </div>
                  <div>
                    {renderRatingRow("Contact court du pied", data.ratingsU8?.contactCourt)}
                    {renderRatingRow("Contact pointe du pied", data.ratingsU8?.contactPointe)}
                    {renderRatingRow("Contact talon du pied", data.ratingsU8?.contactTalon)}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ======================================================== */}
          {/* TESTS SECTION */}
          {/* ======================================================== */}
          {formType === "U8" ? (
            /* U8 TEST RESULTS */
            <div className="rounded-xl border border-gray-700 p-2.5 bg-gray-50/50">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-900 mb-2">
                Résultats TEST :
              </h3>
              <div className="grid grid-cols-2 gap-3.5 text-xs font-bold">
                <div className="flex items-center gap-2">
                  <span className="text-gray-700">Test de motricité :</span>
                  <span className="font-mono px-3 py-1 bg-white border border-gray-300 rounded text-gray-900 min-w-[75px] text-center">
                    {data.testsU8?.motriciteSecondes ? `${data.testsU8.motriciteSecondes} s` : "—"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-700">Test Slalom :</span>
                  <span className="font-mono px-3 py-1 bg-white border border-gray-300 rounded text-gray-900 min-w-[75px] text-center">
                    {data.testsU8?.slalomSecondes ? `${data.testsU8.slalomSecondes} s` : "—"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            /* ADVANCED TESTS RESULTS (U10-U18 & GOALKEEPER) */
            <div className="rounded-xl border border-gray-700 p-3 bg-gray-50/50 space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-900">
                Résultats TEST :
              </h3>

              {/* Jonglage */}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-600 block mb-1">
                  Test de Jonglage
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-xs font-semibold">
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Pied fort:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglagePiedFort || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Pied faible:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglagePiedFaible || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Alterné:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglageAlterne || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Cuisse G:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglageCuisseGauche || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Cuisse D:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglageCuisseDroite || "—"}</span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-2.5 py-1 rounded border border-gray-200">
                    <span className="text-gray-600 text-[11px] truncate pr-1">Cuisse Alt:</span>
                    <span className="font-mono font-bold text-gray-900 text-xs">{data.testsAdvanced?.jonglageCuisseAlternee || "—"}</span>
                  </div>
                </div>
              </div>

              {/* Vivacité & Vitesse side-by-side */}
              <div className="grid grid-cols-2 gap-3 pt-0.5">
                {/* Vivacité */}
                <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded border border-gray-200 text-xs font-semibold">
                  <span className="text-gray-700">Test de vivacité :</span>
                  <span className="font-mono font-bold text-gray-900 text-sm">
                    {formatChronoDisplay(data.testsAdvanced?.vivacite)}
                  </span>
                </div>

                {/* Vitesse */}
                <div className="bg-white px-3 py-1 rounded border border-gray-200 text-xs font-semibold flex items-center justify-between gap-2">
                  <span className="text-gray-700 shrink-0">Test de vitesse :</span>
                  <div className={`grid ${isU10 ? "grid-cols-2 max-w-[140px]" : "grid-cols-4"} gap-1.5 text-xs font-mono font-bold text-center flex-1`}>
                    <div className="bg-gray-50 py-0.5 rounded border border-gray-100">
                      <span className="text-[9px] text-gray-400 block font-sans">10M</span>
                      {formatChronoDisplay(data.testsAdvanced?.vitesse10M)}
                    </div>
                    <div className="bg-gray-50 py-0.5 rounded border border-gray-100">
                      <span className="text-[9px] text-gray-400 block font-sans">20M</span>
                      {formatChronoDisplay(data.testsAdvanced?.vitesse20M)}
                    </div>
                    {!isU10 && (
                      <>
                        <div className="bg-gray-50 py-0.5 rounded border border-gray-100">
                          <span className="text-[9px] text-gray-400 block font-sans">30M</span>
                          {formatChronoDisplay(data.testsAdvanced?.vitesse30M)}
                        </div>
                        <div className="bg-gray-50 py-0.5 rounded border border-gray-100">
                          <span className="text-[9px] text-gray-400 block font-sans">40M</span>
                          {formatChronoDisplay(data.testsAdvanced?.vitesse40M)}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section 5: Observations */}
          <div className="rounded-xl border border-gray-300 p-3 bg-white">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0a2347] mb-1">
              Observations :
            </h3>
            <p className="text-xs text-gray-800 whitespace-pre-wrap leading-relaxed min-h-[38px]">
              {data.observations?.trim() || "Aucune observation particulière mentionnée."}
            </p>
          </div>
        </div>

        {/* 5. Footer / Signatures Block */}
        <div className="relative z-10 mt-5 pt-1 text-xs">
          <div className="grid grid-cols-3 gap-6 items-end">
            {/* Coach */}
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Coach
              </span>
              <div className="font-bold text-gray-900 pb-1 border-b border-gray-800 min-h-[24px] text-xs">
                {data.signatures?.coachName || data.evaluator_name || "—"}
              </div>
            </div>

            {/* PDG */}
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                PDG
              </span>
              <div className="font-bold text-gray-900 pb-1 border-b border-gray-800 min-h-[24px] text-xs">
                {data.signatures?.pdgName || "\u00A0"}
              </div>
            </div>

            {/* Date */}
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Date
              </span>
              <div className="font-bold text-gray-900 pb-1 border-b border-gray-800 min-h-[24px] text-xs">
                {data.signatures?.date || data.header?.evaluationDate || "—"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Global Print Styles (Fallback for Ctrl+P) */}
      <style jsx global>{`
        @media print {
          html, body {
            overflow: visible !important;
            height: auto !important;
            background: white !important;
          }
          /* Neutralize modal backdrop & scroll wrappers */
          div[role="dialog"],
          .modal,
          .fixed,
          [class*="overflow-y-auto"],
          [class*="max-h-"] {
            position: static !important;
            overflow: visible !important;
            max-height: none !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            transform: none !important;
          }
          body * {
            visibility: hidden !important;
          }
          #printable-evaluation-sheet,
          #printable-evaluation-sheet * {
            visibility: visible !important;
          }
          #printable-evaluation-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
            color: #0a1d3a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          @page {
            size: A4 portrait;
            margin: 6mm 8mm;
          }
        }
      `}</style>
    </div>
  );
};
