import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ActivityIndicator,
	Animated,
	AppState,
	BackHandler,
	Easing,
	LayoutAnimation,
	Modal,
	PanResponder,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	UIManager,
	View,
} from "react-native";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
	UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AssistantRuntimeProvider } from "@assistant-ui/react-native";
import { useProveMobileRuntime, ProveMobileBridgeProvider } from "./src/runtime/useProveMobileRuntime";
import { StatusBar } from "expo-status-bar";
import {
	BarChart3,
	BookOpen,
	Check,
	GraduationCap,
	Home,
	Layers,
	PanelLeftOpen,
	Radio,
	Search,
	Settings,
	X,
} from "lucide-react-native";
import { ThemeProvider, useTheme } from "./src/theme/themes";
import { FONT, TYPE } from "./src/theme/typography";
import { haptic } from "./src/lib/haptics";
import { DialogProvider, useDialog } from "./src/components/DialogProvider";
import { AssistantThreadDrawer } from "./src/components/AssistantThreadDrawer";
import { ChatScreen } from "./src/screens/ChatScreen";
import { GraphScreen } from "./src/screens/GraphScreen";
import { HomeCommandCenterMobile } from "./src/screens/HomeCommandCenterMobile";
import { KnowledgeScreen } from "./src/screens/KnowledgeScreen";
import { LearnScreen, type LearnMode } from "./src/screens/LearnScreen";
import { OnboardingScreen } from "./src/screens/OnboardingScreen";
import { FlashcardsScreen } from "./src/screens/FlashcardsScreen";
import { StudyScreen } from "./src/screens/StudyScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { AuthScreen } from "./src/screens/AuthScreen";
import { RemoteDesktopScreen } from "./src/screens/RemoteDesktopScreen";
import { RemotePairModal } from "./src/components/RemotePairModal";
import { DEFAULT_SYNC_CONFIG, loadProviderConfig, loadSyncConfig } from "./src/lib/secure-config";
import { deriveFallbackChatTitle, generateChatTitle } from "./src/ai/providers";
import { pingRemoteDesktop } from "./src/lib/sync";
import {
	convexSignOut,
	convexSyncBundle,
	flushPendingSyncIfDue,
	getCloudSyncStatus,
	isOfflineGuest,
	loadConvexSession,
	setOfflineGuest,
	subscribeCloudSyncStatus,
	type CloudSyncSnapshot,
	type ConvexSession,
} from "./src/lib/convex-auth";
import { startChatRun } from "./src/ai/generationManager";
import {
	createChat,
	deleteChat,
	getChatDraft,
	getOnboardingState,
	getRestDays,
	getStudyActivityDates,
	listChats,
	listFlashcards,
	listGraphNodes,
	listNotes,
	listTopics,
	renameChat,
	setChatDraft,
	subscribeStoreChanges,
	type StoreChangeArea,
} from "./src/db/store";
import type { DesktopSyncConfig, SyncChat, SyncGraphNode, SyncNote, SyncOnboardingState, SyncTopic } from "./src/types";

type Tab = "learn" | "graph" | "learnHub" | "cards" | "study";
type Route = Tab | "chat" | "settings" | "remote";

