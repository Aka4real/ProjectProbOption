import type { RoomCapitalSplit, RoomDigestPayload, RoomPostRecord } from "./types";

const STANDARD_DISCLAIMER =
  "These are structured discussion themes grounded strictly in room posts and live on-chain odds — not verified conclusions or financial advice. Prediction markets carry risk of total loss.";

/**
 * Pure deterministic Bull/Bear + On-Chain Capital Conviction Digest.
 * Always succeeds with zero external LLM dependency, zero hallucination risk, and exact post ID citations.
 */
export function buildDeterministicRoomDigest(params: {
  roomTitle: string;
  marketQuestion: string | null;
  spotYes: number | null;
  posts: RoomPostRecord[];
  capitalSplit: RoomCapitalSplit;
}): {
  summary: RoomDigestPayload;
  sourcePostIds: string[];
} {
  const visible = params.posts.filter((p) => p.status === "visible");
  const bullPosts = visible.filter((p) => p.postType === "bull");
  const bearPosts = visible.filter((p) => p.postType === "bear");
  const questionPosts = visible.filter((p) => p.postType === "question");
  const evidencePosts = visible.filter((p) => p.postType === "evidence" || p.evidenceUrls.length > 0);

  const bullCase = bullPosts.slice(0, 4).map((p) => ({
    summary: p.body.length > 180 ? `${p.body.slice(0, 177)}…` : p.body,
    citedPostIds: [p.id],
  }));

  const bearCase = bearPosts.slice(0, 4).map((p) => ({
    summary: p.body.length > 180 ? `${p.body.slice(0, 177)}…` : p.body,
    citedPostIds: [p.id],
  }));

  const unansweredQuestions = questionPosts.slice(0, 3).map((p) => ({
    question: p.body.length > 160 ? `${p.body.slice(0, 157)}…` : p.body,
    citedPostIds: [p.id],
  }));

  const citedSources: Array<{ url: string; postId: string }> = [];
  const seenUrls = new Set<string>();
  for (const p of evidencePosts) {
    for (const url of p.evidenceUrls) {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        citedSources.push({ url, postId: p.id });
      }
      if (citedSources.length >= 8) break;
    }
    if (citedSources.length >= 8) break;
  }

  const oddsText =
    params.spotYes != null
      ? `Implied YES probability is currently ${(params.spotYes * 100).toFixed(1)}% (NO ${((1 - params.spotYes) * 100).toFixed(1)}%) on Spark $PREDICT pm-AMM.`
      : "Live $PREDICT odds will appear once a market is pinned and active.";

  const splitText =
    params.capitalSplit.totalTrackedExposureUsdc > 0
      ? ` Across ${params.capitalSplit.verifiedHolderCount} verified room participant(s), tracked on-chain exposure totals $${params.capitalSplit.totalTrackedExposureUsdc.toFixed(2)}.`
      : " No verified open exposure has been recorded in this room yet.";

  const headline = `${bullPosts.length} Bull vs. ${bearPosts.length} Bear post(s) across ${visible.length} discussion entries in ${params.roomTitle}.`;

  return {
    summary: {
      headline,
      bullCase,
      bearCase,
      unansweredQuestions,
      citedSources,
      marketContext: `${params.marketQuestion ? `${params.marketQuestion} — ` : ""}${oddsText}${splitText}`,
      capitalSplit: params.capitalSplit,
      disclaimer: STANDARD_DISCLAIMER,
    },
    sourcePostIds: visible.slice(0, 20).map((p) => p.id),
  };
}

/**
 * Validates any LLM-returned digest strictly against real room post IDs so no citation
 * can ever be fabricated. Returns null if validation fails, triggering deterministic fallback.
 */
