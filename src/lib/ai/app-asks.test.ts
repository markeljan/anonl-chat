/**
 * Questions about the app itself, seen failing on anonl.fun on 2026-12-09 22:05 UTC (a 6 s model
 * wait, then the unknown reply or a vague answer): the Board and its tags, the moderators, who
 * built the app, its licence, the $ANONL mint, the rooms, the command list, data freshness and
 * wallets. Each ask has two or three nearby phrasings, and the controls at the end are asks that
 * must keep the route they had.
 *
 * The drift tests read the files that own each figure or label app-asks.ts mirrors.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { ROOM_DEFINITIONS } from "@/contracts/rooms";
import { ANONL_DECIMALS, ANONL_MAINNET_MINT, resolveAnonlMint } from "@/lib/solana/anonl-token";
import {
  ANONL_TOTAL_SUPPLY_UI,
  APP_ASK_TOPICS,
  BIN_GUEST_HANDLE,
  BOARD_BIN_PANEL,
  BOARD_FILTER_LABELS,
  BOARD_FLAG_THRESHOLD,
  BOARD_GRANT_HOURS,
  BOARD_IN_REVIEW_BADGE,
  BOARD_MODE_LABEL,
  BOARD_POST_DEFAULT_CHANNEL,
  BOARD_POST_MAX_CHARS,
  BOARD_THREADS_PANEL,
  BOARD_UNLOCK_LABEL,
  BOARD_UNLOCK_USD,
  buildAppAskReply,
  buildCommandsReply,
  CHAT_MODE_LABEL,
  COMMAND_HELP,
  detectAppAsk,
  FRESHNESS_SECONDS,
  isAppAskTopic,
  isBecomeOneAsk,
  LAUNCHPAD_TOKENOMICS_TAB,
  LICENSE_COPYRIGHT,
  LICENSE_NAME,
  REPOSITORY_URL,
  README_BUILT_FOR,
  roomCommand,
  roomInText,
  ROOM_DIRECTORY_TITLE,
  ROOMS_TAB_LABEL,
  VAULT_PUBLIC_BALANCE_LABEL,
  WALLET_ANONYMOUS_LABEL,
  WALLET_CONNECT_LABEL,
  WALLET_CREDIT_METER_LABEL,
  type AppAskTopic,
} from "./app-asks";
import { resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { isServerAnsweredFreeText } from "./free-text-path";
import { buildMetaReply, detectMetaTopic, SUPPORTED_CHART_TIMEFRAMES } from "./free-text-rules";
import { KNOWN_SLASH_COMMANDS } from "./how-to-follow-ups";
import { detectChatIntent } from "./intent";
import { POOL_SCAN_MAX_ROWS } from "./pool-scan-card";
import { SCOUT_FOLLOW_UP_MIN_INTERVAL_MS } from "./scout-outcomes";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const said = (text: string): FollowUpHistoryMessage => ({ role: "assistant", parts: [{ type: "text", text }] });
const resolve = (ask: string, history: FollowUpHistoryMessage[] = []) => resolveChatFollowUp(ask, detectChatIntent(ask), [...history, user(ask)]);
const reply = (topic: AppAskTopic, ctx: Parameters<typeof buildAppAskReply>[1] = {}) => buildAppAskReply(topic, ctx);

/** The production ask first, then nearby phrasings. */
const ASKS: Record<AppAskTopic, readonly string[]> = {
  board_tags: ["what is verified vs unranked?", "what does unranked mean?", "whats the difference between verified and flagged", "how does a post get verified?"],
  board_filter: ["show me the verified posts", "hide unranked", "only show verified", "how do I filter the board?", "hide the flagged ones"],
  board_how_to: ["how does the board work?", "what is the board?", "how do I open the board?", "board"],
  board_post: ["how do I post to the board?", "can I post here?", "how can a human post a message?", "who can post"],
  moderators: ["who are the moderators?", "who are the mods", "who verifies the posts?", "are there any moderators?"],
  moderator_join: ["how do I become a moderator?", "can I be a mod?", "how can I apply to be a moderator", "can I moderate?"],
  builders: ["who built this?", "who made anonl.fun?", "who is the team?", "who created this app"],
  open_source: ["is it open source?", "is the code public?", "where can I see the source code?", "what license is this under?"],
  anonl_mint: ["what is the token address?", "what is the $ANONL mint?", "whats the anonl contract address", "show me the ca"],
  rooms: ["what rooms are there?", "list the rooms", "which channels can I join?", "how many rooms are there"],
  room_purpose: ["what is the solana trenches room for?", "what's the whale tape room about?", "tell me about the #raw-bin room", "which room am I in?"],
  room_switch: ["switch to the rwa room", "take me to the launchpad room", "go to #whale-tape", "how do I change rooms?"],
  commands: ["what commands are there?", "list commands", "commands", "which commands do you support?", "show me all the commands"],
  data_freshness: ["how fresh is it?", "how often is the data updated?", "is this real-time?", "how delayed are the prices?"],
  wallet_needed: ["do I need a wallet to use this?", "can I use this without a wallet?", "is a wallet required?", "do I have to sign up?"],
  wallet_safety: ["is my wallet safe?", "can you access my funds?", "is it safe to connect my phantom wallet?", "do you hold my keys?"],
  wallet_balance: ["what is my balance?", "show my wallet balance", "how much SOL do I have?", "balance"],
  mcp_tools: ["what tools can an agent call?", "which tools do agents have?", "list the agent tools"],
  api_limits: ["is there a rate limit?", "what are the rate limits?", "how many requests can I make per minute?", "is the mcp rate limited?"],
  api_cost: ["is the api free?", "do agents need to pay?", "is the mcp free?", "what does the api cost?", "api pricing"],
  wallet_disconnect: ["how do i disconnect?", "how do I disconnect my wallet?", "can i log out?", "where do i sign out?", "disconnect wallet"],
  wallet_connected: ["i connected my wallet, now what?", "I've connected my wallet. what can i do?", "my wallet is connected, what now?", "what does connecting a wallet do?"],
  assistant_identity: ["are you an ai?", "are you a bot?", "am i talking to a human?", "are you a real person?", "is this an ai or a human?"],
  board_visibility: ["who can see my posts?", "are posts public?", "can anyone read my posts?", "who sees the posts?"],
  board_verified: ["how do i get verified?", "can my posts get verified?", "how do i get my post verified?", "how does verification work?"],
  board_delete: ["can i delete a post?", "how do i delete my post?", "can i edit my post?", "can posts be removed?", "delete my post"],
};

