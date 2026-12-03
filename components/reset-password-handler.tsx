"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { Loader2 } from "lucide-react"
import ResetPasswordForm from "./reset-password-form"

export default function ResetPasswordHandler() {
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [isValidSession, setIsValidSession] = useState(false)
    const router = useRouter()
    const searchParams = useSearchParams()
    const supabase = createClient()
    // Reset codes are single-use: make sure the exchange runs only once, even
    // when React runs effects twice (development Strict Mode).
    const exchangeStarted = useRef(false)

    useEffect(() => {
        if (exchangeStarted.current) return
        exchangeStarted.current = true

        const handleTokenExchange = async () => {
            try {
                // Supabase reports failures (e.g. expired link) in the query or hash
                const hashParams = new URLSearchParams(window.location.hash.slice(1))
                const linkError =
                    searchParams.get('error_description') ?? hashParams.get('error_description')
                if (linkError) {
                    setError(`${linkError}. Please request a new reset link.`)
                    setLoading(false)
                    return
                }

                const code = searchParams.get('code')
                const tokenHash = searchParams.get('token_hash') ?? searchParams.get('token')
                const type = searchParams.get('type')

                // Default email template (PKCE flow) lands here with ?code=...
                // The Supabase browser client exchanges that code by itself on load
                // (detectSessionInUrl), and getSession() below waits for it, so we
                // must not exchange it a second time.
                let exchangeError: unknown = null
                if (!code && tokenHash && type === 'recovery') {
                    // Custom email template: ?token_hash=...&type=recovery
                    const { error } = await supabase.auth.verifyOtp({
                        token_hash: tokenHash,
                        type: 'recovery',
                    })
                    exchangeError = error
                }

                if (exchangeError) {
                    console.error('Reset link verification failed:', exchangeError)
                    setError('Invalid or expired reset link. Please request a new one.')
                    setLoading(false)
                    return
                }

                // Check if we have a valid session (waits for the automatic code exchange)
                const { data: { session } } = await supabase.auth.getSession()

                if (session) {
                    // Remove one-time tokens from the address bar
                    if (code || tokenHash) {
                        window.history.replaceState(null, '', window.location.pathname)
                    }
                    setIsValidSession(true)
                } else if (code) {
                    setError(
                        'This reset link is invalid or expired, or was opened in a different browser from the one you requested it in. Please request a new one.'
                    )
                } else {
                    setError('No valid session found. Please request a new reset link.')
                }

                setLoading(false)
            } catch (err) {
                console.error('Reset password error:', err)
                setError('An error occurred. Please try again.')
                setLoading(false)
            }
        }

        handleTokenExchange()
    }, [searchParams, supabase.auth])

    if (loading) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
                <div className="flex items-center space-x-2">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span>Verifying reset link...</span>
                </div>
            </div>
        )
    }

    if (error) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
                <div className="w-full max-w-md space-y-8">
                    <div className="space-y-2 text-center">
                        <h1 className="text-3xl font-semibold tracking-tight text-red-600">Reset Link Error</h1>
                        <p className="text-lg text-muted-foreground">{error}</p>
                    </div>
                    <div className="text-center">
                        <button
                            onClick={() => router.push('/auth/forgot-password')}
                            className="text-primary underline underline-offset-4"
                        >
                            Request a new reset link
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    if (isValidSession) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
                <ResetPasswordForm />
            </div>
        )
    }

    return null
}
