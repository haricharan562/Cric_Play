import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

import { summarize } from "./analytics";
import { replay, statusOf } from "./replay";
import type { LocalMatch } from "./store";
import {
  defaultConfig,
  teamColors,
  type Config,
  type ExtraKind,
  type MatchEvent,
  type Player,
  type Team,
  type Teams,
  type WicketKind,
} from "./types";

const WICKET_KINDS: ReadonlySet<string> = new Set([
  "bowled",
  "caught",
  "lbw",
  "runout",
  "stumped",
  "hitwicket",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Recursively strip undefined properties before storing JSON in Supabase. */
function stripUndefinedValue(value: unknown): Json {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedValue(item));
  }
  if (isRecord(value)) {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefinedValue(v);
      }
    }
    return out;
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error("Match data contains a value that cannot be stored in Supabase.");
}

function toIsoString(value: unknown): string {
  if (typeof value === "string") return value;
  return new Date().toISOString();
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function strOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function isWicketKind(value: string): value is WicketKind {
  return WICKET_KINDS.has(value);
}

function parseExtraKind(value: unknown): ExtraKind | undefined {
  if (value === "wd" || value === "nb" || value === "b" || value === "lb") return value;
  // Recover matches written when wide was mistakenly serialized as "w".
  if (value === "w") return "wd";
  return undefined;
}

function parseConfig(raw: unknown): Config {
  if (!isRecord(raw)) return { ...defaultConfig };
  return {
    overs: Math.max(1, numOr(raw["overs"], defaultConfig.overs)),
    playersPerTeam: Math.max(2, numOr(raw["playersPerTeam"], defaultConfig.playersPerTeam)),
    wideRuns: Math.max(0, numOr(raw["wideRuns"], defaultConfig.wideRuns)),
    wideEvery: Math.max(1, numOr(raw["wideEvery"], defaultConfig.wideEvery)),
    wideCountPerOver: boolOr(raw["wideCountPerOver"], defaultConfig.wideCountPerOver),
    noBallRuns: Math.max(0, numOr(raw["noBallRuns"], defaultConfig.noBallRuns)),
    freeHit: boolOr(raw["freeHit"], defaultConfig.freeHit),
    byes: boolOr(raw["byes"], defaultConfig.byes),
    legByes: boolOr(raw["legByes"], defaultConfig.legByes),
    lbw: boolOr(raw["lbw"], defaultConfig.lbw),
    lastManStands: boolOr(raw["lastManStands"], defaultConfig.lastManStands),
    powerplayOvers: Math.max(0, numOr(raw["powerplayOvers"], defaultConfig.powerplayOvers)),
    bowlerCount: Math.max(0, numOr(raw["bowlerCount"], 0)),
    maxOversPerBowler: Math.max(0, numOr(raw["maxOversPerBowler"], 0)),
    topBowlersCount: Math.max(0, numOr(raw["topBowlersCount"], 0)),
    otherMaxOversPerBowler: Math.max(0, numOr(raw["otherMaxOversPerBowler"], 0)),
  };
}

function parsePlayer(raw: unknown): Player | null {
  if (!isRecord(raw)) return null;
  const id = strOr(raw["id"], "");
  const name = strOr(raw["name"], "");
  if (!id || !name) return null;
  const role = raw["role"] === "c" || raw["role"] === "vc" ? raw["role"] : undefined;
  const sub =
    typeof raw["sub"] === "boolean"
      ? raw["sub"]
      : typeof raw["inXI"] === "boolean"
        ? !raw["inXI"]
        : false;
  return {
    id,
    name,
    sub,
    ...(role ? { role } : {}),
  };
}

function parseTeam(raw: unknown, fallbackName: string, fallbackColor: string): Team {
  if (!isRecord(raw)) {
    return { name: fallbackName, color: fallbackColor, players: [] };
  }
  const players: Player[] = [];
  if (Array.isArray(raw["players"])) {
    for (const item of raw["players"]) {
      const parsed = parsePlayer(item);
      if (parsed) players.push(parsed);
    }
  }
  return {
    name: strOr(raw["name"], fallbackName),
    color: strOr(raw["color"], fallbackColor),
    players,
  };
}

function parseTeams(raw: unknown): Teams | null {
  if (!isRecord(raw)) return null;
  return {
    a: parseTeam(raw["a"], "Team A", teamColors[0]),
    b: parseTeam(raw["b"], "Team B", teamColors[1]),
  };
}

function parseEvents(raw: unknown): MatchEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: MatchEvent[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item["t"] !== "string") continue;
    const t = item["t"];
    const at = typeof item["at"] === "string" ? item["at"] : undefined;
    const stamp = at ? { at } : {};
    if (t === "innings" && (item["batting"] === "a" || item["batting"] === "b")) {
      const tossRaw = isRecord(item["toss"]) ? item["toss"] : null;
      const toss =
        tossRaw &&
        (tossRaw["winner"] === "a" || tossRaw["winner"] === "b") &&
        (tossRaw["choice"] === "bat" || tossRaw["choice"] === "bowl")
          ? { winner: tossRaw["winner"], choice: tossRaw["choice"] }
          : undefined;
      out.push({
        t: "innings",
        batting: item["batting"],
        striker: strOr(item["striker"], ""),
        nonStriker: typeof item["nonStriker"] === "string" ? item["nonStriker"] : null,
        bowler: strOr(item["bowler"], ""),
        ...(toss ? { toss } : {}),
        ...stamp,
      });
    } else if (t === "ball") {
      const extra = parseExtraKind(item["extra"]);
      const wicketRaw = isRecord(item["wicket"]) ? item["wicket"] : null;
      const rawKind = wicketRaw && typeof wicketRaw["kind"] === "string" ? wicketRaw["kind"] : "";
      const wicket =
        wicketRaw && isWicketKind(rawKind) && typeof wicketRaw["out"] === "string"
          ? { kind: rawKind, out: wicketRaw["out"] }
          : undefined;
      out.push({
        t: "ball",
        runs: numOr(item["runs"], 0),
        ...(extra ? { extra } : {}),
        ...(wicket ? { wicket } : {}),
        ...stamp,
      });
    } else if (t === "batter" && typeof item["id"] === "string") {
      out.push({ t: "batter", id: item["id"], ...stamp });
    } else if (t === "bowler" && typeof item["id"] === "string") {
      out.push({ t: "bowler", id: item["id"], ...stamp });
    } else if (t === "retire" && typeof item["id"] === "string") {
      out.push({ t: "retire", id: item["id"], ...stamp });
    } else if (t === "replace" && typeof item["from"] === "string" && typeof item["to"] === "string") {
      out.push({ t: "replace", from: item["from"], to: item["to"], ...stamp });
    } else if (t === "swap") {
      out.push({ t: "swap", ...stamp });
    } else if (t === "end") {
      out.push({ t: "end", ...stamp });
    }
  }
  return out;
}

