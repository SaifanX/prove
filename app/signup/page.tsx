"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useSignUpWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const COMMON_WEAK_PASSWORDS = new Set([
	"password",
	"password123",
	"12345678",
	"123456789",
	"qwerty123",
	"learnharness",
	"letmein123",
]);

function evaluatePasswordStrength(password: string, username: string): {
	label: "Too short" | "Weak" | "Fair" | "Strong";
	score: number;
	error?: string;
} {
	if (password.length < 8) return { label: "Too short", score: 0, error: "Password must be at least 8 characters." };
	if (password.trim() !== password) return { label: "Weak", score: 0, error: "Password can't start or end with spaces." };
	const lower = password.toLowerCase();
	if (COMMON_WEAK_PASSWORDS.has(lower)) return { label: "Weak", score: 1, error: "Password is too common. Choose a more unique one." };
	if (username.trim().length >= 3 && lower.includes(username.trim().toLowerCase())) {
		return { label: "Weak", score: 1, error: "Password cannot contain your username." };
	}
	let checks = 0;
	if (/[a-z]/.test(password) && /[A-Z]/.test(password)) checks += 1;
	if (/\d/.test(password)) checks += 1;
	if (/[^a-zA-Z0-9]/.test(password)) checks += 1;
	if (password.length >= 12) checks += 1;
	if (checks >= 3) return { label: "Strong", score: 3 };
	if (checks >= 1) return { label: "Fair", score: 2 };
	return { label: "Weak", score: 1 };
}

export default function SignUpPage() {
	const { signUp, pending } = useSignUpWithUsernamePassword(api.auth);
	const router = useRouter();
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [cooldownUntil, setCooldownUntil] = useState(0);

	const strength = useMemo(() => evaluatePasswordStrength(password, username), [password, username]);

	return (
		<main className="flex min-h-dvh w-full items-center justify-center bg-background p-6">
			<div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
				<div className="mb-6 space-y-1 text-center">
					<h1 className="font-mono text-lg font-semibold tracking-tight text-foreground">
						Create your account
					</h1>
					<p className="text-xs text-muted-foreground">
						Start learning with encrypted sync between desktop and mobile.
					</p>
				</div>

				<form
					className="space-y-4"
					onSubmit={async (e) => {
						e.preventDefault();
						setError(null);
						const now = Date.now();
						if (cooldownUntil > now) {
							setError(`Too many signup attempts. Try again in ${Math.ceil((cooldownUntil - now) / 1000)}s.`);
							return;
						}
						const cleanUser = username.trim();
						if (!/^[a-zA-Z0-9_-]{3,32}$/.test(cleanUser)) {
							setError("Username must be 3–32 characters using letters, numbers, _ or -.");
							return;
						}
						if (strength.error) {
							setError(strength.error);
							return;
						}
						if (password !== confirmPassword) {
							setError("Passwords do not match.");
							return;
						}

						const result = await signUp({ username: cleanUser, password });
						if (result.status === "complete") {
							router.push("/");
							router.refresh();
							return;
						}
						const ue = result.userError as { error: string; minimumLength?: number; maximumLength?: number; retryAfterMs?: number };
						switch (ue.error) {
							case "RATE_LIMITED": {
								const waitMs = ue.retryAfterMs ?? 60_000;
								setCooldownUntil(Date.now() + waitMs);
								setError(`Too many account creation attempts. Try again in ${Math.ceil(waitMs / 1000)}s.`);
								break;
							}
							case "USERNAME_TAKEN":
								setError("That username is already taken.");
								break;
							case "USERNAME_TOO_SHORT":
								setError("Username must be at least 3 characters.");
								break;
							case "USERNAME_TOO_LONG":
								setError("Username is too long (max 32 characters).");
								break;
							case "USERNAME_HAS_SURROUNDING_WHITESPACE":
								setError("Username can't start or end with whitespace.");
								break;
							case "USERNAME_HAS_INVALID_CHARACTERS":
								setError("Username contains invalid characters.");
								break;
							case "PASSWORD_TOO_SHORT":
								setError(`Password must be at least ${ue.minimumLength ?? 8} characters.`);
								break;
							case "PASSWORD_TOO_LONG":
								setError(`Password must be at most ${ue.maximumLength ?? 128} characters.`);
								break;
							case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
								setError("Password can't start or end with whitespace.");
								break;
							case "PASSWORD_TOO_COMMON":
								setError("That password is too common. Try something more unique.");
								break;
							case "OTHER_ERROR":
								setError("Something went wrong. Please try again.");
								break;
							default:
								setError("Could not create account.");
						}
					}}
				>
					<div className="space-y-1.5">
						<label htmlFor="username" className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
							Username
						</label>
						<Input
							id="username"
							name="username"
							type="text"
							value={username}
							onChange={(e) => setUsername(e.target.value)}
							autoComplete="username"
							placeholder="e.g. saifan"
							maxLength={32}
							required
							disabled={pending}
						/>
						<p className="text-[11px] text-muted-foreground">3–32 chars · letters, numbers, _ or -</p>
					</div>

					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<label htmlFor="password" className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Password
							</label>
							{password.length > 0 && (
								<span
									className={`font-mono text-[10px] ${
										strength.score >= 3
											? "text-emerald-400"
											: strength.score === 2
												? "text-amber-400"
												: "text-destructive"
									}`}
								>
									{strength.label}
								</span>
							)}
						</div>
						<div className="relative">
							<Input
								id="password"
								name="password"
								type={showPassword ? "text" : "password"}
								value={password}
								onChange={(e) => setPassword(e.target.value)}
								autoComplete="new-password"
								placeholder="At least 8 characters"
								className="pr-9"
								required
								disabled={pending}
							/>
							<button
								type="button"
								onClick={() => setShowPassword((v) => !v)}
								aria-label={showPassword ? "Hide password" : "Show password"}
								className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
							>
								{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
							</button>
						</div>
					</div>

					<div className="space-y-1.5">
						<label htmlFor="confirmPassword" className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
							Confirm Password
						</label>
						<Input
							id="confirmPassword"
							name="confirmPassword"
							type={showPassword ? "text" : "password"}
							value={confirmPassword}
							onChange={(e) => setConfirmPassword(e.target.value)}
							autoComplete="new-password"
							placeholder="Re-enter password"
							required
							disabled={pending}
						/>
					</div>

					{error && (
						<p role="alert" className="break-words rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					)}

					<Button type="submit" className="w-full" disabled={pending}>
						{pending ? "Creating account…" : "Create account"}
					</Button>
				</form>

				<p className="mt-5 text-center text-xs text-muted-foreground">
					Already have an account?{" "}
					<Link href="/signin" className="font-medium text-foreground underline underline-offset-4">
						Sign in
					</Link>
				</p>
			</div>
		</main>
	);
}