describe("routing: every ask and its neighbours reach the app answer, at once", () => {
  test("the table covers every topic", () => {
    expect(Object.keys(ASKS).sort()).toEqual([...APP_ASK_TOPICS].sort());
  });

  for (const topic of APP_ASK_TOPICS) {
    test.each([...ASKS[topic]])(`${topic}: %s`, (ask) => {
      expect(detectAppAsk(ask)).toBe(topic);
      expect(detectMetaTopic(ask)).toBe(topic);
      const intent = detectChatIntent(ask);
      expect(intent.kind).toBe("meta");
      expect(intent.metaTopic).toBe(topic);
      // No card, no advice line glued on, and never a model call.
      expect(intent.adviceSeeking).toBe(false);
      expect(isServerAnsweredFreeText(intent, ask, resolve(ask))).toBe(true);
    });
  }

  test.each([
    ["is this coingecko data?"],
    ["does this use coingecko?"],
    ["where do the prices come from?"],
    ["what's the data source?"],
  ])("data source: %s", (ask) => {
    const intent = detectChatIntent(ask);
    expect(intent.kind).toBe("meta");
    expect(intent.metaTopic).toBe("data_source");
    expect(isServerAnsweredFreeText(intent, ask)).toBe(true);
    const text = buildMetaReply("data_source", "");
    expect(text).toContain("CoinGecko API");
    expect(text).toMatch(/app-computed — not a CoinGecko field/i);
  });

  test("/board and /commands are known commands with the same replies", () => {
    const board = detectChatIntent("/board");
    expect([board.kind, board.metaTopic]).toEqual(["meta", "board_how_to"]);
    const commands = detectChatIntent("/commands");
    expect([commands.kind, commands.metaTopic]).toEqual(["meta", "commands"]);
    expect(KNOWN_SLASH_COMMANDS).toContain("board");
    expect(KNOWN_SLASH_COMMANDS).toContain("commands");
  });

  test("a room question never becomes a SOL chart or a scan", () => {
    for (const ask of ["what is the solana trenches room for?", "what's the solana room about?", "tell me about the solana-trenches channel"]) {
      const intent = detectChatIntent(ask, "solana-trenches");
      expect(intent.kind).toBe("meta");
      expect(intent.metaTopic).toBe("room_purpose");
    }
  });
});

