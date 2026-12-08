const $ = (id) => document.getElementById(id);
const DEMO = !API_URL;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let rooms = [], me = null, pin = "", tab = "vote", ticking = null, current = null;

/* ---------- เก็บข้อมูลในเครื่อง ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

/* ---------- โหมดทดลอง ---------- */
const demo = store.get("starDemo", {
  rooms: [{ id: "R1", name: "ม.4/1", groups: 6, open: true, presenting: 2 }],
  scores: [[1,5],[1,4],[3,3],[3,4],[4,5],[4,5],[5,2],[5,4]].map(([g, s], i) => ({ room: "R1", voter: 50 + i, target: g, score: s })),
  starts: {}
});
function mock(action, d) {
  const room = demo.rooms.find((r) => r.id === d.roomId);
  const key = room && [room.id, d.voterNo, room.presenting].join("|");
  const status = () => {
    const out = { room, state: "ready", remaining: 10000 };
    if (+d.voterGroup === room.presenting) out.state = "own";
    else if (demo.scores.some((s) => s.room === room.id && s.voter === +d.voterNo && s.target === room.presenting)) out.state = "voted";
    else {
      if (demo.starts[key]) {
        out.remaining = Math.max(0, 10000 - (Date.now() - demo.starts[key]));
        out.state = out.remaining ? "running" : "expired";
      }
      if (!room.open) out.state = "closed";
    }
    return out;
  };
  if (["login", "saveRoom", "deleteRoom", "control", "reset"].includes(action) && d.pin !== "1234") throw new Error("PIN ไม่ถูกต้อง (โหมดทดลองใช้ 1234)");
  let result = true;
  if (action === "rooms") result = demo.rooms;
  if (action === "status") result = status();
  if (action === "start") {
    result = status();
    if (result.state === "ready") { demo.starts[key] = Date.now(); result.state = "running"; }
  }
  if (action === "vote") {
    if (+d.target !== room.presenting || status().state !== "running") throw new Error("ส่งคะแนนไม่ได้ หมดเวลาหรือเปลี่ยนกลุ่มแล้ว");
    demo.scores.push({ room: room.id, voter: +d.voterNo, target: room.presenting, score: +d.score });
  }
  if (action === "results") result = { room, groups: Array.from({ length: room.groups }, (_, i) => {
    const list = demo.scores.filter((s) => s.room === room.id && s.target === i + 1);
    const total = list.reduce((a, s) => a + s.score, 0);
    return { group: i + 1, count: list.length, total, avg: list.length ? total / list.length : null };
  }) };
  if (action === "saveRoom") {
    if (!d.name || !(d.groups >= 2 && d.groups <= 30)) throw new Error("ใส่ชื่อห้องและจำนวนกลุ่ม 2-30");
    if (room) Object.assign(room, { name: d.name, groups: +d.groups, presenting: Math.min(room.presenting, +d.groups) });
    else demo.rooms.push({ id: "R" + Date.now(), name: d.name, groups: +d.groups, open: false, presenting: 1 });
    result = demo.rooms;
  }
  if (action === "control") { Object.assign(room, { open: d.open, presenting: +d.presenting }); result = demo.rooms; }
  if (action === "deleteRoom") {
    demo.rooms = demo.rooms.filter((r) => r !== room);
    demo.scores = demo.scores.filter((s) => s.room !== room.id);
    result = demo.rooms;
  }
  if (action === "reset") {
    demo.scores = demo.scores.filter((s) => !(s.room === room.id && s.target === +d.group));
    Object.keys(demo.starts).forEach((k) => { const p = k.split("|"); if (p[0] === room.id && +p[2] === +d.group) delete demo.starts[k]; });
  }
  store.set("starDemo", demo);
  return JSON.parse(JSON.stringify(result));
}

async function api(action, data = {}) {
  if (DEMO) return mock(action, data);
  const res = await fetch(API_URL, { method: "POST", body: JSON.stringify({ action, ...data }) });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error);
  return json.data;
}