function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function MobileAppShell() {
	const { theme } = useTheme();
	const dialog = useDialog();

	const [authReady, setAuthReady] = useState(false);
	const [session, setSession] = useState<ConvexSession | null>(null);
	const [cloudSync, setCloudSync] = useState<CloudSyncSnapshot>(() => getCloudSyncStatus());
	useEffect(() => subscribeCloudSyncStatus(setCloudSync), []);
	const [offlineMode, setOfflineMode] = useState(false);
	const [authModalVisible, setAuthModalVisible] = useState(false);

	const [route, setRoute] = useState<Route>("learn");
	const [mountedTabs, setMountedTabs] = useState<Record<Tab, boolean>>({
		learn: true,
		graph: false,
		learnHub: false,
		cards: false,
		study: false,
	});
	const [routeStack, setRouteStack] = useState<Route[]>([]);
	const routeAnim = useRef(new Animated.Value(1)).current;
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [graphSheetOpen, setGraphSheetOpen] = useState(false);
	const [remoteCfg, setRemoteCfg] = useState<DesktopSyncConfig>(DEFAULT_SYNC_CONFIG);
	const [remoteOnline, setRemoteOnline] = useState(false);
	const [pairModalOpen, setPairModalOpen] = useState(false);
	const settingsBackRef = useRef<(() => boolean) | null>(null);
	const TAB_ORDER: Tab[] = ["learn", "graph", "learnHub", "cards"];
	const swipeRouteRef = useRef<Route>(route);
	swipeRouteRef.current = route;
	const learnModeRef = useRef<LearnMode>("teach");
	const knowledgeSubTabRef = useRef<"notes" | "graph">("notes");
	const flashcardFlippedRef = useRef(false);
	const swipeX = useRef(new Animated.Value(0)).current;
	const shouldAcceptTabSwipe = (evt: { nativeEvent: { pageX: number } }, g: { dx: number; dy: number }, capturePhase: boolean): boolean => {
		const r = swipeRouteRef.current;
		if (drawerOpenRef.current) return false;
		const isTab = r === "learn" || r === "graph" || r === "learnHub" || r === "cards";
		if (!isTab) return false;
		// Yield left-edge / Home right-swipe to edgePan for 1:1 Sessions Drawer pull
		if ((r === "learn" || evt.nativeEvent.pageX < 72) && g.dx > 0) return false;
		if (Math.abs(g.dx) <= 18 || Math.abs(g.dx) <= Math.abs(g.dy) * 1.35) return false;

		if (r === "learnHub") {
			// On Learn (PagerView), only capture outer-edge swipes to jump to adjacent main tabs
			if (!capturePhase) return false;
			if (learnModeRef.current === "teach" && g.dx > 28) return true;
			if (learnModeRef.current === "explore" && g.dx < -28) return true;
			return false;
		}
		if (capturePhase) return false; // Let child InteractiveGraph / Flashcard / horizontal chips claim first!
		if (r === "graph" && knowledgeSubTabRef.current === "graph") return false;
		if (r === "cards" && flashcardFlippedRef.current) return false;
		return true;
	};
	const tabSwipePan = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponderCapture: (evt, g) => shouldAcceptTabSwipe(evt, g, true),
			onMoveShouldSetPanResponder: (evt, g) => shouldAcceptTabSwipe(evt, g, false),
			onPanResponderTerminationRequest: () => false,
			onPanResponderMove: (_, g) => {
				const r = swipeRouteRef.current;
				const idx = TAB_ORDER.indexOf(r as Tab);
				if (idx < 0) return;
				const atLeftEdge = idx === 0 && g.dx > 0;
				const atRightEdge = idx === TAB_ORDER.length - 1 && g.dx < 0;
				const damped = atLeftEdge || atRightEdge ? g.dx * 0.22 : Math.max(-140, Math.min(140, g.dx * 0.55));
				swipeX.setValue(damped);
			},
			onPanResponderRelease: (_, g) => {
				const r = swipeRouteRef.current;
				const idx = TAB_ORDER.indexOf(r as Tab);
				if (idx >= 0) {
					const goNext = (g.dx < -55 || g.vx < -0.5) && idx < TAB_ORDER.length - 1;
					const goPrev = (g.dx > 55 || g.vx > 0.5) && idx > 0;
					if (goNext) {
						haptic.select();
						const next = TAB_ORDER[idx + 1]!;
						setRoute(next);
						setMountedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
						swipeX.setValue(46);
						Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, damping: 24, stiffness: 280, mass: 0.85 }).start();
						return;
					}
					if (goPrev) {
						haptic.select();
						const prevTab = TAB_ORDER[idx - 1]!;
						setRoute(prevTab);
						setMountedTabs((prev) => (prev[prevTab] ? prev : { ...prev, [prevTab]: true }));
						swipeX.setValue(-46);
						Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, damping: 24, stiffness: 280, mass: 0.85 }).start();
						return;
					}
				}
				Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 260 }).start();
			},
			onPanResponderTerminate: () => {
				Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 260 }).start();
			},
		}),
	).current;

	const DRAWER_WIDTH = 284;
	const drawerX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
	const drawerBackdropOpacity = drawerX.interpolate({
		inputRange: [-DRAWER_WIDTH, 0],
		outputRange: [0, 1],
		extrapolate: "clamp",
	});

	const openDrawer = useCallback(() => {
		setDrawerOpen(true);
		Animated.spring(drawerX, {
			toValue: 0,
			useNativeDriver: true,
			damping: 26,
			stiffness: 280,
			mass: 0.9,
		}).start();
	}, [drawerX]);

	const closeDrawer = useCallback(() => {
		Animated.timing(drawerX, {
			toValue: -DRAWER_WIDTH,
			duration: 190,
			useNativeDriver: true,
		}).start(() => {
			setDrawerOpen(false);
		});
	}, [drawerX]);

	const pushRoute = useCallback((next: Route) => {
		haptic.select();
		setRoute((prev) => {
			if (prev === next) return prev;
			setRouteStack((s) => [...s.slice(-15), prev]);
			return next;
		});
	}, []);

	const exitSettingsRoute = useCallback(() => {
		if (routeStack.length > 0) {
			const prev = routeStack[routeStack.length - 1]!;
			setRouteStack((s) => s.slice(0, -1));
			setRoute(prev);
			return;
		}
		setRoute("learn");
	}, [routeStack]);

	const popRoute = useCallback((): boolean => {
		if (route === "settings" && settingsBackRef.current?.()) {
			return true;
		}
		if (routeStack.length > 0) {
			const prev = routeStack[routeStack.length - 1]!;
			setRouteStack((s) => s.slice(0, -1));
			setRoute(prev);
			return true;
		}
		if (route !== "learn") {
			setRoute("learn");
			return true;
		}
		return false;
	}, [route, routeStack]);

	const [chats, setChats] = useState<SyncChat[]>([]);
	const [topics, setTopics] = useState<SyncTopic[]>([]);
	const [notes, setNotes] = useState<SyncNote[]>([]);
	const [nodes, setNodes] = useState<SyncGraphNode[]>([]);
	const [onboarding, setOnboarding] = useState<SyncOnboardingState | null>(null);
	const [dueCardsCount, setDueCardsCount] = useState(0);
	const [totalCardsCount, setTotalCardsCount] = useState(0);
	const [streak, setStreak] = useState(0);

	const [activeChatId, setActiveChatId] = useState<string | null>(null);
	useEffect(() => {
		routeAnim.setValue(0.01);
		Animated.timing(routeAnim, {
			toValue: 1,
			duration: 155,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [route, activeChatId, routeAnim]);
	const [draftKind, setDraftKind] = useState<"teach" | "practice">("teach");
	const [query, setQuery] = useState("");
	const [homePrompt, setHomePrompt] = useState("");
	const homePromptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const homePromptLatestRef = useRef("");
	homePromptLatestRef.current = homePrompt;
	const [practicePickerOpen, setPracticePickerOpen] = useState(false);
	const [practiceNodes, setPracticeNodes] = useState<SyncGraphNode[]>([]);
	const [practiceSelectedIds, setPracticeSelectedIds] = useState<string[]>([]);
	const [practiceSearch, setPracticeSearch] = useState("");
	const didAutoSyncRef = useRef(false);

	useEffect(() => {
		void getChatDraft("__home__").then((saved) => {
			if (saved) setHomePrompt(saved);
		});
		return () => {
			if (homePromptTimerRef.current) {
				clearTimeout(homePromptTimerRef.current);
				void setChatDraft("__home__", homePromptLatestRef.current);
			}
		};
	}, []);

	const updateHomePrompt = (next: string) => {
		setHomePrompt(next);
		if (homePromptTimerRef.current) clearTimeout(homePromptTimerRef.current);
		homePromptTimerRef.current = setTimeout(() => {
			homePromptTimerRef.current = null;
			void setChatDraft("__home__", next);
		}, 300);
	};

	const computeStreak = useCallback((dates: string[], restDays: string[]) => {
		const restSet = new Set(restDays);
		const activeDays = new Set(
			dates
				.map((iso) => new Date(iso))
				.filter((d) => !Number.isNaN(d.getTime()))
				.map(dateKey),
		);
		let count = 0;
		const today = new Date();
		for (let i = 0; i < 84; i++) {
			const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
			const k = dateKey(d);
			const active = activeDays.has(k) || restSet.has(k);
			if (i === 0 && !active) continue;
			if (active) count += 1;
			else break;
		}
		return count;
	}, []);

	const refreshArea = useCallback(async (area: StoreChangeArea | "all") => {
		if (area === "all") {
			const [loadedChats, loadedNodes, loadedCards, dates, restDays, loadedTopics, loadedNotes, loadedOb] = await Promise.all([
				listChats(),
				listGraphNodes(),
				listFlashcards(),
				getStudyActivityDates(),
				getRestDays(),
				listTopics(),
				listNotes(),
				getOnboardingState(),
			]);
			setChats(loadedChats);
			setTopics(loadedTopics);
			setNotes(loadedNotes);
			setNodes(loadedNodes);
			setOnboarding(loadedOb);
			const nowMs = Date.now();
			setTotalCardsCount(loadedCards.length);
			setDueCardsCount(loadedCards.filter((c) => Date.parse(c.dueAt) <= nowMs).length);
			setStreak(computeStreak(dates, restDays));
			return;
		}
		if (area === "knowledge") {
			const [t, n] = await Promise.all([listTopics(), listNotes()]);
			setTopics(t);
			setNotes(n);
			return;
		}
		if (area === "onboarding") {
			setOnboarding(await getOnboardingState());
			return;
		}
		if (area === "chats") {
			setChats(await listChats());
			return;
		}
		if (area === "graph") {
			setNodes(await listGraphNodes());
			return;
		}
		if (area === "flashcards") {
			const cards = await listFlashcards();
			const nowMs = Date.now();
			setTotalCardsCount(cards.length);
			setDueCardsCount(cards.filter((c) => Date.parse(c.dueAt) <= nowMs).length);
			return;
		}
		if (area === "study" || area === "messages") {
			const [dates, restDays] = await Promise.all([getStudyActivityDates(), getRestDays()]);
			setStreak(computeStreak(dates, restDays));
		}
	}, [computeStreak]);

	const refreshAll = useCallback(async () => {
		await refreshArea("all");
	}, [refreshArea]);

	useEffect(() => {
		void refreshAll();
		const pending = new Set<StoreChangeArea>();
		let timer: ReturnType<typeof setTimeout> | null = null;
		const unsub = subscribeStoreChanges((area) => {
			if (area === "sync") return;
			pending.add(area);
			if (timer) return;
			timer = setTimeout(() => {
				const todo = Array.from(pending);
				pending.clear();
				timer = null;
				for (const a of todo) void refreshArea(a);
			}, 120);
		});
		return () => {
			unsub();
			if (timer) clearTimeout(timer);
		};
	}, [refreshAll, refreshArea]);

	const refreshRemoteStatus = useCallback(async () => {
		const cfg = await loadSyncConfig();
		setRemoteCfg(cfg);
		if (!cfg.deviceToken || !cfg.serverUrl) {
			setRemoteOnline(false);
			return false;
		}
		const ping = await pingRemoteDesktop(cfg);
		const ok = ping.reachable && ping.authorized;
		setRemoteOnline(ok);
		return ok;
	}, []);

	useEffect(() => {
		void refreshRemoteStatus();
	}, [refreshRemoteStatus]);

	// Load saved Convex session + offline-guest choice on startup
	useEffect(() => {
		void (async () => {
			const [saved, offline] = await Promise.all([loadConvexSession(), isOfflineGuest()]);
			setSession(saved);
			setOfflineMode(offline);
			setAuthReady(true);
		})();
	}, []);

	// Single-fire silent auto-sync on app launch + flush outbox on AppState foreground return
	useEffect(() => {
		if (!authReady || !session || didAutoSyncRef.current) return;
		didAutoSyncRef.current = true;
		void (async () => {
			try {
				const res = await convexSyncBundle();
				await refreshAll();
				if (res.pulledChats > 0 || res.pulledNodes > 0 || res.pulledCards > 0) {
					dialog.toast(`Synced ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`, "success");
				}
			} catch { /* offline: outbox preserved */ }
		})();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [authReady, session]);

	useEffect(() => {
		if (!session) return;
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "active") {
				void flushPendingSyncIfDue();
			}
		});
		return () => sub.remove();
	}, [session]);

	const handleAuthenticated = async (next: ConvexSession) => {
		setSession(next);
		setOfflineMode(false);
		setAuthModalVisible(false);
		didAutoSyncRef.current = true;
		try {
			const res = await convexSyncBundle();
			await refreshAll();
			dialog.toast(
				res.pulledChats > 0 || res.pulledNodes > 0 || res.pulledCards > 0
					? `Welcome, ${next.username} · Synced`
					: `Welcome, ${next.username}`,
				"success",
			);
		} catch {
			await refreshAll();
			dialog.toast(`Signed in as ${next.username}`, "success");
		}
	};

	const handleContinueOffline = async () => {
		await setOfflineGuest(true);
		setOfflineMode(true);
		setAuthModalVisible(false);
	};

	const handleSignOut = async () => {
		await convexSignOut();
		setSession(null);
		setOfflineMode(false);
		didAutoSyncRef.current = false;
		setRoute("learn");
		setRouteStack([]);
		setActiveChatId(null);
	};

	// Real Android hardware / gesture Back handling (pops Settings sub-screens, then previous route!)
	useEffect(() => {
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			if (graphSheetOpen) {
				setGraphSheetOpen(false);
				return true;
			}
			if (practicePickerOpen) {
				setPracticePickerOpen(false);
				return true;
			}
			if (drawerOpen) {
				closeDrawer();
				return true;
			}
			return popRoute();
		});
		return () => sub.remove();
	}, [graphSheetOpen, practicePickerOpen, drawerOpen, closeDrawer, popRoute]);

	useEffect(() => {
		if (route === "graph" || route === "cards" || route === "study" || route === "learn") {
			setMountedTabs((prev) => (prev[route] ? prev : { ...prev, [route]: true }));
		}
	}, [route]);

	const goTab = (tab: Tab) => {
		haptic.select();
		setMountedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
		setRouteStack((s) => (route === tab ? s : [...s.slice(-15), route]));
		setRoute(tab);
		if (drawerOpen) closeDrawer();
	};

	const openNewSession = async (kind: "teach" | "practice", initialText?: string) => {
		haptic.tap();
		const clean = initialText?.trim();
		if (drawerOpen) closeDrawer();
		setDraftKind(kind);
		if (!clean) {
			setActiveChatId(null);
			pushRoute("chat");
			return;
		}
		const fallbackTitle = deriveFallbackChatTitle(clean);
		const created = await createChat(fallbackTitle, kind);
		if (homePromptTimerRef.current) {
			clearTimeout(homePromptTimerRef.current);
			homePromptTimerRef.current = null;
		}
		setHomePrompt("");
		void setChatDraft("__home__", "");
		setActiveChatId(created.id);
		pushRoute("chat");
		void loadProviderConfig()
			.then((cfg) => generateChatTitle(cfg, clean))
			.then(async (aiTitle) => {
				if (!aiTitle || aiTitle === fallbackTitle) return;
				const latest = (await listChats()).find((c) => c.id === created.id);
				if (latest && latest.title === fallbackTitle) {
					await renameChat(created.id, aiTitle);
					void refreshArea("chats");
				}
			})
			.catch(() => {});
		// Start AI turn immediately at app level (saves 1 user message + keeps generating if user navigates away)
		void startChatRun({
			chatId: created.id,
			kind,
			userText: clean,
			persistUserMessage: true,
			onUserSaved: () => void refreshAll(),
			onDataChanged: (added) => {
				if (added.length > 0) {
					dialog.toast(`+${added.length} added to Knowledge Graph`, "success");
				}
				void refreshAll();
			},
			onToast: (m, tone) => dialog.toast(m, tone),
		});
	};

	const startPracticeFlow = async () => {
		haptic.tap();
		const nodes = await listGraphNodes();
		if (nodes.length === 0) {
			await openNewSession("practice");
			return;
		}
		setPracticeNodes(nodes);
		setPracticeSelectedIds([]);
		setPracticeSearch("");
		setPracticePickerOpen(true);
	};

	const togglePracticeNode = (id: string) => {
		haptic.select();
		setPracticeSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
	};

	const confirmPracticePicker = async () => {
		const picked = practiceNodes.filter((n) => practiceSelectedIds.includes(n.id));
		setPracticePickerOpen(false);
		if (picked.length === 0) {
			await openNewSession("practice");
			return;
		}
		const summaryLines = picked.map((n) => `- **${n.name}**: ${n.statement}`).join("\n");
		await openNewSession("practice", `Practice these concepts from my knowledge graph:\n${summaryLines}`);
	};

	const openSessionMenu = (chat: SyncChat) => {
		dialog.actionSheet({
			title: chat.title,
			subtitle: `${chat.kind === "practice" ? "Practice" : "Teaching"} · ${new Date(chat.updatedAt).toLocaleDateString()}`,
			actions: [
				{
					label: "Rename session",
					onPress: async () => {
						const next = await dialog.prompt({
							title: "Rename session",
							initialValue: chat.title,
							placeholder: "Session title",
							confirmLabel: "Rename",
						});
						if (next && next.trim()) {
							await renameChat(chat.id, next.trim());
							await refreshAll();
							dialog.toast("Session renamed", "success");
						}
					},
				},
				{
					label: "Delete session",
					destructive: true,
					onPress: async () => {
						const ok = await dialog.confirm({
							title: "Delete session?",
							message: `“${chat.title}” and all its local messages will be deleted.`,
							confirmLabel: "Delete",
							destructive: true,
						});
						if (ok) {
							await deleteChat(chat.id);
							if (activeChatId === chat.id) {
								setActiveChatId(null);
								setRoute("learn");
							}
							await refreshAll();
							dialog.toast("Session deleted");
						}
					},
				},
			],
		});
	};

	const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

	const headerTitle =
		route === "chat"
			? activeChat?.title ?? (draftKind === "practice" ? "Practice" : "New Lesson")
			: route === "graph"
				? "Knowledge"
				: route === "learnHub"
					? "Learn"
					: route === "cards"
						? "Review"
						: route === "study"
							? "Progress"
							: route === "settings"
								? "Settings"
								: "Prove";

	// 1:1 left-edge swipe-in gesture to open drawer (or back in Settings), plus swipe-left to close drawer
	// Must stay ABOVE early returns so hook order is always identical.
	const popRouteRef = useRef(popRoute);
	popRouteRef.current = popRoute;
	const routeRef = useRef(route);
	routeRef.current = route;
	const drawerOpenRef = useRef(drawerOpen);
	drawerOpenRef.current = drawerOpen;
	const openDrawerRef = useRef(openDrawer);
	openDrawerRef.current = openDrawer;
	const closeDrawerRef = useRef(closeDrawer);
	closeDrawerRef.current = closeDrawer;

	const edgePan = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponderCapture: (evt, g) => {
				if (drawerOpenRef.current) return false;
				const r = routeRef.current;
				if (r === "learnHub") return false; // let PagerView swipe between Teach/Practice/Explore
				const fromLeftEdge = evt.nativeEvent.pageX < 72;
				const onHomeRightSwipe = r === "learn" && g.dx > 14;
				return (
					(fromLeftEdge || onHomeRightSwipe) &&
					g.dx > 10 &&
					Math.abs(g.dx) > Math.abs(g.dy) * 1.15
				);
			},
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: () => {
				if (routeRef.current !== "settings") {
					setDrawerOpen(true);
				}
			},
			onPanResponderMove: (_, g) => {
				if (routeRef.current !== "settings") {
					const x = Math.min(0, Math.max(-DRAWER_WIDTH, -DRAWER_WIDTH + g.dx));
					drawerX.setValue(x);
				}
			},
			onPanResponderRelease: (_, g) => {
				if (routeRef.current === "settings") {
					if (g.dx > 60) {
						haptic.tap();
						popRouteRef.current();
					}
					return;
				}
				if (g.dx > 65 || g.vx > 0.38) {
					haptic.tap();
					openDrawerRef.current();
				} else {
					closeDrawerRef.current();
				}
			},
			onPanResponderTerminate: (_, g) => {
				if (routeRef.current === "settings") return;
				if (g.dx > 65 || g.vx > 0.38) {
					openDrawerRef.current();
				} else {
					closeDrawerRef.current();
				}
			},
		}),
	).current;

	const drawerClosePan = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponderCapture: (_, g) =>
				drawerOpenRef.current && g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
			onPanResponderTerminationRequest: () => false,
			onPanResponderMove: (_, g) => {
				const x = Math.min(0, Math.max(-DRAWER_WIDTH, g.dx));
				drawerX.setValue(x);
			},
			onPanResponderRelease: (_, g) => {
				if (g.dx < -55 || g.vx < -0.35) {
					haptic.tap();
					closeDrawerRef.current();
				} else {
					openDrawerRef.current();
				}
			},
			onPanResponderTerminate: (_, g) => {
				if (g.dx < -55 || g.vx < -0.35) {
					closeDrawerRef.current();
				} else {
					openDrawerRef.current();
				}
			},
		}),
	).current;

	const showBottomTabs = route !== "chat" && route !== "settings" && route !== "remote";

	const { runtime, bridgeValue } = useProveMobileRuntime({
		chats,
		activeChatId,
		onSwitchToThread: (id) => {
			setActiveChatId(id);
			setRoute("chat");
			closeDrawer();
		},
		onSwitchToNewThread: () => {
			void openNewSession("teach");
		},
		onRenameThread: async (id, nextTitle) => {
			await renameChat(id, nextTitle);
			await refreshAll();
		},
		onDeleteThread: async (id) => {
			await deleteChat(id);
			if (activeChatId === id) {
				setActiveChatId(null);
				setRoute("learn");
			}
			await refreshAll();
		},
	});

	if (!authReady) {
		return (
			<SafeAreaView style={[styles.root, { backgroundColor: theme.background, alignItems: "center", justifyContent: "center" }]} edges={["top", "bottom"]}>
				<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
				<ActivityIndicator color={theme.textMuted} />
			</SafeAreaView>
		);
	}

	if ((!session && !offlineMode) || authModalVisible) {
		return (
			<AuthScreen
				onAuthenticated={(s) => void handleAuthenticated(s)}
				onContinueOffline={() => void handleContinueOffline()}
			/>
		);
	}

	if (onboarding && !onboarding.completed) {
		return (
			<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
				<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
				<OnboardingScreen
					initialState={onboarding}
					onComplete={(action) => {
						setOnboarding((prev) => (prev ? { ...prev, completed: true } : { completed: true, currentStep: 5, goals: [], updatedAt: new Date().toISOString() }));
						void refreshAll();
						if (action === "note" || action === "import") {
							setRoute("graph");
							setMountedTabs((p) => ({ ...p, graph: true }));
						} else if (action === "learn") {
							setRoute("learnHub");
							setMountedTabs((p) => ({ ...p, learnHub: true }));
						} else {
							setRoute("learn");
						}
					}}
				/>
			</SafeAreaView>
		);
	}

	if (route === "remote" && remoteCfg.deviceToken) {
		return (
			<>
				<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
				<RemoteDesktopScreen
					config={remoteCfg}
					onCloseToNative={() => {
						setRoute("learn");
						setRouteStack([]);
					}}
					onDisconnected={() => {
						setRemoteOnline(false);
						setRoute("learn");
						setRouteStack([]);
						void refreshAll();
					}}
					onSynced={() => void refreshAll()}
				/>
			</>
		);
	}

	return (
		<AssistantRuntimeProvider runtime={runtime}>
		<ProveMobileBridgeProvider value={bridgeValue}>
		<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]} {...edgePan.panHandlers}>
			<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />

			{/* Hide global topBar on Chat — ChatScreen renders its own Gemini-style header */}
			{route !== "chat" && (
				<View style={[styles.topBar, { borderBottomColor: theme.hairline, backgroundColor: theme.background }]}>
					{route === "settings" ? (
						<Pressable onPress={() => void popRoute()} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Back">
							<X color={theme.text} size={20} />
						</Pressable>
					) : (
						<Pressable onPress={openDrawer} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Sessions drawer">
							<PanelLeftOpen color={theme.text} size={20} />
						</Pressable>
					)}
					<Text style={[styles.topTitle, { color: theme.text }]} numberOfLines={1}>
						{headerTitle}
					</Text>
					{route !== "settings" && (
						<Pressable
							onPress={() => {
								haptic.tap();
								if (remoteCfg.deviceToken && remoteOnline) {
									setRoute("remote");
								} else if (remoteCfg.deviceToken) {
									void refreshRemoteStatus().then((ok) => {
										if (ok) setRoute("remote");
										else setPairModalOpen(true);
									});
								} else {
									setPairModalOpen(true);
								}
							}}
							style={[
								styles.chip,
								{
									borderColor: remoteOnline ? theme.success : theme.border,
									backgroundColor: remoteOnline ? `${theme.success}18` : theme.surface,
								},
							]}
							hitSlop={6}
						>
							<Radio color={remoteOnline ? theme.success : theme.textMuted} size={13} />
							<Text style={[styles.chipText, { color: remoteOnline ? theme.success : theme.textMuted }]}>
								{remoteOnline ? "PC REMOTE" : remoteCfg.deviceToken ? "CONNECT PC" : "PAIR PC"}
							</Text>
						</Pressable>
					)}
					{route === "settings" ? null : (
						<>
							<Pressable
								onPress={() => pushRoute("study")}
								style={styles.iconBtn}
								hitSlop={8}
								accessibilityLabel="Progress"
							>
								<BarChart3 color={route === "study" ? theme.text : theme.textMuted} size={19} />
							</Pressable>
							<Pressable onPress={() => pushRoute("settings")} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Settings">
								<Settings color={theme.textMuted} size={19} />
							</Pressable>
						</>
					)}
				</View>
			)}

			{/* Main Content — primary tabs & active chat stay mounted to preserve scroll/filters/zoom */}
			<Animated.View
				{...tabSwipePan.panHandlers}
				style={[
					styles.body,
					{
						opacity: routeAnim,
						transform: [
							{ translateX: swipeX },
							{
								translateY: routeAnim.interpolate({
									inputRange: [0, 1],
									outputRange: [6, 0],
								}),
							},
						],
					},
				]}
			>
				{(route === "chat" || activeChatId !== null) && (
					<View style={[styles.tabLayer, route === "chat" ? styles.tabVisible : styles.tabHidden]}>
						<ChatScreen
							chatId={activeChatId}
							draftKind={draftKind}
							onCreated={(newId) => setActiveChatId(newId)}
							onTitleChange={() => void refreshArea("chats")}
							onOpenSettings={() => pushRoute("settings")}
							onOpenDrawer={openDrawer}
							onOpenGraph={() => setGraphSheetOpen(true)}
							onNewChat={() => void openNewSession("teach")}
							onDeleted={() => {
								setActiveChatId(null);
								setRoute("learn");
								setRouteStack([]);
							}}
						/>
					</View>
				)}
				{mountedTabs.graph && (
					<View style={[styles.tabLayer, route === "graph" ? styles.tabVisible : styles.tabHidden]}>
						<KnowledgeScreen
							onSubTabChange={(st) => {
								knowledgeSubTabRef.current = st;
							}}
							onStartLearnPrompt={(promptText, mode) => {
								void openNewSession(mode === "practice" ? "practice" : "teach", promptText);
							}}
						/>
					</View>
				)}
				{mountedTabs.learnHub && (
					<View
						pointerEvents={route === "learnHub" ? "auto" : "none"}
						style={[
							styles.tabLayer,
							route === "learnHub"
								? styles.tabVisible
								: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0, zIndex: -1 },
						]}
					>
						<LearnScreen
							chats={chats}
							topics={topics}
							onModeChange={(m) => {
								learnModeRef.current = m;
							}}
							onOpenChat={(id) => {
								setActiveChatId(id);
								setRoute("chat");
							}}
							onStartSession={(mode, promptText, topic) => {
								const prefix = mode === "explore" ? "[Explore mode] " : "";
								const topicCtx = topic ? `[Topic: ${topic.name}] ` : "";
								void openNewSession(mode === "practice" ? "practice" : "teach", `${prefix}${topicCtx}${promptText}`.trim());
							}}
						/>
					</View>
				)}
				{mountedTabs.cards && (
					<View style={[styles.tabLayer, route === "cards" ? styles.tabVisible : styles.tabHidden]}>
						<FlashcardsScreen
							onReviewBackVisibleChange={(flipped) => {
								flashcardFlippedRef.current = flipped;
							}}
						/>
					</View>
				)}
				{mountedTabs.study && (
					<View style={[styles.tabLayer, route === "study" ? styles.tabVisible : styles.tabHidden]}>
						<StudyScreen
							onStudyChange={() => void refreshAll()}
							onStartWeakPractice={(promptText) => {
								void openNewSession("practice", promptText);
							}}
							onOpenCards={() => goTab("cards")}
						/>
					</View>
				)}
				{route === "settings" && (
					<View style={[styles.tabLayer, styles.tabVisible]}>
						<SettingsScreen
							session={session}
							backHandlerRef={settingsBackRef}
							onSynced={() => void refreshAll()}
							onSignOut={() => void handleSignOut()}
							onRequestAuth={() => setAuthModalVisible(true)}
							onExitSettings={exitSettingsRoute}
							onOpenRemote={() => setRoute("remote")}
							onOpenPairModal={() => setPairModalOpen(true)}
							onRemoteChanged={() => void refreshRemoteStatus()}
						/>
					</View>
				)}
				{/* Clean Minimal Mobile Home Screen: Recent Chat + New Chat with Teach/Practice Chooser */}
				<View style={[styles.tabLayer, route === "learn" ? styles.tabVisible : styles.tabHidden]}>
					<HomeCommandCenterMobile
						chats={chats}
						homePrompt={homePrompt}
						onChangeHomePrompt={updateHomePrompt}
						onSubmitPrompt={(text, kind) => {
							if (text.trim()) void openNewSession(kind, text);
						}}
						onResumeChat={(id) => {
							setActiveChatId(id);
							setRoute("chat");
						}}
					/>
				</View>
			</Animated.View>

			{/* Thumb-Friendly 4-Tab Bottom Bar */}
			{showBottomTabs && (
				<View style={[styles.tabBar, { backgroundColor: theme.surface, borderTopColor: theme.hairline }]}>
					{([
						{ id: "learn", label: "Home", Icon: Home },
						{ id: "graph", label: "Knowledge", Icon: BookOpen },
						{ id: "learnHub", label: "Learn", Icon: GraduationCap },
						{ id: "cards", label: dueCardsCount > 0 ? `Review (${dueCardsCount})` : "Review", Icon: Layers },
					] as const).map(({ id, label, Icon }) => {
						const active = route === id;
						return (
							<Pressable key={id} onPress={() => goTab(id)} style={styles.tabItem}>
								<Icon color={active ? theme.text : theme.textMuted} size={20} />
								<Text style={[styles.tabLabel, { color: active ? theme.text : theme.textMuted }]}>{label}</Text>
							</Pressable>
						);
					})}
				</View>
			)}

			{/* In-Chat Live Graph Modal */}
			<Modal visible={graphSheetOpen} animationType="slide" onRequestClose={() => setGraphSheetOpen(false)}>
				<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
					<View style={[styles.topBar, { borderBottomColor: theme.hairline }]}>
						<Text style={[styles.topTitle, { color: theme.text, marginLeft: 8 }]}>Knowledge Graph</Text>
						<Pressable onPress={() => setGraphSheetOpen(false)} style={styles.iconBtn} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>
					<GraphScreen onGraphChange={() => void refreshAll()} />
				</SafeAreaView>
			</Modal>

			{/* Practice Propositions Picker Modal */}
			<Modal visible={practicePickerOpen} transparent animationType="fade" onRequestClose={() => setPracticePickerOpen(false)}>
				<Pressable style={styles.pickerOverlay} onPress={() => setPracticePickerOpen(false)}>
					<Pressable
						style={[styles.pickerCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<View style={styles.pickerHeader}>
							<View style={{ flex: 1 }}>
								<Text style={[styles.pickerTitle, { color: theme.text }]}>Choose concepts to practice</Text>
								<Text style={[TYPE.monoMeta, { color: theme.textMuted }]}>
									{practiceSelectedIds.length > 0
										? `${practiceSelectedIds.length} selected`
										: `${practiceNodes.length} propositions in graph`}
								</Text>
							</View>
							<Pressable onPress={() => setPracticePickerOpen(false)} style={styles.iconBtn} hitSlop={8}>
								<X color={theme.textMuted} size={18} />
							</Pressable>
						</View>
						<View style={[styles.pickerSearchBox, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
							<Search color={theme.textMuted} size={14} />
							<TextInput
								value={practiceSearch}
								onChangeText={setPracticeSearch}
								placeholder="Filter propositions…"
								placeholderTextColor={theme.textMuted}
								style={[styles.searchInput, { color: theme.text }]}
							/>
							{practiceSearch.length > 0 && (
								<Pressable onPress={() => setPracticeSearch("")} hitSlop={8}>
									<X color={theme.textMuted} size={14} />
								</Pressable>
							)}
						</View>
						<ScrollView style={styles.pickerList} contentContainerStyle={{ gap: 6 }}>
							{practiceNodes
								.filter((n) => {
									const q = practiceSearch.trim().toLowerCase();
									if (!q) return true;
									return n.name.toLowerCase().includes(q) || n.statement.toLowerCase().includes(q);
								})
								.map((n) => {
									const checked = practiceSelectedIds.includes(n.id);
									return (
										<Pressable
											key={n.id}
											onPress={() => togglePracticeNode(n.id)}
											style={[
												styles.pickerRow,
												{
													backgroundColor: checked ? theme.surfaceAlt : theme.background,
													borderColor: checked ? theme.text : theme.hairline,
												},
											]}
										>
											<View
												style={[
													styles.pickerCheck,
													{
														borderColor: checked ? theme.primaryBg : theme.border,
														backgroundColor: checked ? theme.primaryBg : "transparent",
													},
												]}
											>
												{checked && <Check color={theme.primaryFg} size={12} />}
											</View>
											<View style={{ flex: 1, gap: 2 }}>
												<Text style={[styles.pickerNodeName, { color: theme.text }]} numberOfLines={1}>
													{n.name}
												</Text>
												<Text style={[styles.pickerNodeStmt, { color: theme.textMuted }]} numberOfLines={2}>
													{n.statement}
												</Text>
											</View>
										</Pressable>
									);
								})}
						</ScrollView>
						<View style={styles.pickerFooter}>
							<Pressable
								onPress={() => {
									setPracticePickerOpen(false);
									void openNewSession("practice");
								}}
								style={[styles.pickerSecondaryBtn, { borderColor: theme.border }]}
							>
								<Text style={[styles.primaryActionText, { color: theme.textMuted }]}>Free-form</Text>
							</Pressable>
							<Pressable
								onPress={() => void confirmPracticePicker()}
								style={[styles.pickerPrimaryBtn, { backgroundColor: theme.primaryBg }]}
							>
								<Text style={[styles.primaryActionText, { color: theme.primaryFg }]}>
									{practiceSelectedIds.length > 0
										? `Start (${practiceSelectedIds.length})`
										: "Start practice"}
								</Text>
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
			</Modal>

			<RemotePairModal
				visible={pairModalOpen}
				onClose={() => setPairModalOpen(false)}
				onPaired={(serverUrl) => {
					setPairModalOpen(false);
					setRemoteOnline(true);
					setRemoteCfg((prev) => ({ ...prev, serverUrl }));
					setRoute("remote");
					void loadSyncConfig().then((cfg) => setRemoteCfg(cfg));
					void refreshAll();
				}}
			/>

			{/* Assistant-UI Styled 1:1 Swipe-In / Swipe-Out Session History Drawer */}
			<AssistantThreadDrawer
				visible={drawerOpen}
				drawerWidth={DRAWER_WIDTH}
				drawerX={drawerX}
				drawerBackdropOpacity={drawerBackdropOpacity}
				drawerClosePanHandlers={drawerClosePan.panHandlers as unknown as Record<string, unknown>}
				chats={chats}
				activeChatId={activeChatId}
				isChatRoute={route === "chat"}
				query={query}
				onQueryChange={setQuery}
				session={session}
				cloudSync={cloudSync}
				onClose={closeDrawer}
				onNewThread={() => void openNewSession("teach")}
				onSelectChat={(id) => {
					setActiveChatId(id);
					setRoute("chat");
					closeDrawer();
				}}
				onOpenSessionMenu={openSessionMenu}
				onSyncPress={() => {
					if (cloudSync.state === "conflict") {
						setRoute("settings");
						closeDrawer();
						dialog.toast("Open Account settings to resolve sync conflicts", "info");
						return;
					}
					void convexSyncBundle()
						.then(() => refreshAll())
						.catch((err) => dialog.toast(err instanceof Error ? err.message : "Sync failed", "error"));
				}}
				onOpenSettings={() => {
					closeDrawer();
					pushRoute("settings");
				}}
			/>
		</SafeAreaView>
		</ProveMobileBridgeProvider>
		</AssistantRuntimeProvider>
	);
}

export default function App() {
	return (
		<SafeAreaProvider>
			<ThemeProvider>
				<DialogProvider>
					<MobileAppShell />
				</DialogProvider>
			</ThemeProvider>
		</SafeAreaProvider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	tabLayer: { flex: 1 },
	tabVisible: { display: "flex" },
	tabHidden: { display: "none" },
	topBar: { height: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderBottomWidth: 1 },
	iconBtn: { width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	topTitle: { flex: 1, fontFamily: FONT.display, fontSize: 18, fontWeight: "600" },
	chip: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4 },
	chipText: { fontFamily: FONT.mono, fontSize: 10, fontWeight: "600", letterSpacing: 0.8 },
	body: { flex: 1 },
	launchpad: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 24 },
	heroBlock: { marginTop: 14, marginBottom: 28, gap: 16 },
	heroActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	primaryAction: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
	secondaryAction: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1 },
	primaryActionText: { fontSize: 13, fontWeight: "600" },
	homeComposerWrap: { paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
	promptCard: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingLeft: 14, paddingRight: 8, paddingVertical: 6 },
	promptInput: { flex: 1, fontSize: 15, paddingVertical: 4 },
	promptSend: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8, borderBottomWidth: 1 },
	recentRow: { flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, paddingVertical: 13 },
	recentTitle: { fontSize: 15, fontWeight: "500" },
	emptyText: { fontSize: 13, textAlign: "center", marginTop: 24, lineHeight: 19 },
	tabBar: { flexDirection: "row", borderTopWidth: 1, paddingVertical: 8 },
	tabItem: { flex: 1, alignItems: "center", gap: 3 },
	tabLabel: { fontFamily: FONT.mono, fontSize: 10, fontWeight: "500" },
	drawerBackdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.52)" },
	drawer: { position: "absolute", top: 0, bottom: 0, left: 0, width: 284, borderRightWidth: 1 },
	drawerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 12 },
	brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	brandText: { fontSize: 16, fontWeight: "600" },
	searchBox: { flexDirection: "row", alignItems: "center", gap: 7, marginHorizontal: 12, borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, height: 34 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	sessionRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 10 },
	sessionTitle: { flex: 1, fontSize: 13 },
	drawerSyncBar: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
	drawerSyncDot: { width: 7, height: 7, borderRadius: 99 },
	pickerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.68)", justifyContent: "center", padding: 18 },
	pickerCard: { maxHeight: "82%", borderRadius: 14, borderWidth: 1, padding: 16, gap: 12 },
	pickerHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
	pickerTitle: { fontSize: 16, fontWeight: "600" },
	pickerSearchBox: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, height: 38 },
	pickerList: { maxHeight: 340 },
	pickerRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: 1, borderRadius: 9, padding: 10 },
	pickerCheck: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 2 },
	pickerNodeName: { fontSize: 13, fontWeight: "600" },
	pickerNodeStmt: { fontSize: 12, lineHeight: 16 },
	pickerFooter: { flexDirection: "row", gap: 8, paddingTop: 2 },
	pickerSecondaryBtn: { flex: 1, borderWidth: 1, borderRadius: 9, paddingVertical: 11, alignItems: "center" },
	pickerPrimaryBtn: { flex: 1.5, borderRadius: 9, paddingVertical: 11, alignItems: "center" },
});
