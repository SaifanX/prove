"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useSignUpWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function SignUpPage() {
	const { signUp, pending } = useSignUpWithUsernamePassword(api.auth);
	const router = useRouter();
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState<string | null>(null);

	return (
		<main className="flex min-h-dvh w-full items-center justify-center bg-background p-6">
			<div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
				<div className="mb-6 space-y-1 text-center">
					<h1 className="font-mono text-lg font-semibold tracking-tight text-foreground">
						Create your account
					</h1>
					<p className="text-xs text-muted-foreground">
						Start learning with real-time cloud sync to the LearnHarness mobile app.
					</p>
				</div>

				<form
					className="space-y-4"
					onSubmit={async (e) => {
						e.preventDefault();
						setError(null);
						const result = await signUp({ username, password });
						if (result.status === "complete") {
							router.push("/");
							router.refresh();
							return;
						}
						switch (result.userError.error) {
							case "USERNAME_TAKEN":
								setError("That username is already taken.");
								break;
							case "USERNAME_TOO_SHORT":
								setError("Username is too short.");
								break;
							case "USERNAME_TOO_LONG":
								setError("Username is too long.");
								break;
							case "USERNAME_HAS_SURROUNDING_WHITESPACE":
								setError("Username can't start or end with whitespace.");
								break;
							case "USERNAME_HAS_INVALID_CHARACTERS":
								setError("Username contains invalid characters.");
								break;
							case "PASSWORD_TOO_SHORT":
								setError(`Password must be at least ${result.userError.minimumLength} characters.`);
								break;
							case "PASSWORD_TOO_LONG":
								setError(`Password must be at most ${result.userError.maximumLength} characters.`);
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
								result.userError satisfies never;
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
							maxLength={64}
							required
							disabled={pending}
						/>
					</div>

					<div className="space-y-1.5">
						<label htmlFor="password" className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
							Password
						</label>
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

					{error && (
						<p role="alert" className="break-words rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{error}
						</p>
					)}

					<Button
						type="submit"
						className="w-full transition-[transform,opacity] duration-100 active:scale-[0.98]"
						disabled={pending}
					>
						{pending ? "Creating account…" : "Create account & start"}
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
