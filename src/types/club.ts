export type PlayerStatus = "actif" | "inactif" | "blesse" | "suspendu" | "abandonne" | "alumni";

export type PaymentStatus = "paid" | "pending" | "late";

export type EventType = "match" | "entrainement" | "reunion" | (string & {});

export type EventCalendarColor = "Danger" | "Success" | "Primary" | "Warning";

export type PaymentMethod = "virement" | "carte" | "especes" | "mobile" | "cheque" | "depot";

export type StaffRole = "Coach" | "Assistant" | "Admin" | "Medical";

export type MatchFormResult = "W" | "D" | "L";

export type MatchState = "FT" | "A venir";

export interface PricingItem {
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

export type Rubrique = PricingItem;

export interface Coach {
  id: string;
  nom: string;
  prenom: string;
  email: string;
  telephone?: string;
  sexe?: string;
  categories: string[];
  saison?: string;
  created_at?: string;
}

export interface Effectif {
  id: string;
  nom: string;
  date_match: string;
  periode: string;
  categorie: string;
  joueurs: string[];
  tactique_id?: string;
  coach_email: string;
  created_at?: string;
  score_toro?: number | null;
  score_adversaire?: number | null;
  match_events?: any; // JSONB storing goals and assists
  coach_notes_strengths?: string;
  coach_notes_weaknesses?: string;
  joueurs_ayant_joue?: string[];
  staff_technique?: any;
  tactique_plan?: any;
}

export interface ProgrammeMatch {
  id: string;
  nom: string;
  date_programme: string;
  date_depart?: string;
  date_cloture?: string;
  saison: string;
  categorie: string;
  joueurs: string[];
  created_at?: string;
}

export interface Player {
  id: string;
  playerIds?: (string | number)[];
  matricule?: string;
  nom: string;
  prenom: string;
  photoUrl: string;
  poste: string;
  sexe: "Féminin" | "Masculin";
  categorie: string;
  statut: PlayerStatus;
  statutJoueur?: string;
  telephone: string;
  email: string;
  dateInscription: string;
  dateNaissance: string;
  numeroMaillot?: string | number;
  adresse: string;
  cotisationMontant: number;
  cotisationDevise: "US" | "HTG";
  cotisationStatut: PaymentStatus;
  dernierPaiement: string;
  saison?: string;
  saisons?: string[];
  entrySeason?: string;
  photoIdentiteUrl?: string;
  acteNaissanceUrl?: string;
  carteIdentiteParentUrl?: string;
  dossierPdfUrl?: string;
  sourceDetection?: boolean;
  fiche9eUrl?: string;
  carnetVaccinationUrl?: string;

  // Extended Inscription sections (01 to 07)
  programme?: string;
  ecole?: string;
  experienceSoccer?: string;
  commentIdentifie?: string;
  piedDominant?: string;
  postePrincipal?: string;
  posteSecondaire?: string;
  clubActuel?: string;

  parentNomPrenom?: string;
  parentLien?: string;
  parentEmail?: string;
  parentTelephone?: string;
  parentAdresse?: string;

  urgenceNomPrenom?: string;
  urgenceLien?: string;
  urgenceTelephone?: string;
  urgenceEmail?: string;
  urgenceAdresse?: string;

  tailleHaut?: string;
  tailleShort?: string;
  numerosPreferes?: string;

