// About My Life: 남은 기억과 떼어 낸 기억으로 짧은 소설을 쓰는 함수 (Supabase Edge Function, 이름: novel)
// 받는 것: { id, lang: "ko"|"en", name, mode, kept: [{k,q,a}], gone: [{k,q}] }   (gone은 떼어 낸 순서, 답은 없음)
// 돌려주는 것: { title, paras: [[{ t: "문장", k: ["쓴 기억 키"] }]] }
// 비밀 값(Secrets): GEMINI_API_KEY (무료) 또는 ANTHROPIC_API_KEY (유료). 모델은 GEMINI_MODEL / CLAUDE_NOVEL_MODEL로 바꿀 수 있음
// mode: "gap" 떼어 낸 기억의 빈자리를 둠 (내용은 받지도 쓰지도 않음) / "kept" 남은 기억만으로 씀
// 같은 젤리, 같은 남은 기억, 같은 언어면 novels 표에 저장된 소설을 그대로 돌려줌 (다시 쓰지 않음)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type M = { k: string; q: string; a?: string | null };

// 떼어 낸 기억 종류마다: 그 기억이 있던 자리를 남이 스치는데, 인물은 알아듣지 못하는 장면의 실마리.
// 떼어 낸 답은 이 함수로 보내지도 않고, 소설에도 절대 나오지 않음 (모아 보기에서 남들이 읽어도 뗀 기억은 다시 드러나지 않게)
const GAP: Record<string, string> = {
  name: "누가 인물의 이름을 부르는데, 인물은 자기를 부른 줄 모르고 지나친다. 그 이름은 글에 쓰지 않는다.",
  nickname: "오랜만에 만난 사람이 인물을 어떤 별명으로 부르는데, 인물은 대답할 때를 놓친다. 별명은 글에 쓰지 않는다.",
  heard: "누군가 인물에게 어떤 말을 하는데, 인물에게는 처음 듣는 말처럼 들린다. 그 말의 내용은 쓰지 않는다.",
  word: "누가 인물을 남에게 어떤 말로 소개하는데, 인물은 그게 자기 이야기인지 몰라 웃기만 한다. 그 말은 쓰지 않는다.",
  self: "누가 '너 원래 그런 사람이잖아'라고 하는데, 인물은 어떤 사람을 말하는지 몰라 맞장구를 치지 못한다.",
  role: "모임에서 다들 인물을 쳐다보며 무언가를 기다리는데, 인물은 자기가 뭘 해야 하는지 모른다.",
  habit: "누가 '요즘은 안 하네?' 하고 묻는데, 인물은 무엇을 말하는지 모른다. 그 습관은 쓰지 않는다.",
  precious: "누가 '그 사람은 잘 지내?' 하고 안부를 묻는데, 인물은 누구를 말하는지 몰라 잘 지낸다고만 한다.",
  family: "누가 어릴 적 집 이야기를 꺼내는데, 인물은 그 집에 누가 있었는지 말하지 못한다.",
  childFriend: "누가 어릴 적 친구의 안부를 묻는데, 인물은 누구 이야기인지 모른다.",
  home: "누가 '거기 출신이지?' 하고 묻는데, 인물은 어디를 말하는지 몰라 고개만 끄덕인다.",
  homeSense: "어떤 소리나 냄새가 스치자 곁의 사람이 멈춰 서는데, 인물은 왜 멈추는지 모른다.",
  food: "늘 가던 가게 주인이 '늘 먹던 걸로?' 하고 묻는데, 인물은 그게 뭐였는지 모른다. 음식 이름은 쓰지 않는다.",
  like: "누가 '그거 요즘도 해?' 하고 묻는데, 인물은 무엇을 말하는지 모른다.",
  good: "다들 인물에게 무언가를 맡기려 하는데, 인물은 자기가 그걸 잘했는지 모른다.",
  bad: "곁의 사람이 '너 그거 못하잖아' 하고 대신 나서는데, 인물은 무엇을 말하는지 모른다.",
  fear: "곁의 사람이 '너 여기 괜찮아?' 하고 묻는데, 인물은 왜 묻는지 모른다.",
  motto: "누가 '네가 늘 하던 말 있잖아' 하는데, 인물은 그 말이 떠오르지 않는다.",
  dream: "누가 '그거 아직 하고 싶어?' 하고 묻는데, 인물은 무엇을 말하는지 모른다.",
  leave: "누가 처음 집을 떠나던 날 이야기를 꺼내는데, 인물만 그날을 모른다.",
  days: "어딘가에서 '오늘 안 와?' 하고 연락이 오는데, 인물은 어디를 말하는지 모른다.",
  child: "어릴 적을 같이 보낸 사람이 '그때 기억나?' 하고 웃는데, 인물은 따라 웃기만 한다.",
  recent1: "같이 있던 사람이 얼마 전 일을 이야기하며 웃는데, 인물은 따라 웃기만 한다.",
  recent2: "같이 있던 사람이 얼마 전 일을 이야기하며 웃는데, 인물은 따라 웃기만 한다.",
  today: "누가 '여기 오기 전에 뭐 했어?' 하고 묻는데, 인물은 대답하지 못한다.",
};
const GENRE = ["일상 미스터리", "짧은 로맨스", "작은 소동극", "기묘한 이야기", "성장 이야기"];
const TIME = ["이른 아침", "점심 무렵", "해 질 녘", "늦은 밤", "막차 시간"];
const PLACE = ["버스 정류장", "동네 분식집", "편의점", "빨래방", "지하철 끝 칸", "옥상", "문 닫기 직전의 문구점", "동네 수영장", "세탁소 앞"];
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

