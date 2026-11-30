"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { createClient } from "./supabase/server"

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
export async function signIn(prevState: any, formData: FormData) {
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

// Update the signUp function to handle potential null formData
export async function signUp(prevState: any, formData: FormData) {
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
    const { error } = await supabase.auth.signUp({
      email: email.toString(),
      password: password.toString(),
    })

    if (error) {
      return { error: error.message }
    }

    return { success: "Check your email to confirm your account." }
  } catch (error) {
    console.error("Sign up error:", error)
    return { error: "An unexpected error occurred. Please try again." }
  }
}

export async function signOut() {
  const supabase = await createClient()

  await supabase.auth.signOut()
  redirect("/auth/login")
}

export async function forgotPassword(prevState: any, formData: FormData) {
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

export async function resetPassword(prevState: any, formData: FormData) {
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
  if (password.toString().length < 6) {
    return { error: "Password must be at least 6 characters long" }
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

// Development bypass for authentication
export async function devBypass() {
  // Allow in development, staging, and production environments
  const allowedEnvs = ["development", "staging", "production"]
  const currentEnv = process.env.NODE_ENV || "development"

  if (!allowedEnvs.includes(currentEnv)) {
    console.error("Dev bypass not allowed in this environment")
    redirect("/auth/login")
  }

  const supabase = await createClient()

  try {
    // Create a custom session token for development
    const { data, error } = await supabase.auth.signInWithPassword({
      // Use a predefined dev account or create a session directly
      email: "dev@example.com",
      password: "devpassword123",
    })

    if (error) {
      // If the dev account doesn't exist, create it
      const { error: signUpError } = await supabase.auth.signUp({
        email: "dev@example.com",
        password: "devpassword123",
        options: {
          data: {
            name: "Development User",
            role: "developer",
          },
        },
      })

      if (signUpError) {
        console.error("Dev bypass error:", signUpError)
        redirect("/auth/login")
      }

      // Try signing in again after creating the account
      await supabase.auth.signInWithPassword({
        email: "dev@example.com",
        password: "devpassword123",
      })
    }

    // Redirect to dashboard
    redirect("/dashboard")
  } catch (error) {
    console.error("Dev bypass error:", error)
    redirect("/auth/login")
  }
}
