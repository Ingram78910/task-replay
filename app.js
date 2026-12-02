"use strict";

const get = (id) => document.getElementById(id);
const publicSite = document.documentElement.dataset.site === "public";
const posterFor = (entry) => entry && (publicSite ? entry.posterUrl : "/poster/" + entry.id);
const videoFor = (entry) => publicSite ? entry.videoUrl : "/video/" + entry.id;
const solMax = "Sol (max)";
const astraHigh = "Astra (high)";
function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

const formats = new Intl.NumberFormat("zh-CN");
const count = (value) => value == null ? "—" : formats.format(value);
const score = (value) => value == null ? "—" : value.toFixed(3);
const taskCode = (task) => String(task).padStart(2, "0");
const runNumber = (run) => Number(run.slice(1));
const when = (date) => date ? date.slice(5, 16).replace("T", " ") + " 台北" : "暂无更新时间";
const phases = {agent_running:"执行中", native_loading:"加载中", queued:"排队", user_stopped:"已停止", infrastructure_failure:"基础设施中断", unscored:"待出分", scored:"已出分"};
let payload;
let byID = new Map();
let activeVideo = "";
let galleryVersion = "";

function summary(label, value, note) {
  const box = element("article", undefined, "measure");
  box.append(element("h2", label), element("strong", value), element("p", note));
  return box;
}

function button(label, click) {
  const b = element("button", label);
  b.type = "button";
  b.addEventListener("click", click);
  return b;
}

function taskLabel(cell, r) {
  cell.append(element("span", taskCode(r.task), "task-number"), document.createTextNode(r.title));
}

function runCell(cell, r) {
  if (!r) { cell.textContent = "—"; return; }
  const box = element("div", undefined, "run-cell");
  if (r.phase === "scored") {
    box.append(element("span", r.success ? "通过" : "未通过", "badge " + (r.success ? "good" : "fail")));
    box.append(element("span", "Q " + score(r.q)));
  } else {
    box.append(element("span", phases[r.phase] || "待出分", "badge" + (r.phase === "agent_running" ? " live" : "")));
  }
  if (r.steps != null) box.append(element("span", count(r.steps) + " / " + count(r.limit) + " 步", "small"));
  if (r.media) box.append(button("回放", () => openDetail(r.task, r.media)));
  if (r.phase === "agent_running" && r.steps != null && r.limit) {
    const progress = element("div", undefined, "progress");
    progress.setAttribute("aria-hidden", "true");
    const bar = element("span");
    bar.style.width = Math.min(100, 100 * r.steps / r.limit) + "%";
    progress.append(bar);
    box.append(progress);
  }
  cell.append(box);
}

function renderPublicCoverage(videos) {
  const sol = videos.filter((r) => r.eligible && r.model === solMax);
  const tested = new Set(sol.map((r) => r.task));
  const passed = new Set(sol.filter((r) => r.q === 1).map((r) => r.task));
  const astraOnly = new Map();
  for (const row of videos.filter((r) => r.eligible && r.model === astraHigh && r.q === 1).sort(priority)) {
    if (!passed.has(row.task) && !astraOnly.has(row.task)) astraOnly.set(row.task, row);
  }
  const astra = summary("Astra 补充", count(astraOnly.size) + " 道", "Sol 尚未成功，Astra 已成功");
  astra.classList.add("measure-astra");
  if (astraOnly.size) {
    const links = element("ul", undefined, "coverage-links");
    for (const row of [...astraOnly.values()].sort((a, b) => a.task - b.task)) {
      const item = element("li");
      item.append(button(taskCode(row.task) + " " + row.title, () => openDetail(row.task, row.id)));
      links.append(item);
    }
    astra.append(links);
  }
  get("measures").replaceChildren(
    summary("Sol (max) 至少成功过一次", passed.size + " / " + payload.tasks.length, "有效回合达到 Q=1，按题去重"),
    summary("Sol 已测未成功", count(tested.size - passed.size), "有有效评分，尚无完整成功"),
    summary("Sol 暂无有效成绩", count(payload.tasks.length - tested.size), "尚无有效评分回合"),
    astra
  );
  const isolated = (payload.coverage?.isolatedSolWins ?? []).filter((task) => !passed.has(task));
  const scope = get("score-scope");
  if (scope && isolated.length) {
    scope.textContent = "Sol 原生记录有 " + (passed.size + isolated.length) + " 道曾成功，其中 " + isolated.length +
      " 道仅在已隔离的 GPU 上成功。有效覆盖按现行评测规则统计。";
    scope.hidden = false;
  }
}

