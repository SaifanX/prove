import { setupConvexAuthNextjs } from "@convex-dev/auth/ssr/nextjs";
import { api } from "../../convex/_generated/api.js";

export const {
	convexAuthNextjsProxy,
	nextjsProxyRedirect,
	convexAuthNextjsAccessToken,
	isAuthenticatedNextjs,
	ConvexAuthNextjsServerProvider,
} = setupConvexAuthNextjs({
	convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
	refreshSession: api.auth.refreshSession,
	isAuthenticated: api.auth.isAuthenticated,
	cookieOptions: {
		// Allow http://localhost, http://127.0.0.1:<port>, and LAN IPs unless deployed behind HTTPS
		secure: process.env.CONVEX_SECURE_COOKIES === "1",
	},
});
