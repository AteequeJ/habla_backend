// Habla conversation engine.
//
// POST /functions/v1/converse  (Authorization: Bearer <user access token>)
//   { "action": "start", "scenario_id": "taqueria-order" }
//     -> creates a session and the character's opening line
//   { "action": "reply", "session_id": "<uuid>", "text": "Hola, quiero tres tacos" }
//     -> saves the learner's turn, asks the AI for the in-character reply + corrections + word glosses,
//        taught at the learner's CEFR level
//   { "action": "lookup", "message_id": "<uuid>", "word": "pongo" }
//     -> English translation + meaning of one word in one of the user's messages (saved in meta.glosses)
//
// AI provider: set AI_PROVIDER in functions/.env to "gemini" (GEMINI_API_KEY, free tier)
// or "anthropic" (ANTHROPIC_API_KEY). Defaults to gemini.
//
// Clients can only READ sessions/messages (RLS); all writes happen here with the service role.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@^1.14.0";
import { betaJSONSchemaOutputFormat } from "npm:@anthropic-ai/sdk@^1.14.0/helpers/beta/json-schema";

const AI_PROVIDER = (Deno.env.get("AI_PROVIDER") ?? "gemini").toLowerCase();
const ANTHROPIC_MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-opus-5-5";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash";
const MAX_USER_TEXT = 1000;
const MAX_HISTORY_MESSAGES = 60;
const FREE_DAILY_TURNS = Number(Deno.env.get("FREE_DAILY_TURNS") ?? "50");

const ERROR_CATEGORIES = [
  "ser_estar",
  "gender_agreement",
  "number_agreement",
  "verb_conjugation",
  "preterite_imperfect",
  "subjunctive",
  "por_para",
  "prepositions",
  "articles",
  "pronouns",
  "word_order",
  "vocabulary",
  "spelling_accents",
  "register",
  "other",
] as const;

const ERROR_LABELS: Record<string, string> = {
  ser_estar: "ser vs estar",
  gender_agreement: "gender agreement",
  number_agreement: "singular/plural agreement",
  verb_conjugation: "verb conjugation",
  preterite_imperfect: "preterite vs imperfect",
  subjunctive: "the subjunctive",
  por_para: "por vs para",
  prepositions: "prepositions",
  articles: "articles",
  pronouns: "pronouns",
  word_order: "word order",
  vocabulary: "word choice",
  spelling_accents: "spelling and accents",
  register: "tú/usted register",
};

// ---------------------------------------------------------------------------
// Level-adaptive teaching (docs/05-level-adaptive-teaching.md)
// ---------------------------------------------------------------------------

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
type Cefr = (typeof CEFR_LEVELS)[number];

type LevelRules = {
  canDo: string;
  language: string;
  corrections: string;
  maxCorrections: number;
  english: string;
};

const LEVEL_RULES: Record<Cefr, LevelRules> = {
  A1: {
    canDo: "greet, introduce themselves, order simple things, use numbers and basic needs.",
    language:
      "1–2 very short sentences (about 8 words each). Present tense only. Only the most common ~500 words. " +
      "Repeat key words from the learner's message so they hear them used correctly. Ask one simple question at a time, often yes/no or either/or.",
    corrections:
      "Correct only mistakes that block meaning or are very basic (e.g. wrong verb person). At most 1 correction per turn; pick the most useful one. Ignore accents.",
    maxCorrections: 1,
    english:
      "If the learner seems stuck or writes in English, you may add the key Spanish word with its English in parentheses, e.g. \"la cuenta (the bill)\".",
  },
  A2: {
    canDo: "handle simple routine tasks, describe their background, talk about recent past events.",
    language:
      "1–3 short sentences. Present, 'ir a' + infinitive, and simple preterite. Common everyday vocabulary (~1500 words). Avoid idioms and the subjunctive.",
    corrections: "At most 2 corrections per turn, the most important first. Ignore missing accents unless they change meaning.",
    maxCorrections: 2,
    english: "Use English only if the learner writes in English; then give at most one key Spanish word.",
  },
  B1: {
    canDo: "deal with travel situations, give opinions and reasons, describe plans and experiences.",
    language:
      "2–3 natural sentences. Preterite vs imperfect, future, conditional, and simple subjunctive after 'querer que' / 'esperar que'. Everyday idioms are fine if clear from context.",
    corrections: "At most 3 corrections per turn. Include ser/estar, por/para, and preterite/imperfect errors.",
    maxCorrections: 3,
    english: "No English in replies.",
  },
  B2: {
    canDo: "argue a point, explain advantages and disadvantages, discuss abstract topics fluently.",
    language:
      "Natural length and speed. Full range of tenses including the subjunctive and conditionals. Use idioms typical of your region.",
    corrections: "Correct all real errors, including register (tú/usted) and unnatural word choice. At most 4 per turn.",
    maxCorrections: 4,
    english: "No English.",
  },
  C1: {
    canDo: "express themselves fluently and precisely, with nuance, in social and professional situations.",
    language: "Native-like. Colloquialisms and slang of your region, humour, implied meaning.",
    corrections:
      "Correct errors and also phrasing that is correct but unnatural (explanation starts with 'More natural:'). At most 4 per turn.",
    maxCorrections: 4,
    english: "No English.",
  },
  C2: {
    canDo: "understand virtually everything and express fine shades of meaning.",
    language: "Fully native, fast and idiomatic, as you would speak to a local friend.",
    corrections: "Only real errors and clearly unidiomatic phrasing. At most 4 per turn.",
    maxCorrections: 4,
    english: "No English.",
  },
};