function renderProgress() {
  const {live, videos} = payload;
  const settled = live.cases.filter((r) => r.phase === "scored");
  const successes = settled.filter((r) => r.success).length;
  const executing = live.cases.filter((r) => r.phase === "agent_running");
  const playable = videos.filter((r) => r.playable);
  get("stamp").textContent = (publicSite ? "评测快照 · " : "更新 · ") + when(publicSite ? payload.snapshot : live.updated);
  if (publicSite) {
    renderPublicCoverage(videos);
  } else {
    get("measures").replaceChildren(
      summary("已出分", settled.length + " / " + count(live.expected), settled.filter((r) => r.archive).length + " 个回合已归档"),
      summary("完整通过", successes + " / " + settled.length, "分母为 R42 已出分回合"),
      summary("执行中", String(executing.length), "本轮 " + live.cases.filter((r) => r.phase === "native_loading").length + " 加载 · " + live.cases.filter((r) => r.phase === "queued").length + " 排队"),
      summary("历史录像", count(playable.length), "覆盖 " + new Set(playable.map((r) => r.task)).size + " 道不同的题")
    );
  }
  const group = new Map();
  for (const r of live.cases) {
    if (!group.has(r.task)) group.set(r.task, new Map());
    group.get(r.task).set(r.model, r);
  }
  const body = get("live-table").tBodies[0];
  body.replaceChildren();
  const paired = [...group.values()].filter((pair) => [solMax, astraHigh].every((name) => pair.get(name)?.q != null));
  const average = (name) => score(paired.reduce((sum, pair) => sum + pair.get(name).q, 0) / paired.length);
  get("paired-live").textContent = paired.length ? "已配对 " + paired.length + " / " + group.size + " 题 · 平均 Q  Sol " + average(solMax) + " / Astra " + average(astraHigh) : "";
  for (const pair of group.values()) {
    const row = body.insertRow();
    taskLabel(row.insertCell(), pair.values().next().value);
    runCell(row.insertCell(), pair.get(solMax));
    runCell(row.insertCell(), pair.get(astraHigh));
  }
  const featured = live.cases.find((r) => r.media && (publicSite ? r.task === 67 && r.model === solMax && r.success : r.task === 10 && r.model === astraHigh));
  if (featured && posterFor(byID.get(featured.media)) && get("feature").dataset.media !== featured.media) {
    get("feature").dataset.media = featured.media;
    get("feature").dataset.task = featured.task;
    if (get("feature-name")) get("feature-name").textContent = featured.title + " · " + featured.model;
    get("feature-img").alt = featured.title + "的机器人第一视角";
    get("feature-img").src = posterFor(byID.get(featured.media));
    get("feature").hidden = false;
  }
}

function renderVersions() {
  const {live, previous} = payload;
  const scored = live.cases.filter((r) => r.phase === "scored").length;
  const pairs = previous.rows.filter((r) => r.old != null && r.q != null && r.phase === "scored");
  pairs.sort((a,b) => (b.q-b.old) - (a.q-a.old) || a.task-b.task);
  get("batches").replaceChildren(
    summary("R38 · Sol (max)", (previous.counts.scored ?? 0) + " / " + previous.rows.length, "已出分 · 重测题集"),
    summary("R42 · Sol & Astra", scored + " / " + count(live.expected), "已出分 · 7 道短预算题")
  );
  get("paired-caption").textContent = pairs.length + " 道同题同实例已配对 · 基线来自各题原历史回执";
  const body = get("paired-table").tBodies[0];
  body.replaceChildren();
  for (const r of pairs) {
    const row = body.insertRow();
    taskLabel(row.insertCell(), r);
    for (const text of [count(r.instance), score(r.old), score(r.q)]) row.insertCell().textContent = text;
    const d = r.q - r.old;
    const cell = row.insertCell();
    cell.textContent = (d > 0 ? "+" : "") + score(d);
    cell.className = d > 0 ? "gain" : d < 0 ? "loss" : "";
  }
}