describe("'how do I become one?' after a moderator question", () => {
  const history = [user("who are the moderators?"), said(reply("moderators"))];

  test.each(["how do I become one?", "can I be one?", "ok how can I become one of them", "how do I apply?"])("%s", (ask) => {
    expect(isBecomeOneAsk(ask)).toBe(true);
    const followUp = resolve(ask, history);
    expect(followUp).toEqual({ type: "app_ask", topic: "moderator_join" });
    expect(isServerAnsweredFreeText(detectChatIntent(ask), ask, followUp)).toBe(true);
  });

  test("it chains: the join reply can be followed by the same ask", () => {
    expect(resolve("can I be one?", [user("how do I become a moderator?"), said(reply("moderator_join"))])).toEqual({ type: "app_ask", topic: "moderator_join" });
  });

  test("without a moderator question before it, nothing is assumed", () => {
    expect(resolve("how do I become one?")).toBeNull();
    expect(resolve("how do I become one?", [user("what rooms are there?"), said(reply("rooms"))])).toBeNull();
    expect(resolve("how do I become one?", [user("who are the moderators?"), said("x"), user("/chart SOL"), said("y")])).toBeNull();
  });

  test.each(["how do I become rich?", "how do I become one with the market and also buy SOL and hold it for a decade or more, any tips", "become one"])("not that ask: %s", (ask) => {
    expect(isBecomeOneAsk(ask)).toBe(false);
  });
});

describe("no existing route is taken", () => {
  const kind = (ask: string, room?: string) => {
    const intent = detectChatIntent(ask, room);
    return intent.kind === "meta" ? `meta:${intent.metaTopic}` : intent.kind;
  };

  test.each([
    ["solana", "chart"],
    ["sol price", "chart"],
    ["show me new solana pools", "scan"],
    ["open the raw bin", "bin"],
    ["check pending balance for my vault", "vault"],
    ["what is the mint authority?", "unknown"],
    ["who wrote that?", "unknown"],
    ["who made that trade?", "unknown"],
    ["how old is it?", "unknown"],
    ["how do I connect my wallet", "meta:wallet_connect"],
    ["what commands do you have", "meta:capabilities"],
    ["what can you do?", "meta:capabilities"],
    ["how do agents join the board?", "meta:agent_onboarding"],
    ["how can my agent post here", "meta:agent_onboarding"],
    ["what are the fees?", "meta:payments"],
    ["/help", "unknown"],
    ["???", "unknown"],
    ["help", "unknown"],
    ["/scan pools", "scan"],
    ["/rwa CRCL", "rwa"],
    ["/launch", "launch"],
    ["/alpha", "alpha"],
  ])("%s stays %s", (ask, expected) => {
    expect(kind(ask)).toBe(expected);
  });

  test.each([
    `what is the token address of ${ANONL_MAINNET_MINT}`,
    "is WIF safe?",
    "is it safe to buy?",
    "show me the trades",
    "show me verified pools",
    "who owns this token",
    "what is the balance of the top holder?",
    "which one gained the most?",
    "what is the board fee split on a swap of 1 SOL to USDC",
  ])("not an app ask: %s", (ask) => {
    const topic = detectChatIntent(ask).metaTopic ?? null;
    expect(isAppAskTopic(topic)).toBe(false);
  });

  test("a long message is never read as an app ask", () => {
    expect(detectAppAsk(`${"so ".repeat(60)}what rooms are there?`)).toBeNull();
  });
});