/* ---------- เอฟเฟกต์ ---------- */
let toastTimer, audio, muted = false, bits = [];
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3000);
}
function beep(freq, dur = 0.12, delay = 0) {
  if (muted) return;
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + delay;
    o.frequency.value = freq; o.type = "triangle";
    g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch {}
}
const cv = $("fx"), cx = cv.getContext("2d");
function confetti() {
  cv.width = innerWidth; cv.height = innerHeight;
  const running = bits.length > 0;
  for (let i = 0; i < 160; i++) bits.push({ x: innerWidth / 2, y: innerHeight * 0.6, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 18 - 3, h: Math.random() * 360, life: 110 });
  if (!running) draw();
}
function draw() {
  cx.clearRect(0, 0, cv.width, cv.height);
  bits = bits.filter((b) => b.life-- > 0);
  bits.forEach((b) => {
    b.x += b.vx; b.y += b.vy; b.vy += 0.45; b.vx *= 0.98;
    cx.fillStyle = `hsl(${b.h} 100% 60%)`;
    cx.fillRect(b.x, b.y, 9, 5 + 5 * Math.abs(Math.sin(b.life / 5)));
  });
  if (bits.length) requestAnimationFrame(draw);
}

/* ---------- ห้องเรียน ---------- */
const options = (n, sel) => Array.from({ length: n }, (_, i) => `<option value="${i + 1}" ${i + 1 === sel ? "selected" : ""}>กลุ่มที่ ${i + 1}</option>`).join("");
const roomOf = (id) => rooms.find((r) => r.id === id);
function fillRooms(list) {
  rooms = list;
  document.querySelectorAll(".rooms").forEach((s) => {
    const old = s.value;
    s.innerHTML = rooms.length ? rooms.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("") : '<option value="">ยังไม่มีห้องเรียน</option>';
    if (roomOf(old)) s.value = old;
  });
  $("vGroup").innerHTML = options(roomOf($("vRoom").value)?.groups || 0, +$("vGroup").value);
  showAdminRoom();
}

/* ---------- ให้คะแนน ---------- */
const MESSAGES = {
  ready: "พร้อมแล้วกดเริ่มได้เลย!", running: "เลือกคะแนนเลย!", own: "นี่คือกลุ่มของคุณ เชียร์ตัวเองได้ แต่โหวตไม่ได้ 😄",
  voted: "✅ บันทึกคะแนนแล้ว รอกลุ่มต่อไป", expired: "⏰ หมดเวลาสำหรับกลุ่มนี้", closed: "🔒 รอแอดมินเปิดรับคะแนน"
};
const FACES = ["😐", "🙂", "😊", "🤩", "🏆"];
$("stars").innerHTML = FACES.map((f, i) => `<button data-s="${i + 1}" aria-label="${i + 1} คะแนน">${f}<small>${i + 1}</small></button>`).join("");