const STYLE = `✢ 작은 사과 모양 공을 던지자 플루는 그것을 물어 가져왔다. 몇 번을 반복해도, 아무리 멀리 굴러가도, 포기하는 일 없이 물어왔다. 나는 어째선지..... 내가 플루랑 놀아주는 게 아니라 플루가 나랑 놀아준다고 느꼈다.
✢ 기억이란 쇠퇴하지. 그리고 소중한 것은 다시 생겨나.
✢ 지하실에서 원통 사이를 내달리던 라미가 외치던 한 문장처럼, 플루가 느리게라도 입에 공을 물고 내게 돌아왔던 것처럼. 이 외로움은 내 몫으로 주어진 것일 테다.
✢ 괴로웠던 날들도 오로지 괴로움으로 기억하고 있지는 않은 것 같다. 젊어서 그랬는지 원래 성격인지 선선히 씻겨가버렸다. 땀띠 나던 여름의 더위를 잊었듯이, 아이롱으로 데운 천을 감각 없는 무릎에 대고 버티던 겨울을 잊었듯이, 이르게 위력을 잃은 태풍의 이름을 잊었듯이.`;

// 196: 영어로 쓸 때 따로 주는 규칙과 문체 예시 (위 한국어 예시를 영어 호흡으로 옮긴 것)
const STYLE_EN = `✢ I threw the little apple-shaped ball and Ploo brought it back in her mouth. However many times I threw it, however far it rolled, she never gave up on it. Somehow..... I felt it wasn't me playing with Ploo. Ploo was playing with me.
✢ Like the one sentence Rami kept shouting as she ran between the barrels in the basement. Like Ploo coming back to me, slowly, with the ball in her mouth. This loneliness is probably the part that was handed to me.
✢ I don't think I remember the hard days only as hard. Maybe because I was young, maybe because that's how I am, they washed off easily. The way I forgot the summer heat that gave me a rash, the winter I pressed an iron-warmed cloth to my numb knees, the name of a typhoon that lost its strength too early.`;
const EN_RULES = `
[English: follow these when writing in English. They override the Korean examples where they differ]
- Write everything in English: title, narration, dialogue. Turn the Korean answers into natural English (food, places and names may stay as they are if they have no English word, e.g. tteokbokki).
- Voice: first person, past tense, plain short sentences, small concrete actions. Quiet and a little dry, with an odd small humor. Follow the rhythm of the English style examples below, not their content.
- Dialogue: at least three lines in double quotes, each its own sentence, short and a bit off, like real people talk.
- For the missing parts, show only the narrator's reaction (nods, smiles along, misses the moment to answer). Never write that something was unfamiliar, strange, forgotten, or not understood.
- Do not use: jelly, memory, memories, forget, forgot, forgotten, unfamiliar, hole, gap, emptiness, "suddenly", "somehow" more than once, "perhaps", em dashes, lists of three, naming feelings (lonely, nostalgic, sad), a lesson or realization at the end, poetic metaphors on every object.
- Title: a concrete object or place that actually appears in the story, in English.
- Never give a shop or place a made-up name. Say "the bakery", not "Sunshine Bakery". A person's name is fine if needed.
- Work in four to five of the kept details, and let each missing part pass once, clearly, in a line or two.
- Length: about 220 to 320 words, never over 320, 4 to 7 paragraphs.
[English style examples]
${STYLE_EN}
[English format example] (content is not to be copied)
{"title": "Dryer No. 7", "paras": [[{"t": "After eleven at night, nobody worked the counter at the laundromat.", "k": []}, {"t": "That was always when I got there, after my shift.", "k": ["days"]}], [{"t": "\"Hey, it's you, right? It's been forever.\"", "k": []}, {"t": "He called me something, but it got lost in the noise of the dryers.", "k": []}, {"t": "I just nodded.", "k": []}, {"t": "\"You don't know me? The building by the playground.\"", "k": []}, {"t": "\"Oh. Right.\"", "k": []}]]}
`;