export function validateGroundedDigestJson(
  raw: unknown,
  validPostIds: Set<string>,
  fallback: RoomDigestPayload,
): RoomDigestPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.headline !== "string" || obj.headline.trim().length < 5) return null;

  const filterPoints = (arr: unknown): Array<{ summary: string; citedPostIds: string[] }> => {
    if (!Array.isArray(arr)) return [];
    const out: Array<{ summary: string; citedPostIds: string[] }> = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      if (typeof r.summary !== "string" || !r.summary.trim()) continue;
      const cited = Array.isArray(r.citedPostIds)
        ? r.citedPostIds.filter((id): id is string => typeof id === "string" && validPostIds.has(id))
        : [];
      if (cited.length === 0) continue; // Reject uncited/hallucinated claims!
      out.push({ summary: r.summary.trim().slice(0, 260), citedPostIds: cited });
    }
    return out.slice(0, 4);
  };

  const filterQuestions = (arr: unknown): Array<{ question: string; citedPostIds: string[] }> => {
    if (!Array.isArray(arr)) return [];
    const out: Array<{ question: string; citedPostIds: string[] }> = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      if (typeof r.question !== "string" || !r.question.trim()) continue;
      const cited = Array.isArray(r.citedPostIds)
        ? r.citedPostIds.filter((id): id is string => typeof id === "string" && validPostIds.has(id))
        : [];
      if (cited.length === 0) continue;
      out.push({ question: r.question.trim().slice(0, 220), citedPostIds: cited });
    }
    return out.slice(0, 3);
  };

  return {
    headline: obj.headline.trim().slice(0, 220),
    bullCase: filterPoints(obj.bullCase),
    bearCase: filterPoints(obj.bearCase),
    unansweredQuestions: filterQuestions(obj.unansweredQuestions),
    citedSources: fallback.citedSources,
    marketContext:
      typeof obj.marketContext === "string" && obj.marketContext.trim().length > 10
        ? obj.marketContext.trim().slice(0, 320)
        : fallback.marketContext,
    capitalSplit: fallback.capitalSplit,
    disclaimer: STANDARD_DISCLAIMER,
  };
}

/**
 * Gated P2 Source-Grounded AI Room Analyst.
 * Uses server-side GEMINI_API_KEY or OPENAI_API_KEY when configured; validates strict post-ID
 * grounding; automatically degrades to deterministic Bull/Bear + capital-conviction fallback.
 */
export async function generateGroundedRoomDigest(params: {
  roomTitle: string;
  marketQuestion: string | null;
  spotYes: number | null;
  posts: RoomPostRecord[];
  capitalSplit: RoomCapitalSplit;
}): Promise<{
  mode: "llm_grounded" | "deterministic_fallback";
  summary: RoomDigestPayload;
  sourcePostIds: string[];
}> {
  const det = buildDeterministicRoomDigest(params);
  const visible = params.posts.filter((p) => p.status === "visible").slice(0, 20);
  if (visible.length === 0) {
    return { mode: "deterministic_fallback", ...det };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) {
    return { mode: "deterministic_fallback", ...det };
  }

  const validPostIds = new Set(visible.map((p) => p.id));
  const promptPayload = {
    roomTitle: params.roomTitle,
    marketQuestion: params.marketQuestion,
    impliedYesPct: params.spotYes != null ? Number((params.spotYes * 100).toFixed(1)) : null,
    posts: visible.map((p) => ({
      id: p.id,
      type: p.postType,
      badge: p.liveBadge?.label ?? p.positionSnapshot?.label ?? "Observer",
      body: p.body,
      urls: p.evidenceUrls,
    })),
  };

  const systemInstruction = [
    "You are a neutral, strictly bounded prediction-market discussion summarizer.",
    "Summarize ONLY the provided room posts. Never predict outcomes, never recommend trades, never invent facts or URLs.",
    "Return valid JSON matching: { headline: string, bullCase: [{ summary, citedPostIds }], bearCase: [{ summary, citedPostIds }], unansweredQuestions: [{ question, citedPostIds }], marketContext: string }.",
    "Every bullCase, bearCase, and unansweredQuestions item MUST cite at least one exact post id from the provided posts array.",
  ].join(" ");

  try {
    let rawJsonText = "";
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: `${systemInstruction}\n\nDATA:\n${JSON.stringify(promptPayload)}` }],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      }
    } else if (openaiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: JSON.stringify(promptPayload) },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        rawJsonText = data.choices?.[0]?.message?.content ?? "";
      }
    }

    if (rawJsonText) {
      const parsed = JSON.parse(rawJsonText);
      const validated = validateGroundedDigestJson(parsed, validPostIds, det.summary);
      if (validated) {
        return {
          mode: "llm_grounded",
          summary: validated,
          sourcePostIds: [...validPostIds],
        };
      }
    }
  } catch {
    // Graceful degradation to deterministic Bull/Bear + capital-conviction digest
  }

  return { mode: "deterministic_fallback", ...det };
}
