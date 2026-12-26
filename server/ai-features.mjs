// Approved Phase 3 AI Intelligence features:
// 1. Customer conversation summaries
// 2. Editable follow-up suggestions
// 3. Multilingual transcription translation (preserving original)
// 4. Call analysis (via server/voice.mjs & server/agent.mjs)
// 5. Advisory employee performance insights (no automated employment decisions)
import { z } from "zod";
import { check } from "./meta.mjs";
import { pipelineOf } from "../app/config-studio.mjs";

const summarySchema = z.object({
  requirements: z.string().trim().max(1200),
  history: z.string().trim().max(1200),
  objections: z.string().trim().max(1200),
  discussionPoints: z.string().trim().max(1200),
  pendingActions: z.string().trim().max(1200),
  nextSteps: z.string().trim().max(1200),
});

const followupSchema = z.object({
  message: z.string().trim().max(1800),
  suggestedTiming: z.string().trim().max(200),
  nextAction: z.string().trim().max(400),
});

async function callGatewayOrOpenAI(env, systemPrompt, userPrompt) {
  const gateway = env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN;
  const key = gateway ? env.NEON_AI_GATEWAY_TOKEN : env.OPENAI_API_KEY;
  check(key, "Configure Neon AI Gateway or OpenAI API key to use AI insights.");
  const url = gateway
    ? `${env.NEON_AI_GATEWAY_BASE_URL.replace(/\/+$/, "")}/responses`
    : "https://api.openai.com/v1/responses";
  const model = gateway
    ? env.NEON_AI_GATEWAY_MODEL || "gpt-4o-mini"
    : "gpt-4o-mini";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  check(res.ok, "AI provider could not process this request.");
  const body = await res.json();
  return (
    body.output_text ||
    body.output?.flatMap((x) => x.content || []).find((x) => x.text)?.text ||
    ""
  );
}

function tryJson(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

/** Records of one customer that this person may read. What they cannot open in the CRM is not summarised for them either. */
const about = async (all, gate, lead, kind) =>
  (await all("SELECT * FROM records WHERE kind=? AND json_extract(data,'$.lead')=? ORDER BY updated", kind, lead.id)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind })).filter(gate.visible);

