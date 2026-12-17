import "server-only";

// Fonctionnalités activables par variable d'environnement (lue à chaque requête).
// Incentives : masqués tant que les règles de calcul ne sont pas fixées. Données et modèle conservés.
export const incentivesEnabled = () => process.env.FEATURE_INCENTIVES === "true";