type MatchRow = Database["public"]["Tables"]["matches"]["Row"];

function rowToMatch(data: MatchRow): LocalMatch | null {
  if (
    typeof data.code !== "string" ||
    typeof data.title !== "string" ||
    typeof data.tournament !== "string"
  ) {
    return null;
  }
  const teams = parseTeams(data.teams);
  if (!teams) return null;

  const config = parseConfig(data.config);
  const events = parseEvents(data.events);
  // Always recompute state/summary from events so legacy or partial docs can never crash MatchCard.
  const state = replay(config, teams, events);
  const summary = summarize(state, config, teams);

  return {
    id: data.id,
    code: data.code,
    tournament: data.tournament,
    title: data.title,
    status: statusOf(state),
    config,
    teams,
    events,
    summary,
    isOwner: true,
    version: typeof data.version === "number" ? data.version : 1,
    createdAt: toIsoString(data.created_at),
    updatedAt: toIsoString(data.updated_at),
  };
}

export function subscribeCloudMatches(
  uid: string,
  onMatches: (matches: LocalMatch[]) => void,
  onError?: (err: Error) => void,
): () => void {
  let stopped = false;
  const refresh = async () => {
    if (stopped) return;
    const { data, error } = await supabase
      .from("matches")
      .select("*")
      .eq("owner_id", uid)
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) {
      onError?.(error);
      return;
    }
    const next = data.flatMap((row) => {
      const parsed = rowToMatch(row);
      return parsed ? [parsed] : [];
    });
    onMatches(next);
  };

  void refresh();
  const interval = window.setInterval(() => void refresh(), 10_000);

  return () => {
    stopped = true;
    window.clearInterval(interval);
  };
}

export async function createCloudMatch(uid: string, match: LocalMatch): Promise<void> {
  const { error } = await supabase.from("matches").insert({
    id: match.id,
    owner_id: uid,
    code: match.code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10),
    tournament: match.tournament.slice(0, 80),
    title: (match.title.trim() || "Cricket Match").slice(0, 120),
    status: match.status,
    config: stripUndefinedValue(match.config),
    teams: stripUndefinedValue(match.teams),
    events: stripUndefinedValue(match.events),
    summary: stripUndefinedValue(match.summary),
    version: Math.max(1, match.version),
  });
  if (error) throw error;
}

export async function updateCloudMatch(uid: string, match: LocalMatch): Promise<void> {
  const { error } = await supabase
    .from("matches")
    .update({
      tournament: match.tournament.slice(0, 80),
      title: (match.title.trim() || "Cricket Match").slice(0, 120),
      status: match.status,
      config: stripUndefinedValue(match.config),
      teams: stripUndefinedValue(match.teams),
      events: stripUndefinedValue(match.events),
      summary: stripUndefinedValue(match.summary),
      version: Math.max(1, match.version),
      updated_at: new Date().toISOString(),
    })
    .eq("id", match.id)
    .eq("owner_id", uid);
  if (error) throw error;
}

export async function deleteCloudMatch(matchId: string): Promise<void> {
  const { error } = await supabase.from("matches").delete().eq("id", matchId);
  if (error) throw error;
}
