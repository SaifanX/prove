import { setupConvexAuthServer } from "@convex-dev/auth/ssr";
import { api } from "../../convex/_generated/api.js";

export const auth = setupConvexAuthServer({
	convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
	refreshSession: api.auth.refreshSession,
	signOut: api.auth.signOut,
	signIn: [
		api.auth.signInWithUsernamePassword,
		api.auth.signUpWithUsernamePassword,
	],
	cookieOptions: {
		// Allow http://localhost and http://<LAN-IP>:3456 unless deployed behind HTTPS
		secure: process.env.CONVEX_SECURE_COOKIES === "1",
	},
});
