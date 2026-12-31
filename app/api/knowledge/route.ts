import { NextResponse } from "next/server";
import {
	deleteDesktopNote,
	deleteDesktopTopic,
	listDesktopNotes,
	listDesktopTopics,
	stores,
	upsertDesktopNote,
	upsertDesktopTopic,
} from "@/src/server";

export async function GET() {
	const topics = listDesktopTopics();
	const notes = listDesktopNotes();
	const nodes = stores.graphStore.readNodes();
	const chains = stores.graphStore.readChains();
	const chats = stores.chatStore.listChats();
	return NextResponse.json({ topics, notes, nodes, chains, chats });
}

export async function POST(req: Request) {
	const body = (await req.json().catch(() => ({}))) as {
		kind?: "topic" | "note";
		id?: string;
		name?: string;
		description?: string;
		color?: string;
		topicId?: string;
		title?: string;
		content?: string;
		linkedNodeIds?: string[];
		linkedChatIds?: string[];
	};
	if (body.kind === "topic") {
		if (!body.name?.trim()) {
			return NextResponse.json({ error: "Topic name is required" }, { status: 400 });
		}
		const topic = upsertDesktopTopic({
			id: body.id,
			name: body.name,
			description: body.description,
			color: body.color,
		});
		return NextResponse.json({ topic });
	}
	if (body.kind === "note") {
		const note = upsertDesktopNote({
			id: body.id,
			topicId: body.topicId,
			title: body.title ?? "Untitled Note",
			content: body.content ?? "",
			linkedNodeIds: body.linkedNodeIds,
			linkedChatIds: body.linkedChatIds,
		});
		return NextResponse.json({ note });
	}
	return NextResponse.json({ error: "Unsupported kind" }, { status: 400 });
}

export async function DELETE(req: Request) {
	const { searchParams } = new URL(req.url);
	const kind = searchParams.get("kind");
	const id = searchParams.get("id");
	if (!id || (kind !== "topic" && kind !== "note")) {
		return NextResponse.json({ error: "kind and id are required" }, { status: 400 });
	}
	if (kind === "topic") deleteDesktopTopic(id);
	else deleteDesktopNote(id);
	return NextResponse.json({ ok: true });
}