  planSaisonExplicite?: { saison: string; plan: string };
  planPaiement?: string;
  modePaiementChoisi?: string;
}

export interface ClubEvent {
  id: string;
  titre: string;
  date: string;
  lieu: string;
  type: EventType;
  calendarColor?: EventCalendarColor;
  participants: string[];
  created_by?: string;
}

export interface Payment {
  id: string;
  playerId: string;
  montant: number;
  montantUS: number;
  montantHTG: number;
  devise: "US" | "HTG";
  taux?: number;
  statut: PaymentStatus;
  periode: string;
  methode: PaymentMethod;
  datePaiement?: string;
  remarque?: string;
}

export interface Invoice {
  id: string;
  noFacture: string;
  playerId: string;
  sessionId: string;
  remarque: string;
  montantAPayer: number;
  montantPaye: number;
  montantUS: number;
  montantHTG: number;
  dateFacture: string;
  datePaiement?: string;
  statut: PaymentStatus;
  devise?: "US" | "HTG";
}

export interface Parent {
  id: string;
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  lien: string;
  playerId: string;
  playerIds?: string[];
}

export interface Employee {
  id: string;
  employeId?: number;
  nom: string;
  prenom: string;
  sexe?: string;
  fonction: string;
  typeSalaire?: "fixe" | "variable";
  tauxParSeance?: number | null;
  salaire?: number | null;
  devise?: "US" | "HTG";
  dateEmbauche?: string;
  telephone: string;
  email: string;
  adresse?: string;
  niveauEtude?: string;
  profession?: string;
  photoUrl?: string;
  desactive?: boolean | number;
  // Legacy / standard aliases
  role?: string;
  dateDebut?: string;
}

export type StaffMember = Employee;

export type Alumni = Player;

export interface ClubStandingRow {
  teamId: string;
  teamName: string;
  logoUrl: string;
  pts: number;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  goalsFor: number;
  goalsAgainst: number;
  form: MatchFormResult[];
}

export interface ClubFixture {
  id: string;
  competition: string;
  round: string;
  kickoff: string;
  status: MatchState;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeLogoUrl: string;
  awayLogoUrl: string;
  homeScore?: number;
  awayScore?: number;
}

export interface PlayerFormValues {
  photoUrl: string;
  nom: string;
  prenom: string;
  dateNaissance: string;
  poste: string;
  sexe: "Féminin" | "Masculin";
  categorie: string;
  telephone: string;
  email: string;
  adresse: string;
  statut: PlayerStatus;
  cotisationMontant: number;
  cotisationDevise: "US" | "HTG";
  cotisationStatut: PaymentStatus;
  photoIdentiteUrl?: string;
  acteNaissanceUrl?: string;
  carteIdentiteParentUrl?: string;
  dossierPdfUrl?: string;
  fiche9eUrl?: string;
  carnetVaccinationUrl?: string;

  // Extended Inscription sections (01 to 07)
  programme?: string;
  ecole?: string;
  experienceSoccer?: string;
  commentIdentifie?: string;
  piedDominant?: string;
  postePrincipal?: string;
  posteSecondaire?: string;
  clubActuel?: string;

  parentNomPrenom?: string;
  parentLien?: string;
  parentEmail?: string;
  parentTelephone?: string;
  parentAdresse?: string;

  urgenceNomPrenom?: string;
  urgenceLien?: string;
  urgenceTelephone?: string;
  urgenceEmail?: string;
  urgenceAdresse?: string;

  tailleHaut?: string;
  tailleShort?: string;
  numerosPreferes?: string;

