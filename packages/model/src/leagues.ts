export type SoccerLeague = "epl" | "laliga" | "seriea" | "bundesliga" | "ligue1" | "ucl";
export type Sport = "nba" | "nfl" | SoccerLeague;

export interface League {
  /** Sport code stored in ScoreFeed game accounts. */
  code: number;
  label: string;
  region: string;
  soccer: boolean;
  /** Path under site.api.espn.com/apis/site/v2/sports/. */
  espn: string;
  /** Path under cbssports.com/. */
  cbs: string;
}

export const LEAGUES: Record<Sport, League> = {
  nba: { code: 0, label: "NBA", region: "USA", soccer: false, espn: "basketball/nba", cbs: "nba" },
  nfl: { code: 1, label: "NFL", region: "USA", soccer: false, espn: "football/nfl", cbs: "nfl" },
  epl: { code: 2, label: "Premier League", region: "England", soccer: true, espn: "soccer/eng.1", cbs: "soccer/premier-league" },
  laliga: { code: 3, label: "La Liga", region: "Spain", soccer: true, espn: "soccer/esp.1", cbs: "soccer/la-liga" },
  seriea: { code: 4, label: "Serie A", region: "Italy", soccer: true, espn: "soccer/ita.1", cbs: "soccer/serie-a" },
  bundesliga: { code: 5, label: "Bundesliga", region: "Germany", soccer: true, espn: "soccer/ger.1", cbs: "soccer/bundesliga" },
  ligue1: { code: 6, label: "Ligue 1", region: "France", soccer: true, espn: "soccer/fra.1", cbs: "soccer/ligue-1" },
  ucl: { code: 7, label: "Champions League", region: "Europe", soccer: true, espn: "soccer/uefa.champions", cbs: "soccer/champions-league" },
};

export const ALL_SPORTS = Object.keys(LEAGUES) as Sport[];
export const SOCCER_SPORTS = ALL_SPORTS.filter((s) => LEAGUES[s].soccer);

export const isSport = (s: string): s is Sport => Object.hasOwn(LEAGUES, s);
export const isSoccer = (s: Sport): boolean => LEAGUES[s].soccer;
export const sportFromCode = (code: number): Sport => ALL_SPORTS.find((s) => LEAGUES[s].code === code) ?? "nba";
/** Basketball always plays on until someone wins. */
export const canTie = (s: Sport): boolean => s !== "nba";
