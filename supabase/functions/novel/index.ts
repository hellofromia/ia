// About My Life: 남은 기억과 떼어 낸 기억으로 짧은 소설을 쓰는 함수 (Supabase Edge Function, 이름: novel)
// 받는 것: { id, lang: "ko"|"en", name, kept: [{k,q,a}], gone: [{k,q,a}] }   (gone은 떼어 낸 순서)
// 돌려주는 것: { title, paras: [[{ t: "문장", k: ["쓴 기억 키"] }]] }
// 비밀 값(Secrets): ANTHROPIC_API_KEY. 모델은 CLAUDE_NOVEL_MODEL로 바꿀 수 있음 (기본 claude-sonnet-5-5)
// 같은 젤리, 같은 남은 기억, 같은 언어면 novels 표에 저장된 소설을 그대로 돌려줌 (다시 쓰지 않음)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type M = { k: string; q: string; a: string | null };

// 떼어 낸 기억 종류마다: 남이 그걸 건드리는데 인물은 반응하지 못하는 장면의 실마리
const GAP: Record<string, string> = {
  name: "누가 그 이름을 부르는데, 인물은 자기 이름인 줄 모르고 지나친다.",
  nickname: "오랜만에 만난 사람이 그 별명으로 부르는데, 인물은 대답할 때를 놓친다.",
  heard: "누군가 똑같은 말을 하는데, 인물에게는 처음 듣는 말처럼 들린다.",
  habit: "손이나 몸이 저절로 그 습관을 하려는데, 인물은 왜 그러는지 모른다.",
  word: "누가 인물을 그 말로 소개하는데, 인물은 그게 자기 이야기인지 확신하지 못한다.",
  self: "누가 '너 원래 그런 사람이잖아'라고 하는데, 인물은 맞장구를 치지 못한다.",
  role: "모임에서 다들 인물이 그 역할을 하길 기다리는데, 인물은 그걸 모른다.",
  precious: "그 사람에게서 연락이 오는데, 저장된 이름이 낯설다.",
  family: "어릴 적 집 이야기가 나오는데, 인물은 그 자리에 누가 있었는지 말하지 못한다.",
  childFriend: "그 친구를 아는 사람이 안부를 묻는데, 인물은 누구 이야기인지 모른다.",
  home: "같은 동네 말씨나 지명을 듣는데, 인물은 왜 반가운지 모른다.",
  homeSense: "그 소리나 냄새가 스치는데, 인물은 발걸음을 멈추고도 이유를 모른다.",
  food: "늘 가던 가게 주인이 '늘 먹던 걸로?' 하고 묻는다.",
  like: "누가 그걸 같이 하자고 하는데, 인물은 그게 자기가 좋아하던 건지 모른다.",
  good: "다들 인물이 그걸 잘한다고 믿고 맡기는데, 인물은 처음 해 보는 사람처럼 군다.",
  bad: "인물이 늘 피하던 그 일을, 오늘은 아무렇지 않게 해 버린다.",
  fear: "늘 무서워하던 것 앞에서 인물이 멀쩡하자, 곁의 사람이 놀란다.",
  motto: "누가 그 문장을 말하는데, 인물은 어디서 들은 말인지 떠올리지 못한다.",
  dream: "누가 '그거 아직 하고 싶어?' 하고 묻는데, 인물은 무엇을 말하는지 모른다.",
  leave: "처음 집을 떠나던 날 이야기가 나오는데, 인물만 그날을 모른다.",
  days: "하루를 채우던 일에서 연락이 오는데, 인물은 왜 거기 가야 하는지 모른다.",
  age: "누가 나이를 묻는데, 인물은 대답하기 전에 오래 손가락을 꼽는다.",
  gender: "",
  child: "어릴 적 그 장면을 함께 겪은 사람이 그 이야기를 꺼내는데, 인물은 처음 듣는 얼굴을 한다.",
  recent1: "같이 있던 사람이 그 일 이야기를 하며 웃는데, 인물은 따라 웃기만 한다.",
  recent2: "같이 있던 사람이 그 일 이야기를 하며 웃는데, 인물은 따라 웃기만 한다.",
  today: "오늘 여기 오기 전 일을 누가 묻는데, 인물은 대답하지 못한다.",
};
const GENRE = ["일상 미스터리", "짧은 로맨스", "작은 소동극", "기묘한 이야기", "성장 이야기"];
const TIME = ["이른 아침", "점심 무렵", "해 질 녘", "늦은 밤", "막차 시간"];
const PLACE = ["버스 정류장", "동네 분식집", "편의점", "빨래방", "지하철 끝 칸", "옥상", "문 닫기 직전의 문구점", "동네 수영장", "세탁소 앞"];
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