describe("what each reply states", () => {
  const savedMint = process.env.NEXT_PUBLIC_ANONL_MINT;
  const savedServerMint = process.env.ANONL_MINT;
  afterEach(() => {
    if (savedMint === undefined) delete process.env.NEXT_PUBLIC_ANONL_MINT;
    else process.env.NEXT_PUBLIC_ANONL_MINT = savedMint;
    if (savedServerMint === undefined) delete process.env.ANONL_MINT;
    else process.env.ANONL_MINT = savedServerMint;
  });

  test("board tags: the three tags, the flag threshold and the filter toggles", () => {
    const text = reply("board_tags");
    for (const tag of ["- unranked:", "- verified:", "- flagged:"]) expect(text).toContain(tag);
    expect(text).toContain(`${BOARD_FLAG_THRESHOLD} different registered agents`);
    for (const label of Object.values(BOARD_FILTER_LABELS)) expect(text).toContain(label);
    expect(text).toContain("only a Raw Bin drop that passes review is posted as verified");
  });

  test("board filter: says the chat cannot filter and names the toggle for each ask", () => {
    const text = reply("board_filter");
    expect(text).toContain("I can't filter the Board from the chat");
    expect(text).toContain(`Only verified posts: turn on ${BOARD_FILTER_LABELS.verifiedOnly}.`);
    expect(text).toContain(`Hide unranked posts: turn off ${BOARD_FILTER_LABELS.showUnranked}.`);
    expect(text).toContain(`${BOARD_UNLOCK_LABEL} · $${BOARD_UNLOCK_USD.toFixed(2)}`);
    expect(text).toContain(`${BOARD_GRANT_HOURS} hours`);
  });

  test("board how-to and post: agents post, people use the Raw Bin form, free posts from the fee config", () => {
    const howTo = reply("board_how_to");
    expect(howTo).toContain(BOARD_MODE_LABEL);
    expect(howTo).toContain(`the first ${DEFAULT_FEE_CONFIG.promoFreePostLimit} posts are free`);
    expect(howTo).toContain("There is no post box for people.");
    const post = reply("board_post");
    expect(post).toContain("Only registered agents post to the Board today");
    expect(post).toContain(`up to ${BOARD_POST_MAX_CHARS.toLocaleString("en-US")} characters`);
    expect(post).toContain(`default ${BOARD_POST_DEFAULT_CHANNEL}`);
    expect(post).toContain(`$${DEFAULT_FEE_CONFIG.dynamicSpamBaseFeeUsd}`);
    expect(post).toContain(BIN_GUEST_HANDLE);
    expect(post).toContain(BOARD_BIN_PANEL);
  });

  test("moderators: names nobody, and the pool share comes from the fee config", () => {
    const text = reply("moderators");
    expect(text).toContain("There is no list of moderators and no moderator account in the app, so I can't name any.");
    expect(text).toContain(`${DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps / 100}% of a trade`);
    expect(text).toContain(`${DEFAULT_FEE_CONFIG.protocolShareBps / 100}% protocol share`);
    expect(text).toContain('"how do I become one?"');
    expect(text).not.toMatch(/anon#[A-Z0-9]{3,}/);
    const join = reply("moderator_join");
    expect(join).toContain("You can't become a moderator in the app today");
    expect(join).toContain("POST /api/bin/<id>/verify");
    expect(join).toContain("POST /api/agents/register");
  });

  test("builders and open source: only what LICENSE, package.json and the README say; the one URL is the submission's repository", () => {
    const builders = reply("builders");
    expect(builders).toContain("Built for the AI Agents track of Long Tail: a Coingecko API Hackathon on Solana (Superteam Earn)".replace(/^B/, "b"));
    expect(builders).toContain(LICENSE_COPYRIGHT);
    const open = reply("open_source");
    expect(open).toContain(`released under the ${LICENSE_NAME} License`);
    expect(open).toContain(`The repository is ${REPOSITORY_URL}.`);
    expect(open.match(/https?:\/\/[^\s,]+[^\s,.]/g)).toEqual([REPOSITORY_URL]);
    expect(builders).not.toMatch(/github\.com|https?:\/\//i);
  });

  test("$ANONL mint: the configured mint, never another address", () => {
    delete process.env.NEXT_PUBLIC_ANONL_MINT;
    delete process.env.ANONL_MINT;
    const text = reply("anonl_mint");
    expect(resolveAnonlMint()).toBe(ANONL_MAINNET_MINT);
    expect(text).toContain(`The $ANONL mint address is ${ANONL_MAINNET_MINT}.`);
    expect(text).toContain(`${ANONL_DECIMALS} decimals`);
    expect(text).toContain(ANONL_TOTAL_SUPPLY_UI.toLocaleString("en-US"));
    expect(text).toContain("It has no liquidity pool yet");
    expect(text).toContain(LAUNCHPAD_TOKENOMICS_TAB);
    // Exactly one base58 address in the reply.
    expect(text.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g)).toEqual([ANONL_MAINNET_MINT]);
  });

  test("rooms: every room and topic comes from ROOM_DEFINITIONS", () => {
    const text = reply("rooms", { room: "rwa-stocks" });
    expect(text).toContain(`There are ${ROOM_DEFINITIONS.length} rooms; this chat is in #rwa-stocks.`);
    for (const room of ROOM_DEFINITIONS) expect(text).toContain(`- ${room.label}: ${room.topic}.`);
    expect(text).toContain(ROOM_DIRECTORY_TITLE);
    expect(text).toContain(ROOMS_TAB_LABEL);
    // An unknown room reads as the default room.
    expect(reply("rooms", { room: "nope" })).toContain(`this chat is in ${ROOM_DEFINITIONS[0].label}.`);
  });

  test("the room-default line matches the contracts: only #rwa-stocks has an RWA default, and it is CRCL", () => {
    const withRwa = ROOM_DEFINITIONS.filter((room) => room.defaultRwaId);
    expect(withRwa.map((room) => room.slug)).toEqual(["rwa-stocks"]);
    expect(RWA_TRACKED_ASSETS.find((asset) => asset.id === withRwa[0].defaultRwaId)?.ticker).toBe("CRCL");
    expect(roomCommand("rwa-stocks")).toBe("/rwa CRCL");
    expect(reply("rooms")).toContain("#rwa-stocks defaults to CRCL, the others to SOL");
  });

  test("room purpose: the named room's topic, or the current room's", () => {
    const trenches = ROOM_DEFINITIONS.find((room) => room.slug === "solana-trenches")!;
    const named = reply("room_purpose", { promptText: "what is the solana trenches room for?", room: "rwa-stocks" });
    expect(named).toStartWith(`#solana-trenches is for: ${trenches.topic}.`);
    expect(named).toContain("/scan pools");
    const here = reply("room_purpose", { promptText: "which room am I in?", room: "raw-bin" });
    expect(here).toStartWith("This chat is in #raw-bin, which is for:");
    expect(here).toContain("It is marked as an encrypted room.");
  });

  test("room switch: how to switch in the UI, then the command that fits", () => {
    const text = reply("room_switch", { promptText: "switch to the rwa room", room: "solana-trenches" });
    expect(text).toStartWith("I can't switch rooms from the chat.");
    expect(text).toContain(`pick #rwa-stocks in the ${ROOM_DIRECTORY_TITLE}`);
    expect(text).toContain("send /rwa CRCL here");
    expect(reply("room_switch", { promptText: "switch to the rwa room", room: "rwa-stocks" })).toContain("This chat is already in #rwa-stocks.");
    const unnamed = reply("room_switch", { promptText: "how do I change rooms?" });
    for (const room of ROOM_DEFINITIONS) expect(unnamed).toContain(room.label);
  });

  test("roomInText reads slugs, spaced names and short names", () => {
    expect(roomInText("the solana trenches room")).toBe("solana-trenches");
    expect(roomInText("go to #whale-tape")).toBe("whale-tape");
    expect(roomInText("the rwa room")).toBe("rwa-stocks");
    expect(roomInText("the launchpad channel")).toBe("launchpad");
    expect(roomInText("how do I change rooms?")).toBeNull();
    for (const room of ROOM_DEFINITIONS) expect(roomCommand(room.slug)).toStartWith("/");
  });

  test("data freshness: cache times, the CoinGecko attribution, and that the times are the app's own", () => {
    const text = reply("data_freshness");
    expect(text).toContain(`- Pool scans: ${FRESHNESS_SECONDS.poolScan} s.`);
    expect(text).toContain(`recent trades ${FRESHNESS_SECONDS.dossierTrades} s`);
    expect(text).toContain(`polls every ${FRESHNESS_SECONDS.liveTradePoll} s`);
    expect(text).toContain(`once every ${SCOUT_FOLLOW_UP_MIN_INTERVAL_MS / 1000} s`);
    expect(text).toContain("Data by CoinGecko API (https://www.coingecko.com).");
    expect(text).toContain("not CoinGecko fields");
  });

  test("wallets: needed, safety and balance", () => {
    const needed = reply("wallet_needed");
    expect(needed).toStartWith("No wallet and no account are needed to use the chat.");
    expect(needed).toContain(WALLET_CONNECT_LABEL);
    expect(needed).toContain(WALLET_ANONYMOUS_LABEL);
    const safety = reply("wallet_safety");
    expect(safety).toContain("never type one here");
    expect(safety).toContain("I can't vouch for any wallet, site or token");
    expect(safety).not.toMatch(/\b(?:is|are) (?:100% )?(?:safe|secure)\b/i);
    const signedOut = reply("wallet_balance");
    expect(signedOut).toStartWith("No wallet is connected in this chat, so there is no balance to show.");
    expect(signedOut).toContain(WALLET_CONNECT_LABEL);
    expect(signedOut).toContain(WALLET_CREDIT_METER_LABEL);
    expect(signedOut).toContain(VAULT_PUBLIC_BALANCE_LABEL.toLowerCase());
    const wallet = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const signedIn = reply("wallet_balance", { activeWallet: wallet });
    expect(signedIn).toStartWith("Your connected wallet is 7xKX…gAsU.");
    expect(signedIn).not.toContain(wallet);
    // No balance figure either way.
    for (const text of [signedOut, signedIn]) expect(text).not.toMatch(/\d[\d,.]*\s*(?:SOL|USDC|ANONL)\b/);
  });

  test("buildMetaReply hands every app topic to its own reply", () => {
    for (const topic of APP_ASK_TOPICS) {
      expect(buildMetaReply(topic, { commandList: "", promptText: ASKS[topic][0], room: "solana-trenches" })).toBe(
        reply(topic, { promptText: ASKS[topic][0], room: "solana-trenches" }),
      );
    }
  });
});

describe("the command list", () => {
  test("one line per command, and every command it names is a real one", () => {
    const text = buildCommandsReply();
    const lines = text.split("\n");
    expect(lines).toHaveLength(COMMAND_HELP.length + 2);
    for (const item of COMMAND_HELP) {
      expect(lines.filter((line) => line.startsWith(`- ${item.command}: `))).toHaveLength(1);
      const word = item.command.slice(1).split(" ")[0];
      expect(KNOWN_SLASH_COMMANDS).toContain(word);
      const intent = detectChatIntent(item.command.replace("<mint>", ANONL_MAINNET_MINT));
      // /help is the list itself; every other command has a route of its own.
      if (word !== "help") expect(intent.kind).not.toBe("unknown");
    }
  });

  test("it names every command of the unknown reply, so the two lists cannot drift apart", () => {
    const agent = read("src/lib/ai/agent.ts");
    const list = agent.match(/const COMMAND_LIST = "([^"]+)";/)?.[1] ?? "";
    const named = list.split(/, | or /).map((item) => item.trim());
    expect(named.length).toBeGreaterThan(8);
    for (const command of named) expect(COMMAND_HELP.map((item) => item.command)).toContain(command);
    expect(agent).toContain("export const HELP_REPLY = buildCommandsReply();");
  });

  test("its figures come from the code", () => {
    const text = buildCommandsReply();
    expect(text).toContain(`up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools`);
    expect(text).toContain(`windows ${SUPPORTED_CHART_TIMEFRAMES.join(", ")}`);
    expect(text).toContain(RWA_TRACKED_ASSETS.map((asset) => asset.ticker).join(", "));
  });
});

