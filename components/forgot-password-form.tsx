"use client"

import { useActionState } from "react"
import { useFormStatus } from "react-dom"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Loader2 } from "lucide-react"
import Link from "next/link"
import { forgotPassword } from "@/lib/actions/auth"

function SubmitButton() {
    const { pending } = useFormStatus()

    return (
        <Button
            type="submit"
            disabled={pending}
            className="w-full h-11 text-base font-medium"
        >
            {pending ? (
                <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending...
                </>
            ) : (
                "Send Reset Email"
            )}
        </Button>
    )
}

export default function ForgotPasswordForm() {
    const [state, formAction] = useActionState(forgotPassword, null)

    return (
        <div className="w-full max-w-md space-y-8">
            <div className="space-y-2 text-center">
                <h1 className="text-3xl font-semibold tracking-tight">Forgot Password</h1>
                <p className="text-lg text-muted-foreground">Enter your email to reset your password</p>
            </div>

            <form action={formAction} className="space-y-6">
                {state?.error && (
                    <div className="bg-red-500/10 border border-red-500/50 text-destructive px-4 py-3 rounded">
                        {state.error}
                    </div>
                )}

                {state?.success && (
                    <div className="bg-green-500/10 border border-green-500/50 text-primary px-4 py-3 rounded">
                        {state.success}
                    </div>
                )}

                <div className="space-y-4">
                    <div className="space-y-2">
                        <label htmlFor="email" className="block text-sm font-medium">
                            Email
                        </label>
                        <Input
                            id="email"
                            name="email"
                            type="email"
                            placeholder="you@example.com"
                            required
                        />
                    </div>
                </div>

                <SubmitButton />

                <div className="text-center text-muted-foreground">
                    Remember your password?{" "}
                    <Link href="/auth/login" className="font-medium text-primary hover:underline">
                        Sign in
                    </Link>
                </div>
            </form>
        </div>
    )
}