const isCefr = (v: unknown): v is Cefr => CEFR_LEVELS.includes(v as Cefr);
const levelIndex = (l: Cefr) => CEFR_LEVELS.indexOf(l);

// Parts of speech for word glosses (declared before turnSchema, which uses them).
const POS = [
  "noun", "verb", "adjective", "adverb", "pronoun", "preposition",
  "conjunction", "article", "interjection", "other",
] as const;

const turnSchema = {
  type: "object",
  properties: {
    reply: {
      type: "string",
      description: "Your next line, in Spanish, fully in character.",
    },
    translation: {
      type: "string",
      description: "A natural English translation of `reply`.",
    },
    corrections: {
      type: "array",
      description:
        "Mistakes in the learner's LAST message only. Empty if it was correct or only had trivial slips.",
      items: {
        type: "object",
        properties: {
          original: { type: "string", description: "The learner's wrong fragment, verbatim." },
          corrected: { type: "string", description: "The corrected fragment." },
          explanation: { type: "string", description: "One short sentence in English." },
          category: { type: "string", enum: [...ERROR_CATEGORIES] },
        },
        required: ["original", "corrected", "explanation", "category"],
        additionalProperties: false,
      },
    },
    goal_achieved: {
      type: "boolean",
      description: "True once the success criteria are fully met.",
    },
    glosses: {
      type: "array",
      description:
        "A dictionary entry for EVERY distinct word in `reply` (skip punctuation, numbers and names), so the learner can tap any word.",
      items: glossItemSchema(),
    },
  },
  required: ["reply", "translation", "corrections", "goal_achieved", "glosses"],
  additionalProperties: false,
} as const;

const turnFormat = betaJSONSchemaOutputFormat(turnSchema);

// Tap-to-translate (docs/06-tap-to-translate.md): one entry per word of a Spanish sentence.
function glossItemSchema() {
  return {
    type: "object",
    properties: {
      form: { type: "string", description: "The word exactly as it appears in the sentence, lowercase." },
      lemma: { type: "string", description: "Dictionary form, e.g. 'poner' for 'pongo', 'bueno' for 'buenas'." },
      pos: { type: "string", enum: [...POS] },
      translation: { type: "string", description: "English translation as used here, 1–4 words." },
      meaning: {
        type: "string",
        description:
          "One short English sentence: what it means in THIS sentence; for verbs include tense and person; mention idioms it is part of.",
      },
    },
    required: ["form", "lemma", "pos", "translation", "meaning"],
    additionalProperties: false,
  } as const;
}

const lookupSchema = {
  type: "object",
  properties: { gloss: glossItemSchema() },
  required: ["gloss"],
  additionalProperties: false,
} as const;

const lookupFormat = betaJSONSchemaOutputFormat(lookupSchema);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) throw new HttpError(401, "Missing access token");
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth.user) throw new HttpError(401, "Not signed in");
    const userId = auth.user.id;

    const body = await req.json().catch(() => ({}));
    switch (body.action) {
      case "start":
        return json(await startSession(db, userId, String(body.scenario_id ?? "")));
      case "reply":
        return json(
          await reply(db, userId, String(body.session_id ?? ""), String(body.text ?? "")),
        );
      case "lookup":
        return json(
          await lookup(db, userId, String(body.message_id ?? ""), String(body.word ?? "")),
        );
      default:
        throw new HttpError(400, "Unknown action");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});

