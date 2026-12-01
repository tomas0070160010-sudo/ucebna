// Růst – oddělená soukromá část Učebny (jen vlastník). Všechno jde přes funkci „rust“ na serveru:
// zařízení se jednou ověří kódem z e-mailu a dostane vlastní klíč; bez něj server nevydá data, Deník ani nahrávky.
import { api, ChybaServeru } from "./server.js";
import { mistni, nastavMistni } from "./sync.js";

const KLIC_ZARIZENI = "ucebna-rust-zarizeni", KLIC_META = "ucebna-sync-rust", KLIC_ZALOHA = "ucebna-rust-zaloha";
export const PREDPONA = "rust-";
const tajne = () => { try { return localStorage.getItem(KLIC_ZARIZENI) || ""; } catch (e) { return ""; } };

async function volej(akce, { telo, cesta, syrove, id } = {}) {
  const odp = await api(`/functions/v1/rust?akce=${akce}${cesta ? "&cesta=" + encodeURIComponent(cesta) : ""}${id ? "&id=" + encodeURIComponent(id) : ""}`, {
    method: telo ? "POST" : "GET", headers: { "x-zarizeni": tajne(), ...(telo ? { "Content-Type": "application/json" } : {}) }, body: telo ? JSON.stringify(telo) : undefined, vratitChybu: true });
  if (syrove) { if (!odp.ok) throw new ChybaServeru("Soubor se nepodařilo načíst.", "rust " + odp.status); return odp; }
  const d = await odp.json().catch(() => ({}));
  if (!odp.ok || d.chyba) throw new ChybaServeru(d.chyba || "Server odmítl požadavek.", "rust " + odp.status);
  return d;
}

// null = tenhle účet Růst nemá (žáci, hosté); jinak { zarizeni: je tohle zařízení ověřené? }
export const rustJa = () => volej("ja").catch((e) => { if (e.kod === "sit" || e.kod === "odhlaseno" || e.kod === "server") throw e; return null; });
export const posliKod = () => volej("kod", { telo: {} });
const nazevZarizeni = () => { const n = (navigator.userAgentData && navigator.userAgentData.platform) || (/Android/.test(navigator.userAgent) ? "Android" : /iPhone|iPad/.test(navigator.userAgent) ? "iPhone / iPad" : /Windows/.test(navigator.userAgent) ? "Windows" : /Mac/.test(navigator.userAgent) ? "Mac" : "zařízení"); return `${n} · ${new Date().toLocaleDateString("cs-CZ")}`; };
async function over(telo) { const d = await volej("overit", { telo: { ...telo, nazev: nazevZarizeni() } }); localStorage.setItem(KLIC_ZARIZENI, d.zarizeni); }
export const overKod = (kod) => over({ kod });        // vložená adresa odkazu nebo číselný kód
export const overOdkazem = (token) => over({ token }); // klepnutí na odkaz v e-mailu (Učebna se otevřela s čerstvým přihlášením)
export const zarizeni = async () => (await volej("zarizeni")).seznam || [];
export const odeberZarizeni = (id) => volej("odeber", { telo: { id } });
export const zalohy = async () => (await volej("zalohy")).seznam || [];
// obnova přepíše stav na serveru; místní kopie se zahodí, aby si ji tohle zařízení při příštím otevření stáhlo znovu
export async function obnovZalohu(den) { await volej("obnov", { telo: { den } }); nastavMistni(PREDPONA, {}); try { localStorage.removeItem(KLIC_META); } catch (e) { /* nic */ } }
export function zapomenZarizeni() { try { localStorage.removeItem(KLIC_ZARIZENI); } catch (e) { /* nic */ } }

// fotky ke schůzkám a souhrnu týdne (uložené na serveru, jen pro ověřená zařízení)
const naB64 = (blob) => new Promise((ok, ne) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = ne; r.readAsDataURL(blob); });
export async function fotkaUloz(blob) { if (blob.size > 780000) throw new ChybaServeru("Fotka je moc velká.", "rust"); return (await volej("fotka-uloz", { telo: { b64: await naB64(blob), typ: blob.type || "image/jpeg" } })).id; }
export const fotka = async (id) => (await volej("fotka", { id, syrove: true })).blob();
export const souborRust = async (cesta) => (await volej("soubor", { cesta, syrove: true })).text();
export const nahravka = async (soubor) => { if (!/^[a-z0-9-]+\.mp3$/.test(soubor)) throw new ChybaServeru("Neplatný název nahrávky.", "rust"); return (await volej("soubor", { cesta: "rust/nahravky/" + soubor, syrove: true })).blob(); };
export const seznamNahravek = async () => JSON.parse(await souborRust("rust/nahravky/seznam.json"));

// ---------- synchronizace (stejná pravidla jako u ostatních aplikací: novější vyhrává, čas dává server) ----------
const meta = () => { try { return JSON.parse(localStorage.getItem(KLIC_META)) || {}; } catch (e) { return {}; } };
const ulozMeta = (m) => { try { localStorage.setItem(KLIC_META, JSON.stringify(m)); } catch (e) { /* nic */ } };
const otisk = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ":" + h; };
const tady = () => JSON.stringify(mistni(PREDPONA));

export async function rustStahnout(uid) {
  const m = meta(), cizi = m.uid && m.uid !== uid; if (cizi) nastavMistni(PREDPONA, {});
  const r = await volej("stav");
  const zmenenoTady = !cizi && !!m.otisk && otisk(tady()) !== m.otisk;
  if (r.upraveno && (cizi || !m.cas || r.upraveno > m.cas)) {
    // tady rozdělané změny, které server ještě nemá, se před přepsáním odloží (jedna záloha v tomhle prohlížeči)
    if (zmenenoTady) { try { localStorage.setItem(KLIC_ZALOHA, JSON.stringify({ kdy: new Date().toISOString(), data: mistni(PREDPONA) })); } catch (e) { /* plné úložiště */ } }
    nastavMistni(PREDPONA, r.data || {}); ulozMeta({ uid, cas: r.upraveno, otisk: otisk(tady()) }); return "server";
  }
  if (!r.upraveno) ulozMeta({ uid, cas: m.cas || null, otisk: null });
  return "mistni";
}
export async function rustNahrat(uid) {
  const m = meta(), data = mistni(PREDPONA), o = otisk(JSON.stringify(data));
  if (m.uid === uid && o === m.otisk) return false;
  if (!Object.keys(data).length) return false; // prázdný prohlížeč nikdy nepřepíše data na serveru
  const r = await volej("uloz", { telo: { data } });
  ulozMeta({ uid, cas: r.upraveno || m.cas, otisk: o }); return true;
}
export async function rustServerNovejsi() { const m = meta(), r = await volej("stav"); return !!(r.upraveno && m.cas && r.upraveno > m.cas); }
export function smazRustMistni() { nastavMistni(PREDPONA, {}); try { localStorage.removeItem(KLIC_META); localStorage.removeItem(KLIC_ZALOHA); } catch (e) { /* nic */ } }
