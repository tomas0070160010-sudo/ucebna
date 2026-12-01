// Učebna: přihlášení, dlaždice aplikací, spuštění aplikace se synchronizací, náhled za žáka (Hodina spolu / Vyzkoušet) a Správa souborů.
import { relace, prihlasit, odhlasit, tabulka, funkce, souborText, souborZRepa, nahratSoubor, seznamSouboru } from "./server.js";
import { souborPdf, kresliPdf } from "./pdf-testy.js";
import { stahnout, nahrat, serverNovejsi, smazMistni, mistni, odlozMistni, vratMistni, nastavMistni } from "./sync.js";
import { nactiZaky } from "./zaci.js";
import { rustJa, posliKod, overKod, overOdkazem, zarizeni, odeberZarizeni, zalohy, obnovZalohu, zapomenZarizeni, souborRust, nahravka, fotkaUloz, fotka, seznamNahravek, rustStahnout, rustNahrat, rustServerNovejsi, smazRustMistni, PREDPONA as RUST } from "./rust.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cas = (d) => new Date(d).toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const hodiny = () => new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
// aplikace, které Učebna umí spustit: kde leží soubor a jaké klíče se synchronizují
// hry žijí v Matice (záložka ⭐): dlaždice Hry otevře Matiku rovnou u her
const APLIKACE = { matika: { predpona: "matika-", znak: "∑", popis: "Lekce po krocích, testy a hry na oddech" }, hry: { znak: "⚓", v: "matika", hash: "#hry", popis: "Lodě, piškvorky, pexeso… Online s kamarádem přes kód" } };
const brzy = (id) => { const z = APLIKACE[id]; return !!z.brzy || (!!z.v && !ja.pristupy[z.v]); };
let ja = null, bezi = null;

const ukaz = (id) => ["prihlaseni", "domu", "aplikace"].forEach((x) => { $("#obr-" + x).hidden = x !== id; });

async function nactiMe() {
  const uid = relace().uzivatel.id;
  const [[profil], pristupy, aplikace] = await Promise.all([tabulka(`profily?select=jmeno,role&id=eq.${uid}`), tabulka(`pristupy?select=aplikace,role&uzivatel=eq.${uid}`), tabulka("aplikace?select=id,nazev,popis&order=id")]);
  ja = { id: uid, jmeno: profil ? profil.jmeno : "", spravce: !!profil && profil.role === "spravce", pristupy: Object.fromEntries(pristupy.map((p) => [p.aplikace, p.role])), aplikace };
  // Růst: soukromá část jen pro vlastníka – ostatních účtů se server ani neptáme; chyba nesmí Učebnu zastavit
  ja.rust = ja.spravce ? await rustJa().catch(() => null) : null;
  await zpracujOdkaz();
}
// odkaz z e-mailu otevře Učebnu s čerstvým přihlášením v adrese (#access_token=…): hned ho z adresy schovat a po načtení účtu jím ověřit zařízení
const K_ODKAZ = "ucebna-rust-odkaz"; let rustHlaska = "";
(() => { const h = new URLSearchParams(location.hash.slice(1)); if (!h.get("access_token") && !h.get("error")) return;
  try { sessionStorage.setItem(K_ODKAZ, h.get("access_token") || "chyba"); } catch (e) { /* bez úložiště to nepůjde */ }
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* nic */ } })();
async function zpracujOdkaz() { let t = null; try { t = sessionStorage.getItem(K_ODKAZ); } catch (e) { /* nic */ }
  if (!t || !ja) return; if (!ja.rust) { try { sessionStorage.removeItem(K_ODKAZ); } catch (e) { /* nic */ } return; }
  try { sessionStorage.removeItem(K_ODKAZ); localStorage.setItem("ucebna-rezim", "rust"); } catch (e) { /* nic */ }
  if (t === "chyba") { rustHlaska = "Odkaz z e-mailu už neplatí nebo byl použitý. Pošli si nový."; return; }
  if (ja.rust.zarizeni) { rustHlaska = "Tohle zařízení už ověřené je."; return; }
  try { await overOdkazem(t); ja.rust.zarizeni = true; rustHlaska = "Zařízení je ověřené."; } catch (e) { rustHlaska = e.message || "Ověření se nepovedlo. Pošli si nový odkaz."; } }
