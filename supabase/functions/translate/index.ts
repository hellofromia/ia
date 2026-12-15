// About My Life: 소설 영어판을 위한 번역 함수 (Supabase Edge Function, 이름: translate)
// 받는 것: { texts: ["한국어 답", ...] }  돌려주는 것: { out: ["english", ...] }
// 비밀 값(Secrets): ANTHROPIC_API_KEY (Claude) 또는 DEEPL_API_KEY (DeepL). 둘 다 있으면 Claude를 먼저 씀.
// 번역한 결과는 translations 표에 저장해 두어, 같은 답은 다음부터 누구에게나 바로 보임.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function viaClaude(texts: string[], key: string): Promise<string[] | null> {
  const prompt = "Translate each Korean phrase into natural, plain English for a short first-person novel. " +
    "Keep each one short. Keep it lowercase unless it is a name or a full sentence. Full sentences end with a period. " +
    "Reply with only a JSON array of strings in the same order.\n" + JSON.stringify(texts);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("CLAUDE_MODEL") || "claude-haiku-5-5", max_tokens: 2000, messages: [{ role: "user", content: prompt }] }),
  });
  if (!r.ok) { console.log("Claude 오류", r.status, await r.text()); return null; }
  const j = await r.json(), t = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
  const m = t.match(/\[[\s\S]*\]/); if (!m) return null;
  const a = JSON.parse(m[0]); return Array.isArray(a) && a.length === texts.length ? a.map(String) : null;
}
async function viaDeepL(texts: string[], key: string): Promise<string[] | null> {
  const host = key.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
  const r = await fetch(host + "/v2/translate", {
    method: "POST", headers: { Authorization: "DeepL-Auth-Key " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ text: texts, source_lang: "KO", target_lang: "EN-US" }),
  });
  if (!r.ok) { console.log("DeepL 오류", r.status, await r.text()); return null; }
  const j = await r.json(); return (j.translations || []).map((x: { text: string }) => x.text);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { texts } = await req.json();
    console.log("translate 요청", Array.isArray(texts) ? texts.length : texts);
    if (!Array.isArray(texts) || !texts.length || texts.length > 60) return json({ error: "texts" }, 400);
    const list = texts.map((t: unknown) => String(t).slice(0, 300));
    const ck = Deno.env.get("ANTHROPIC_API_KEY"), dk = Deno.env.get("DEEPL_API_KEY");
    let out: string[] | null = null;
    if (ck) out = await viaClaude(list, ck).catch(() => null);
    if (!out && dk) out = await viaDeepL(list, dk).catch(() => null);
    if (!out) { console.log("번역 실패: 키가 없거나 번역기가 거절함", { claude: !!ck, deepl: !!dk }); return json({ error: "no translator", claude: !!ck, deepl: !!dk }, 502); }
    try {   // 함께 쓰는 번역 모음에 저장
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      await sb.from("translations").upsert(list.map((ko, i) => ({ ko, en: out![i] })).filter((r) => r.en), { onConflict: "ko" });
    } catch (_) { /* 저장이 안 돼도 번역은 돌려줌 */ }
    return json({ out });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