function eligibleVideos() {
  const query = get("search").value.trim().toLowerCase();
  const run = get("run-filter").value;
  const model = get("model-filter").value;
  const evidenceOnly = get("evidence-only").checked;
  return payload.videos.filter((r) =>
    (!run || r.run === run) && (!model || r.model === model) && (!evidenceOnly || r.eligible) &&
    (!query || (taskCode(r.task) + " " + r.title).toLowerCase().includes(query))
  );
}

function priority(a,b) {
  return Number(b.playable)-Number(a.playable) || Number(b.eligible)-Number(a.eligible) ||
    runNumber(b.run)-runNumber(a.run) || (b.q ?? -1)-(a.q ?? -1);
}

function taskResults(records) {
  const byModel = new Map();
  for (const record of records) {
    if (!byModel.has(record.model)) byModel.set(record.model, {passed:0, tested:0});
    if (!record.eligible) continue;
    const result = byModel.get(record.model);
    result.tested++;
    if (record.q === 1) result.passed++;
  }
  const list = element("ul", undefined, "task-results");
  for (const [model, result] of byModel) {
    const row = element("li");
    row.append(element("span", model), element("span", result.passed + " / " + result.tested, "task-result-score"));
    list.append(row);
  }
  return list;
}

function renderGallery() {
  const rows = eligibleVideos();
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.task)) groups.set(r.task, []);
    groups.get(r.task).push(r);
  }
  if (publicSite && !get("run-filter").value && !get("model-filter").value && !get("evidence-only").checked) {
    const query = get("search").value.trim().toLowerCase();
    for (const stub of payload.tasks) {
      if (!groups.has(stub.task) && (taskCode(stub.task) + " " + stub.title).toLowerCase().includes(query)) {
        groups.set(stub.task, []);
      }
    }
  }
  const groupList = [...groups.entries()].sort(([a],[b]) => a-b);
  get("gallery-count").textContent = groups.size + " 题 · " + rows.filter((r) => r.playable).length + " 条可回看录像";
  const items = groupList.map(([task, records]) => {
    records.sort(priority);
    const featured = records[0] || payload.tasks.find((entry) => entry.task === task);
    const card = button(undefined, () => openDetail(task, featured.id, records));
    card.className = "task-card";
    if (!records.length) card.disabled = true;
    const visual = element("div", publicSite ? (featured.playable ? "回看录像" : "任务 " + taskCode(task)) : "第一视角", "task-visual");
    if (posterFor(featured) && (publicSite || featured.playable)) {
      const img = element("img");
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => img.remove(), {once:true});
      img.src = posterFor(featured);
      visual.append(img);
    }
    const copy = element("div", undefined, "task-copy");
    const tested = records.filter((record) => record.eligible).length;
    copy.append(element("span", "任务 " + taskCode(task), "badge"),
      element("strong", featured.title),
      element("span", publicSite ? (tested ? tested + " 个有效回合" : "暂无有效成绩") : records.length + " 个录像记录", "small"),
      taskResults(records));
    card.append(visual,copy);
    return card;
  });
  get("gallery").replaceChildren(...items);
  if (!items.length) get("gallery").append(element("p","没有匹配的任务。","empty"));
}