  planPaiement?: string;
  modePaiementChoisi?: string;
  programmesAssignesIds?: string[];
  saison?: string;
  statutJoueur?: string;
  sourceDetection?: boolean;
  playerIds?: (string | number)[];
}

export interface ParentFormValues {
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  lien: string;
  playerId: string;
}

export interface EmployeeFormValues {
  nom: string;
  prenom: string;
  sexe?: string;
  fonction: string;
  typeSalaire?: "fixe" | "variable";
  tauxParSeance?: number | null;
  salaire?: number | null;
  devise?: "US" | "HTG";
  dateEmbauche?: string;
  telephone: string;
  email: string;
  adresse?: string;
  niveauEtude?: string;
  profession?: string;
  desactive?: boolean | number;
  role?: string;
  dateDebut?: string;
}

export type StaffFormValues = EmployeeFormValues;

export type AlumniFormValues = PlayerFormValues;

export interface PayrollRecord {
  id: string;
  employeId: string;
  employeNom: string;
  employePrenom: string;
  fonction: string;
  mois: string;
  salaireBase: number;
  typeSalaire: "fixe" | "variable";
  nombreSeances?: number;
  tauxParSeance?: number;
  nombreJoursSemaine?: number;
  tauxJourSemaine?: number;
  nombreJoursWeekend?: number;
  tauxJourWeekend?: number;
  bonus: number;
  deductions: number;
  prelevementPourcentage?: number;
  prelevementMontant?: number;
  prelevementAvance?: number;
  prelevementSnowizz?: number;
  ajustement?: number;
  taxeIRI?: number;
  taxeCFGDCT?: number;
  taxeCAS?: number;
  taxeFDU?: number;
  taxeONA?: number;
  prelevementType?: "taxe" | "credit" | "avance" | "pret";
  vacancesPayees: number;
  congeSansSolde: number;
  netAPayer: number;
  cumulPaiements: number;
  devise?: "US" | "HTG";
  statut: "paye" | "en_attente" | "annule";
  datePaiement?: string;
  modePaiement: "virement" | "especes" | "chèque" | "mobile";
  notes?: string;
  pieceJointe?: string;
}

export interface SiteMessage {
  id: string;
  type_message: "inscription_joueur" | "devenir_fan" | "stagiaire" | "contact_general" | "detection";
  statut: "nouveau" | "lu" | "archive" | "inscrit" | "refuse";
  contact_nom: string;
  contact_email: string;
  contact_telephone?: string;
  sujet?: string;
  contenu?: string;
  reference_id?: string; // ID from specific tables
  created_at: string;
  metadata?: any;
}

// --- AQUA SPACE (Club de Natation) ---
export type AquaSpaceNiveau = "Apprentissage" | "Perfectionnement" | "Nage libre" | "Aqua gym";

export interface AquaSpaceMember {
  id: string;
  matricule: string;
  etudiantId?: string | number | null; // Lien optionnel si joueur FC Toro
  nom: string;
  prenom: string;
  dateNaissance: string;
  sexe: "Féminin" | "Masculin";
  adresse: string;
  photoUrl?: string;
  niveau: AquaSpaceNiveau;
  statut: "actif" | "inactif" | "en_attente";
  dateInscription: string;

  // Parent / Personne Responsable
  parentNom: string;
  parentPrenom: string;
  parentEmail: string;
  parentTelephone: string;
  parentAdresse: string;

  // Contact d'urgence
  urgenceLien: string;
  urgenceNom: string;
  urgencePrenom: string;
  urgenceTelephone: string;
  urgenceEmail: string;

  // Fiche Médicale & Préventive
  maladies: string[]; // ["Asthme", "Diabète", "Épilepsie"]
  autreMaladie?: string;
  allergies?: string;
  priseMedicaments: boolean;
  medicamentsDetails?: string;
  autoAdministrationMedicaments: boolean;
  blessuresAnterieures?: string;

  // Paiement & Autorisations
  modePaiementSouhaite?: "Cash/chèque" | "Carte bancaire" | "Transfert bancaire";
  autorisationPhotos: boolean;
  absenceContreIndication: boolean;
  autorisationUrgence: boolean;
  notes?: string;

  // Champs calculés pour la vue
  cotisationStatut?: "paid" | "pending" | "late";
  dernierPaiementDate?: string;
  montantTotalPaye?: number;
}

export interface AquaSpacePayment {
  id: string;
  memberId: string;
  etudiantId?: string | number | null;
  nomMembre: string;
  matricule: string;
  montant: number;
  devise: "US" | "HTG";
  periode: string; // Ex: "Septembre 2026", "Session Automne 2026"
  typePaiement: "Cotisation" | "Inscription" | "Session" | "Autre";
  methode: "especes" | "virement" | "carte" | "cheque" | "mobile";
  statut: "paid" | "pending";
  datePaiement: string;
  remarque?: string;
  recuNumero?: string;
}

