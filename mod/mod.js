const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const demo = new URLSearchParams(location.search).get("demo") === "1";
let state = {
    active: null,
    entries: [],
    history: [],
    audit: [],
    pending: 0,
    bot: null,
  },
  busy = false,
  view = "active",
  user = null,
  draftDirty = false,
  formRevision = 0;
let clockOffset = 0, rollingDialog = "", dialogTimer,lastRefresh=0,refreshInFlight=false,refreshPending=false,refreshRetryAfter=0;
const viewNames={"poll-test":"Szavazás teszt",active:"Nyereményjáték",stream:"Élő stream","stream-data":"Stream adatok",history:"Előző sorsolások",audit:"Audit napló"};
const presenceTab=crypto.randomUUID();
let presenceSequence=0,presenceTimer,presenceEnabled=false;
function renderPresence(moderators) {
  const list=$("#presence-list");list.replaceChildren();
  text($("#presence-count"),moderators.length);
  for(const mod of moderators) {
    const row=element("div","presence-row"),badge=element("span","presence-avatar",mod.name.slice(0,2).toUpperCase()),info=element("div","presence-info");
    const label=element("strong","",mod.name+(mod.id===user.id?" · Te":""));
    info.append(label,element("small","",viewNames[mod.view]||"MOD Center"));row.append(badge,info);row.title=label.textContent+" · "+(viewNames[mod.view]||"MOD Center");list.append(row);
  }
  text($("#presence-status"),moderators.length?"Az oldalt éppen néző moderátorok.":"Most nincs más aktív moderátor.");
}
async function updatePresence(active=!document.hidden,leaving=false) {
  if(!presenceEnabled)return;
  if(demo){renderPresence([{id:"demo",name:user.name,view},{id:"demo-2",name:"TavernaMod",view:"stream"}]);return;}
  const sequence=++presenceSequence;
  try {
    const response=await fetch("/api/mod/presence",{method:"POST",credentials:"same-origin",keepalive:leaving,signal:AbortSignal.timeout(8000),headers:{"content-type":"application/json"},body:JSON.stringify({tabId:presenceTab,sequence,active,view})});
    if(!response.ok)throw new Error("presence_unavailable");
    const result=await response.json();
    if(sequence===presenceSequence&&!leaving)renderPresence(result.moderators);
  } catch {
    if(sequence===presenceSequence&&!leaving){$("#presence-list").replaceChildren();text($("#presence-count"),"–");text($("#presence-status"),"A jelenléti lista most nem érhető el.");}
  }
}
document.addEventListener("visibilitychange",()=>updatePresence(!document.hidden,document.hidden));
window.addEventListener("pagehide",()=>updatePresence(false,true));
window.addEventListener("pageshow",()=>{if(presenceEnabled)updatePresence();});
const serverTime = () => Date.now() + clockOffset;
const actions = {
  draft: ["open", "archive"],
  open: ["close", "remind"],
  closing: [],
  closed: ["draw", "archive"],
  drawn: ["reroll", "archive"],
};
const statusNames = {
  draft: "Előkészítés",
  open: "Nevezés nyitva",
  closing: "Nevezések egyeztetése",
  closed: "Sorsolásra kész",
  drawn: "Kisorsolva",
  archived: "Archiválva",
};
const errors = {
  unauthorized: "Jelentkezz be Twitch-fiókoddal.",
  reauth_required: "Lejárt a Twitch-kapcsolat. Jelentkezz be újra.",
  forbidden:
    "Ehhez a központhoz Paplovag Twitch-moderátori jogosultság szükséges.",
  twitch_verification_unavailable:
    "A Twitch-jogosultságot most nem sikerült ellenőrizni. Próbáld újra később.",
  mod_service_unavailable:
    "A MOD háttérszolgáltatás még nem érhető el. A bekötésig nincs élő adat vagy művelet.",
  bot_not_ready:
    "Nem érkezett friss állapot a Streamer.bot adaptertől. Ellenőrizd, hogy az időzítő akció engedélyezve van-e.",
  invalid_keyword: "A kulcsszó 2–32 betű, szám, kötőjel vagy aláhúzás lehet.",
  invalid_prize: "Adj meg egy legfeljebb 200 karakteres nyereményt.",
  giveaway_v2_release_disabled: "Az új nevezési szabályok indítása ki van kapcsolva.",
  bot_update_required: "A frissített Streamer.bot még nem jelentkezett be. Az új játékszabályok indítása addig le van tiltva.",
  draw_reveal_pending: "Várd meg, amíg az előző név megjelenik.",
  draw_stopped: "A további húzás le van zárva.",
  draw_not_stopped: "Előbb zárd le a további húzást.",
  invalid_ticket_limit: "A maximum 1–100 jegy lehet platformonként.",
  state_conflict:
    "A játék állapota megváltozott, vagy már van aktív játék. Frissítsd a listát.",
  game_conflict: "Egy másik moderátor közben módosította a játékot.",
  no_entries: "Nincs visszaigazolt résztvevő, ezért még nem lehet sorsolni.",
  pending_purchases: "Még van egyeztetésre váró vásárlás.",
  supporter_status_stale:
    "Hiányzik a nevezéskor rögzített támogatói státusz. A sorsolásig ezt igazolni kell.",
  invalid_game_state: "Ez a művelet a jelenlegi állapotban nem végezhető el.",
  close_before_draw:
    "A botnak előbb vissza kell igazolnia a nevezések lezárását.",
  claim_pending: "A nyertesnek még van ideje jelentkezni. Újrasorsolás csak lejárt határidő után lehetséges.",
  winner_not_confirmed: "A nyertes még nem jelentkezett. Lejárat után újrasorsolhatsz.",
  claim_bot_not_ready: "A nyertesi jelentkezéshez az új, nyertesi chatválaszt kezelő botadapter szükséges.",
  invalid_claim_duration: "A jelentkezési idő 10–3600 közötti egész másodperc legyen.",
  no_eligible_entries: "Nincs kisorsolható résztvevő. A játék a Lezárás nyertes nélkül gombbal zárható le.",
  eligible_entries_remaining: "Még van kisorsolható résztvevő; a játék nem zárható le nyertes nélkül.",
};
function text(el, value) {
  el.textContent = value;
  return el;
}
const element = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
};
const format = (v) => new Intl.NumberFormat("hu-HU").format(v);
const date = (v) =>
  new Date(v).toLocaleString("hu-HU", {
    timeZone: "Europe/Budapest",
    dateStyle: "short",
    timeStyle: "short",
  });
