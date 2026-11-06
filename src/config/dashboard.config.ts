export type DashboardWidgetKey =
  | "kpiMembers"
  | "kpiRevenue"
  | "kpiLatePayments"
  | "kpiUpcomingEvents"
  | "chartPayments"
  | "tablePlayers"
  | "alerts";

export type PlayerColumnKey =
  | "avatarNom"
  | "poste"
  | "sexe"
  | "statut"
  | "categorie"
  | "cotisation"
  | "montant"
  | "dernierPaiement"
  | "saison"
  | "programme"
  | "matchsJoues"
  | "actions";

export const DEFAULT_CATEGORIES = [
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

export interface FootballPositionOption {
  value: string;
  label: string;
}

export interface FootballPositionGroup {
  group: string;
  options: FootballPositionOption[];
}

export const FOOTBALL_POSITIONS: FootballPositionGroup[] = [
  {
    group: "Gardiens de but",
    options: [
      { value: "Gardien de but", label: "Gardien de but" },
      { value: "Gardien", label: "Gardien" },
    ],
  },
  {
    group: "Défenseurs",
    options: [
      { value: "Défenseur central", label: "Défenseur central (DC)" },
      { value: "Défenseur central gauche", label: "Défenseur central gauche (DCG)" },
      { value: "Défenseur central droit", label: "Défenseur central droit (DCD)" },
      { value: "Latéral gauche", label: "Latéral gauche (DG)" },
      { value: "Latéral droit", label: "Latéral droit (DD)" },
      { value: "Piston gauche", label: "Piston gauche (DLG)" },
      { value: "Piston droit", label: "Piston droit (DLD)" },
      { value: "Défenseur", label: "Défenseur (Polyvalent)" },
    ],
  },
  {
    group: "Milieux de terrain",
    options: [
      { value: "Milieu", label: "Milieu (Polyvalent)" },
      { value: "Milieu défensif", label: "Milieu défensif / Sentinelle (N°6)" },
      { value: "Milieu central", label: "Milieu central / Relayeur (N°8)" },
      { value: "Milieu offensif", label: "Milieu offensif / Meneur (N°10)" },
      { value: "Milieu gauche", label: "Milieu gauche (MG)" },
      { value: "Milieu droit", label: "Milieu droit (MD)" },
      { value: "Milieu de terrain", label: "Milieu de terrain (Polyvalent)" },
    ],
  },
  {
    group: "Attaquants",
    options: [
      { value: "Avant-centre", label: "Avant-centre / Buteur (N°9)" },
      { value: "Deuxième attaquant", label: "Deuxième attaquant / Soutien (N°9.5)" },
      { value: "Ailier gauche", label: "Ailier gauche (AG)" },
      { value: "Ailier droit", label: "Ailier droit (AD)" },
      { value: "Attaquant", label: "Attaquant (Polyvalent)" },
    ],
  },
  {
    group: "Formation / Polyvalent",
    options: [
      { value: "Joueur", label: "Joueur (Non spécifié)" },
    ],
  },
];

export const ALL_POSTE_VALUES = FOOTBALL_POSITIONS.flatMap(g => g.options.map(o => o.value));

export interface DashboardWidgetConfig {
  key: DashboardWidgetKey;
  label: string;
  enabled: boolean;
}

export interface PlayerColumnConfig {
  key: PlayerColumnKey;
  label: string;
  enabled: boolean;
}

export interface DashboardConfig {
  widgets: DashboardWidgetConfig[];
  playerColumns: PlayerColumnConfig[];
}

export const DASHBOARD_CONFIG_STORAGE_KEY = "club-dashboard-config-v1";

const defaultWidgets: DashboardWidgetConfig[] = [
  { key: "kpiMembers", label: "KPI: Joueurs actifs", enabled: true },
  { key: "kpiRevenue", label: "KPI: Paiements du mois", enabled: true },
  { key: "kpiLatePayments", label: "KPI: Paiements en retard", enabled: true },
  {
    key: "kpiUpcomingEvents",
    label: "KPI: Evenements a venir",
    enabled: true,
  },
  { key: "chartPayments", label: "Graphique: Paiements mensuels", enabled: true },
  { key: "tablePlayers", label: "Table: Derniers joueurs inscrits", enabled: true },
  { key: "alerts", label: "Bloc: Alertes", enabled: true },
];

const defaultPlayerColumns: PlayerColumnConfig[] = [
  { key: "avatarNom", label: "Avatar + Nom", enabled: true },
  { key: "poste", label: "Poste", enabled: true },
  { key: "sexe", label: "Sexe", enabled: true },
  { key: "statut", label: "Statut", enabled: true },
  { key: "categorie", label: "Categorie", enabled: true },
  { key: "cotisation", label: "Cotisation", enabled: true },
  { key: "montant", label: "Montant", enabled: true },
  { key: "dernierPaiement", label: "Dernier paiement", enabled: true },
  { key: "saison", label: "Saison", enabled: true },
  { key: "programme", label: "Programme", enabled: true },
  { key: "matchsJoues", label: "Matchs joués", enabled: false },
  { key: "actions", label: "Actions", enabled: true },
];

export const createDefaultDashboardConfig = (): DashboardConfig => ({
  widgets: defaultWidgets.map((widget) => ({ ...widget })),
  playerColumns: defaultPlayerColumns.map((column) => ({ ...column })),
});

const widgetKeys: DashboardWidgetKey[] = defaultWidgets.map((widget) => widget.key);
const playerColumnKeys: PlayerColumnKey[] = defaultPlayerColumns.map(
  (column) => column.key,
);

const isWidgetKey = (value: string): value is DashboardWidgetKey =>
  widgetKeys.includes(value as DashboardWidgetKey);

const isPlayerColumnKey = (value: string): value is PlayerColumnKey =>
  playerColumnKeys.includes(value as PlayerColumnKey);

export const mergeDashboardConfig = (
  input: Partial<DashboardConfig> | null | undefined,
): DashboardConfig => {
  const nextConfig = createDefaultDashboardConfig();

  if (!input) {
    return nextConfig;
  }

  if (Array.isArray(input.widgets)) {
    const overrides = new Map<DashboardWidgetKey, boolean>();
    input.widgets.forEach((widget) => {
      if (widget && isWidgetKey(widget.key)) {
        overrides.set(widget.key, Boolean(widget.enabled));
      }
    });
    nextConfig.widgets = nextConfig.widgets.map((widget) =>
      overrides.has(widget.key)
        ? { ...widget, enabled: overrides.get(widget.key) ?? widget.enabled }
        : widget,
    );
  }

  if (Array.isArray(input.playerColumns)) {
    const overrides = new Map<PlayerColumnKey, boolean>();
    input.playerColumns.forEach((column) => {
      if (column && isPlayerColumnKey(column.key)) {
        overrides.set(column.key, Boolean(column.enabled));
      }
    });
    nextConfig.playerColumns = nextConfig.playerColumns.map((column) =>
      overrides.has(column.key)
        ? { ...column, enabled: overrides.get(column.key) ?? column.enabled }
        : column,
    );
  }

  return nextConfig;
};
