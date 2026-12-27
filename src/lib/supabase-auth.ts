import type { User } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

export type UserProfileDoc = {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
};

function cleanDisplayName(raw: string | null | undefined, email: string | null | undefined): string {
  const fallback = email ? email.split("@")[0] ?? "Scorer" : "Scorer";
  const trimmed = (raw ?? fallback).trim();
  return (trimmed || "Scorer").slice(0, 40);
}

export function fallbackSupabaseUserProfile(user: User): UserProfileDoc {
  const email = (user.email ?? "").trim();
  const metadataName =
    typeof user.user_metadata["full_name"] === "string"
      ? user.user_metadata["full_name"]
      : typeof user.user_metadata["name"] === "string"
        ? user.user_metadata["name"]
        : undefined;
  const metadataPhoto =
    typeof user.user_metadata["avatar_url"] === "string"
      ? user.user_metadata["avatar_url"]
      : typeof user.user_metadata["picture"] === "string"
        ? user.user_metadata["picture"]
        : undefined;
  const photoUrl = (metadataPhoto ?? "").trim();
  return {
    uid: user.id,
    displayName: cleanDisplayName(metadataName, email),
    email,
    ...(photoUrl ? { photoUrl } : {}),
  };
}

export async function signInWithSupabaseGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) throw error;
}

export async function signOutSupabase(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function ensureSupabaseUserProfile(user: User): Promise<UserProfileDoc> {
  const email = (user.email ?? "").trim().slice(0, 160);
  const fallback = fallbackSupabaseUserProfile(user);
  const displayName = fallback.displayName;
  const photoUrl = fallback.photoUrl ?? "";

  const existing = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url")
    .eq("id", user.id)
    .maybeSingle();
  if (existing.error) throw existing.error;

  if (existing.data) {
    return {
      uid: existing.data.id,
      displayName: existing.data.display_name,
      email,
      ...(existing.data.avatar_url ? { photoUrl: existing.data.avatar_url } : {}),
    };
  }

  const created = await supabase
    .from("profiles")
    .insert({
      id: user.id,
      display_name: displayName,
      ...(photoUrl ? { avatar_url: photoUrl } : {}),
    })
    .select("id, display_name, avatar_url")
    .single();
  if (created.error) throw created.error;

  return {
    uid: created.data.id,
    displayName: created.data.display_name,
    email,
    ...(created.data.avatar_url ? { photoUrl: created.data.avatar_url } : {}),
  };
}

export async function updateSupabaseUserDisplayName(user: User, nextName: string): Promise<string> {
  const cleaned = cleanDisplayName(nextName, user.email);
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: cleaned, updated_at: new Date().toISOString() })
    .eq("id", user.id);
  if (error) throw error;
  return cleaned;
}
