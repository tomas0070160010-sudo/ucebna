// Růst – oddělená soukromá část Učebny. Jen vlastník (tabulka privat.rust_vlastnik) a jen ze zařízení ověřeného odkazem z e-mailu.
// Data (privat.rust_stav) nejsou dostupná přes REST – čte a zapisuje je jen tahle funkce přes rust_api (service_role).
// Soubory (Deník růstu, nahrávky) se čtou ze soukromého repozitáře ucebna-soubory, složka rust/ (klíč jen pro čtení v GITHUB_TOKEN).
// Nasazeno jako Edge Function „rust“ (verify_jwt vypnuté, přihlášení ověřuje funkce sama).
const REPO = "tomas0070160010-sudo/ucebna-soubory";
const POVOLENE = ["https://tomas0070160010-sudo.github.io", "http://localhost:8790"];
const SUPA = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SLUZBA = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";

const cors = (req: Request) => {
  const o = req.headers.get("Origin") ?? "";
  return { "Access-Control-Allow-Origin": POVOLENE.includes(o) ? o : POVOLENE[0], "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-zarizeni", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" };
};
const json = (o: unknown, status: number, h: Record<string, string>) => new Response(JSON.stringify(o), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const rpc = async (nazev: string, telo: unknown) => {
  const r = await fetch(`${SUPA}/rest/v1/rpc/${nazev}`, { method: "POST", headers: { apikey: SLUZBA, Authorization: `Bearer ${SLUZBA}`, "Content-Type": "application/json" }, body: JSON.stringify(telo) });
  return r.ok ? await r.json() : { chyba: "databáze neodpověděla" };
};
const db = (akce: string, kdo: string, otisk: string | null, p: unknown = {}) => rpc("rust_api", { akce, kdo, otisk, p });
const overeni = (telo: unknown) => fetch(`${SUPA}/auth/v1/verify`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify(telo) });
const odhlas = (t: string) => fetch(`${SUPA}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${t}` } }).catch(() => null);
const TYPY: Record<string, string> = { html: "text/html; charset=utf-8", json: "application/json; charset=utf-8", mp3: "audio/mpeg", VERZE: "text/plain; charset=utf-8" };

