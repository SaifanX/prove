import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";

const datetimeInput = Type.Object({
	timeZone: Type.Optional(
		Type.String({ description: "Optional IANA timezone name (e.g. 'Asia/Kolkata', 'America/New_York'). Defaults to the local machine timezone." }),
	),
});

/**
 * Internal clock & calendar tool — gives the agent exact local date, time,
 * weekday, and timezone without guessing or burning a web search.
 */
export const datetimeTool: AgentTool<typeof datetimeInput> = {
	name: "get_current_datetime",
	label: "get_current_datetime",
	description: "Get the current local date, time, day of the week, ISO timestamp, and timezone.",
	parameters: datetimeInput,
	execute: serverExecute("get_current_datetime", datetimeInput, async (input) => {
		const now = new Date();
		const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
		const tz = input.timeZone?.trim() || systemTz;
		try {
			const formatted = new Intl.DateTimeFormat("en-US", {
				timeZone: tz,
				weekday: "long",
				year: "numeric",
				month: "long",
				day: "numeric",
				hour: "numeric",
				minute: "2-digit",
				second: "2-digit",
				hour12: true,
			}).format(now);
			const isoDate = new Intl.DateTimeFormat("en-CA", {
				timeZone: tz,
				year: "numeric",
				month: "2-digit",
				day: "2-digit",
			}).format(now);
			return `Local time (${tz}): ${formatted}\nISO date: ${isoDate}\nUTC timestamp: ${now.toISOString()}`;
		} catch {
			return `UTC timestamp: ${now.toISOString()} (invalid timezone "${tz}", fell back to UTC; host timezone is ${systemTz})`;
		}
	}),
};
