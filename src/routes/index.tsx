import { createFileRoute } from "@tanstack/react-router";
import type { User } from "@supabase/supabase-js";
import { Lock, LogIn, Moon, Plus, QrCode, Search, Sun, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AppErrorBoundary } from "@/components/cricket/AppErrorBoundary";
import { JoinMatchDialog } from "@/components/cricket/JoinMatchDialog";
import { MatchCard } from "@/components/cricket/MatchCard";
import { MatchRoom } from "@/components/cricket/MatchRoom";
import { CreateMatchForm } from "@/components/cricket/MatchSetup";
import { ProfileScreen, UserAvatar } from "@/components/cricket/ProfileScreen";
import { SignInScreen } from "@/components/cricket/SignInScreen";
import { SplashIntro } from "@/components/cricket/SplashIntro";
import { Chip, OverStrip, SectionTitle, Wordmark } from "@/components/cricket/parts";
import {
  createCloudMatch,
  deleteCloudMatch,
  subscribeCloudMatches,
  updateCloudMatch,
} from "@/lib/cricket/cloud";
import {
  buildMatch,
  loadMatches,
  loadTheme,
  saveTheme,
  subscribeMatches,
  type LocalMatch,
} from "@/lib/cricket/store";
import type { Config, Teams } from "@/lib/cricket/types";
import {
  ensureSupabaseUserProfile,
  fallbackSupabaseUserProfile,
  signInWithSupabaseGoogle,
  signOutSupabase,
  updateSupabaseUserDisplayName,
  type UserProfileDoc,
} from "@/lib/supabase-auth";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  component: Index,
});

type Filter = "all" | "live" | "upcoming" | "completed";
type Screen = "home" | "create" | "match" | "profile";

const GUEST_KEY = "cricplay.guest.v1";

function readGuestFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(GUEST_KEY) === "1";
  } catch {
    return false;
  }
}