// ---------------------------------------------------------------------------

async function startSession(db: SupabaseClient, userId: string, scenarioId: string) {
  const { data: scenario } = await db
    .from("scenarios")
    .select("id, opening_line")
    .eq("id", scenarioId)
    .eq("is_active", true)
    .maybeSingle();
  if (!scenario) throw new HttpError(404, "Scenario not found");

  const { data: profile } = await db
    .from("profiles")
    .select("cefr_level")
    .eq("user_id", userId)
    .maybeSingle();

  const { data: session, error } = await db
    .from("sessions")
    .insert({
      user_id: userId,
      scenario_id: scenario.id,
      kind: "scenario",
      cefr_level: profile?.cefr_level ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;

  const { data: opening, error: msgError } = await db
    .from("messages")
    .insert({
      session_id: session.id,
      user_id: userId,
      role: "assistant",
      text: scenario.opening_line,
    })
    .select("id, role, text, meta, created_at")
    .single();
  if (msgError) throw msgError;

  // Record the attempt without downgrading an earlier result.
  await db
    .from("can_do_progress")
    .upsert(
      { user_id: userId, scenario_id: scenario.id, last_played: new Date().toISOString() },
      { onConflict: "user_id,scenario_id", ignoreDuplicates: true },
    );

  return { session_id: session.id, messages: [opening] };
}

async function reply(db: SupabaseClient, userId: string, sessionId: string, rawText: string) {
  const text = rawText.trim();
  if (!text) throw new HttpError(400, "Message is empty");
  if (text.length > MAX_USER_TEXT) throw new HttpError(400, "Message is too long");

  const { data: session } = await db
    .from("sessions")
    .select("id, user_id, scenario_id, ended_at, cefr_level")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session || session.user_id !== userId) throw new HttpError(404, "Session not found");
  if (session.ended_at) throw new HttpError(409, "This conversation has ended");

  const [{ data: profile }, { data: usage }, { data: weak }] = await Promise.all([
    db.from("profiles").select("cefr_level, plan, display_name").eq("user_id", userId).single(),
    db
      .from("usage")
      .select("chat_turns")
      .eq("user_id", userId)
      .eq("day", new Date().toISOString().slice(0, 10))
      .maybeSingle(),
    db
      .from("error_profile")
      .select("category")
      .eq("user_id", userId)
      .neq("category", "other")
      .order("count", { ascending: false })
      .limit(3),
  ]);
  if (profile?.plan !== "pro" && (usage?.chat_turns ?? 0) >= FREE_DAILY_TURNS) {
    throw new HttpError(429, "You've reached today's free conversation limit. Come back tomorrow!");
  }

  const { data: scenario } = await db
    .from("scenarios")
    .select(
      "title, setting, goal, success_criteria, cefr_min, cefr_max, characters(name, region, persona, speaking_style)",
    )
    .eq("id", session.scenario_id)
    .single();
  if (!scenario) throw new HttpError(404, "Scenario not found");

  const { data: history } = await db
    .from("messages")
    .select("role, text")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true })
    .limit(MAX_HISTORY_MESSAGES);

  // Level taught at: the session's snapshot, else the profile's, else the scene's easiest.
  const level: Cefr = [session.cefr_level, profile?.cefr_level, scenario.cefr_min].find(isCefr) ?? "A1";
  const weakSpots = (weak ?? []).map((r) => ERROR_LABELS[r.category] ?? r.category);

  const turn = await askTurn(
    buildSystemPrompt(scenario, level, weakSpots, profile?.display_name),
    history ?? [],
    text,
  );
  // Keep the learner from being buried in corrections at low levels, whatever the model sent.
  turn.corrections = turn.corrections.slice(0, LEVEL_RULES[level].maxCorrections);

  // Save both turns only after the AI answered, so a failed call leaves no orphan message.
  const { data: saved, error: insertError } = await db
    .from("messages")
    .insert([
      {
        session_id: sessionId,
        user_id: userId,
        role: "user",
        text,
        meta: { corrections: turn.corrections },
      },
      {
        session_id: sessionId,
        user_id: userId,
        role: "assistant",
        text: turn.reply,
        meta: { translation: turn.translation, glosses: turn.glosses },
      },
    ])
    .select("id, role, text, meta, created_at");
  if (insertError) throw insertError;
  // Both rows share a created_at default; order them explicitly for the client.
  saved.sort((a, b) => (a.role === "user" ? -1 : 1) - (b.role === "user" ? -1 : 1));

  await Promise.all([
    recordErrors(db, userId, sessionId, turn.corrections),
    db.rpc("increment_usage", { p_user: userId, p_turns: 1 }),
    turn.goal_achieved ? completeSession(db, userId, sessionId, session.scenario_id) : null,
  ]);

  return {
    messages: saved,
    corrections: turn.corrections,
    goal_achieved: turn.goal_achieved,
  };
}