export async function handleAi({ x, env, all, find, gate, audit, now, owner, studioConfig, within = { sql: "", values: [] } }) {
  const pipeline = pipelineOf(studioConfig);
  const { action } = x;
  check(studioConfig.modules?.ai?.enabled !== false, "The AI assistant is switched off.");
  const aiConfigured = Boolean(
    (env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN) ||
      env.OPENAI_API_KEY,
  );

  if (action === "summarize_lead") {
    const lead = await find(x.leadId);
    check(lead?.kind === "lead" && gate.visible(lead), "Lead not found or outside your access.");
    const notes = await about(all, gate, lead, "note");
    const msgs = await about(all, gate, lead, "msg");
    const calls = await about(all, gate, lead, "call");
    const tasks = (await about(all, gate, lead, "task")).filter((t) => !t.done);

    if (!aiConfigured) {
      return {
        source: "context",
        summary: {
          requirements: `${lead.service} (Stage: ${lead.stage}, Est. value: ${lead.value || 0})`,
          history: `${msgs.length} messages, ${calls.length} calls, ${notes.length} notes recorded.`,
          objections: notes.slice(-3).map((n) => n.body).join(" | ") || "No objections logged yet.",
          discussionPoints: msgs.slice(-3).map((m) => m.body).join(" | ") || "No recent messages.",
          pendingActions: tasks.map((t) => t.title).join(", ") || "No open tasks.",
          nextSteps: lead.stage === pipeline.first ? "Schedule initial discovery call." : "Follow up on pending proposal/requirements.",
        },
      };
    }

    const contextText = JSON.stringify({
      lead: { name: lead.name, company: lead.company, service: lead.service, stage: lead.stage, value: lead.value },
      notes: notes.slice(-8).map((n) => n.body),
      messages: msgs.slice(-12).map((m) => `${m.dir}: ${m.body}`),
      calls: calls.slice(-5).map((c) => `${c.direction} (${c.outcome}): ${c.note}`),
      openTasks: tasks.map((t) => t.title),
    });
    const raw = await callGatewayOrOpenAI(
      env,
      "Return ONLY valid JSON with keys: requirements, history, objections, discussionPoints, pendingActions, nextSteps. Keep each concise and grounded in the provided CRM data.",
      contextText,
    );
    const parsed = summarySchema.safeParse(tryJson(raw));
    check(parsed.success, "Could not parse AI conversation summary.");
    await audit(`AI summarized lead ${lead.name}`).run();
    return { source: "ai", summary: parsed.data };
  }

  if (action === "suggest_followup") {
    const lead = await find(x.leadId);
    check(lead?.kind === "lead" && gate.visible(lead), "Lead not found or outside your access.");
    const msgs = await about(all, gate, lead, "msg");
    const notes = await about(all, gate, lead, "note");

    if (!aiConfigured) {
      return {
        source: "context",
        suggestion: {
          message: `Hi ${lead.name}, following up on your ${lead.service} enquiry. Let me know a convenient time to connect this week.`,
          suggestedTiming: "Within 24 hours (10:00 AM - 12:00 PM)",
          nextAction: `Send message and update ${lead.stage} status.`,
        },
      };
    }

    const raw = await callGatewayOrOpenAI(
      env,
      "Return ONLY valid JSON with keys: message, suggestedTiming, nextAction. Draft a polite, editable follow-up message grounded in the customer context.",
      JSON.stringify({
        lead: { name: lead.name, service: lead.service, stage: lead.stage },
        recentMessages: msgs.slice(-8).map((m) => `${m.dir}: ${m.body}`),
        recentNotes: notes.slice(-5).map((n) => n.body),
      }),
    );
    const parsed = followupSchema.safeParse(tryJson(raw));
    check(parsed.success, "Could not parse AI follow-up suggestion.");
    await audit(`AI suggested follow-up for ${lead.name}`).run();
    return { source: "ai", suggestion: parsed.data };
  }

  if (action === "translate_transcript") {
    check(gate.can("calls", "transcript"), "Your access does not include call transcripts.");
    const text = String(x.transcript || "").trim();
    const targetLanguage = String(x.targetLanguage || "English").trim().slice(0, 32);
    check(text.length > 0 && text.length <= 12000, "Provide a valid transcript to translate.");
    check(aiConfigured, "Configure Neon AI Gateway or OpenAI API key to translate transcripts.");
    const translation = await callGatewayOrOpenAI(
      env,
      `Translate the following customer call transcript into ${targetLanguage}. Preserve speaker intent and mixed-language context accurately. Return plain translated text only.`,
      text,
    );
    await audit(`AI translated transcript to ${targetLanguage}`).run();
    return { original: text, targetLanguage, translation: translation.trim() };
  }

  if (action === "employee_insights") {
    check(owner || gate.access.scope === "all", "Manager or owner access required for team performance insights.");
    const leads = (await all("SELECT * FROM records WHERE kind='lead'" + within.sql, ...within.values)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind })).filter(gate.inWorkspace);
    const tasks = (await all("SELECT * FROM records WHERE kind='task'" + within.sql, ...within.values)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind })).filter(gate.inWorkspace);
    const calls = (await all("SELECT * FROM records WHERE kind='call'" + within.sql, ...within.values)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind })).filter(gate.inWorkspace);
    const members = (await all("SELECT * FROM records WHERE kind='member'" + within.sql, ...within.values)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind })).filter(gate.inWorkspace);

    const metrics = members.map((m) => {
      const mLeads = leads.filter((l) => l.owner === m.id);
      const won = mLeads.filter((l) => pipeline.isWon(l.stage)).length;
      const mTasks = tasks.filter((t) => t.owner === m.id);
      const doneTasks = mTasks.filter((t) => t.done).length;
      const mCalls = calls.filter((c) => c.agent === m.name || c.loggedBy === m.id);
      return {
        memberId: m.id,
        name: m.name,
        role: m.role,
        leadsCount: mLeads.length,
        wonCount: won,
        conversionRate: mLeads.length ? Math.round((won / mLeads.length) * 100) : 0,
        callsCompleted: mCalls.length,
        tasksTotal: mTasks.length,
        tasksCompleted: doneTasks,
        taskCompletionRate: mTasks.length ? Math.round((doneTasks / mTasks.length) * 100) : 0,
      };
    });

    let coaching = "Review conversion and follow-up completion trends in 1-on-1 coaching sessions. AI insights are advisory only.";
    if (aiConfigured && metrics.length) {
      try {
        coaching = await callGatewayOrOpenAI(
          env,
          "Provide 3 brief, constructive, advisory coaching suggestions for the sales team based on these metrics. Never recommend automated firing or disciplinary action.",
          JSON.stringify(metrics),
        );
      } catch {
        // Fallback to deterministic advisory guidance if AI gateway is unavailable
      }
    }
    return { metrics, coaching, advisoryOnly: true, generatedAt: now };
  }

  check(false, "Unknown AI action.");
}
