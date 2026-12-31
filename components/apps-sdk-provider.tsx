"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AppsSDKUIProvider } from "@openai/apps-sdk-ui/components/AppsSDKUIProvider";

export function AppsSdkProvider({ children }: { children: ReactNode }) {
	return <AppsSDKUIProvider linkComponent={Link}>{children}</AppsSDKUIProvider>;
}