// 가게 이름은 종류만 남김: ‘햇살 베이커리’ → 베이커리
const SHOP = /[‘'“"]([가-힣A-Za-z0-9]{1,6}\s)?([가-힣A-Za-z0-9]{1,6}\s)?(베이커리|제과점|빵집|카페|커피숍|식당|분식집?|문구점|슈퍼마켓|슈퍼|마트|편의점|서점|약국|세탁소|미용실|국밥집|치킨집|떡집|꽃집|반찬가게|가게)[’'”"]/g;
const SHOP2 = /([가-힣]*(?:점|집|가게|카페|관|센터|마트|식당|빵집|방))(\s*)['‘“"][가-힣A-Za-z0-9 ]{1,8}['’”"]/g;   // 분식집 ‘짱구네’ → 분식집
const PLACE_END = /(점|집|가게|카페|식당|관|방|마트|센터|베이커리|빵집|슈퍼|공원|역|학교|병원|시장)$/;
const SHOP_RE3 = /['‘“"]([가-힣A-Za-z0-9]{1,6})(?:\s([가-힣A-Za-z0-9]{1,6}))?['’”"](?=\s?(에서|에(?!게)|으로|로|앞|옆|안|까지|건너편))/g;
const noShop3 = (t: string) => t.replace(SHOP_RE3, (_m: string, a: string, b?: string) => b ? (PLACE_END.test(b) ? b : b + " 가게") : (PLACE_END.test(a) ? a : "가게"));
const noShop = (t: string) => noShop3(t.replace(SHOP, "$3").replace(SHOP2, "$1"));
function prompt(b: { id: string; lang: string; name: string; kept: M[]; gone: M[]; mode: string }) {
  const en = b.lang === "en", h = hash(b.id + b.gone.map((g) => g.k).join(","));
  const ans = (m: M) => m.a === null ? "(잘 모르겠다고 답함)" : m.a;
  const gapOn = b.mode !== "kept", gaps = gapOn ? b.gone.filter((g) => GAP[g.k]) : [];   // 처음 뗀 것만 고르지 않고, 뗀 기억 여럿을 함께 넘김
  const nameGone = b.gone.some((g) => g.k === "name");
  return `너는 ${en ? "영어" : "한국어"} 단편을 쓰는 작가다. ${gapOn ? "한 사람이 자기 기억 몇 개를 떼어 낸 뒤의 하루를" : "한 사람의 하루를"} 짧은 소설로 쓴다.

[재료]
- 인물 이름: ${nameGone ? "없음 (이름을 떼어 냈다. 이름을 쓰지 말고, 남이 부를 때는 다른 호칭이나 빈 대답으로 처리한다)" : b.name}
- 남아 있는 기억 (키: 질문 → 답):
${b.kept.filter((m) => m.k !== "name").map((m) => `  ${m.k}: ${m.q} → ${ans(m)}`).join("\n") || "  (없음)"}
${gapOn ? `- 떼어 낸 기억의 종류 (답은 주지 않는다. 짐작해서 지어내지도 않는다): ${b.gone.map((m) => m.q).join(" / ") || "없음"}
- 빈자리 실마리 (이 중 이야기에 맞는 것을 2~4개 골라 하나당 한 번씩 쓴다. 떼어 낸 순서는 신경 쓰지 않는다):
${gaps.length ? gaps.map((g) => `  · ${g.q.replace(/[?.\s]+$/, "")}: ${GAP[g.k]}`).join("\n") : "  없음. 남은 기억으로만 쓴다."}` : "- 떼어 낸 기억은 다루지 않는다. 남은 기억만으로 쓴다."}
- 이번 소설의 조건: 장르 ${GENRE[h % GENRE.length]}, 시간 ${TIME[(h >>> 3) % TIME.length]}, 시점 1인칭, 시작 장소 ${PLACE[(h >>> 6) % PLACE.length]}

[쓰는 법]
1. 이야기의 몸은 남아 있는 기억이다. 그중 4~5개를 사건의 씨앗으로 삼아 하루 안에 자연스럽게 엮는다. 나머지는 필요할 때만 쓴다.
2. ${gapOn ? "빈자리는 그 하루 사이사이에 다른 사람의 말로 짧게 스치게 한다. 빈자리끼리 억지로 이어 붙이지 않는다. 그 말이 무엇을 가리키는지는 끝까지 밝히지 않고, 인물은 알아듣지 못한 채 지나간다. 떼어 낸 기억의 내용을 짐작하게 하는 단어도 쓰지 않는다. 사라졌다는 설명도 하지 않는다." : "떼어 낸 기억이나 잊음에 대한 이야기는 하지 않는다. 지금 남아 있는 것들로 된 하루를 쓴다."}
3. 시작 장소에서 시작해 시간 순서대로 이어지는 한 흐름으로 쓴다. 장면을 건너뛰더라도 앞 장면과 이어지게 하고, 처음과 끝이 서로 맞물리게 한다. 문장은 과거형으로 통일한다. 하루 안의 한 사건만 쓴다. 인물이 무언가를 원하고, 어긋나고, 마지막에 작은 행동 하나를 한다. 결말은 장면이나 행동으로 끝내고 의미를 정리하지 않는다.
4. 답을 그대로 붙여 넣지 않는다. "떡볶이를 좋아한다" 대신 떡볶이를 먹는 장면을 쓴다.
5. 큰따옴표로 된 대사를 세 줄 이상 꼭 넣는다. 대사는 문단 안의 한 문장으로 따로 둔다. 사람이 실제로 하는 말처럼 짧고 어긋나게.
7. 빈자리 장면은 골라 쓴 것마다 딱 한 번씩, 한두 문장으로 또렷하게 스치게 한다. 같은 빈자리를 되풀이하지 않는다. "낯설다", "이해할 수 없었다", "알아듣지 못했다"처럼 모른다는 것을 설명하는 말 대신, 인물의 반응(고개만 끄덕인다, 웃기만 한다, 대답할 때를 놓친다)으로 보여 준다.
8. 제목은 이야기 속에 실제로 나오는 사물이나 장소로 짓는다. 구멍, 빈자리, 기억, 망각 같은 말은 제목과 본문에 쓰지 않는다.
6. 가게나 장소에 지어낸 이름(상호)을 붙이지 않고, 이름을 따옴표로 묶지도 않는다. ‘짱구네’가 아니라 그냥 동네 분식집, ‘루루 샐러드’가 아니라 그냥 샐러드 가게, ‘햇살 베이커리’가 아니라 그냥 베이커리라고 쓴다. 장소 이름에 작은따옴표를 쓰지 않는다. 사람 이름은 필요하면 써도 된다.

[피할 것]
- 젤리, 몸이 출렁이거나 굳는 식의 표현, 기억이 사라졌다는 직접 설명
- 감정을 이름으로 말하기 (외로웠다, 그리웠다), 교훈이나 깨달음으로 끝내기
- "문득", "어쩌면", "~것 같았다"의 반복, 세 가지씩 나열하기, 줄표(—), 무의미하게, 끊임없이 같은 상투적인 부사
- 모든 사물에 상징 붙이기, 지나치게 시적인 문장

[문체 예시] (이 문단들의 호흡과 말투를 따른다. 내용은 따라 하지 않는다)
${STYLE}

[분량과 출력]
- ${en ? "영어로 220~320단어" : "700~1,000자 (1,000자를 넘기지 않는다)"}, 4~7문단 (짧게. 빨리 읽히게)
- 형식과 대사 쓰는 법의 예 (내용은 따라 하지 않는다):
{"title": "건조기 7번", "paras": [[{"t": "빨래방은 밤 열한 시가 넘으면 주인이 없었다.", "k": []}, {"t": "아르바이트를 마치고 오면 늘 이 시간이었다.", "k": ["days"]}], [{"t": "\"어, 너 맞지? 진짜 오랜만이다.\"", "k": []}, {"t": "남자가 나를 뭐라고 불렀는데, 건조기 소리에 섞여 귀에 걸리지 않았다.", "k": []}, {"t": "나는 고개만 끄덕였다.", "k": []}, {"t": "\"나 기억 안 나? 놀이터 옆 동.\"", "k": []}, {"t": "\"아, 네.\"", "k": []}]]}
${en ? EN_RULES : ""}
- JSON만 출력한다. 다른 말은 쓰지 않는다:
{"title": "제목", "paras": [[{"t": "문장", "k": ["이 문장에 쓴 기억 키"]}]]}
- 문장마다 그 문장에 쓴 남은 기억의 키를 k에 넣는다 (위 목록의 키만, 이름을 쓰면 "name"). 기억을 쓰지 않은 문장과 빈자리를 건드리는 문장은 "k": [] 로 둔다.`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json();
    const clip = (a: unknown): M[] => (Array.isArray(a) ? a : []).slice(0, 40).map((m: M) => ({ k: String(m.k).slice(0, 20), q: String(m.q || "").slice(0, 80), a: m.a === null ? null : String(m.a).slice(0, 200) }));
    const body = { id: String(b.id || "local").slice(0, 60), lang: b.lang === "en" ? "en" : "ko", name: String(b.name || "").slice(0, 40), kept: clip(b.kept), gone: clip(b.gone).map((m) => ({ k: m.k, q: m.q })), mode: b.mode === "kept" ? "kept" : "gap" };
    const sig = [body.id, body.lang === "en" ? "en2" : body.lang, body.mode, body.kept.map((m) => m.k).sort().join(","), body.gone.map((m) => m.k).join(",")].join("|");
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (body.id !== "local") { const { data } = await sb.from("novels").select("title,paras").eq("sig", sig).maybeSingle(); if (data) return json({ ...data, cached: true }); }
    // 무료: Gemini (GEMINI_API_KEY, Google AI Studio 무료 등급) / 유료: Claude (ANTHROPIC_API_KEY). 둘 다 있으면 Gemini 먼저
    const gk = Deno.env.get("GEMINI_API_KEY"), ck = Deno.env.get("ANTHROPIC_API_KEY");
    if (!gk && !ck) return json({ error: "no key" }, 502);
    let t = "";
    if (gk) {
      const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.1-flash-lite";
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${gk}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt(body) }] }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2500, temperature: 1 } }),
      });
      if (r.ok) { const j = await r.json(); t = (j.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || "").join(""); }
      else { console.log("Gemini 오류", r.status, await r.text()); if (!ck) return json({ error: "gemini", status: r.status }, 502); }
    }
    if (!t && ck) {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": ck, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: Deno.env.get("CLAUDE_NOVEL_MODEL") || "claude-haiku-5-5", max_tokens: 2000, messages: [{ role: "user", content: prompt(body) }] }),
      });
      if (!r.ok) { const e = await r.text(); console.log("Claude 오류", r.status, e); return json({ error: "claude", status: r.status }, 502); }
      const j = await r.json(); t = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
    }
    const m = t.match(/\{[\s\S]*\}/); if (!m) return json({ error: "parse" }, 502);
    const out = JSON.parse(m[0]);
    if (!out || !Array.isArray(out.paras)) return json({ error: "shape" }, 502);
    const paras = out.paras.map((p: unknown) => (Array.isArray(p) ? p : [p]).map((u: { t?: string; k?: string[] } | string) => typeof u === "string" ? { t: noShop(u), k: [] } : { t: noShop(String(u.t || "")), k: Array.isArray(u.k) ? u.k.map(String) : [] }).filter((u: { t: string }) => u.t));
    // 모른다는 걸 말로 풀어 버린 문장은 뺌 (빈자리는 반응으로만 보여 줘야 해서)
    const BAN = /생소|낯설|낯선 (말|문장)|의미를 (찾|알)|이해할 수|이해하지 못|알아들을 수|알아듣지 못|무슨 말인지|기억(이|나지)|잊어버|망각/;
    const BAN_EN = /unfamiliar|didn'?t understand|couldn'?t understand|did not understand|could not understand|no idea what|\bforg[eo]t|\bforgotten|\bmemor(y|ies)\b|\bjelly/i;
    const kept2 = paras.map((p: { t: string }[]) => p.filter((u) => !BAN.test(u.t) && !(body.lang === "en" && BAN_EN.test(u.t)))).filter((p: unknown[]) => p.length);
    const res = { title: String(out.title || ""), paras: kept2.length ? kept2 : paras };
    if (body.id !== "local") try { await sb.from("novels").upsert({ sig, title: res.title, paras: res.paras }, { onConflict: "sig" }); } catch (_) { /* 저장이 안 돼도 소설은 돌려줌 */ }
    return json(res);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