const STYLE = `✢ 작은 사과 모양 공을 던지자 플루는 그것을 물어 가져왔다. 몇 번을 반복해도, 아무리 멀리 굴러가도, 포기하는 일 없이 물어왔다. 나는 어째선지..... 내가 플루랑 놀아주는 게 아니라 플루가 나랑 놀아준다고 느꼈다.
✢ 기억이란 쇠퇴하지. 그리고 소중한 것은 다시 생겨나.
✢ 지하실에서 원통 사이를 내달리던 라미가 외치던 한 문장처럼, 플루가 느리게라도 입에 공을 물고 내게 돌아왔던 것처럼. 이 외로움은 내 몫으로 주어진 것일 테다.`;

function prompt(b: { id: string; lang: string; name: string; kept: M[]; gone: M[] }) {
  const en = b.lang === "en", h = hash(b.id + b.gone.map((g) => g.k).join(","));
  const ans = (m: M) => m.a === null ? "(잘 모르겠다고 답함)" : m.a;
  const center = b.gone.find((g) => g.a !== null && GAP[g.k]) || null;
  const nameGone = b.gone.some((g) => g.k === "name");
  return `너는 ${en ? "영어" : "한국어"} 단편을 쓰는 작가다. 한 사람이 자기 기억 몇 개를 떼어 낸 뒤의 하루를 짧은 소설로 쓴다.

[재료]
- 인물 이름: ${nameGone ? "없음 (이름을 떼어 냈다. 이름을 쓰지 말고, 남이 부를 때는 다른 호칭이나 빈 대답으로 처리한다)" : b.name}
- 남아 있는 기억 (키: 질문 → 답):
${b.kept.filter((m) => m.k !== "name").map((m) => `  ${m.k}: ${m.q} → ${ans(m)}`).join("\n") || "  (없음)"}
- 떼어 낸 기억 (떼어 낸 순서. 인물은 이걸 모른다. 독자만 알게 한다):
${b.gone.map((m) => `  ${m.k}: ${m.q} → ${ans(m)}`).join("\n") || "  (없음)"}
- 이야기의 빈자리: ${center ? `${center.k} (원래 답: ${center.a}). 장면 실마리: ${GAP[center.k]}` : "떼어 낸 기억이 없거나 쓸 수 없으니, 남은 기억 하나로 작은 사건을 만든다."}
- 이번 소설의 조건: 장르 ${GENRE[h % GENRE.length]}, 시간 ${TIME[(h >> 3) % TIME.length]}, 시점 1인칭, 시작 장소 ${PLACE[(h >> 6) % PLACE.length]}

[쓰는 법]
1. 남아 있는 기억 중 1~2개만 사건의 씨앗으로 쓴다. 나머지는 장면에 자연스럽게 필요할 때만 쓰고, 안 써도 된다.
2. 빈자리는 다른 사람의 말이나 사물이 한 번 건드리게 한다. 떼어 낸 원래 답은 다른 사람의 대사로만 한 번 나오고, 인물은 그게 자기 것인 줄 끝까지 모른다. 사라졌다는 설명은 하지 않는다.
3. 하루 안의 한 사건만 쓴다. 인물이 무언가를 원하고, 어긋나고, 마지막에 작은 행동 하나를 한다. 결말은 장면이나 행동으로 끝내고 의미를 정리하지 않는다.
4. 답을 그대로 붙여 넣지 않는다. "떡볶이를 좋아한다" 대신 떡볶이를 먹는 장면을 쓴다.
5. 대화를 세 번 이상 넣는다. 사람이 실제로 하는 말처럼 짧고 어긋나게.
6. 지어낸 고유명사(가게 이름, 동네 사람 이름)를 하나 이상 넣는다.

[피할 것]
- 젤리, 몸이 출렁이거나 굳는 식의 표현, 기억이 사라졌다는 직접 설명
- 감정을 이름으로 말하기 (외로웠다, 그리웠다), 교훈이나 깨달음으로 끝내기
- "문득", "어쩌면", "~것 같았다"의 반복, 세 가지씩 나열하기, 줄표(—)
- 모든 사물에 상징 붙이기, 지나치게 시적인 문장

[문체 예시] (이 문단들의 호흡과 말투를 따른다. 내용은 따라 하지 않는다)
${STYLE}

[분량과 출력]
- ${en ? "Write in natural English, about 250 to 400 words" : "1,000~1,600자"}, 4~8문단
- JSON만 출력한다. 다른 말은 쓰지 않는다:
{"title": "제목", "paras": [[{"t": "문장", "k": ["이 문장에 쓴 기억 키"]}]]}
- 문장마다 그 문장에 쓴 남은 기억의 키를 k에 넣는다 (위 목록의 키만, 이름을 쓰면 "name"). 기억을 쓰지 않은 문장과 빈자리를 건드리는 문장은 "k": [] 로 둔다.`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json();
    const clip = (a: unknown): M[] => (Array.isArray(a) ? a : []).slice(0, 40).map((m: M) => ({ k: String(m.k).slice(0, 20), q: String(m.q || "").slice(0, 80), a: m.a === null ? null : String(m.a).slice(0, 200) }));
    const body = { id: String(b.id || "local").slice(0, 60), lang: b.lang === "en" ? "en" : "ko", name: String(b.name || "").slice(0, 40), kept: clip(b.kept), gone: clip(b.gone) };
    const sig = [body.id, body.lang, body.kept.map((m) => m.k).sort().join(","), body.gone.map((m) => m.k).join(",")].join("|");
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (body.id !== "local") { const { data } = await sb.from("novels").select("title,paras").eq("sig", sig).maybeSingle(); if (data) return json({ ...data, cached: true }); }
    const key = Deno.env.get("ANTHROPIC_API_KEY"); if (!key) return json({ error: "no key" }, 502);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: Deno.env.get("CLAUDE_NOVEL_MODEL") || "claude-sonnet-5-5", max_tokens: 4000, messages: [{ role: "user", content: prompt(body) }] }),
    });
    if (!r.ok) { const t = await r.text(); console.log("Claude 오류", r.status, t); return json({ error: "claude", status: r.status }, 502); }
    const j = await r.json(), t = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
    const m = t.match(/\{[\s\S]*\}/); if (!m) return json({ error: "parse" }, 502);
    const out = JSON.parse(m[0]);
    if (!out || !Array.isArray(out.paras)) return json({ error: "shape" }, 502);
    const paras = out.paras.map((p: unknown) => (Array.isArray(p) ? p : [p]).map((u: { t?: string; k?: string[] } | string) => typeof u === "string" ? { t: u, k: [] } : { t: String(u.t || ""), k: Array.isArray(u.k) ? u.k.map(String) : [] }).filter((u: { t: string }) => u.t));
    const res = { title: String(out.title || ""), paras };
    if (body.id !== "local") try { await sb.from("novels").upsert({ sig, title: res.title, paras: res.paras }, { onConflict: "sig" }); } catch (_) { /* 저장이 안 돼도 소설은 돌려줌 */ }
    return json(res);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
