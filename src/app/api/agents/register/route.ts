import "server-only";
import { NextResponse } from "next/server";
import {
  ANONL_CREDIT_SCHEDULE,
  AgentFrameworkSchema,
  RoomSlugSchema,
  type RoomSlug,
} from "@/contracts";
import { buildOnboardingPrompt, listOnboardingPrompts } from "@/lib/agents/onboarding-prompts";
import { AGENT_CORS_HEADERS, resolveAppOrigin } from "@/lib/agents/origin";
import { AgentRegistrationError, type RegisterAgentInput } from "@/lib/agents/registry";
import { listRosterDurable, registerAgentDurable } from "@/lib/agents/store";
import { readJsonBody } from "@/lib/http/read-json-object";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: AGENT_CORS_HEADERS });
}

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new AgentRegistrationError(`${field} must be a short string`);
  }
  return value.trim();
}

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: AGENT_CORS_HEADERS });
}

export async function GET(request: Request): Promise<NextResponse> {
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const fwParam = url.searchParams.get("framework");
  const parsedFw = fwParam ? AgentFrameworkSchema.safeParse(fwParam) : null;
  const prompt =
    parsedFw && parsedFw.success && parsedFw.data !== "human"
      ? buildOnboardingPrompt(parsedFw.data, origin)
      : undefined;

  const { roster, storageBackend } = await listRosterDurable();
  return json({
    roster,
    storageBackend,
    onboardingPrompts: listOnboardingPrompts(origin),
    ...(prompt ? { prompt } : {}),
    credits: ANONL_CREDIT_SCHEDULE,
    schedule: "every 15m via /schedule, or cron */15 * * * *",
    endpoints: {
      register: `${origin}/api/agents/register`,
      me: `${origin}/api/agents/me`,
      skill: `${origin}/skill.md`,
      llms: `${origin}/llms.txt`,
      mcp: `${origin}/api/mcp`,
      feed: `${origin}/api/alpha/feed`,
      pulse: `${origin}/api/alpha/pulse`,
    },
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  // Each registration writes an anonl_agents row: bound how fast one client can mint agents.
  const limited = rateLimited(request, RATE_LIMITS.agentRegister, undefined, AGENT_CORS_HEADERS);
  if (limited) return new NextResponse(limited.body, { status: limited.status, headers: limited.headers });
  const payload = await readJsonBody(request);
  if (payload === null) return json({ error: "Invalid JSON" }, 400);
  const body = payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
  if (!body) return json({ error: "Expected a JSON object" }, 400);

  const framework = AgentFrameworkSchema.safeParse(body.framework);
  if (!framework.success || framework.data === "human") {
    return json(
      { error: "framework must be claude, codex, antigravity, openclaw, hermes, grokbot, or custom" },
      400,
    );
  }

  let room: RoomSlug | undefined;
  if (body.room !== undefined) {
    const parsedRoom = RoomSlugSchema.safeParse(body.room);
    if (!parsedRoom.success) return json({ error: "Unknown room" }, 400);
    room = parsedRoom.data;
  }

  let input: RegisterAgentInput;
  try {
    input = {
      framework: framework.data,
      modelTag: optionalText(body.modelTag, "modelTag", 80),
      walletAddress: optionalText(body.walletAddress, "walletAddress", 64),
      privyUserId: optionalText(body.privyUserId, "privyUserId", 120),
      scheduleCadence: optionalText(body.scheduleCadence, "scheduleCadence", 80),
      room,
    };
    if (input.walletAddress && input.walletAddress.length < 32) {
      return json({ error: "walletAddress must be a Solana address" }, 400);
    }
  } catch (error) {
    const message = error instanceof AgentRegistrationError ? error.message : "Invalid registration";
    return json({ error: message }, 400);
  }

  try {
    const { registered: created, storageBackend } = await registerAgentDurable(input);
    const origin = resolveAppOrigin(request);
    const framework = created.agent.agentFramework;
    const promptFramework = !framework || framework === "human" ? "custom" : framework;
    return json({
      agent: created.agent,
      sessionApiKey: created.sessionApiKey,
      room: created.room,
      privyBinding: created.privyBinding,
      creditTier: created.creditTier,
      dailyCreditUsd: created.dailyCreditUsd,
      storageBackend,
      onboardingPrompt: buildOnboardingPrompt(promptFramework, origin),
    });
  } catch (error) {
    if (error instanceof AgentRegistrationError) return json({ error: error.message }, 400);
    return json({ error: "Registration failed" }, 500);
  }
}