function stopTimer() { clearInterval(ticking); ticking = null; }
function show(s) {
  stopTimer();
  current = s;
  $("target").textContent = "กลุ่มที่ " + s.room.presenting;
  $("msg").textContent = MESSAGES[s.state];
  $("start").hidden = s.state !== "ready";
  $("start").disabled = false;
  $("stars").hidden = $("timer").hidden = s.state !== "running";
  if (s.state === "running") countdown(s.remaining);
}
function countdown(ms) {
  const end = Date.now() + ms;
  let last = 0;
  document.querySelectorAll("#stars button").forEach((b) => (b.disabled = false));
  const tick = () => {
    const left = Math.max(0, end - Date.now()), sec = Math.ceil(left / 1000);
    $("sec").textContent = sec;
    $("ring").style.strokeDashoffset = 326.7 * (1 - left / 10000);
    $("ring").style.stroke = left > 6000 ? "#2dff8f" : left > 3000 ? "#ffd000" : "#ff3b3b";
    if (sec !== last && sec > 0 && sec <= 3) beep(880);
    last = sec;
    if (!left) { beep(180, 0.5); show({ ...current, state: "expired" }); }
  };
  ticking = setInterval(tick, 100);
  tick();
}
let sending = false;
async function poll() {
  if (!me || sending || ticking) return;
  const who = me;
  try {
    const s = await api("status", who);
    if (me === who && !sending && !ticking) show(s);
  } catch (e) { toast(e.message); }
}
$("join").onsubmit = (e) => {
  e.preventDefault();
  if (!$("vRoom").value) return toast("ยังไม่มีห้องเรียน");
  me = { roomId: $("vRoom").value, voterNo: +$("vNo").value, voterGroup: +$("vGroup").value };
  store.set("starMe", me);
  enter();
};
function enter() {
  $("join").hidden = true; $("stage").hidden = false;
  $("target").textContent = "...";
  $("msg").textContent = "กำลังโหลด";
  $("start").hidden = $("stars").hidden = $("timer").hidden = true;
  poll();
}
$("leave").onclick = () => { stopTimer(); me = null; store.set("starMe", null); $("join").hidden = false; $("stage").hidden = true; };
$("vRoom").onchange = () => ($("vGroup").innerHTML = options(roomOf($("vRoom").value).groups));
$("start").onclick = async () => {
  $("start").disabled = true; sending = true; beep(520);
  try { show(await api("start", { ...me, target: current.room.presenting })); }
  catch (e) { toast(e.message); $("start").disabled = false; }
  sending = false;
};
$("stars").onclick = async (e) => {
  const b = e.target.closest("button");
  if (!b || sending) return;
  sending = true; stopTimer();
  document.querySelectorAll("#stars button").forEach((x) => (x.disabled = true));
  $("msg").textContent = "กำลังส่งคะแนน...";
  try {
    await api("vote", { ...me, target: current.room.presenting, score: +b.dataset.s });
    show({ ...current, state: "voted" });
    confetti(); [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.25, i * 0.1));
    sending = false;
  } catch (err) { toast(err.message); sending = false; poll(); }
};

/* ---------- กระดานคะแนน ---------- */
let lastBoard = "";
async function board() {
  const roomId = $("bRoom").value;
  if (!roomId) { lastBoard = ""; ["summary", "podium", "chart", "tbody"].forEach((i) => ($(i).innerHTML = "")); return; }
  try {
    const data = await api("results", { roomId });
    const sig = JSON.stringify(data);
    if (roomId !== $("bRoom").value || sig === lastBoard) return;
    lastBoard = sig;
    const scored = data.groups.filter((g) => g.count).sort((a, b) => b.avg - a.avg);
    scored.forEach((g) => (g.rank = 1 + scored.filter((o) => o.avg > g.avg).length));
    const total = scored.reduce((a, g) => a + g.total, 0), count = scored.reduce((a, g) => a + g.count, 0);
    $("summary").innerHTML = count ? `ค่าเฉลี่ยรวมของห้อง<br><b>${(total / count).toFixed(2)}</b> / 5` : "ยังไม่มีคะแนน";
    $("podium").innerHTML = [1, 0, 2].filter((i) => scored[i]).map((i) => {
      const g = scored[i];
      return `<div class="step p${Math.min(g.rank, 3)}"><em>${["🥇", "🥈", "🥉"][g.rank - 1] || "⭐"}</em>กลุ่มที่ ${g.group}<br>${g.avg.toFixed(2)}</div>`;
    }).join("");
    $("chart").innerHTML = data.groups.map((g) => `<div class="col"><div class="track" style="height:100%"><div class="bar" style="--h:${(g.group * 67) % 360};height:${((g.avg || 0) / 5) * 100}%"><span>${g.count ? g.avg.toFixed(2) : "–"}</span></div></div>ก.${g.group}</div>`).join("");
    $("tbody").innerHTML = [...scored, ...data.groups.filter((g) => !g.count)].map((g) => g.count
      ? `<tr class="${g.rank <= 3 ? "top" : ""}"><td>${g.rank}</td><td>กลุ่มที่ ${g.group}</td><td>${g.count}</td><td>${g.total}</td><td>${g.avg.toFixed(2)}</td></tr>`
      : `<tr><td>–</td><td>กลุ่มที่ ${g.group}</td><td colspan="3">ยังไม่มีคะแนน</td></tr>`).join("");
  } catch (e) { toast(e.message); }
}
$("bRoom").onchange = board;
$("refresh").onclick = async () => {
  try { fillRooms(await api("rooms")); lastBoard = ""; await board(); confetti(); } catch (e) { toast(e.message); }
};