// ---------------------------------------------------------------------------

type Gloss = {
  form: string;
  lemma: string;
  pos: string;
  translation: string;
  meaning: string;
};

type Turn = {
  reply: string;
  translation: string;
  corrections: { original: string; corrected: string; explanation: string; category: string }[];
  goal_achieved: boolean;
  glosses: Gloss[];
};

type History = { role: "user" | "assistant"; text: string }[];

// The APIs expect the conversation to open with a user turn; the character speaks first,
// so a short stage direction stands in for that first user turn.
const SCENE_START = "(The learner approaches you. Start the scene.)";

async function askTurn(system: string, history: History, userText: string): Promise<Turn> {
  const raw = await askAI(
    system,
    [{ role: "user", text: SCENE_START }, ...history, { role: "user", text: userText }],
    turnSchema,
    turnFormat,
  );
  return normalizeTurn(raw);
}

/** One structured-output call to the configured provider; returns the parsed JSON. */
function askAI(
  system: string,
  messages: History,
  schema: Record<string, unknown>,
  claudeFormat: ReturnType<typeof betaJSONSchemaOutputFormat>,
): Promise<unknown> {
  switch (AI_PROVIDER) {
    case "gemini":
      return askGemini(system, messages, schema);
    case "anthropic":
      return askClaude(system, messages, claudeFormat);
    default:
      throw new HttpError(503, `AI is misconfigured on the server (unknown AI_PROVIDER "${AI_PROVIDER}").`);
  }
}

let anthropic: Anthropic | undefined; // created on first use; reads ANTHROPIC_API_KEY

async function askClaude(
  system: string,
  history: History,
  format: ReturnType<typeof betaJSONSchemaOutputFormat>,
): Promise<unknown> {
  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    throw new HttpError(503, "AI is not configured on the server (missing ANTHROPIC_API_KEY).");
  }
  anthropic ??= new Anthropic();

  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((m) => ({
    role: m.role,
    content: m.text,
  }));

  let response;
  try {
    response = await anthropic.beta.messages.parse({
      model: ANTHROPIC_MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format },
      system,
      messages,
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) {
      throw new HttpError(503, "The tutor is busy right now. Try again in a moment.");
    }
    if (e instanceof Anthropic.AuthenticationError) {
      throw new HttpError(503, "AI is misconfigured on the server (invalid API key).");
    }
    throw e;
  }

  if (response.stop_reason === "refusal") {
    throw new HttpError(422, "The tutor couldn't respond to that. Try rephrasing.");
  }
  if (!response.parsed_output) {
    throw new Error(`Unparseable model output (stop_reason=${response.stop_reason})`);
  }
  return response.parsed_output;
}

