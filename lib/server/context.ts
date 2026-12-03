import "server-only"
import { redirect } from "next/navigation"
import { decryptSecret, isEncryptionConfigured } from "@/lib/crypto"
import type { Database } from "@/lib/database.types"
import type { AiSettings } from "@/lib/statements/process"
import { createClient, getUser, type ServerSupabase } from "@/lib/supabase/server"

export type Profile = Database["public"]["Tables"]["profiles"]["Row"]

export interface AppContext {
  supabase: ServerSupabase
  userId: string
  email: string
  profile: Profile
}

/** Signed-in user and profile for pages; redirects to login otherwise. */
export async function requireContext(): Promise<AppContext> {
  const ctx = await getContext()
  if (!ctx) redirect("/auth/login")
  return ctx
}

/** Signed-in user and profile, or null (for API routes and actions). */
export async function getContext(): Promise<AppContext | null> {
  const supabase = await createClient()
  const user = await getUser(supabase)
  if (!user) return null

  let { data: profile } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle()
  if (!profile) {
    // Users created before the profiles table existed.
    const { data } = await supabase.from("profiles").insert({ user_id: user.id }).select("*").single()
    profile = data
  }
  if (!profile) throw new Error("Couldn't load your profile")
  return { supabase, userId: user.id, email: user.email ?? "", profile }
}

export type AiKeyState = "none" | "ok" | "unreadable"

/** The user's decrypted API key and whether AI is switched on. Server only. */
export function getAiSettings(profile: Profile): AiSettings & { keyState: AiKeyState } {
  if (!profile.anthropic_key_ciphertext) return { apiKey: null, enabled: profile.ai_enabled, keyState: "none" }
  if (!isEncryptionConfigured()) return { apiKey: null, enabled: profile.ai_enabled, keyState: "unreadable" }
  try {
    return { apiKey: decryptSecret(profile.anthropic_key_ciphertext), enabled: profile.ai_enabled, keyState: "ok" }
  } catch {
    // APP_ENCRYPTION_KEY changed since the key was saved.
    return { apiKey: null, enabled: profile.ai_enabled, keyState: "unreadable" }
  }
}
