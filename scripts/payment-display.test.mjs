// node --test scripts/payment-display.test.mjs (Node 24)
import assert from "node:assert/strict";
import test from "node:test";
import { paymentDisplay } from "../src/lib/club/payment-display.ts";

const player = {
  saison: "2026-2027",
  planPaiement: "PLAN #1 (Annuel)",
  planSaisonExplicite: { saison: "2026-2027", plan: "PLAN #1 (Annuel)" },
};
const payment = {
  datePaiement: "2026-08-29",
  periode: "2026-08",
  remarque: "[ADHESION:FC_TORO] [PLAN:AUCUN] [RABAIS:10%]",
};

test("un plan non textuel ne bloque pas la liste et ne remplace pas le plan du versement", () => {
  for (const plan of [2, { id: 2 }, ["Annuel"], null, undefined, true]) {
    const malformed = {
      ...player, planPaiement: plan, planSaisonExplicite: { saison: player.saison, plan },
    };
    const results = [player, malformed, player].map(p => paymentDisplay(payment, p).plan);
    assert.deepEqual(results, ["ANNUEL", "Non renseigné", "ANNUEL"]);
    const monthly = paymentDisplay({ ...payment, remarque: "[PLAN:MENSUEL]" }, malformed);
    assert.equal(monthly.plan, "MENSUEL");
    assert.equal(monthly.note, "");
  }
});

test("cotisation sans plan et dossier de la même saison", () => {
  const result = paymentDisplay(payment, player);
  assert.equal(result.plan, "ANNUEL");
  assert.match(result.note, /dossier 2026-2027/);
});

test("aucun report entre saisons ou depuis une fiche ambiguë", () => {
  for (const changes of [{ datePaiement: "2025-08-29" }, { periode: "2025-08" }, { datePaiement: "" }]) {
    assert.equal(paymentDisplay({ ...payment, ...changes }, player).plan, "Non renseigné");
  }
  for (const changes of [{ planSaisonExplicite: undefined }, { planPaiement: "Mensuel" }]) {
    assert.equal(paymentDisplay(payment, { ...player, ...changes }).plan, "Non renseigné");
  }
});

test("le plan du versement et le statut actuel restent distincts", () => {
  const result = paymentDisplay({
    ...payment, remarque: "[ADHESION:FC_TORO] [PLAN:MENSUEL] [STATUT:DEMI-BOURSE-2500]",
  }, { ...player, statutJoueur: "Sponsorisé (2500 HTG)" });
  assert.equal(result.plan, "MENSUEL");
  assert.equal(result.status, "Sponsorisé (2500 HTG)");
  assert.match(result.note, /Demi-bourse/);
  assert.match(result.note, /à vérifier/);
});

test("le plan explicite prime sur les rubriques d'uniformes", () => {
  const result = paymentDisplay({ ...payment, remarque: "[PLAN:ANNUEL] Rubriques: Uniforme – Jeux 1" }, player);
  assert.equal(result.plan, "ANNUEL");
  assert.equal(result.note, "");
});

test("statuts spéciaux sans échéancier explicite", () => {
  for (const [statutJoueur, remarque] of [
    ["Sponsorisé (2500 HTG)", payment.remarque],
    ["Demi-bourse", "[PLAN:DEMI-BOURSE]"],
    ["Bourse", "[PLAN:BOURSIER]"],
  ]) {
    const result = paymentDisplay({ ...payment, remarque }, { ...player, statutJoueur });
    assert.equal(result.plan, "ANNUEL");
    assert.equal(result.status, statutJoueur);
    assert.match(result.note, /dossier 2026-2027/);
    assert.equal(paymentDisplay({ ...payment, remarque }, { statutJoueur }).plan, "Non renseigné");
  }
});

test("aucun report du plan sur les uniformes seuls ou un programme", () => {
  const sponsored = { ...player, statutJoueur: "Sponsorisé" };
  assert.equal(paymentDisplay({ ...payment, remarque: "Uniformes" }, sponsored).plan, "Non applicable");
  assert.equal(paymentDisplay({ ...payment, remarque: "[PROGRAMME:Camp]" }, sponsored).plan, "Non renseigné");
});