function openDetail(task, id, selected) {
  const list = (selected || payload.videos.filter((r) => r.task === task)).slice().sort(priority);
  if (!list.length) return;
  get("detail-title").textContent = list[0].title;
  get("detail-label").textContent = "任务 " + taskCode(task);
  function select(entry) {
    activeVideo = entry.id;
    for (const item of get("attempts").children) item.setAttribute("aria-pressed", String(item.dataset.id === activeVideo));
    const player = get("player");
    const message = get("video-message");
    player.hidden = !entry.playable;
    message.hidden = entry.playable;
    message.textContent = publicSite ? "此回合暂无公开视频。" : "此回合的录像暂时无法播放。";
    if (entry.playable) {
      if (posterFor(entry)) player.poster = posterFor(entry);
      else player.removeAttribute("poster");
      player.src = videoFor(entry);
    } else {
      player.removeAttribute("src");
      player.load();
    }
    const receipt = get("receipt-link");
    receipt.hidden = !entry.hasReceipt;
    receipt.href = "/receipt/" + entry.id;
    get("run-meta").textContent = [
      entry.run, entry.model, entry.instance != null ? "实例 " + entry.instance : "",
      entry.seed != null ? "种子 " + entry.seed : "", entry.steps != null ? count(entry.steps) + " 步" : "",
      entry.budget ? "预算 × " + entry.budget : "", entry.reason, entry.note, entry.eligibilityNote,
    ].filter(Boolean).join(" · ");
  }
  get("attempts").replaceChildren(...list.map((entry) => {
    const btn = button(undefined,() => select(entry));
    btn.className = "attempt";
    btn.dataset.id = entry.id;
    const label = element("span");
    label.append(element("span",entry.run + " · " + entry.model),
      element("span",entry.instance == null ? "" : "实例 " + entry.instance + " · 种子 " + count(entry.seed),"small"));
    const evidenceLabel = entry.q != null && !entry.eligible ? "（未计入）" : "";
    btn.append(label, element("span", "Q " + score(entry.q) + evidenceLabel,"badge" + (entry.q === 1 && entry.eligible ? " good" : "")));
    return btn;
  }));
  select(byID.get(id) || list[0]);
  if (!get("detail").open) get("detail").showModal();
}

function navigate() {
  const to = ["progress","versions","replay"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "progress";
  document.querySelectorAll(".page").forEach((section) => { section.hidden = section.id !== to; });
  document.querySelectorAll("nav a").forEach((a) => {
    if (a.hash === "#" + to) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (payload && to === "replay") renderGallery();
  window.scrollTo(0,0);
}

async function refresh() {
  try {
    const response = await fetch(publicSite ? "./data.json" : "/api/data", {cache:"no-store"});
    if (!response.ok) throw new Error("Data unavailable");
    payload = await response.json();
    byID = new Map(payload.videos.map((r) => [r.id,r]));
    get("notice").hidden = false;
    if (!payload.live.updated) get("notice").textContent = "当前批次的回执暂不可读取。";
    else get("notice").hidden = true;
    renderProgress();
    renderVersions();
    const ids = payload.videos.map((r) => r.id).join(",");
    if (ids !== galleryVersion) {
      galleryVersion = ids;
      const chosen = get("run-filter").value;
      const runs = [...new Set(payload.videos.map((r) => r.run))].sort((a,b) => runNumber(b)-runNumber(a));
      get("run-filter").replaceChildren(new Option("所有版本",""),...runs.map((r) => new Option(r,r)));
      get("run-filter").value = chosen;
      if (!get("replay").hidden) renderGallery();
    }
  } catch (error) {
    get("notice").textContent = payload ? "刷新失败，页面保留上一次读取的进度。" : "暂时读不到评测数据，请刷新页面。";
    get("notice").hidden = false;
  }
}

get("feature").addEventListener("click",()=>openDetail(Number(get("feature").dataset.task),get("feature").dataset.media));
get("feature-img").addEventListener("error",()=>{get("feature").hidden=true;});
get("player").addEventListener("error",()=>{if(get("detail").open && get("player").getAttribute("src")) {
  get("video-message").textContent = publicSite ? "录像暂时无法加载。" : "播放暂不可用。可在录像清单中查看原始证据包。";
  get("video-message").hidden = false;
}});
get("detail").addEventListener("close",()=>{
  const player = get("player");
  player.removeAttribute("src");
  player.load();
});
for (const id of ["search","run-filter","model-filter","evidence-only"]) get(id).addEventListener(id === "search" ? "input" : "change", () => {
  if (payload) renderGallery();
});
window.addEventListener("hashchange",navigate);
navigate();
refresh();
if (!publicSite) setInterval(refresh,30000);