const rezim = () => { try { return ja && ja.rust && localStorage.getItem("ucebna-rezim") === "rust" ? "rust" : "uceni"; } catch (e) { return "uceni"; } };

function domu() {
  ukaz("domu");
  $("#kdo").textContent = ja.jmeno; $("#pozdrav").textContent = `Ahoj, ${ja.jmeno || "vítej"}`;
  const appky = ja.aplikace.filter((a) => APLIKACE[a.id]).sort((a, b) => brzy(a.id) - brzy(b.id) || Object.keys(APLIKACE).indexOf(a.id) - Object.keys(APLIKACE).indexOf(b.id)); // Matika první
  $("#dlazdice").innerHTML = appky.length ? appky.map((a) => { const z = APLIKACE[a.id], b = brzy(a.id);
    return `<button type="button" class="dlazdice" data-app="${esc(a.id)}" ${b ? "disabled" : ""}><span class="znak" aria-hidden="true">${z.znak}</span><b>${esc(a.nazev)}</b><small>${b ? "Připravujeme" : esc(z.popis)}</small></button>`; }).join("")
    : `<p class="pozn">Zatím nemáš přístup k žádné aplikaci. Napiš lektorovi.</p>`;
  $("#sprava").hidden = !ja.spravce; if (ja.spravce) nactiSoubory();
  const lektor = ja.spravce || Object.values(ja.pristupy).includes("lektor"); $("#zaci").hidden = !lektor; if (lektor) nactiZaky(ja);
  const r = rezim(); $("#rezim").hidden = !ja.rust; document.querySelectorAll("[data-rezim]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rezim === r)));
  $("#cast-uceni").hidden = r !== "uceni"; $("#cast-rust").hidden = r !== "rust"; if (r === "rust") { kresliRust(rustHlaska); rustHlaska = ""; } else $("#cast-rust").innerHTML = "";
  if (appky.some((a) => a.id === "matika")) souborZRepa("matika/VERZE").then((v) => { const s = $('[data-app="matika"] small'); if (s && v) s.textContent = `${APLIKACE.matika.popis} · verze ${v.trim()}`; }).catch(() => null);
}

async function start() {
  vratMistni(); // stránka se zavřela uprostřed náhledu za žáka → vlastní data zpět
  if (!relace()) return ukaz("prihlaseni");
  try { await nactiMe(); domu(); } catch (e) { if (e.kod === "odhlaseno") return ukaz("prihlaseni"); ukaz("prihlaseni"); hlaseni(e.message); }
}
const hlaseni = (t) => { const c = $("#chyba"); c.textContent = t; c.hidden = !t; };

$("#form-prihlaseni").addEventListener("submit", async (e) => { e.preventDefault(); const f = e.target, b = $("button", f);
  hlaseni(""); b.disabled = true; b.textContent = "Přihlašuji…";
  try { await prihlasit(f.jmeno.value, f.heslo.value); await nactiMe(); funkce("zapis_aktivitu", { app: null, co: "prihlaseni" }); f.heslo.value = ""; domu(); }
  catch (x) { hlaseni(x.message || "Přihlášení se nepovedlo."); }
  finally { b.disabled = false; b.textContent = "Přihlásit se"; } });

// ---------- spuštění aplikace ----------
const stavSync = (t, typ = "") => { const s = $("#stav-sync"); s.textContent = t; s.className = "stav-sync " + typ; };
async function ulozit() { if (!bezi || bezi.nahled) return; const { app, predpona } = bezi;
  try { if (bezi.rust ? await rustNahrat(ja.id) : await nahrat(app, predpona, ja.id)) stavSync(`Uloženo ${hodiny()}`, "ok"); } catch (e) { stavSync("Neuloženo – zkusím to znovu", "ne"); } }

// jeden soubor aplikace pro všechny: nejdřív nejnovější verze ze soukromého repozitáře, ručně nahraný soubor je záloha
// host (role host): verze bez řešení a klíčů host.html – plnou Matiku nedostane (server ji hostovi ani nevydá)
async function souborAplikace(app, lektor, host = false) {
  let html = null; try { html = await souborZRepa(`${app}/${host ? "host" : "matika"}.html`); } catch (e) { if (e.kod === "sit" || e.kod === "odhlaseno") throw e; }
  if (!html) for (const soubor of host ? ["host.html"] : lektor ? ["matika.html", "lektor.html", "zak.html"] : ["matika.html", "zak.html"]) { try { html = await souborText(`${app}/${soubor}`); break; } catch (e) { if (e.kod === "sit" || e.kod === "odhlaseno") throw e; } }
  if (!html) return null;
  // soubor z artefaktu nemá kostru stránky – bez <!doctype> by se kreslil ve starém režimu prohlížeče
  return /^\s*<!doctype/i.test(html) ? html : `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`;
}
const vlozPred = (html, kus) => { const i = html.search(/<script id="matika-js">/); return i >= 0 ? html.slice(0, i) + kus + html.slice(i) : html.replace(/<\/body>/i, () => kus + "</body>"); };
// PDF testů pro Matiku v rámu: Matika zavolá parent.__ucebnaPdf("2025-A-test.pdf") a dostane odpověď serveru
window.__ucebnaPdf = (nazev) => (/^\d{4}-[A-D]-(test|klic|arch)\.pdf$/.test(nazev) ? souborPdf(nazev) : Promise.resolve(new Response(null, { status: 400 })));
function zobraz(html, hash, bezi2) {
  html = vlozPred(html, `<script>window.__nactiPdf = (n) => parent.__ucebnaPdf(n);<\/script>\n`);
  if (bezi && bezi.url) URL.revokeObjectURL(bezi.url);
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  bezi = { ...bezi2, url };
  const r = $("#ramec"); r.src = url + (hash || ""); r.hidden = false; r.title = bezi2.nazev || "Aplikace";
}

async function spustit(id) {
  const zd = APLIKACE[id], app = zd.v || id, z = APLIKACE[app]; ukaz("aplikace"); stavSync("Načítám…"); $("#ramec").hidden = true; $("#obr-aplikace").classList.remove("nahled"); $('[data-a="zpet"]').textContent = "← Učebna";
  try {
    await stahnout(app, z.predpona, ja.id);
    const lektor = ja.spravce || ja.pristupy[app] === "lektor";
    const host = !lektor && ja.pristupy[app] === "host";
    let html = await souborAplikace(app, lektor, host);
    if (!html) { stavSync(lektor ? "Matika tu ještě není – nahraj ji ve Správě." : "Matika tu ještě není. Lektor ji brzy přidá.", "ne"); return; }
    if (!lektor) html = await zakovska(app, html, ja.id);
    if (zd.hash === "#hry") html = vlozPred(html, `<script>window.__HRY = true;<\/script>\n`); // z dlaždice Hry: hry se ukážou hned
    zobraz(html, zd.hash, { app, predpona: z.predpona, nazev: $(`[data-app="${id}"] b`)?.textContent });
    stavSync("Postup se ukládá sám");
    funkce("zapis_aktivitu", { app, co: "otevreni" });
    bezi.casovac = setInterval(ulozit, 20000);
  } catch (e) { if (e.kod === "odhlaseno") { zastavit(); ukaz("prihlaseni"); hlaseni(e.message); } else stavSync(e.message, "ne"); }
}

// náhled za žáka: Hodina spolu (vše otevřené, testy, nejdřív nové úlohy) nebo Vyzkoušet (přesně jeho verze).
// Jeho postup se jen zkopíruje sem – nic se mu neuloží; vlastní data lektora jsou mezitím stranou.
async function nahled({ uid, jmeno, rezim }) {
  const app = "matika", z = APLIKACE[app]; ukaz("aplikace"); stavSync("Připravuji…"); $("#ramec").hidden = true;
  try {
    let html = await souborAplikace(app, true);
    if (!html) { stavSync("Matika tu ještě není.", "ne"); return; }
    const [st] = await tabulka(`stav?select=data&uzivatel=eq.${uid}&aplikace=eq.${app}`);
    if (bezi && !bezi.nahled) { await ulozit(); zastavit(); }
    await nahrat(app, z.predpona, ja.id).catch(() => null); // vlastní postup nejdřív na server
    odlozMistni(z.predpona);
    nastavMistni(z.predpona, { ...((st && st.data) || {}), "matika-uvod-30": "true", ...(rezim === "hodina" ? { "matika-odemknout-vse": "true" } : {}) });
    html = rezim === "hodina" ? vlozPred(html, `<script>window.__HODINA = true;<\/script>\n`) : await zakovska(app, html, uid);
    zobraz(html, "", { app, predpona: z.predpona, nahled: true, nazev: `Matika – ${jmeno}` });
    $("#obr-aplikace").classList.add("nahled"); $('[data-a="zpet"]').textContent = rezim === "hodina" ? "← Konec hodiny" : "← Konec zkoušky";
    stavSync(`${rezim === "hodina" ? "Hodina spolu" : "Zkouška"} · ${jmeno} – nic se neuloží`, "nahled");
  } catch (e) { await konecNahledu(); if (e.kod === "odhlaseno") { ukaz("prihlaseni"); hlaseni(e.message); } else stavSync(e.message, "ne"); }
}
async function konecNahledu() { const r = $("#ramec");
  // nejdřív starou stránku úplně zavřít (může ještě ukládat při odchodu), pak vrátit vlastní data
  await new Promise((ok) => { const t = setTimeout(ok, 1500); r.addEventListener("load", () => { clearTimeout(t); ok(); }, { once: true }); r.src = "about:blank"; });
  if (bezi && bezi.url) URL.revokeObjectURL(bezi.url); bezi = null; $("#obr-aplikace").classList.remove("nahled");
  nastavMistni(APLIKACE.matika.predpona, {}); vratMistni(); }
document.addEventListener("ucebna-nahled", (e) => nahled(e.detail));

// žákovská verze: do souboru se vloží nastavení od lektora (lekce, odemykání, body) – stejně jako soubor ze Sdílet
async function zakovska(app, html, uid) {
  if (new DOMParser().parseFromString(html, "text/html").getElementById("zak-data")) return html; // už je to soubor pro žáka
  const [n] = await tabulka(`nastaveni?select=data&aplikace=eq.${app}&uzivatel=eq.${uid}`);
  const zak = (n && n.data && n.data.zak) || { vytvoreno: new Date().toISOString().slice(0, 10), lekce: ["zlomky", "uhly", "vyrazy", "rovnice", "geometrie", "telesa", "konstrukce", "grafy", "procenta", "rady", "cas", "slovni"],
    odemceni: { lekce: {}, kroky: {} }, nastaveni: { postupne: true, klic: "po", casomira: true }, testy: [] };
  return vlozPred(html, `<script type="application/json" id="zak-data">${JSON.stringify(zak).replace(/</g, "\\u003c")}<\/script>\n`);
}
function zastavit() { if (!bezi) return; clearInterval(bezi.casovac); if (bezi.url) URL.revokeObjectURL(bezi.url); $("#ramec").src = "about:blank"; bezi = null; }

document.addEventListener("visibilitychange", async () => { if (!bezi || bezi.nahled) return;
  if (document.visibilityState === "hidden") { ulozit(); return; }
  try { // vrací se k aplikaci: mezitím mohlo ukládat jiné zařízení
    const { app, predpona } = bezi;
    if (bezi.rust) { if (await rustServerNovejsi()) { await rustStahnout(ja.id); $("#ramec").contentWindow.location.reload(); stavSync("Načteno z jiného zařízení", "ok"); } return; }
    if (await serverNovejsi(app, ja.id)) { await nahrat(app, predpona, ja.id).catch(() => null); if (await serverNovejsi(app, ja.id)) { await stahnout(app, predpona, ja.id); $("#ramec").contentWindow.location.reload(); stavSync("Načteno z jiného zařízení", "ok"); } }
  } catch (e) { /* bez spojení – pokračuje se s daty tady */ } });
window.addEventListener("pagehide", () => { ulozit(); });

document.addEventListener("click", async (e) => { const b = e.target.closest("[data-app], [data-a]"); if (!b) return;
  if (b.dataset.app) { spustit(b.dataset.app); return; }
  if (b.dataset.a === "zpet") { if (bezi && bezi.nahled) { await konecNahledu(); domu(); return; } stavSync("Ukládám…"); await ulozit(); zastavit(); domu(); }
  if (b.dataset.a === "odhlasit") { if (bezi && bezi.nahled) await konecNahledu(); await ulozit(); zastavit(); Object.entries(APLIKACE).forEach(([app, z]) => { if (z.predpona) smazMistni(app, z.predpona); }); smazRustMistni(); await odhlasit(); ja = null; ukaz("prihlaseni"); } });

// ---------- Růst: soukromá část vlastníka (ověřené zařízení, Deník růstu, nahrávky) ----------
window.__ucebnaRust = { seznam: seznamNahravek, nahravka, fotkaUloz, fotka }; // pro Deník růstu v rámu; bez ověřeného zařízení server nic nevydá
async function kresliRust(hlaska = "") { const c = $("#cast-rust");
  if (!ja.rust.zarizeni) { c.innerHTML = `<section class="karta rust-karta"><h3>Ověř tohle zařízení</h3>
      <p class="pozn">Růst je jen tvůj. Na každém novém zařízení ho jednou odemkneš odkazem, který ti přijde na e-mail.</p>
      <ol class="postup"><li>Klepni na <b>Poslat odkaz na e-mail</b>.</li><li>Na <b>tomhle zařízení</b> otevři e-mail „Your sign-in link“ a klepni na <b>Sign in</b>.</li><li>Učebna se otevře znovu a zařízení je ověřené.</li></ol>
      <div class="radek"><button type="button" class="hlavni" data-r="kod">Poslat odkaz na e-mail</button></div>
      <details class="jinak"><summary>E-mail čtu na jiném zařízení</summary><form id="form-kod" novalidate><label>V e-mailu podrž prst (nebo klikni pravým) na „Sign in“, zvol Kopírovat adresu odkazu a vlož ji sem<input name="kod" autocapitalize="none" spellcheck="false" required></label><button type="submit">Ověřit zařízení</button></form></details>
      <p id="rust-stav" class="pozn" aria-live="polite">${esc(hlaska)}</p></section>`; return; }
  c.innerHTML = `<div class="mrizka"><button type="button" class="dlazdice" data-r="otevrit"><span class="znak" aria-hidden="true">↗</span><b>Deník růstu</b><small>Čtení, poslech, lidé, cally, nahrávky a cashflow</small></button></div>
    <section class="karta rust-karta"><h3>Ověřená zařízení</h3><div id="rust-zarizeni"><p class="pozn">Načítám…</p></div><p id="rust-stav" class="pozn" aria-live="polite">${esc(hlaska)}</p></section>
    <section class="karta rust-karta"><h3>Zálohy</h3><p class="pozn">Každý den, kdy něco zapíšeš, se odloží stav z rána. Drží se 30 dnů. Obnova vrátí celý Deník k tomu dni; stav před obnovou zůstane uložený a jde vrátit.</p><div id="rust-zalohy"><p class="pozn">Načítám…</p></div></section>`;
  try { const L = await zarizeni(); const s = $("#rust-zarizeni"); if (!s) return;
    s.innerHTML = L.map((z) => `<div class="soubor"><div><b>${esc(z.nazev || "zařízení")}${z.toto ? " · tohle zařízení" : ""}</b><small>ověřeno ${cas(z.overeno)} · naposledy ${cas(z.naposledy)}</small></div><button type="button" data-r="odebrat" data-id="${esc(z.id)}" data-toto="${z.toto ? 1 : ""}">Odebrat</button></div>`).join("") || `<p class="pozn">Žádné zařízení.</p>`;
  } catch (e) { rustChyba(e); return; }
  try { const Z = await zalohy(), s = $("#rust-zalohy"); if (!s) return; const den = (d) => (d === "9999-12-31" ? "Stav před poslední obnovou" : new Date(d + "T12:00:00").toLocaleDateString("cs-CZ", { weekday: "short", day: "numeric", month: "numeric", year: "numeric" }));
    s.innerHTML = Z.slice(0, 12).map((z) => `<div class="soubor"><div><b>${esc(den(z.den))}</b><small>${Math.max(1, Math.round(z.velikost / 1024))} kB</small></div><button type="button" data-r="obnovit" data-den="${esc(z.den)}">Obnovit</button></div>`).join("") || `<p class="pozn">Zatím žádná záloha – první vznikne zítra při prvním zápisu.</p>`;
  } catch (e) { const s = $("#rust-zalohy"); if (s) s.innerHTML = `<p class="pozn">Zálohy se nepodařilo načíst.</p>`; } }
function rustChyba(e) { if (e.kod === "odhlaseno") { zastavit(); ukaz("prihlaseni"); hlaseni(e.message); return true; }
  if (/neověřené/.test(e.message)) { zapomenZarizeni(); smazRustMistni(); ja.rust.zarizeni = false; zastavit(); ukaz("domu"); kresliRust("Tohle zařízení už ověřené není. Ověř ho znovu."); return true; }
  const s = $("#rust-stav"); if (s) s.textContent = e.message; return false; }
async function spustitRust() { ukaz("aplikace"); stavSync("Načítám…"); $("#ramec").hidden = true; $("#obr-aplikace").classList.remove("nahled"); $('[data-a="zpet"]').textContent = "← Učebna";
  try { await rustStahnout(ja.id);
    let html = await souborRust("rust/rust.html");
    if (!/^\s*<!doctype/i.test(html)) html = `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>${html}</body></html>`;
    zobraz(html, "", { app: "rust", predpona: RUST, rust: true, nazev: "Deník růstu" });
    stavSync("Ukládá se samo"); bezi.casovac = setInterval(ulozit, 20000);
  } catch (e) { if (!rustChyba(e)) stavSync(e.message, "ne"); } }
document.addEventListener("click", async (e) => { const m = e.target.closest("[data-rezim]"), b = e.target.closest("[data-r]");
  if (m && ja && ja.rust) { try { localStorage.setItem("ucebna-rezim", m.dataset.rezim); } catch (x) { /* nic */ } domu(); return; }
  if (!b || !ja || !ja.rust) return; const st = (t) => { const s = $("#rust-stav"); if (s) s.textContent = t; };
  try {
    if (b.dataset.r === "kod") { b.disabled = true; st("Posílám…"); await posliKod(); st("E-mail je na cestě. Otevři ho na tomhle zařízení a klepni na Sign in. Odkaz platí jen chvíli a jde použít jednou."); setTimeout(() => { b.disabled = false; }, 60000); }
    if (b.dataset.r === "otevrit") await spustitRust();
    if (b.dataset.r === "obnovit") { // dvojí klepnutí: první jen přepne tlačítko, druhé obnoví
      if (!b.dataset.jiste) { b.dataset.jiste = "1"; b.textContent = "Opravdu obnovit?"; b.classList.add("pozor"); setTimeout(() => { if (b.isConnected) { delete b.dataset.jiste; b.textContent = "Obnovit"; b.classList.remove("pozor"); } }, 6000); return; }
      b.disabled = true; await obnovZalohu(b.dataset.den); kresliRust("Deník je obnovený ze zálohy. Stav před obnovou najdeš v zálohách nahoře."); return; }
    if (b.dataset.r === "odebrat") { b.disabled = true; await odeberZarizeni(b.dataset.id); if (b.dataset.toto) { zapomenZarizeni(); smazRustMistni(); ja.rust.zarizeni = false; } kresliRust(b.dataset.toto ? "Tohle zařízení je odebrané a data Růstu jsou z něj smazaná." : "Zařízení odebráno."); }
  } catch (x) { b.disabled = false; rustChyba(x); } });
document.addEventListener("submit", async (e) => { if (e.target.id !== "form-kod") return; e.preventDefault(); const f = e.target, b = $("button", f), s = $("#rust-stav");
  if (!f.kod.value.trim()) return; b.disabled = true; s.textContent = "Ověřuji…";
  try { await overKod(f.kod.value); ja.rust.zarizeni = true; kresliRust("Zařízení je ověřené."); } catch (x) { b.disabled = false; if (!rustChyba(x)) s.textContent = x.message; } });

// ---------- Správa: soubory aplikací (jen správce) ----------
const SOUBORY = [["matika", "matika", "Matika po krocích", "soubor matika-po-krocich-v….html z OneDrivu – žákyně dostane svou verzi sama"]];
async function nactiSoubory() { kresliPdf();
  let seznam = []; try { seznam = await seznamSouboru("matika/"); } catch (e) { /* ukáže se jako nenahráno */ }
  $("#soubory").innerHTML = SOUBORY.map(([app, kdo, nazev, kde]) => { const f = seznam.find((x) => x.name === `${kdo}.html`);
    return `<div class="soubor"><div><b>${nazev} – ruční záloha</b><small>Nové verze přicházejí samy. Ruční soubor se použije, jen když server verzi z repozitáře nenačte. ${f ? `Záloha nahrána ${cas(f.updated_at || f.created_at)}.` : "Záloha zatím není."} (${kde})</small></div>
      <label class="tl">Nahrát…<input type="file" accept=".html,text/html" data-nahrat="${app}/${kdo}" hidden></label></div>`; }).join("");
}
document.addEventListener("change", async (e) => { const i = e.target.closest("[data-nahrat]"); if (!i || !i.files[0]) return;
  const [app, kdo] = i.dataset.nahrat.split("/"), soubor = i.files[0], st = $("#sprava-stav"); i.value = "";
  const text = await soubor.text(), jeZak = !!new DOMParser().parseFromString(text, "text/html").getElementById("zak-data");
  if (jeZak) { st.textContent = "Tohle je soubor pro žákyni ze Sdílet. Nahraj celou Matiku – soubor matika-po-krocich-v….html z OneDrivu."; return; }
  if (!/<script id="matika-js">/.test(text)) { st.textContent = "Tohle nevypadá jako soubor Matiky. Vyber matika-po-krocich-v….html."; return; }
  st.textContent = "Nahrávám…";
  try { await nahratSoubor(`${app}/${kdo}.html`, new Blob([text], { type: "text/html" })); st.textContent = `Nahráno ${hodiny()}.`; nactiSoubory(); }
  catch (x) { st.textContent = "Nahrání se nepovedlo: " + x.message; } });

window.__ucebna = { mistni }; // pro testy
start();