function writeGuestFlag(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (value) window.sessionStorage.setItem(GUEST_KEY, "1");
    else window.sessionStorage.removeItem(GUEST_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function Index() {
  const [authReady, setAuthReady] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [guestMode, setGuestMode] = useState(false);

  const [matches, setMatches] = useState<LocalMatch[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [screen, setScreen] = useState<Screen>("home");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [initialRoomView, setInitialRoomView] = useState<"room" | "score">("room");
  const [filter, setFilter] = useState<Filter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  // Load saved theme and guest flag on mount, then subscribe to Supabase Auth.
  useEffect(() => {
    const savedTheme = loadTheme();
    setTheme(savedTheme);
    document.documentElement.classList.toggle("dark", savedTheme === "dark");
    setGuestMode(readGuestFlag());

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (nextUser) {
        setGuestMode(false);
        writeGuestFlag(false);
        void ensureSupabaseUserProfile(nextUser)
          .then((docData) => {
            setProfile(docData);
          })
          .catch(() => {
            setProfile(fallbackSupabaseUserProfile(nextUser));
          });
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Sync matches from Supabase when signed in, or from localStorage when in guest mode.
  const uid = user?.id ?? null;
  useEffect(() => {
    if (!authReady) return;
    if (uid) {
      setHydrated(false);
      return subscribeCloudMatches(
        uid,
        (cloudMatches) => {
          setMatches(cloudMatches);
          setHydrated(true);
        },
        () => {
          setHydrated(true);
          showNotice("Couldn't sync matches from your account");
        },
      );
    }
    if (guestMode) {
      setMatches(loadMatches());
      setHydrated(true);
      return subscribeMatches(() => {
        setMatches(loadMatches());
      });
    }
    setMatches([]);
    setHydrated(true);
    return undefined;
  }, [authReady, uid, guestMode, showNotice]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    saveTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  const handleIntroDone = useCallback(() => {
    setIntroDone(true);
  }, []);

  const handleGuestSignIn = async () => {
    try {
      await signInWithSupabaseGoogle();
    } catch {
      showNotice("Sign-in didn't go through. Please try again.");
    }
  };

  const handleCreate = (input: { tournament: string; title: string; teams: Teams; config: Config }) => {
    if (!user) {
      showNotice("Please sign in with Google to create a match room");
      return;
    }
    const existingCodes = new Set(matches.map((m) => m.code));
    const created = buildMatch({ ...input, existingCodes });
    setMatches((prev) => [created, ...prev]);
    void createCloudMatch(user.id, created).catch(() => {
      showNotice("Couldn't save match to cloud");
    });
    setInitialRoomView("room");
    setActiveId(created.id);
    setScreen("match");
    showNotice(`Match room ${created.code} created`);
  };

  const handleRematch = (input: { tournament: string; title: string; teams: Teams; config: Config }) => {
    if (!user) {
      showNotice("Please sign in with Google to start a rematch");
      return;
    }
    const existingCodes = new Set(matches.map((m) => m.code));
    const created = buildMatch({ ...input, existingCodes });
    setMatches((prev) => [created, ...prev]);
    void createCloudMatch(user.id, created).catch(() => {
      showNotice("Couldn't save rematch to cloud");
    });
    setInitialRoomView("score");
    setActiveId(created.id);
    setScreen("match");
    showNotice(`Rematch created · Room ${created.code}`);
  };

  const handleUpdate = (updated: LocalMatch) => {
    if (!user) {
      showNotice("Sign in with Google to update or score a match");
      return;
    }
    setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    void updateCloudMatch(user.id, updated).catch((error: unknown) => {
      console.error("Supabase match sync failed:", error);
      showNotice("Couldn't sync latest update");
    });
  };

  const handleDelete = (id: string) => {
    if (!user) {
      showNotice("Sign in with Google to delete a match");
      return;
    }
    setMatches((prev) => prev.filter((m) => m.id !== id));
    void deleteCloudMatch(id).catch(() => {
      showNotice("Couldn't delete match from cloud");
    });
    setActiveId(null);
    setScreen("home");
    showNotice("Match deleted");
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.replace(/\s+/g, "").toUpperCase();
    const found = matches.find((m) => m.code.toUpperCase() === cleaned);
    if (!found) {
      setJoinError("No match has that code in your matches. Check it and try again.");
      return;
    }
    setJoinError(null);
    setJoinCode("");
    setJoinOpen(false);
    setInitialRoomView("room");
    setActiveId(found.id);
    setScreen("match");
  };

  const activeMatch = useMemo(() => matches.find((m) => m.id === activeId) ?? null, [matches, activeId]);

  const counts = useMemo(
    () => ({
      all: matches.length,
      live: matches.filter((m) => m.status === "live").length,
      upcoming: matches.filter((m) => m.status === "upcoming").length,
      completed: matches.filter((m) => m.status === "completed").length,
    }),
    [matches],
  );

  const filtered = useMemo(() => {
    const byStatus = filter === "all" ? matches : matches.filter((m) => m.status === filter);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byStatus;
    return byStatus.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.tournament.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.teams.a.name.toLowerCase().includes(q) ||
        m.teams.b.name.toLowerCase().includes(q),
    );
  }, [matches, filter, searchQuery]);

  const liveMatches = useMemo(() => filtered.filter((m) => m.status === "live"), [filtered]);
  const upcomingMatches = useMemo(() => filtered.filter((m) => m.status === "upcoming"), [filtered]);
  const completedMatches = useMemo(() => filtered.filter((m) => m.status === "completed"), [filtered]);

  const displayName =
    profile?.displayName ??
    (user ? fallbackSupabaseUserProfile(user).displayName : guestMode ? "Guest" : "");
  const firstName = displayName ? displayName.split(" ")[0] : "";

  if (!introDone || !authReady) {
    return (
      <AppErrorBoundary>
        <main className="min-h-screen bg-background text-foreground">
          <SplashIntro ready={authReady} onDone={handleIntroDone} />
        </main>
      </AppErrorBoundary>
    );
  }

  if (!user && !guestMode) {
    return (
      <AppErrorBoundary>
        <main className="min-h-screen bg-background text-foreground">
          <SignInScreen
            theme={theme}
            onToggleTheme={toggleTheme}
            onSkip={() => {
              writeGuestFlag(true);
              setGuestMode(true);
              setScreen("home");
            }}
          />
        </main>
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <main className="min-h-screen bg-background text-foreground">
      {screen === "profile" ? (
        <ProfileScreen
          profile={profile}
          isGuest={!user}
          matches={matches}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSaveName={async (nextName) => {
            if (!user) return;
            const saved = await updateSupabaseUserDisplayName(user, nextName);
            setProfile((prev) => (prev ? { ...prev, displayName: saved } : prev));
          }}
          onSignIn={signInWithSupabaseGoogle}
          onSignOut={signOutSupabase}
          onSignedOut={() => {
            writeGuestFlag(false);
            setGuestMode(false);
            setScreen("home");
            setActiveId(null);
          }}
          onBack={() => setScreen("home")}
          onNotify={showNotice}
        />
      ) : screen === "match" && activeMatch ? (
        <MatchRoom
          key={activeMatch.id}
          match={user ? activeMatch : { ...activeMatch, isOwner: false }}
          initialView={initialRoomView}
          onBack={() => {
            setInitialRoomView("room");
            setScreen("home");
            setActiveId(null);
          }}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onRematch={handleRematch}
          onNotify={showNotice}
        />
      ) : screen === "create" ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 pb-16">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-2xl font-bold text-foreground">New match</h1>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setScreen("home")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-foreground hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {user ? (
            <CreateMatchForm onCancel={() => setScreen("home")} onCreate={handleCreate} />
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-2xl bg-card p-6 text-center ring-1 ring-border">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                <Lock className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold text-foreground">Sign in required</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Guest users can follow matches with a room code, but need to sign in with Google to create or score a room.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGuestSignIn}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <LogIn className="h-4 w-4" />
                Sign in with Google
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 pb-28">
          <header className="flex items-center justify-between">
            <Wordmark size="sm" />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-foreground hover:bg-muted"
              >
                {theme === "dark" ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
              </button>
              <button
                type="button"
                onClick={() => setScreen("profile")}
                aria-label="Profile and settings"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-opacity hover:opacity-85"
              >
                <UserAvatar name={displayName || "G"} photoUrl={profile?.photoUrl} size={38} />
              </button>
            </div>
          </header>

          <div>
            <p className="text-xs text-muted-foreground">
              {firstName ? `Hi ${firstName}` : "Score the match. Share the code. Everyone follows live."}
            </p>
            <h1 className="mt-0.5 font-display text-3xl font-bold leading-tight text-foreground">Matches</h1>
          </div>

          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-3.5 py-3 ring-1 ring-border">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                  <Lock className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">Guest mode · View only</p>
                  <p className="text-[11px] text-muted-foreground">
                    Room creation and scoring require signing in with Google.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleGuestSignIn}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
            </div>
          ) : null}

          {matches.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {matches.length > 2 ? (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search team, title, or room code…"
                    aria-label="Search matches"
                    className="min-h-[38px] w-full rounded-xl bg-card pr-3 pl-9 text-xs text-foreground outline-none ring-1 ring-border placeholder:text-muted-foreground focus:ring-primary"
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: `All (${counts.all})` },
                    { id: "live", label: `Live (${counts.live})` },
                    { id: "upcoming", label: `Upcoming (${counts.upcoming})` },
                    { id: "completed", label: `History (${counts.completed})` },
                  ] as const
                ).map((item) => (
                  <Chip
                    key={item.id}
                    label={item.label}
                    selected={filter === item.id}
                    onClick={() => setFilter(item.id)}
                    className="min-h-[30px] px-2.5 text-[11px]"
                  />
                ))}
              </div>
            </div>
          ) : null}

          {!hydrated ? (
            <div className="flex flex-col gap-3">
              <div className="h-36 rounded-2xl bg-card ring-1 ring-border" />
              <div className="h-36 rounded-2xl bg-card ring-1 ring-border" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-start gap-4 rounded-2xl bg-card p-6 ring-1 ring-border">
              <OverStrip labels={["•", "1", "4", "W", "6"]} />
              <div>
                <h2 className="font-display text-2xl font-semibold text-foreground">
                  {matches.length === 0 ? "No matches yet" : "No matching fixtures"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {matches.length === 0
                    ? "Create a match room to start scoring, or enter a room code to open a match."
                    : "Try switching the filter to see your other matches."}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {liveMatches.length > 0 ? (
                <section>
                  <SectionTitle>Live now</SectionTitle>
                  <div className="flex flex-col gap-3">
                    {liveMatches.map((m) => (
                      <MatchCard
                        key={m.id}
                        match={m}
                        onOpen={(id) => {
                          setInitialRoomView("room");
                          setActiveId(id);
                          setScreen("match");
                        }}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {upcomingMatches.length > 0 ? (
                <section>
                  <SectionTitle>Upcoming</SectionTitle>
                  <div className="flex flex-col gap-3">
                    {upcomingMatches.map((m) => (
                      <MatchCard
                        key={m.id}
                        match={m}
                        onOpen={(id) => {
                          setInitialRoomView("room");
                          setActiveId(id);
                          setScreen("match");
                        }}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {completedMatches.length > 0 ? (
                <section>
                  <SectionTitle>Match history</SectionTitle>
                  <div className="flex flex-col gap-3">
                    {completedMatches.map((m) => (
                      <MatchCard
                        key={m.id}
                        match={m}
                        onOpen={(id) => {
                          setInitialRoomView("room");
                          setActiveId(id);
                          setScreen("match");
                        }}
                      />
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          )}

          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
            <div className="mx-auto grid w-full max-w-2xl grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setJoinError(null);
                  setJoinOpen(true);
                }}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-secondary px-4 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <QrCode className="h-3.5 w-3.5" />
                Join with code
              </button>
              {user ? (
                <button
                  type="button"
                  onClick={() => setScreen("create")}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New match
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  title="Sign in with Google to create a match room"
                  className="flex min-h-[44px] cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-secondary px-4 text-xs font-semibold text-muted-foreground opacity-60 ring-1 ring-border"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Create locked
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <JoinMatchDialog
        open={joinOpen}
        code={joinCode}
        error={joinError}
        onChangeCode={(next) => {
          setJoinCode(next);
          setJoinError(null);
        }}
        onClose={() => setJoinOpen(false)}
        onSubmit={handleJoin}
      />

      {notice ? (
        <div
          role="status"
          className="fixed bottom-18 left-1/2 z-50 -translate-x-1/2 rounded-full bg-card px-3.5 py-1.5 text-[11px] font-semibold text-foreground ring-1 ring-border shadow-lg"
        >
          {notice}
        </div>
      ) : null}
      </main>
    </AppErrorBoundary>
  );
}