Deno.serve(async (req: Request) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const url = new URL(req.url), akce = url.searchParams.get("akce") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ chyba: "nepřihlášen" }, 401, h);
  const u = await fetch(`${SUPA}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } });
  if (!u.ok) return json({ chyba: "nepřihlášen" }, 401, h);
  const ja = await u.json() as { id: string; email?: string };
  const tajne = req.headers.get("x-zarizeni") ?? "";
  const otisk = tajne.length >= 32 ? await sha(tajne) : null;
  const telo = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  // kdo nejsem vlastník, nedozví se nic dalšího
  const v = await db("vlastnik", ja.id, otisk);
  if (!v.ok) return json({ chyba: "bez přístupu" }, 403, h);
  if (akce === "ja") return json({ ok: true, zarizeni: !!v.zarizeni }, 200, h);

  // druhý krok: kód (nebo odkaz) z e-mailu vlastníka → tohle zařízení dostane vlastní klíč
  if (akce === "kod") {
    if (!ja.email) return json({ chyba: "účet nemá e-mail" }, 400, h);
    const r = await fetch(`${SUPA}/auth/v1/otp`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: ja.email, create_user: false }) });
    if (r.status === 429) return json({ chyba: "E-mail teď poslat nejde (limit odeslaných e-mailů). Použij poslední e-mail, nebo to zkus později." }, 429, h);
    return r.ok ? json({ ok: true }, 200, h) : json({ chyba: "E-mail se nepodařilo odeslat." }, 502, h);
  }
  if (akce === "overit") {
    let dobre = false;
    const zOdkazu = String(telo.token ?? "");
    if (zOdkazu) { // klepnutí na odkaz v e-mailu: prohlížeč dostal čerstvé přihlášení e-mailem → stačí ověřit, že je opravdu čerstvé a téhož účtu
      const r = await fetch(`${SUPA}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${zOdkazu}` } });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        let amr: { method?: string; timestamp?: number }[] = [];
        try { const b = zOdkazu.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); amr = JSON.parse(atob(b + "=".repeat((4 - (b.length % 4)) % 4))).amr ?? []; } catch (_) { /* bez údaje o způsobu přihlášení se neověří */ }
        const ted = Date.now() / 1000;
        dobre = d?.id === ja.id && amr.some((x) => (x.method === "otp" || x.method === "magiclink") && ted - Number(x.timestamp ?? 0) < 900);
        await odhlas(zOdkazu); // pomocné přihlášení hned zrušit
      }
    } else {
      const vstup = String(telo.kod ?? "").trim();
      if (!vstup || !ja.email) return json({ chyba: "chybí kód" }, 400, h);
      let pokusy: unknown[];
      const m = /[?&]token(?:_hash)?=([A-Za-z0-9_-]{20,})/.exec(vstup); // vložená adresa odkazu z e-mailu
      if (m) pokusy = [{ type: "magiclink", token_hash: m[1] }, { type: "email", token_hash: m[1] }];
      else { const kod = vstup.replace(/\s+/g, ""); if (!/^\d{6,10}$/.test(kod)) return json({ chyba: "Vlož adresu odkazu z e-mailu, nebo číselný kód." }, 400, h); pokusy = [{ type: "email", email: ja.email, token: kod }, { type: "magiclink", email: ja.email, token: kod }]; }
      for (const p of pokusy) {
        const r = await overeni(p);
        if (!r.ok) continue;
        const d = await r.json().catch(() => ({}));
        if (d?.user?.id === ja.id) dobre = true;
        if (d?.access_token) await odhlas(d.access_token);
        break;
      }
    }
    if (!dobre) return json({ chyba: "Odkaz už neplatí nebo byl použitý. Pošli si nový." }, 403, h);
    const nove = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
    const r = await db("pridej", ja.id, await sha(nove), { nazev: String(telo.nazev ?? "").slice(0, 80) });
    return r.ok ? json({ ok: true, zarizeni: nove }, 200, h) : json({ chyba: "Zařízení se nepodařilo uložit." }, 500, h);
  }

  // dál jen z ověřeného zařízení (kontroluje i databáze)
  if (!v.zarizeni) return json({ chyba: "neověřené zařízení" }, 403, h);
  if (akce === "stav") return json(await db("stav", ja.id, otisk), 200, h);
  if (akce === "uloz") {
    if (!telo.data || typeof telo.data !== "object" || JSON.stringify(telo.data).length > 3_000_000) return json({ chyba: "neplatná data" }, 400, h);
    const r = await db("uloz", ja.id, otisk, { data: telo.data });
    return json(r, r.ok ? 200 : 500, h);
  }
  if (akce === "zalohy") return json(await db("zalohy", ja.id, otisk), 200, h);
  if (akce === "obnov") { // stav z denní zálohy; dosavadní stav se odloží jako „před poslední obnovou“
    const den = String(telo.den ?? ""); if (!/^\d{4}-\d{2}-\d{2}$/.test(den)) return json({ chyba: "neplatný den" }, 400, h);
    const d = await rpc("rust_obnov", { kdo: ja.id, otisk, ktery: den });
    return json(d, d.ok ? 200 : 400, h);
  }
  if (akce === "zarizeni") return json(await db("zarizeni", ja.id, otisk), 200, h);
  if (akce === "odeber") return json(await db("odeber", ja.id, otisk, { id: String(telo.id ?? "") }), 200, h);
  // fotky ke schůzkám a souhrnu týdne: leží v databázi (privat.rust_fotky), ven jdou jen přes tuhle funkci
  if (akce === "fotka-uloz") {
    const b64 = String(telo.b64 ?? "");
    if (b64.length < 200 || b64.length > 1_100_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return json({ chyba: "Fotka je moc velká nebo poškozená." }, 400, h);
    const r = await rpc("rust_fotky", { akce: "uloz", kdo: ja.id, otisk, p: { b64, typ: String(telo.typ ?? "image/jpeg") } });
    return json(r, r.ok ? 200 : 400, h);
  }
  if (akce === "fotka") {
    const id = url.searchParams.get("id") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return json({ chyba: "neplatná fotka" }, 400, h);
    const r = await rpc("rust_fotky", { akce: "cti", kdo: ja.id, otisk, p: { id } });
    if (!r.ok) return json({ chyba: "fotka nenalezena" }, 404, h);
    const bajty = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0));
    return new Response(bajty, { headers: { ...h, "Content-Type": r.typ, "Cache-Control": "private, max-age=86400" } });
  }
  if (akce === "soubor") {
    const cesta = url.searchParams.get("cesta") ?? "";
    const m = /^rust\/(?:(?:rust\.html|VERZE)|nahravky\/[a-z0-9-]+\.(?:mp3|json))$/.exec(cesta);
    if (!m) return json({ chyba: "neplatná cesta" }, 400, h);
    if (!TOKEN) return json({ chyba: "server nemá GITHUB_TOKEN" }, 500, h);
    const g = await fetch(`https://api.github.com/repos/${REPO}/contents/${cesta}`, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ucebna" } });
    if (!g.ok) return json({ chyba: "soubor nenalezen", github: g.status }, g.status === 404 ? 404 : 502, h);
    const typ = TYPY[cesta.endsWith("VERZE") ? "VERZE" : cesta.split(".").pop() ?? ""] ?? "application/octet-stream";
    return new Response(g.body, { headers: { ...h, "Content-Type": typ, "Cache-Control": "private, max-age=60" } });
  }
  return json({ chyba: "neznámá akce" }, 400, h);
});