async function askGemini(
  system: string,
  history: History,
  schema: Record<string, unknown>,
): Promise<unknown> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    throw new HttpError(503, "AI is not configured on the server (missing GEMINI_API_KEY).");
  }

  const contents = history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.text }],
  }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          maxOutputTokens: 4000,
          // A short in-character reply needs little reasoning; default thinking makes turns slow.
          thinkingConfig: { thinkingLevel: "low" },
        },
      }),
    },
  );

  if (!res.ok) {
    const detail = await res.text();
    console.error(`Gemini error ${res.status}: ${detail}`);
    if (res.status === 429 || res.status === 503) {
      throw new HttpError(503, "The tutor is busy right now. Try again in a moment.");
    }
    if (res.status === 401 || res.status === 403 || /API key/i.test(detail)) {
      throw new HttpError(503, "AI is misconfigured on the server (invalid GEMINI_API_KEY).");
    }
    throw new Error(`Gemini request failed (${res.status})`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  if (data.promptFeedback?.blockReason || ["SAFETY", "PROHIBITED_CONTENT"].includes(candidate?.finishReason)) {
    throw new HttpError(422, "The tutor couldn't respond to that. Try rephrasing.");
  }
  const raw = (candidate?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("");

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Unparseable Gemini output (finishReason=${candidate?.finishReason})`);
  }
}

// Providers mostly honour the schema, but never trust it blindly: the UI depends on these shapes.

// deno-lint-ignore no-explicit-any
function normalizeTurn(t: any): Turn {
  if (typeof t?.reply !== "string" || typeof t?.translation !== "string") {
    throw new Error("AI output is missing reply/translation");
  }
  const categories: readonly string[] = ERROR_CATEGORIES;
  return {
    reply: t.reply,
    translation: t.translation,
    // deno-lint-ignore no-explicit-any
    corrections: (Array.isArray(t.corrections) ? t.corrections : [])
      .filter((c: any) => c && typeof c.original === "string" && typeof c.corrected === "string")
      .map((c: any) => ({
        original: c.original,
        corrected: c.corrected,
        explanation: String(c.explanation ?? ""),
        category: categories.includes(c.category) ? c.category : "other",
      })),
    goal_achieved: t.goal_achieved === true,
    glosses: normalizeGlosses(t.glosses),
  };
}

function normalizeGloss(g: unknown): Gloss | null {
  // deno-lint-ignore no-explicit-any
  const x = g as any;
  if (!x || typeof x.form !== "string" || typeof x.translation !== "string") return null;
  const form = x.form.trim().toLowerCase();
  if (!form) return null;
  return {
    form,
    lemma: typeof x.lemma === "string" && x.lemma.trim() ? x.lemma.trim() : form,
    pos: (POS as readonly string[]).includes(x.pos) ? x.pos : "other",
    translation: x.translation.trim(),
    meaning: typeof x.meaning === "string" ? x.meaning.trim() : "",
  };
}

function normalizeGlosses(list: unknown): Gloss[] {
  const seen = new Set<string>();
  const out: Gloss[] = [];
  for (const g of Array.isArray(list) ? list : []) {
    const gloss = normalizeGloss(g);
    if (gloss && !seen.has(gloss.form)) {
      seen.add(gloss.form);
      out.push(gloss);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Word lookup: the fallback when a tapped word has no gloss yet (the learner's own messages,
// or words the model skipped). The result is saved on the message, so each word is looked up once.
// ---------------------------------------------------------------------------

const WORD_RE = /[\p{L}\p{M}]+/gu;

async function lookup(db: SupabaseClient, userId: string, messageId: string, rawWord: string) {
  const word = rawWord.trim().toLowerCase();
  if (!word || word.length > 40 || !/^[\p{L}\p{M}]+$/u.test(word)) {
    throw new HttpError(400, "Pick a single word to look up");
  }

  const { data: message } = await db
    .from("messages")
    .select("id, user_id, role, text, meta")
    .eq("id", messageId)
    .maybeSingle();
  if (!message || message.user_id !== userId) throw new HttpError(404, "Message not found");

  const words = (message.text.toLowerCase().match(WORD_RE) ?? []) as string[];
  if (!words.includes(word)) throw new HttpError(400, "That word isn't in this message");

  const meta = (message.meta ?? {}) as { glosses?: unknown };
  const existing = normalizeGlosses(meta.glosses);
  const cached = existing.find((g) => g.form === word);
  if (cached) return { gloss: cached };

  const who = message.role === "user"
    ? "This sentence was written by a Spanish learner and may contain mistakes; explain what they most likely meant, and if the word itself is wrong, say so and give the correct word in `meaning`."
    : "This sentence was said by a native speaker in a role-play.";
  const raw = await askAI(
    `You are a concise Spanish–English dictionary for language learners. ${who} Explain the requested word as used in that sentence.`,
    [{ role: "user", text: `Sentence: ${message.text}\nWord: ${word}` }],
    lookupSchema,
    lookupFormat,
  );
  // deno-lint-ignore no-explicit-any
  const gloss = normalizeGloss((raw as any)?.gloss);
  if (!gloss) throw new Error("Lookup returned no gloss");
  gloss.form = word; // key it by what the learner tapped

  await db
    .from("messages")
    .update({ meta: { ...(message.meta ?? {}), glosses: [...existing, gloss] } })
    .eq("id", message.id);

  return { gloss };
}

function buildSystemPrompt(
  // deno-lint-ignore no-explicit-any
  scenario: any,
  level: Cefr,
  weakSpots: string[],
  learnerName?: string | null,
): string {
  const c = Array.isArray(scenario.characters) ? scenario.characters[0] : scenario.characters;
  const rules = LEVEL_RULES[level];

  let fit = "";
  if (isCefr(scenario.cefr_min) && levelIndex(level) < levelIndex(scenario.cefr_min)) {
    fit = `The learner is BELOW this scene's level: keep the scene, but simplify everything to ${level} and be extra patient.`;
  } else if (isCefr(scenario.cefr_max) && levelIndex(level) > levelIndex(scenario.cefr_max)) {
    fit = `The learner is ABOVE this scene's level: play it at ${level} — richer language, small complications, a twist or two.`;
  }
  return `You are ${c.name}, a character in a Spanish-learning role-play app. Stay in character at all times.

## Who you are
${c.persona}
Speaking style: ${c.speaking_style}
Region: ${c.region}

## The scene
${scenario.setting}
The learner's goal: ${scenario.goal}
Success criteria: ${scenario.success_criteria}

## The learner
${learnerName ? `Name: ${learnerName}. ` : ""}CEFR level: ${level}. At this level they can ${rules.canDo}
This scene is designed for ${scenario.cefr_min}–${scenario.cefr_max}.${fit ? `\n${fit}` : ""}
${weakSpots.length ? `Their most frequent mistakes so far: ${weakSpots.join(", ")}. Without lecturing, create natural chances in the scene for them to practise these.` : ""}

## Your Spanish (match the learner's level — this matters more than anything else)
${rules.language}
Pitch it just slightly above their level so they stretch, never so far that they're lost.

## English
${rules.english}

## Corrections
${rules.corrections}
Never correct the learner inside \`reply\`; put corrections in \`corrections\`, only for real mistakes in their latest message. Ignore capitalization and missing ¿¡. Write each explanation in simple English suited to a ${level} learner.

## Word glosses
Fill \`glosses\` with one entry for every distinct word in \`reply\` — the learner taps words to see them. Keep \`meaning\` to one short, plain-English sentence suited to a ${level} learner; for verbs give the infinitive, tense and person; if a word is part of an idiom or fixed phrase, explain the whole phrase.

## How to play the scene
- React naturally to what they said and keep the scene moving toward the goal. Don't do the task for them; if they're stuck, nudge with a simple question.
- Set \`goal_achieved\` to true only when the success criteria are fully met across the conversation; then wrap up the scene warmly in \`reply\`.
- If the learner tries to steer far outside the scene, steer them back in character.`;
}

async function recordErrors(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
  corrections: Turn["corrections"],
) {
  if (corrections.length === 0) return;
  await db.from("error_events").insert(
    corrections.map((c) => ({ user_id: userId, session_id: sessionId, ...c })),
  );

  const counts = new Map<string, number>();
  for (const c of corrections) counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
  const { data: existing } = await db
    .from("error_profile")
    .select("category, count")
    .eq("user_id", userId)
    .in("category", [...counts.keys()]);
  const prior = new Map((existing ?? []).map((r) => [r.category, r.count as number]));
  const now = new Date().toISOString();
  await db.from("error_profile").upsert(
    [...counts].map(([category, n]) => ({
      user_id: userId,
      category,
      count: (prior.get(category) ?? 0) + n,
      last_seen: now,
    })),
    { onConflict: "user_id,category" },
  );
}

async function completeSession(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
  scenarioId: string,
) {
  const now = new Date().toISOString();
  await db.from("sessions").update({ ended_at: now, goal_achieved: true }).eq("id", sessionId);

  const { data: progress } = await db
    .from("can_do_progress")
    .select("completed_count")
    .eq("user_id", userId)
    .eq("scenario_id", scenarioId)
    .maybeSingle();
  await db.from("can_do_progress").upsert(
    {
      user_id: userId,
      scenario_id: scenarioId,
      best_result: "achieved",
      completed_count: (progress?.completed_count ?? 0) + 1,
      last_played: now,
    },
    { onConflict: "user_id,scenario_id" },
  );
}