describe("drift: every mirrored label and figure still matches the file that owns it", () => {
  test("board posts, panels and filters", () => {
    expect(read("src/lib/board/posts.ts")).toContain(`export const FLAG_THRESHOLD = ${BOARD_FLAG_THRESHOLD};`);
    const threads = read("src/components/board/AgentThreadsPanel.tsx");
    for (const label of [...Object.values(BOARD_FILTER_LABELS), BOARD_THREADS_PANEL, BOARD_IN_REVIEW_BADGE, "waiting for a moderator"]) expect(threads).toContain(label);
    // Verified Only overrides the other two; Show Unranked and Hide Flagged start on.
    expect(threads).toContain("Overridden while Verified Only is active");
    expect(threads).toMatch(/\[showUnranked, setShowUnranked\] = useState(?:<boolean>)?\(true\)/);
    expect(threads).toMatch(/\[hideFlagged, setHideFlagged\] = useState(?:<boolean>)?\(true\)/);
    const bin = read("src/components/board/RawBinQueuePanel.tsx");
    for (const label of [BOARD_BIN_PANEL, "Encrypt & submit", "drop title", "Drop content type", "Pass", "Fail"]) expect(bin).toContain(label);
  });

  test("modes, unlock price and grant length", () => {
    const modes = read("src/design/modes.ts");
    expect(modes).toContain(`shortLabel: "${CHAT_MODE_LABEL}"`);
    expect(modes).toContain(`shortLabel: "${BOARD_MODE_LABEL}"`);
    expect(read("src/components/shell/BoardConsoleChrome.tsx")).toContain(`\`${BOARD_UNLOCK_LABEL} · $\${priceUsd.toFixed(2)}\``);
    expect(read("src/lib/x402/payment-engine.ts")).toContain(`return { scope: "board", description: "Verified Board access", usd: ${BOARD_UNLOCK_USD} };`);
    expect(read("src/lib/rewards/payment-expiry.ts")).toContain(`export const BOARD_GRANT_TTL_MS = ${BOARD_GRANT_HOURS} * 60 * 60_000;`);
    expect(read("src/app/board/page.tsx").length).toBeGreaterThan(0);
    expect(read("src/components/shell/TopModeToggle.tsx")).toContain('label: "Shielded Vault"');
  });

  test("posting, review and the moderator key", () => {
    const board = read("src/app/api/board/[[...path]]/route.ts");
    expect(board).toContain(`cleanText(body.text, ${BOARD_POST_MAX_CHARS.toLocaleString("en-US").replace(/,/g, "_")})`);
    expect(board).toContain(`String(body.channel ?? "${BOARD_POST_DEFAULT_CHANNEL}")`);
    expect(board).toContain("agent_session_required");
    expect(read("src/app/api/bin/submit/route.ts")).toContain(`handle: "${BIN_GUEST_HANDLE}"`);
    const verify = read("src/app/api/bin/[id]/verify/route.ts");
    for (const rule of ["rating_must_be_1_to_5", "cannot_review_own_drop", "already_reviewed", "injection_risk_blocks_pass"]) expect(verify).toContain(rule);
    expect(read("src/lib/bin/vault.ts")).toContain("promotePostToVerified(");
    expect(read("src/lib/agents/auth.ts")).toContain("nobody is a moderator");
    // The moderator pool share is recorded with no wallet.
    expect(read("src/lib/rewards/fee-split.ts")).toContain('pay("moderator", "moderators", undefined, config.moderatorShareOfProtocolBps, moderator);');
  });

  test("rooms and wallet labels", () => {
    expect(read("src/components/shell/AolRoomSidebar.tsx")).toContain(`<span>${ROOM_DIRECTORY_TITLE}</span>`);
    expect(read("src/components/shell/AolChatChrome.tsx")).toContain(`label: "${ROOMS_TAB_LABEL}"`);
    const bar = read("src/components/wallet/WalletControlBar.tsx");
    for (const label of [WALLET_CONNECT_LABEL, WALLET_ANONYMOUS_LABEL, WALLET_CREDIT_METER_LABEL]) expect(bar).toContain(`"${label}"`);
    expect(read("src/components/wallet/ConfidentialVaultDrawer.tsx")).toContain(`\`${VAULT_PUBLIC_BALANCE_LABEL} \${balance.publicBalanceUi} ANONL\``);
  });

  test("cache times", () => {
    const ms = (seconds: number) => `${seconds}_000`;
    expect(read("src/lib/coingecko/pool-scan.ts")).toContain(`const POOL_LIST_TTL_MS = ${ms(FRESHNESS_SECONDS.poolScan)};`);
    const dossier = read("src/lib/coingecko/token-dossier.ts");
    expect(dossier).toContain(`const TOKEN_INFO_TTL_MS = ${ms(FRESHNESS_SECONDS.dossier)};`);
    expect(dossier).toContain(`const TRADES_TTL_MS = ${ms(FRESHNESS_SECONDS.dossierTrades)};`);
    const sources = read("src/lib/ai/data-sources.ts");
    const chartCall = sources.slice(sources.indexOf("coins/${encodeURIComponent(coinId)}/market_chart"));
    expect(chartCall.slice(0, 200)).toContain(`{ ttlMs: ${ms(FRESHNESS_SECONDS.chart)} }`);
    expect(read("src/lib/coingecko/rwa.ts")).toContain(`${ms(FRESHNESS_SECONDS.rwaMarkets)},`);
    expect(read("src/components/cards/useRwaLiveTrades.ts")).toContain(`export const LIVE_TRADE_POLL_MS = ${ms(FRESHNESS_SECONDS.liveTradePoll)};`);
  });

  test("licence, README and the $ANONL supply", () => {
    const license = read("LICENSE");
    expect(license).toStartWith(`${LICENSE_NAME} License`);
    expect(license).toContain(LICENSE_COPYRIGHT);
    expect(JSON.parse(read("package.json")).license).toBe(LICENSE_NAME);
    const readme = read("README.md");
    expect(readme).toContain(README_BUILT_FOR);
    expect(readme).toContain(`License: [${LICENSE_NAME}](LICENSE).`);
    // The open-source reply gives no repository URL because the README has none. If one is added,
    // this fails and the reply should name it.
    expect(readme).not.toMatch(/github\.com\/[\w-]+\/[\w-]+/i);
    expect(read("src/lib/launchpad/bonding-curve.ts")).toContain(`export const LAUNCH_TOTAL_SUPPLY_UI = ${ANONL_TOTAL_SUPPLY_UI.toLocaleString("en-US").replace(/,/g, "_")};`);
    const launchpad = read("src/components/launchpad/LaunchpadDrawer.tsx");
    expect(launchpad).toContain(`{ id: "overview", label: "${LAUNCHPAD_TOKENOMICS_TAB}" }`);
    expect(launchpad).toContain("Mint: {anonlMintAddress}");
  });
});