function notice(message, success = false) {
  $("#notice").hidden = false;
  $("#notice").classList.toggle("success", success);
  text($("#notice"), message);
}
async function api(path, body) {
  const r = await fetch(`/api/mod/${path}`, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error("mod_service_unavailable");
  }
  if (!r.ok) throw new Error(data.error || "mod_service_unavailable");
  return data;
}
function forbidden(code) {
  if(presenceEnabled)updatePresence(false,true);
  presenceEnabled=false;clearInterval(presenceTimer);
  if (code === "forbidden") {
    location.replace("/mod/forbidden/");
    return;
  }
  $("#app").hidden = true;
  $("#auth-view").hidden = false;
  $("#auth-view").dataset.state = code;
  text(
    $("#auth-error"),
    errors[code] || "A belépés nem sikerült. Próbáld újra.",
  );
}
function platformBadge(platform) {
  return element(
    "span",
    `platform ${platform}`,
    { twitch: "Twitch", youtube: "YouTube", kick: "Kick" }[platform] ||
      platform,
  );
}
function claimSeconds(round = state.currentRound) {
  const span=(Date.parse(round?.claim_deadline)-Date.parse(round?.reveal_at))/1000;
  return Number.isSafeInteger(span)&&span>0 ? span : state.active?.claim_seconds ?? state.defaults?.claimSeconds ?? 90;
}
function render() {
  const g = state.active,
    entries = state.entries;
  const v2 = g ? g.rules_version === 2 : state.defaults?.giveawayV2 === true;
  const claims = state.claimRounds || [];
  const waitingClaims = claims.filter(r => r.claim_status === "awaiting");
  const list=$("#giveaway-claim-list");
  list.replaceChildren();
  list.hidden=!v2||!claims.length;
  for(const r of claims) {
    const name=serverTime()<Date.parse(r.reveal_at)?"Sorsolás folyamatban…":r.winner.display_name;
    const label={awaiting:"Jelentkezésre vár",claimed:"Jelentkezett",expired:"Lejárt"}[r.claim_status]||"";
    list.append(element("li","",`${name} · ${label}`));
  }
  $("#max-tickets").max = v2 ? "100" : "10";
  text($("#giveaway-fixed-price"), v2 ? "Az első ingyenes, utána 100 Garas / jegy" : "100 Garas / jegy");
  const hasEligibleEntries = entries.some(e => Number(e.tickets) > 0 && !e.excluded);
  const exhausted = !hasEligibleEntries && (g?.status === "closed" || (g?.status === "drawn" && state.currentRound?.claim_status === "expired"));
  const editable = !g || g.status === "draft";
  for (const id of ["prize", "keyword", "note", "max-tickets", "claim-seconds"])
    $("#" + id).disabled = !editable || busy;
  $("#create-game").hidden = Boolean(g && g.status !== "draft");
  text($("#create-game"), g ? "Beállítások mentése" : "Játék létrehozása ＋");
  $("#create-game").disabled = busy;
  $("#game-controls").hidden = !g;
  if (g && (!editable || !draftDirty)) {
    $("#prize").value = g.prize;
    $("#keyword").value = g.keyword;
    $("#note").value = g.note || "";
    $("#max-tickets").value = g.ticket_limit ?? g.max_tickets;
    $("#claim-seconds").value = g.claim_seconds ?? 90;
    formRevision = g.revision;
  }
  if(!g&&!draftDirty){$("#claim-seconds").value=state.defaults?.claimSeconds ?? 90;$("#max-tickets").value=v2 ? 100 : 10;}
  text($("#game-status"), g ? statusNames[g.status] : "Nincs aktív játék");
  if(g?.status==="drawn")text($("#game-status"),state.currentRound?.claim_status==="claimed"?"Nyertes jelentkezett – lezárható":state.currentRound?.claim_status==="expired"?"Újrasorsolható":"Nyertes jelentkezésére vár");
  if(exhausted)text($("#game-status"),"Nincs több kisorsolható résztvevő – lezárható");
  $("#game-status").classList.toggle("open", g?.status === "open");
  $$("[data-action]").forEach((b) => {
    b.disabled =
      busy || !g || !(actions[g.status] || []).includes(b.dataset.action) || (draftDirty && b.dataset.action === "open");
    if (b.closest("#game-controls"))
      b.hidden = !g || !(actions[g.status] || []).includes(b.dataset.action);
    const round = state.currentRound;
    if(v2 && g?.status==="drawn") {
      if(b.dataset.action==="reroll") {
        b.hidden=Boolean(g.draw_stopped); b.disabled=busy||!hasEligibleEntries||Boolean(g.draw_stopped)||(round?.reveal_at && serverTime()<Date.parse(round.reveal_at));
        text(b,"✦ Következő nyertes"); return;
      }
      if(b.dataset.action==="stop-draw") {
        b.hidden=Boolean(g.draw_stopped); b.disabled=busy||Boolean(g.draw_stopped); return;
      }
      if(b.dataset.action==="archive") {
        b.hidden=!g.draw_stopped; b.disabled=busy||!g.draw_stopped||waitingClaims.length>0;
        text(b,waitingClaims.length?"Nyertesek visszajelzésére vár":"Játék lezárása"); return;
      }
    }
    if(b.dataset.action==="reroll")text(b,"✦ Újrasorsolás");
    if (g?.status === "closed" && b.dataset.action === "draw") b.disabled = busy || !hasEligibleEntries || Boolean(state.pending);
    if (g?.status === "closed" && b.dataset.action === "archive") b.disabled = busy || hasEligibleEntries || Boolean(state.pending);
    if (g?.status === "drawn" && b.dataset.action === "reroll") b.disabled = busy || !round || round.claim_status !== "expired" || serverTime() < Date.parse(round.claim_deadline) || !hasEligibleEntries;
    if (g?.status === "drawn" && b.dataset.action === "archive") b.disabled = busy || !round || (round.claim_status !== "claimed" && !exhausted);
    if (b.dataset.action === "archive") text(b,g?.status === "draft" ? "Előkészítés elvetése" : g?.status === "closed" || exhausted ? "Lezárás nyertes nélkül" : "Nyertes megvan – játék lezárása");
  });
  renderClaim();
  text(
    $("#pending-label"),
    state.pending
      ? `${state.pending} vásárlás visszaigazolásra vár.`
      : g?.status === "closing"
        ? "A bot lezárási visszaigazolására várunk."
        : "",
  );
  text($("#stat-people"), format(entries.length));
  const tickets = entries.reduce((s, e) => s + e.tickets, 0);
  text($("#stat-tickets"), format(tickets));
  const spent = v2 ? entries.reduce((sum, entry) => sum + Math.max(0, Number(entry.tickets) - 1) * 100, 0) : tickets * 100;
  text($("#stat-spent"), `${format(spent)} garas felhasználva`);
  text(
    $("#stat-supporters"),
    format(
      entries.filter(
        (e) => e.supporter && Number.isFinite(Date.parse(e.supporter_at)),
      ).length,
    ),
  );
  text($("#participant-count"), entries.length);
  const connected = state.bot?.online;
  text(
    $("#bot-badge"),
    connected ? "Streamer.bot kapcsolódva" : "Streamer.bot nincs kapcsolódva",
  );
  $("#bot-badge").classList.toggle("online", Boolean(connected));
  const search = $("#search").value.toLowerCase(),
    filter = $("#platform-filter").value,
    filtered = entries.filter(
      (e) =>
        e.display_name.toLowerCase().includes(search) &&
        (!filter || filter === e.platform),
    );
  $("#participants").replaceChildren();
  for (const e of filtered) {
    const row = element("tr");
    row.classList.toggle("excluded",Boolean(e.excluded));
    const name = element("td"),
      wrap = element("span", "user-cell");
    wrap.append(
      element("span", "user-initial", e.display_name.slice(0, 2).toUpperCase()),
      element("span", "", e.display_name),
    );
    name.append(wrap);
    if(e.excluded)name.append(element("span","excluded-note","Kizárva: nem jelentkezett"));
    const platform = element("td");
    platform.append(platformBadge(e.platform));
    const supporter = element("td");
    const fresh =
      Number.isFinite(Date.parse(e.supporter_at));
    supporter.append(
      element(
        "span",
        e.supporter ? "support-active" : "support-inactive",
        fresh ? (e.supporter ? "✦ Támogató nevezéskor" : "Nem támogató nevezéskor") : "Igazolásra vár",
      ),
    );
    row.append(
      name,
      platform,
      element("td", "", e.tickets),
      supporter,
      element(
        "td",
        "weight",
        e.excluded ? "0×" : fresh ? `${e.tickets * (e.supporter ? 2 : 1)}×` : "—",
      ),
    );
    $("#participants").append(row);
  }
  $("#participants-empty").hidden = filtered.length > 0;
  text(
    $("#announcement-text"),
    `🎁 Nyereményjáték! ${$("#prize").value || "{nyeremény}"} | Nevezés: !${$("#keyword").value || "{kulcsszó}"}${v2 ? " [jegyszám] | Az első ingyenes, utána 100 Garas/jegy" : " <garas> | 100 Garas/jegy"}, max. ${$("#max-tickets").value || (v2 ? 100 : 10)} jegy/platform. Az adott platformon nevezéskor aktív támogatók 2× sorsolási súlyt kapnak.`,
  );
  $("#history-list").replaceChildren();
  if (!state.history.length)
    $("#history-list").append(
      element("div", "card empty", "Még nincs korábbi sorsolás."),
    );
  for (const d of state.history) {
    const item = element("article", "card history-item"),
      info = element("div"),
      meta = element("div", "history-meta");
    info.append(
      element("h2", "", d.prize),
      element(
        "p",
        "",
        `${["claimed","legacy"].includes(d.claim_status)?"Nyertes":"Kisorsolt név"}: ${d.winner.display_name} · ${d.winner.platform}`,
      ),
    );
    meta.append(
      element("div", "", date(d.created_at)),
      element("div", "", `Sorsolta: ${d.actor_name}`),
      element("div", "", `Összes sorsolási súly: ${d.total_weight}`),
      element("div", "", { awaiting:"Jelentkezésre vár", claimed:"Nyertes jelentkezett", expired:"Nem jelentkezett" }[d.claim_status] || "Korábbi sorsolás"),
    );
    item.append(element("span", "win-icon", "✦"), info, meta);
    const details = element("button", "button secondary", "Részletek");
    details.addEventListener("click", () => showDetails(d.id));
    item.append(details);
    $("#history-list").append(item);
  }
  $("#audit-list").replaceChildren();
  for (const e of state.audit) {
    const row = element("tr");
    row.append(
      element("td", "", date(e.created_at)),
      element(
        "td",
        "",
        {
          created: "Játék létrehozva",
          open: "Nevezés megnyitva",
          closing: "Lezárás elindítva",
          closed: "Bot lezárást igazolt",
          drawn: "Kisorsolva",
          draw: "Sorsolás rögzítve",
          reroll: "Újrasorsolás rögzítve",
          winner_claimed: "A nyertes jelentkezett",
          winner_expired: "A nyertes nem jelentkezett időben",
          archived: "Archiválva",
          purchase_committed: "Jegyvásárlás visszaigazolva",
          message_ack: "Chatüzenet visszaigazolva",
          overlay_ack: "OBS-eseményt a bot átvette",
          stream_update: "Stream adatok módosítása",
        }[e.action] || e.action,
      ),
      element("td", "", e.actor_name),
    );
    if(e.action==='stream_update'){
      try{const d=typeof e.details==='string'?JSON.parse(e.details):e.details;
        row.children[1].textContent=`Stream · ${d.platform} · ${d.status}`;
        row.children[1].append(element('small','',[
          d.before.title!==undefined?`Cím: ${d.before.title} → ${d.after.title}`:'',
          d.before.category?`Kategória: ${d.before.category.name} → ${d.after.category.name}`:'',
          d.error||''
        ].filter(Boolean).join(' · ')));
      }catch{}
    }
    $("#audit-list").append(row);
  }
  tick();
}
function tick() {
  const target =
    state.active?.status === "open"
      ? Date.parse(state.active.next_reminder_at)
      : NaN;
  if (Number.isFinite(target)) {
    const s = Math.max(0, Math.ceil((target - Date.now()) / 1000));
    text(
      $("#stat-reminder"),
      `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`,
    );
  } else text($("#stat-reminder"), "—");
}
function switchView(name) {
  if(user?.streamOnly&&name!=='stream-data')return;
  view = name;
  $$(".view").forEach((v) => (v.hidden = v.id !== `view-${name}`));
  $$("[data-view]").forEach((b) =>
    b.classList.toggle("selected", b.dataset.view === name),
  );
  text(
    $("#view-title"),
    viewNames[name],
  );
  updatePresence();
  if(name==='stream-data'){window.ModStreamData?.open();return;}
  if(name==='poll-test'){document.dispatchEvent(new Event('poll-test-open'));return;}
  if(user&&!busy)refresh();
}
async function refresh() {
  if(view==='stream-data'||view==='poll-test')return;
  if (demo) {
    render();
    return;
  }
  if(refreshInFlight){refreshPending=true;return;}
  refreshInFlight=true;
  const selectedView=view;
  try {
    const response=await api(`state?view=${encodeURIComponent(selectedView)}`);
    state = {...state,...response};lastRefresh=Date.now();refreshRetryAfter=0;
    clockOffset = Date.parse(state.serverNow) - Date.now();
    render();
  } catch (e) {
    if (["unauthorized", "reauth_required", "forbidden"].includes(e.message))
      forbidden(e.message);
    else {refreshRetryAfter=Date.now()+30000;notice(errors[e.message] || "Az adatok frissítése nem sikerült.");}
  } finally {
    refreshInFlight=false;
    if(refreshPending||view!==selectedView){refreshPending=false;refresh();}
  }
}
function renderClaim() {
  const d=state.currentRound;
  $("#claim-panel").hidden=!d;
  if(!d)return;
  const revealing=serverTime()<Date.parse(d.reveal_at);
  text($("#claim-winner"),revealing?"✦ Sorsolás folyamatban…":d.winner.display_name);
  const left=Math.max(0,Math.ceil((Date.parse(d.claim_deadline)-serverTime())/1000));
  text($("#claim-clock"),d.claim_status==="claimed"?"✓":revealing?"✦":`${left} mp`);
  text($("#claim-status"),d.claim_status==="claimed"?"A nyertes jelentkezett. Az admin lezárhatja a játékot.":left===0?"A nyertes nem jelentkezett. Újrasorsoláskor kimarad.":revealing?`A név megjelenése után ${claimSeconds(d)} másodperc indul.`:`Írj bármit a ${d.winner.platform} chatbe a jelentkezéshez!`);
  if(rollingDialog===d.id&&$("#winner-dialog").open&&serverTime()>=Date.parse(d.reveal_at))text($("#winner-name"),d.winner.display_name);
  if(rollingDialog===d.id)text($("#winner-claim-clock"),d.claim_status==="claimed"?"✓ Jelentkezett":revealing?"Pörgetés…":left===0?"Nem jelentkezett":`${left} mp`);
}
function showWinner(d) {
  $("#draw-details").hidden = true;
  text($("#winner-name"), d.winner.display_name);
  text($("#winner-prize"), d.prize);
  text($("#winner-mod"), `Sorsolta: ${d.actor_name} · ${d.winner.platform}`);
  if (!$("#winner-dialog").open) $("#winner-dialog").showModal();
  clearInterval(dialogTimer);rollingDialog=d.id;
  $("#winner-claim-clock").hidden=!d.claim_deadline;
  if(d.claim_deadline)text($("#winner-claim-clock"),d.claim_status==="claimed"?"✓ Jelentkezett":d.claim_status==="expired"?"Nem jelentkezett":`${claimSeconds(d)} mp a név megjelenése után`);
  if(d.reveal_at&&serverTime()<Date.parse(d.reveal_at)) {
    const names=(d.snapshot || []).map(e=>e.display_name);let i=0;
    text($("#winner-name"),"✦");
    dialogTimer=setInterval(()=>{
      if(serverTime()>=Date.parse(d.reveal_at)){clearInterval(dialogTimer);text($("#winner-name"),d.winner.display_name);return;}
      text($("#winner-name"),names[i++%names.length]||"✦");
    },120);
  }
}
async function showDetails(id) {
  try {
    const d = demo
      ? state.history.find((x) => x.id === id)
      : (await api(`draws/${id}`)).draw;
    showWinner(d);
    text(
      $("#winner-mod"),
      `Sorsolta: ${d.actor_name} · ${d.winner.platform} · ${d.total_weight} összsúly`,
    );
    $("#draw-details").hidden = false;
    text(
      $("#snapshot-hash"),
      d.snapshot_hash ? `Snapshot: ${d.snapshot_hash}` : "Előnézeti eredmény",
    );
    $("#draw-snapshot").replaceChildren();
    for (const e of d.snapshot || []) {
      const row = element("tr");
      row.append(
        element("td", "", e.display_name),
        element("td", "", e.platform),
        element("td", "", e.tickets),
        element("td", "", e.weight),
      );
      $("#draw-snapshot").append(row);
    }
  } catch (e) {
    notice(errors[e.message] || "A részletek nem érhetők el.");
  }
}
async function mutate(action, body) {
  if (busy) return;
  busy = true;
  render();
  try {
    const result = demo ? demoMutation(action, body) : await api(action, body);
    draftDirty = false;
    notice(
      demo
        ? "Előnézet: a művelet csak a mintaadatot módosította."
        : "A műveletet rögzítettük.",
      true,
    );
    if (result.draw) showWinner(result.draw);
    await refresh();
    return result;
  } catch (e) {
    notice(errors[e.message] || "A művelet nem sikerült. Próbáld újra.");
    await refresh();
  } finally {
    busy = false;
    render();
  }
}
$("#game-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if(!$("#game-form").reportValidity())return;
  mutate(state.active ? `games/${state.active.id}/save` : "games", {
    requestId: crypto.randomUUID(),
    revision: formRevision,
    prize: $("#prize").value,
    keyword: $("#keyword").value,
    rulesVersion: state.active?.rules_version ?? (!state.active && state.defaults?.giveawayV2 === true ? 2 : 1),
    maxTickets: Number($("#max-tickets").value),
    claimSeconds: Number($("#claim-seconds").value),
    note: $("#note").value,
  });
});
$$("[data-action]").forEach((b) =>
  b.addEventListener("click", async () => {
    const action = b.dataset.action;
    if (
      ["draw","reroll"].includes(action) &&
      !confirm(
        action === "reroll" ? (state.active?.rules_version===2?"Húzod a következő nyertest a meglévő jegyekből?":"Újrasorsolás a meglévő jegyekből, a nem jelentkezők kizárásával. Indítod?") : `Sorsolás a nevezéskor rögzített támogatói súlyokkal. A nyertesnek ${state.active?.claim_seconds ?? 90} másodperce lesz jelentkezni. Indítod?`,
      )
    )
      return;
    if(action==="stop-draw"&&!confirm("Nem húzható több név. A nyertesek hátralévő jelentkezési ideje megmarad. Lezárod a húzást?"))return;
    await mutate(`games/${state.active.id}/${action}`, {
      requestId: crypto.randomUUID(),
    });
  }),
);
$$("[data-view]").forEach((b) =>
  b.addEventListener("click", () => switchView(b.dataset.view)),
);
$("#search").addEventListener("input", render);
$("#platform-filter").addEventListener("change", render);
$("#game-form").addEventListener("input", () => {
  draftDirty = true;
  if (!state.active || state.active.status === "draft") render();
});
$("#stream-toggle").addEventListener("click", () => {
  const open = $("#stream-content").hidden;
  $("#stream-content").hidden = !open;
  text($("#stream-toggle"), open ? "Stream elrejtése" : "Stream betöltése");
  if (open && !$("#stream").src) {
    const parent = encodeURIComponent(location.hostname);
    $("#stream").src =
      `https://player.twitch.tv/?channel=paplovag&parent=${parent}&muted=true`;
    $("#chat").src =
      `https://www.twitch.tv/embed/paplovag/chat?parent=${parent}&darkpopout`;
  }
});
$("#logout").addEventListener("click", async () => {
  if (!demo) {
    try {
      await api("auth/logout", {});
    } catch {
      notice("A kijelentkezés nem sikerült.");
      return;
    }
  }
  location.href = "/mod/";
});
$("#close-winner").addEventListener("click", () => $("#winner-dialog").close());
$("#next-game").addEventListener("click", () => $("#winner-dialog").close());
function demoMutation(path, body) {
  const action = path.split("/").pop();
  if (path === "games") {
    state.active = {
      id: "demo",
      keyword: body.keyword,
      prize: body.prize,
      note: body.note,
      max_tickets: body.maxTickets,
      claim_seconds: body.claimSeconds,
      status: "draft",
      revision: 0,
    };
    state.entries = [];
  } else if (action === "save") {
    Object.assign(state.active, {
      keyword: body.keyword,
      prize: body.prize,
      note: body.note,
      max_tickets: body.maxTickets,
    });
  } else if (action === "archive") {
    state.defaults={claimSeconds:state.active.claim_seconds ?? 90};
    state.active = null;
    state.entries = [];
    state.currentRound=null;
  } else if (action === "open") state.active.status = "open";
  else if (action === "close") state.active.status = "closed";
  else if (action === "refresh-supporters") {
    state.entries.forEach((e) => (e.supporter_at = new Date().toISOString()));
  } else if (action === "draw" || action === "reroll") {
    const eligible=state.entries.filter(e=>!e.excluded);
    if (!eligible.length) throw new Error("no_eligible_entries");
    const d = {
      id: crypto.randomUUID(),
      winner: eligible[0],
      prize: state.active.prize,
      actor_name: user.name,
      created_at: new Date().toISOString(),
      reveal_at:new Date(Date.now()+3000).toISOString(),claim_deadline:new Date(Date.now()+3000+(state.active.claim_seconds ?? 90)*1000).toISOString(),claim_status:"awaiting",
      total_weight: eligible.reduce(
        (s, e) => s + e.tickets * (e.supporter ? 2 : 1),
        0,
      ),
      snapshot: eligible.map((e) => ({
        ...e,
        weight: e.tickets * (e.supporter ? 2 : 1),
      })),
    };
    state.history.unshift(d);
    state.active.status="drawn";state.currentRound=d;
    return { draw: d };
  }
  return { ok: true };
}
async function init() {
  if (demo) {
    user = { id:"demo",name: "Paplovag MOD" };
    state = {
      active: {
        id: "demo",
        prize: "Kingdom Come: Deliverance II · Steam kulcs",
        keyword: "nyeremeny",
        note: "Esti stream nyereményjátéka",
        max_tickets: 10,
        claim_seconds: 90,
        status: "open",
        next_reminder_at: new Date(
          Date.now() + 12 * 60000 + 34000,
        ).toISOString(),
      },
      entries: [
        ["TavernaLovag", "twitch", 10, 1],
        ["Csillagjáró", "youtube", 4, 1],
        ["ZöldSárkány", "kick", 7, 0],
        ["KardosMáté", "twitch", 3, 0],
        ["Holdfény", "youtube", 5, 1],
        ["PixelVitéz", "kick", 2, 1],
        ["BáróBorsó", "twitch", 8, 0],
        ["Liliom", "youtube", 1, 0],
      ].map(([name, platform, tickets, supporter], i) => ({
        user_id: String(i),
        display_name: name,
        platform,
        tickets,
        supporter,
        supporter_at: new Date().toISOString(),
      })),
      history: [],
      audit: [
        {
          action: "open",
          actor_name: "Paplovag MOD",
          created_at: new Date().toISOString(),
        },
      ],
      pending: 0,
      bot: { online: true },
    };
    $("#demo-banner").hidden = false;
  } else {
    try {
      if (!(await api("auth/status")).ready) {
        $(".twitch-login").removeAttribute("href");
        $(".twitch-login").setAttribute("aria-disabled", "true");
        text($(".twitch-login"), "Twitch-kapcsolat előkészítése");
        text($("#auth-error"), "A Twitch-belépéshez szükséges beállítás még hiányzik. Próbáld újra a bekötés után.");
        return;
      }
      user = (await api("session")).user;
    } catch (e) {
      forbidden(e.message);
      return;
    }
  }
  if(demo) {
    const stage=new URLSearchParams(location.search).get("stage");
    if(["claim","expired","claimed"].includes(stage)) {
      demoMutation("draw",{});
      if(stage==="expired") {
        state.currentRound.reveal_at=new Date(Date.now()-93000).toISOString();
        state.currentRound.claim_deadline=new Date(Date.now()-1000).toISOString();
        state.currentRound.claim_status="expired";state.entries[0].excluded=true;
      } else if(stage==="claimed"){state.currentRound.claim_status="claimed";state.currentRound.reveal_at=new Date(Date.now()-1000).toISOString();}
    }
  }
  text($("#user-name"), user.name);
  if (user.avatar && new URL(user.avatar).protocol === "https:") {
    $("#avatar").src = user.avatar;
    $("#avatar").hidden = false;
  }
  $("#auth-view").hidden = true;
  $("#app").hidden = false;
  if(user.streamOnly)$$("[data-view]").forEach(b=>{if(b.dataset.view!=='stream-data')b.hidden=true;});
  const initialView=user.streamOnly?'stream-data':new URLSearchParams(location.search).get('view');
  if(initialView&&viewNames[initialView])switchView(initialView);else await refresh();
  presenceEnabled=true;
  await updatePresence();
  presenceTimer=setInterval(()=>{if(!document.hidden)updatePresence();},20000);
  setInterval(() => {
    const interval=view==='active'?5000:30000;
    if (view!=='stream-data' && view!=='poll-test' && !document.hidden && !busy && !refreshInFlight && !$("#app").hidden && Date.now()>=refreshRetryAfter && Date.now()-lastRefresh>=interval) refresh();
  }, 1000);
  setInterval(()=>{if(state.currentRound){if(demo&&state.currentRound.claim_status==="awaiting"&&serverTime()>=Date.parse(state.currentRound.claim_deadline)){state.currentRound.claim_status="expired";state.entries.filter(e=>e.platform===state.currentRound.winner.platform&&e.user_id===state.currentRound.winner.user_id).forEach(e=>e.excluded=true);}render();}},1000);
  setInterval(tick, 1000);
}
init();