/* ---------- แอดมิน ---------- */
function showAdminRoom() {
  const r = roomOf($("aRoom").value);
  $("aGroup").innerHTML = options(r?.groups || 0, r?.presenting);
  $("rName").value = r?.name || "";
  $("rCount").value = r?.groups || 6;
  adminCount();
}
async function adminCount() {
  const r = roomOf($("aRoom").value);
  if (!pin || !r) return ($("state").textContent = "");
  try {
    const data = await api("results", { roomId: r.id });
    const g = +$("aGroup").value;
    $("state").textContent = `${r.open ? "🟢 เปิดรับ กลุ่มที่ " + r.presenting : "🔴 ปิดรับคะแนน"} • กลุ่มที่ ${g} ได้รับ ${data.groups[g - 1]?.count ?? 0} โหวต`;
  } catch (e) { toast(e.message); }
}
async function adminDo(action, data, done) {
  const buttons = document.querySelectorAll("#panel button");
  buttons.forEach((b) => (b.disabled = true));
  try {
    const res = await api(action, { pin, ...data });
    if (Array.isArray(res)) fillRooms(res); else adminCount();
    toast(done);
  } catch (e) { toast(e.message); }
  buttons.forEach((b) => (b.disabled = false));
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("login", { pin: $("pin").value });
    pin = $("pin").value; $("login").hidden = true; $("panel").hidden = false; showAdminRoom();
  } catch (err) { toast(err.message); }
};
$("aRoom").onchange = showAdminRoom;
$("aGroup").onchange = adminCount;
const control = (open) => $("aRoom").value && adminDo("control", { roomId: $("aRoom").value, presenting: +$("aGroup").value, open }, open ? "เปิดรับคะแนนแล้ว" : "ปิดรับคะแนนแล้ว");
$("open").onclick = () => control(true);
$("close").onclick = () => control(false);
$("reset").onclick = () => {
  if ($("aRoom").value && confirm(`ล้างคะแนนกลุ่มที่ ${$("aGroup").value} ?`)) adminDo("reset", { roomId: $("aRoom").value, group: +$("aGroup").value }, "ล้างคะแนนแล้ว");
};
$("roomForm").onsubmit = (e) => {
  e.preventDefault();
  const what = e.submitter?.name || "add", roomId = $("aRoom").value;
  const data = { name: $("rName").value.trim(), groups: +$("rCount").value };
  if (what === "add") adminDo("saveRoom", data, "เพิ่มห้องแล้ว");
  else if (!roomId) toast("ยังไม่ได้เลือกห้อง");
  else if (what === "edit") adminDo("saveRoom", { ...data, roomId }, "บันทึกแล้ว");
  else if (confirm("ลบห้องนี้พร้อมคะแนนทั้งหมด?")) adminDo("deleteRoom", { roomId }, "ลบห้องแล้ว");
};

/* ---------- เริ่มระบบ ---------- */
document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll("main>section").forEach((s) => (s.hidden = s.id !== tab));
  if (tab === "board") { lastBoard = ""; board(); }
  if (tab === "admin") adminCount();
}));
$("sound").onclick = () => { muted = !muted; $("sound").textContent = muted ? "🔇" : "🔊"; };
function loop() {
  setTimeout(async () => {
    if (!document.hidden) {
      if (tab === "vote") await poll();
      if (tab === "board") await board();
      if (tab === "admin") await adminCount();
    }
    loop();
  }, 6000 + Math.random() * 3000);
}
(async () => {
  $("demo").hidden = !DEMO;
  try {
    fillRooms(await api("rooms"));
    const saved = store.get("starMe", null);
    if (saved && roomOf(saved.roomId)) { me = saved; enter(); }
  } catch (e) { toast("โหลดข้อมูลไม่สำเร็จ: " + e.message); }
  loop();
})();
