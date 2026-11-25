// Adds one to today's count of invite pages opened
// (supabase/migrations/0041_invite_stats.sql).
//
// Called by the invite page (xeixos-corp.github.io/c/) when it loads. The
// request carries nothing: the invite code stays in the page, after the "#",
// and never reaches this function. No account is needed, because the person
// opening an invite usually has none yet. The hosting logs keep the request's
// IP address, as they keep every request's, and the privacy policy says so.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "https://xeixos-corp.github.io",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { error } = await admin.rpc("count_invite_event", { kind: "opened" });
  if (error) console.error("count failed", error.message);
  return new Response(null, { status: 204, headers: CORS });
});
