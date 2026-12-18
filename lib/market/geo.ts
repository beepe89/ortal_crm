// Department of a job location (WO-007 mission grouping and directory search). Offline and approximate:
// "69 - LYON 03" (France Travail), "Lyon, Rhône" (Adzuna), a city or department name in free text.
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// main cities and business districts, then department names (folded)
const PLACES: [string, string][] = [
  ["paris", "75"], ["la defense", "92"], ["courbevoie", "92"], ["puteaux", "92"], ["nanterre", "92"], ["boulogne-billancourt", "92"], ["issy-les-moulineaux", "92"],
  ["levallois", "92"], ["rueil-malmaison", "92"], ["saint-denis", "93"], ["montreuil", "93"], ["massy", "91"], ["evry", "91"], ["lisses", "91"], ["saclay", "91"],
  ["versailles", "78"], ["guyancourt", "78"], ["velizy", "78"], ["cergy", "95"], ["creteil", "94"], ["ivry", "94"], ["marne-la-vallee", "77"],
  ["lyon", "69"], ["villeurbanne", "69"], ["saint-priest", "69"], ["venissieux", "69"], ["marseille", "13"], ["aix-en-provence", "13"], ["toulouse", "31"], ["blagnac", "31"],
  ["bordeaux", "33"], ["merignac", "33"], ["nantes", "44"], ["saint-nazaire", "44"], ["lille", "59"], ["roubaix", "59"], ["villeneuve-d'ascq", "59"], ["strasbourg", "67"],
  ["rennes", "35"], ["grenoble", "38"], ["nice", "06"], ["sophia-antipolis", "06"], ["montpellier", "34"], ["clermont-ferrand", "63"], ["rouen", "76"], ["le havre", "76"],
  ["orleans", "45"], ["tours", "37"], ["dijon", "21"], ["reims", "51"], ["metz", "57"], ["nancy", "54"], ["compiegne", "60"], ["amiens", "80"], ["caen", "14"],
  ["angers", "49"], ["le mans", "72"], ["poitiers", "86"], ["niort", "79"], ["limoges", "87"], ["pau", "64"], ["bayonne", "64"], ["annecy", "74"], ["chambery", "73"],
  ["saint-etienne", "42"], ["valence", "26"], ["avignon", "84"], ["toulon", "83"], ["brest", "29"], ["besancon", "25"], ["mulhouse", "68"], ["colmar", "68"],
  ["rhone", "69"], ["bouches-du-rhone", "13"], ["haute-garonne", "31"], ["gironde", "33"], ["loire-atlantique", "44"], ["nord", "59"], ["bas-rhin", "67"], ["haut-rhin", "68"],
  ["ille-et-vilaine", "35"], ["isere", "38"], ["alpes-maritimes", "06"], ["herault", "34"], ["puy-de-dome", "63"], ["seine-maritime", "76"], ["loiret", "45"],
  ["indre-et-loire", "37"], ["cote-d'or", "21"], ["marne", "51"], ["moselle", "57"], ["oise", "60"], ["hauts-de-seine", "92"], ["seine-saint-denis", "93"],
  ["val-de-marne", "94"], ["essonne", "91"], ["yvelines", "78"], ["val-d'oise", "95"], ["seine-et-marne", "77"], ["deux-sevres", "79"], ["vienne", "86"],
];
const SORTED = [...PLACES].sort((a, b) => b[0].length - a[0].length);

/** Two-character department ("69", "2A", "975"…) or null when unknown. */
export function departmentOf(location: string | null | undefined): string | null {
  if (!location) return null;
  const code = /^\s*(\d{2,3}|2[AB])\s*-/.exec(location);
  if (code) return code[1];
  const postal = /\b(\d{5})\b/.exec(location);
  if (postal) return postal[1].startsWith("97") ? postal[1].slice(0, 3) : postal[1].slice(0, 2);
  const f = ` ${fold(location).replace(/[(),]/g, " ").replace(/\s+/g, " ")} `;
  for (const [name, dep] of SORTED) if (f.includes(` ${name} `) || f.includes(` ${name}-`) || f.includes(`-${name} `)) return dep;
  // "8ème Arrondissement" (Adzuna, Paris)
  if (/\b\d{1,2}(?:e|er|eme|ème) arrondissement\b/i.test(location)) return "75";
  return null;
}
