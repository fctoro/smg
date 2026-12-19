import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

    const formData = await request.formData();
    const email = formData.get("email");
    const parentName = formData.get("parentName");
    const playerName = formData.get("playerName");
    const pdfFile = formData.get("pdf");
    if (typeof email !== "string" || !email.trim() || !(pdfFile instanceof File) || pdfFile.type !== "application/pdf") {
      return NextResponse.json({ error: "Email ou fichier PDF invalide" }, { status: 400 });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return NextResponse.json({ error: "Configuration SMTP incomplète sur le serveur." }, { status: 500 });
    }
    const pdf = Buffer.from(await pdfFile.arrayBuffer());
    const safeName = String(playerName || "Joueur").replace(/[^a-z0-9-_]+/gi, "_");
    await transporter.sendMail({
      from: `"${process.env.SMTP_FROM_NAME || "FC TORO"}" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
      to: email.trim(),
      subject: `Fiche d’évaluation de ${playerName || "votre enfant"} - FC TORO`,
      html: `<p>Bonjour ${String(parentName || "Parent").replace(/[<>]/g, "")},</p><p>Veuillez trouver en pièce jointe la fiche d’évaluation de ${String(playerName || "votre enfant").replace(/[<>]/g, "")}.</p><p>L’équipe FC TORO</p>`,
      attachments: [{ filename: `fiche-evaluation-${safeName}.pdf`, content: pdf, contentType: "application/pdf" }],
    });
    return NextResponse.json({ success: true });
  } catch (cause) {
    console.error("Erreur envoi fiche d’évaluation:", cause);
    const message = cause instanceof Error ? cause.message : "Erreur SMTP inconnue";
    return NextResponse.json({ error: `Échec de l’envoi SMTP : ${message}` }, { status: 500 });
  }
}
