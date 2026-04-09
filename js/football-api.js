// js/football-api.js — API-Football integration
// Docs: https://www.api-football.com/documentation-v3

const API_KEY = "7b3c8161dee629952277cbcfdcd17e5c";
const BASE_URL = "https://v3.football.api-sports.io";

// League IDs on API-Football
export const LEAGUES = {
  brasileirao_a: {
    id: 71,
    name: "Brasileirão Série A",
    flag: "🇧🇷",
    season: 2025,
  },
  brasileirao_b: {
    id: 72,
    name: "Brasileirão Série B",
    flag: "🇧🇷",
    season: 2025,
  },
  copa_brasil: { id: 73, name: "Copa do Brasil", flag: "🇧🇷", season: 2025 },
  copa_mundo: { id: 1, name: "Copa do Mundo", flag: "🌍", season: 2026 },
  libertadores: { id: 13, name: "Libertadores", flag: "🌎", season: 2025 },
  amistosos: { id: 10, name: "Amistosos", flag: "🤝", season: 2025 },
};

async function apiFetch(endpoint, params = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), {
    headers: {
      "x-apisports-key": API_KEY,
    },
  });

  if (!res.ok) throw new Error(`API error ${res.status}`);
  const data = await res.json();
  return data.response ?? [];
}

// ---- Fetch live games from a league ----
export async function getLiveGames(leagueId) {
  try {
    return await apiFetch("/fixtures", { live: "all", league: leagueId });
  } catch {
    return [];
  }
}

// ---- Fetch upcoming fixtures for a league + season ----
export async function getUpcomingFixtures(leagueId, season, next = 10) {
  try {
    return await apiFetch("/fixtures", { league: leagueId, season, next });
  } catch {
    return [];
  }
}

// ---- Fetch fixtures in the next 7 days (date range) ----
export async function getNext7DaysFixtures(leagueId, season) {
  try {
    const now = new Date();
    const from = now.toISOString().slice(0, 10);
    const to7 = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const to = to7.toISOString().slice(0, 10);
    const results = await apiFetch("/fixtures", {
      league: leagueId,
      season,
      from,
      to,
      status: "NS-TBD-PST",
    });
    // Sort by date ascending
    return results.sort(
      (a, b) => new Date(a.fixture.date) - new Date(b.fixture.date),
    );
  } catch {
    return [];
  }
}

// ---- Fetch recent results ----
export async function getRecentFixtures(leagueId, season, last = 10) {
  try {
    return await apiFetch("/fixtures", { league: leagueId, season, last });
  } catch {
    return [];
  }
}

// ---- Fetch ALL fixtures for a league (live + today + upcoming) ----
export async function getAllFixturesForLeague(league) {
  const results = { live: [], upcoming: [], recent: [] };

  // Try live first
  const live = await getLiveGames(league.id);
  results.live = live;

  // Upcoming — use 7-day date range for better coverage
  let upcoming = await getNext7DaysFixtures(league.id, league.season);
  // Fallback to "next N" if date range returns nothing
  if (!upcoming.length) {
    upcoming = await getUpcomingFixtures(league.id, league.season, 10);
  }
  results.upcoming = upcoming;

  // Recent
  const recent = await getRecentFixtures(league.id, league.season, 5);
  results.recent = recent;

  return results;
}

// ---- Parse a fixture into a clean object ----
export function parseFixture(fix) {
  const f = fix.fixture;
  const teams = fix.teams;
  const goals = fix.goals;
  const league = fix.league;
  const score = fix.score;

  const statusCode = f.status?.short ?? "NS";
  const elapsed = f.status?.elapsed ?? null;

  const isLive = ["1H", "HT", "2H", "ET", "BT", "P", "LIVE"].includes(
    statusCode,
  );
  const isFinished = ["FT", "AET", "PEN"].includes(statusCode);
  const isScheduled = ["NS", "TBD"].includes(statusCode);

  return {
    id: f.id,
    date: f.date,
    statusCode,
    elapsed,
    isLive,
    isFinished,
    isScheduled,
    homeTeam: {
      id: teams.home.id,
      name: teams.home.name,
      logo: teams.home.logo,
      winner: teams.home.winner,
    },
    awayTeam: {
      id: teams.away.id,
      name: teams.away.name,
      logo: teams.away.logo,
      winner: teams.away.winner,
    },
    homeGoals: goals.home ?? 0,
    awayGoals: goals.away ?? 0,
    leagueName: league.name,
    leagueCountry: league.country,
    leagueLogo: league.logo,
    leagueRound: league.round,
  };
}

// ---- Generate odds from context ----
export function generateOdds(fix) {
  // Simple model based on home advantage + score differential
  const homeDiff = (fix.homeGoals ?? 0) - (fix.awayGoals ?? 0);
  const elapsed = fix.elapsed ?? 0;
  const timeWeight = Math.min(1, elapsed / 90);

  // Home probability: slightly favored + score adjusts it
  let pH = 0.42 + homeDiff * 0.07 + timeWeight * homeDiff * 0.05;
  let pA = 0.3 - homeDiff * 0.05;
  let pD = 1 - pH - pA;

  // Clamp
  pH = Math.max(0.08, Math.min(0.88, pH));
  pA = Math.max(0.08, Math.min(0.88, pA));
  pD = Math.max(0.05, Math.min(0.5, pD));

  // Normalize
  const total = pH + pA + pD;
  pH /= total;
  pA /= total;
  pD /= total;

  // Convert to decimal odds with a small margin (8%)
  const margin = 0.92;
  const oddH = +(margin / pH + (Math.random() * 0.1 - 0.05)).toFixed(2);
  const oddA = +(margin / pA + (Math.random() * 0.1 - 0.05)).toFixed(2);
  const oddD = +(margin / pD + (Math.random() * 0.1 - 0.05)).toFixed(2);

  return {
    home: { odd: Math.max(1.1, oddH), prob: pH },
    draw: { odd: Math.max(1.1, oddD), prob: pD },
    away: { odd: Math.max(1.1, oddA), prob: pA },
  };
}

// ---- Format date/time from ISO ----
export function formatKickoff(isoDate) {
  const d = new Date(isoDate);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
