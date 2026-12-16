// 제작자만 젤리 지우기 (Supabase Edge Function 'admin-delete')
// 받는 것: { pass, id }. pass가 비밀값 ADMIN_PASS와 같을 때만 jellies 표에서 그 id를 지움
// 설정: Verify JWT 끄기, Secrets에 ADMIN_PASS (본인만 아는 비밀번호) 넣기. SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY는 자동으로 있음
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json();
    const want = Deno.env.get("ADMIN_PASS") || "";
    if (!want || typeof b.pass !== "string" || b.pass !== want) return json({ error: "wrong password" }, 401);
    const id = String(b.id || "").slice(0, 80);
    if (!id) return json({ error: "no id" }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error, count } = await sb.from("jellies").delete({ count: "exact" }).eq("id", id);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, deleted: count ?? 0 });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
