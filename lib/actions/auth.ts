"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"

export type FormState = { error?: string; success?: string | boolean } | null

// Base URL for links in auth emails: NEXT_PUBLIC_SITE_URL if set, otherwise
// the site this request came in on (works on Vercel previews and localhost).
async function getSiteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")
  }
  const h = await headers()
  const origin = h.get("origin")
  if (origin) return origin
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https")
  return host ? `${proto}://${host}` : "http://localhost:3000"
}

// Update the signIn function to handle redirects properly
export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  // Check if formData is valid
  if (!formData) {
    return { error: "Form data is missing" }
  }

  const email = formData.get("email")
  const password = formData.get("password")

  // Validate required fields
  if (!email || !password) {
    return { error: "Email and password are required" }
  }

  const supabase = await createClient()

  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.toString(),
      password: password.toString(),
    })

    if (error) {
      return { error: error.message }
    }

    // Return success instead of redirecting directly
    return { success: true }
  } catch (error) {
    console.error("Login error:", error)
    return { error: "An unexpected error occurred. Please try again." }
  }
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = formData.get("email")?.toString().trim()
  const password = formData.get("password")?.toString()
  if (!email || !password) return { error: "Email and password are required" }
  if (password.length < 8) return { error: "Use at least 8 characters for your password" }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${await getSiteUrl()}/dashboard` },
  })
  if (error) return { error: error.message }

  // With email confirmation off, Supabase signs the user straight in.
  if (data.session) redirect("/dashboard")
  return { success: "Check your email to confirm your account, then sign in." }
}

export async function signOut() {
  const supabase = await createClient()

  await supabase.auth.signOut()
  redirect("/auth/login")
}

export async function forgotPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  // Check if formData is valid
  if (!formData) {
    return { error: "Form data is missing" }
  }

  const email = formData.get("email")

  // Validate required fields
  if (!email) {
    return { error: "Email is required" }
  }

  const supabase = await createClient()

  try {
    const origin = await getSiteUrl()

    const { error } = await supabase.auth.resetPasswordForEmail(
      email.toString(),
      {
        redirectTo: `${origin}/auth/reset-password`,
      }
    )

    if (error) {
      return { error: error.message }
    }

    return { success: "Check your email for password reset instructions." }
  } catch (error) {
    console.error("Forgot password error:", error)
    return { error: "An unexpected error occurred. Please try again." }
  }
}

export async function resetPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  // Check if formData is valid
  if (!formData) {
    return { error: "Form data is missing" }
  }

  const password = formData.get("password")
  const confirmPassword = formData.get("confirmPassword")

  // Validate required fields
  if (!password || !confirmPassword) {
    return { error: "Both password fields are required" }
  }

  // Validate passwords match
  if (password !== confirmPassword) {
    return { error: "Passwords do not match" }
  }

  // Validate password length
  if (password.toString().length < 8) {
    return { error: "Use at least 8 characters for your password" }
  }

  const supabase = await createClient()

  try {
    const { error } = await supabase.auth.updateUser({
      password: password.toString(),
    })

    if (error) {
      return { error: error.message }
    }

    return { success: true }
  } catch (error) {
    console.error("Reset password error:", error)
    return { error: "An unexpected error occurred. Please try again." }
  }
}
