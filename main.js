"use strict";

const $ = (id) => document.getElementById(id);
const KINDS = {
  paper: ["全文投稿", "Paper submission"],
  abstract: ["摘要截止", "Abstract deadline"],
  rebuttal: ["Rebuttal 截止", "Rebuttal deadline"],
  responseOpen: ["Rebuttal 开始", "Rebuttal opens"],
  decision: ["录用通知", "Decision notification"],
  initialDecision: ["初审通知", "Initial decision"],
  revision: ["修订稿截止", "Revision deadline"],
  camera: ["终稿截止", "Camera-ready deadline"],
  registration: ["注册截止", "Registration deadline"],
  accountRegistration: ["OpenReview 作者注册", "OpenReview author registration"],
};
const FIELDS = {
  AI: ["人工智能", "Artificial intelligence"],
  CG: ["计算机图形学", "Computer graphics"],
  CT: ["计算机科学理论", "Theoretical computer science"],
  DB: ["数据库与数据挖掘", "Databases and data mining"],
  DS: ["体系结构与存储", "Computer architecture and storage"],
  HI: ["人机交互", "Human–computer interaction"],
  MX: ["交叉与综合", "Interdisciplinary computing"],
  NW: ["计算机网络", "Computer networks"],
  SC: ["网络与信息安全", "Network and information security"],
  SE: ["软件工程与系统软件", "Software engineering and systems software"],
};
const DAY = 86400000;
const LIMIT = 20;
const fmtCache = new Map();
const state = {
  data: [],
  language: readSetting("agenda-language") === "en" ? "en" : "zh-CN",
  loadError: "",
  view: "deadlines",
  selectedDay: "",
  month: "",
  limit: LIMIT,
  detailId: "",
  zone: "",
};

const tr = (zh, en) => (state.language === "en" ? en : zh);
const kindLabel = (kind) => (KINDS[kind] ? tr(...KINDS[kind]) : kind);
const fieldLabel = (field) => (FIELDS[field] ? tr(...FIELDS[field]) : field);
const rankLabel = (rank) => (rank === "N" ? tr("未评级", "Unranked") : "CCF " + rank);
const filterTranslations = [];
const englishMonth = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
const monthTag = (day) => tr(Number(day.slice(5, 7)) + "月", englishMonth.format(dateNumber(day)));
const daysFromNow = (days) => tr(days + " 天后", days === 1 ? "in 1 day" : "in " + days + " days");

function readSetting(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function saveSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing */
  }
}
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function extLink(label, url) {
  const a = el("a", "", label);
  try {
    if (["https:", "http:"].includes(new URL(url).protocol)) a.href = url;
  } catch {
    /* URL unavailable */
  }
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}
function formatted(value, zone, style) {
  const key = zone + style;
  if (!fmtCache.has(key)) {
    const opts = { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" };
    if (style === "stamp")
      Object.assign(opts, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmtCache.set(key, new Intl.DateTimeFormat("sv-SE", opts));
  }
  return fmtCache.get(key).format(value);
}
const dayOf = (value, zone = state.zone) => formatted(value, zone, "day");
const instant = (value) => Date.parse(value);
const dateNumber = (key) => instant(key + "T00:00:00Z");
const dateKey = (time) => new Date(time).toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, "0");
function updateSelectLabels() {
  const zones = new Map([
    ["Asia/Shanghai", tr("北京时间", "Beijing time")],
    ["UTC", "UTC"],
    ["Etc/GMT+12", "AoE (UTC−12)"],
  ]);
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!zones.has(local)) zones.set(local, tr("本地 · ", "Local · ") + local);
  const selectedZone = state.zone || readSetting("agenda-zone");
  state.zone = zones.has(selectedZone) ? selectedZone : "Asia/Shanghai";
  $("zone").replaceChildren(...Array.from(zones, ([value, label]) => new Option(label, value)));
  $("zone").value = state.zone;

  const kind = $("kind").value;
  const kinds = [
    ["", tr("全部节点", "All milestones")],
    ["paper", kindLabel("paper")],
    ["abstract", kindLabel("abstract")],
    ["response", "Rebuttal"],
    ["notice", tr("评审通知", "Decisions")],
    ["revision", tr("修订稿", "Revisions")],
    ["camera", tr("终稿", "Camera-ready")],
    ["registration", kindLabel("registration")],
  ];
  $("kind").replaceChildren(...kinds.map(([value, label]) => new Option(label, value)));
  $("kind").value = kind;
}
function isLive(period, today) {
  return period[0] <= today && today <= period[1];
}
function isRelevant(conf, today, now) {
  return (
    conf.endDate >= today ||
    (!conf.endDate && Number(conf.year) >= Number(today.slice(0, 4))) ||
    conf.events.some((e) => (e.at ? instant(e.at) >= now : e.date >= today))
  );
}
function matchesKind(kind, filter) {
  if (!filter) return true;
  if (filter === "response") return ["responseOpen", "rebuttal"].includes(kind);
  if (filter === "notice") return ["decision", "initialDecision"].includes(kind);
  if (filter === "registration") return ["registration", "accountRegistration"].includes(kind);
  return kind === filter;
}
function kindClass(kind) {
  if (["responseOpen", "rebuttal", "initialDecision", "decision"].includes(kind)) return "review";
  if (["camera", "revision", "registration", "accountRegistration"].includes(kind)) return "final";
  return "";
}
function checkedValues(filter) {
  return Array.from(filter.querySelectorAll("input:checked"), (input) => input.value);
}
function initMultiFilter(id, options) {
  const filter = $(id);
  const isRank = id === "filter-rank";
  const summary = filter.querySelector("summary");
  const caption = summary.querySelector("span");
  const panel = el("div", "filter-panel");
  panel.setAttribute("role", "group");
  const header = el("div", "filter-heading");
  const heading = el("strong");
  const toggleAll = el("button", "text-action");
  toggleAll.type = "button";
  header.append(heading, toggleAll);
  panel.append(header);
  const labels = new Map();
  for (const value of options) {
    const row = el("label");
    const input = el("input");
    input.type = "checkbox";
    input.value = value;
    input.checked = true;
    const name = el("span");
    labels.set(value, name);
    row.append(input, name);
    panel.append(row);
  }
  filter.append(panel);

  function updateCaption() {
    const values = checkedValues(filter);
    const names = values.map((value) => (isRank && value === "N" ? rankLabel(value) : value));
    const allChecked = values.length === options.length;
    const joined = names.join(tr("、", ", "));
    let text = isRank ? tr("全部 CCF 等级", "All CCF ranks") : tr("全部方向", "All fields");
    if (!values.length) text = isRank ? tr("未选等级", "No ranks") : tr("未选方向", "No fields");
    else if (!allChecked) {
      if (values.length > 2)
        text = tr(
          heading.textContent + " · " + values.length + " 项",
          values.length + (isRank ? " ranks" : " fields"),
        );
      else text = (isRank ? "CCF " : "") + joined;
    }
    caption.textContent = text;
    summary.title = values.length && !allChecked ? heading.textContent + tr("：", ": ") + joined : text;
    summary.setAttribute("aria-label", summary.title);
    toggleAll.textContent = allChecked ? tr("取消全选", "Deselect all") : tr("全选", "Select all");
  }
  function translateFilter() {
    heading.textContent = isRank ? tr("CCF 等级", "CCF ranks") : tr("研究方向", "Research fields");
    panel.setAttribute("aria-label", heading.textContent);
    for (const [value, name] of labels) {
      name.textContent = isRank ? rankLabel(value) : value + " · " + fieldLabel(value);
    }
    updateCaption();
  }
  filter.addEventListener("change", updateCaption);
  toggleAll.onclick = () => {
    const selectAll = panel.querySelector("input:not(:checked)") !== null;
    for (const input of panel.querySelectorAll("input")) input.checked = selectAll;
    filter.dispatchEvent(new Event("change"));
  };
  filterTranslations.push(translateFilter);
  translateFilter();
}
function collect(now, today) {
  const query = $("search-box").value.trim().toLocaleLowerCase();
  const fields = checkedValues($("filter-sub"));
  const ranks = checkedValues($("filter-rank"));
  const meetings = state.data.filter(
    (c) =>
      isRelevant(c, today, now) &&
      fields.includes(c.sub) &&
      ranks.includes(c.ccfRank) &&
      (!query ||
        (c.title + " " + c.year + " " + c.description + " " + c.place)
          .toLocaleLowerCase()
          .includes(query)),
  );
  const deadlines = [],
    live = [],
    future = [],
    pending = [];
  for (const c of meetings) {
    const ongoing = c.periods.find((p) => isLive(p, today));
    const next = c.periods.find((p) => p[0] > today);
    if (ongoing) live.push({ c, day: ongoing[0], end: ongoing[1] });
    else if (next) future.push({ c, day: next[0], end: next[1] });
    const unknown = [];
    for (const e of c.events) {
      if (!e.at && !e.date) {
        unknown.push(kindLabel(e.kind));
        continue;
      }
      if (e.at ? instant(e.at) < now : e.date < today) continue;
      const day = e.date || dayOf(instant(e.at));
      deadlines.push({ c, e, day });
    }
    if (!c.periods.length) unknown.push(tr("会期", "Conference dates"));
    if (unknown.length) pending.push({ c, unknown: [...new Set(unknown)] });
  }
  deadlines.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      (a.e.at || "").localeCompare(b.e.at || "") ||
      a.c.title.localeCompare(b.c.title),
  );
  live.sort((a, b) => a.end.localeCompare(b.end) || a.c.title.localeCompare(b.c.title));
  future.sort((a, b) => a.day.localeCompare(b.day) || a.c.title.localeCompare(b.c.title));
  pending.sort((a, b) => a.c.year - b.c.year || a.c.title.localeCompare(b.c.title));
  return { deadlines, live, future, pending };
}
function countdown(e, now, today) {
  if (!e.at) {
    const days = (dateNumber(e.date) - dateNumber(today)) / DAY;
    return days === 0 ? tr("今天", "Today") : daysFromNow(days);
  }
  const ms = instant(e.at) - now;
  if (ms < 0) return tr("已过", "Past");
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return tr(minutes + " 分钟后", "in " + minutes + " min");
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return tr(hours + " 小时 " + (minutes % 60) + " 分后", "in " + hours + "h " + (minutes % 60) + "m");
  const days = Math.floor(hours / 24);
  return tr(days + " 天 " + (hours % 24) + " 小时后", "in " + days + "d " + (hours % 24) + "h");
}
function renderHighlights(data, now, today) {
  const paper = data.deadlines.find((r) => r.e.kind === "paper");
  const box = $("spot-content");
  box.replaceChildren();
  const title = el(
    "h2",
    "",
    paper ? paper.c.title : tr("暂无待截稿会议", "No upcoming paper deadlines"),
  );
  title.id = "spot-title";
  const head = el("div", "spot-main");
  head.append(title);
  box.append(head);
  if (paper) {
    const { c, e } = paper;
    head.append(el("span", "spot-year", c.year));
    const track = c.rounds[e.round];
    const desc = el("p", "spot-desc", track || c.description);
    desc.title = desc.textContent;
    const actions = el("div", "spot-bottom");
    const button = el("button", "", countdown(e, now, today) + "　→");
    button.id = "spot-action";
    button.setAttribute(
      "aria-label",
      c.title + tr(" 投稿详情，", " submission details, ") + countdown(e, now, today),
    );
    button.onclick = () => showDetail(c);
    actions.append(
      button,
      el(
        "span",
        "",
        e.at
          ? formatted(instant(e.at), state.zone, "stamp")
          : e.date + tr(" · 仅公布日期", " · Date only"),
      ),
    );
    box.append(desc, actions);
  }
  const liveBox = $("live-content");
  liveBox.replaceChildren();
  $("live-title").classList.toggle("quiet", !data.live.length);
  $("show-live").textContent = tr("查看全部", "View all") + " (" + data.live.length + ") →";
  if (!data.live.length)
    liveBox.append(
      el("p", "live-empty", tr("今天没有正在举行的会议", "No conferences in session today")),
    );
  const rows = data.live.length ? data.live.slice(0, 2) : data.future.slice(0, 1);
  for (const r of rows) {
    const button = el("button", "live-item");
    const date = el("span", "mini-date");
    date.append(el("small", "", monthTag(r.day)), el("b", "", r.day.slice(-2)));
    const info = el("span");
    info.append(
      el("strong", "", r.c.title + " " + r.c.year),
      el(
        "span",
        "place",
        (data.live.length ? tr("至 ", "Through ") + r.end : tr(r.day + " 开幕", "Opens " + r.day)) +
          " · " +
          (r.c.place || tr("地点待定", "Location TBA")),
      ),
    );
    button.append(date, info);
    button.onclick = () => showDetail(r.c);
    liveBox.append(button);
  }
}
function renderCalendar(deadlines, today) {
  const first = state.month + "-01";
  const start = new Date(dateNumber(first));
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  $("month-label").textContent = new Intl.DateTimeFormat(state.language, {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(start);
  $("prev").disabled = state.month <= today.slice(0, 7);
  const latest = deadlines.length ? deadlines[deadlines.length - 1].day.slice(0, 7) : today.slice(0, 7);
  $("next").disabled = state.month >= latest;
  const marks = new Map();
  for (const row of deadlines) {
    if (!row.day.startsWith(state.month)) continue;
    if (!marks.has(row.day)) marks.set(row.day, new Set());
    marks.get(row.day).add(row.e.kind === "paper" ? "paper" : "other");
  }
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < (start.getUTCDay() + 6) % 7; i++) fragment.append(el("span"));
  for (let d = 1; d <= last; d++) {
    const key = state.month + "-" + pad(d);
    const b = el("button", key === today ? "today" : "", d);
    b.dataset.day = key;
    b.classList.toggle("selected", key === state.selectedDay);
    if (key === today) b.setAttribute("aria-current", "date");
    b.disabled = !marks.has(key);
    const labels = [];
    const dots = el("span", "dots");
    for (const mark of marks.get(key) || []) {
      dots.append(el("i", mark + "-dot"));
      labels.push(mark === "paper" ? kindLabel("paper") : tr("其他节点", "Other milestones"));
    }
    b.append(dots);
    b.setAttribute(
      "aria-label",
      key + (labels.length ? tr("，", ", ") + labels.join(tr("、", ", ")) : ""),
    );
    fragment.append(b);
  }
  $("days").replaceChildren(fragment);
}
function buildRow(r, now, today) {
  const { c, e, day } = r;
  const b = el("button", "row");
  b.dataset.id = c.id;
  b.dataset.entry = [c.id, e?.round, e?.kind].join("/");
  const date = el("span", "row-date");
  date.append(
    el("small", "", day ? monthTag(day) : tr("日期", "Date")),
    el("b", "", day ? day.slice(-2) : "—"),
  );
  const center = el("span"),
    title = el("span", "row-title"),
    meta = el("span", "row-meta");
  title.append(
    el("strong", "", c.title + " " + c.year),
    el("span", "tag", rankLabel(c.ccfRank)),
    el("span", "tag", c.sub),
  );
  const label = e
    ? kindLabel(e.kind)
    : r.unknown
      ? tr(r.unknown.join("、") + "待定", r.unknown.join(", ") + " TBA")
      : state.view === "live"
        ? tr("正在开会", "In session")
        : tr("会议开幕", "Conference opens");
  meta.append(el("span", "kind-label " + kindClass(e?.kind), label));
  if (e?.kind === "paper" && abstractClosed(c, e, now, today))
    meta.append(document.createTextNode(tr(" · 本轮摘要已截止", " · Abstract deadline passed")));
  const note = e ? c.rounds[e.round] || c.description : c.place;
  if (note) meta.append(document.createTextNode(" · " + note));
  center.append(title, meta);
  const tail = el("span", "row-end");
  if (e) {
    tail.append(
      document.createTextNode(countdown(e, now, today)),
      el(
        "small",
        "",
        e.at
          ? formatted(instant(e.at), state.zone, "stamp").slice(0, 16)
          : e.date + tr(" · 仅日期", " · Date only"),
      ),
    );
    if (e.at && instant(e.at) - now < DAY) tail.classList.add("urgent");
  } else if (r.unknown) tail.append(el("small", "", tr("查看详情 →", "View details →")));
  else {
    const days = (dateNumber(day) - dateNumber(today)) / DAY;
    tail.append(
      document.createTextNode(
        state.view === "live" ? tr("第 " + (1 - days) + " 天", "Day " + (1 - days)) : daysFromNow(days),
      ),
      el("small", "", tr("至 ", "Through ") + r.end),
    );
  }
  b.append(date, center, tail);
  return b;
}
function abstractClosed(conf, paper, now, today) {
  return conf.events.some(
    (e) =>
      e.round === paper.round &&
      e.kind === "abstract" &&
      (e.at ? instant(e.at) < now : e.date && e.date < today),
  );
}
function render() {
  if (!state.data.length) return;
  const now = Date.now(),
    today = dayOf(now);
  $("today").textContent = new Intl.DateTimeFormat(state.language, {
    timeZone: state.zone,
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(now);
  if (!state.month || state.month < today.slice(0, 7)) state.month = today.slice(0, 7);
  if (state.selectedDay && state.selectedDay < today) state.selectedDay = "";
  const data = collect(now, today);
  renderHighlights(data, now, today);
  let rows = data[state.view];
  const isDeadlines = state.view === "deadlines";
  $("kind").hidden = !isDeadlines;
  const calRows = data.deadlines.filter((r) => !isDeadlines || matchesKind(r.e.kind, $("kind").value));
  renderCalendar(calRows, today);
  if (isDeadlines) rows = calRows.filter((r) => !state.selectedDay || r.day === state.selectedDay);
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
  $("clear-day").hidden = !state.selectedDay;
  $("clear-day").textContent = state.selectedDay + " ×";
  $("result-count").textContent =
    rows.length +
    tr(
      isDeadlines ? " 个节点" : " 场会议",
      (isDeadlines ? " milestone" : " conference") + (rows.length === 1 ? "" : "s"),
    );
  const list = $("list");
  if (rows.length)
    list.replaceChildren(...rows.slice(0, state.limit).map((r) => buildRow(r, now, today)));
  else
    list.replaceChildren(
      el(
        "p",
        "message",
        state.view === "live"
          ? tr("当前筛选范围内，今天没有会议正在举行。", "No matching conferences are in session today.")
          : tr("当前条件下没有日程。", "No events match your filters."),
      ),
    );
  $("more").hidden = rows.length <= state.limit;
}
function showDetail(c, updateUrl = true) {
  state.detailId = c.id;
  const box = $("detail-content");
  box.replaceChildren();
  const h = el("h2", "", c.title + " " + c.year);
  h.id = "detail-title";
  const links = el("div", "detail-links");
  if (c.link) links.append(extLink(tr("会议官网 ↗", "Conference website ↗"), c.link));
  links.append(extLink(tr("CCFDDL 数据 ↗", "CCFDDL data ↗"), c.source));
  box.append(
    h,
    el("p", "detail-desc", c.description),
    el(
      "p",
      "detail-info",
      rankLabel(c.ccfRank) +
        " · " +
        fieldLabel(c.sub) +
        "\n" +
        (c.dateString || tr("会期待定", "Conference dates TBA")) +
        " · " +
        (c.place || tr("地点待定", "Location TBA")),
    ),
    links,
  );
  for (const [i, note] of c.rounds.entries()) {
    const section = el("section", "track");
    section.append(
      el(
        "h3",
        "",
        c.rounds.length > 1
          ? tr("第 " + (i + 1) + " 组投稿节点", "Submission round " + (i + 1))
          : tr("投稿与评审时间线", "Submission and review timeline"),
      ),
    );
    if (note) section.append(el("p", "track-note", note));
    const timeline = el("ol", "timeline");
    const when = (e) => e.date || (e.at ? formatted(instant(e.at), state.zone, "stamp") : "~");
    const events = c.events
      .filter((e) => e.round === i)
      .sort((a, b) => {
        const first = when(a),
          second = when(b);
        return first < second ? -1 : first > second ? 1 : 0;
      });
    for (const e of events) {
      const li = el("li"),
        right = el("div");
      li.append(el("b", "kind-label " + kindClass(e.kind), kindLabel(e.kind)));
      if (e.at) {
        right.append(
          document.createTextNode(
            formatted(instant(e.at), state.zone, "stamp") + " · " + $("zone").selectedOptions[0].text,
          ),
          el("small", "", tr("原时间 ", "Original time: ") + e.local + " " + c.timezone),
        );
      } else
        right.append(
          document.createTextNode(
            e.date ? e.date + tr(" · 仅公布日期", " · Date only") : tr("日期待定", "Date TBA"),
          ),
        );
      if (e.source) {
        const small = el("small");
        small.append(extLink(tr("官网日程 ↗", "Official dates ↗"), e.source));
        right.append(small);
      }
      li.append(right);
      timeline.append(li);
    }
    section.append(timeline);
    box.append(section);
  }
  if (!$("detail").open) {
    $("detail").showModal();
    $("detail").scrollTop = 0;
  }
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set("conf", c.id);
    history.replaceState(null, "", url);
  }
}
function setView(view, scroll = false) {
  state.view = view;
  state.selectedDay = "";
  state.limit = LIMIT;
  render();
  if (scroll) $("schedule").scrollIntoView({ block: "start" });
}
function updateTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  const b = $("theme-toggle");
  b.textContent = dark ? "☀" : "☾";
  b.title = dark
    ? tr("切换浅色模式", "Switch to light mode")
    : tr("切换深色模式", "Switch to dark mode");
  b.setAttribute("aria-label", b.title);
}
function updateLayout(double) {
  $("list").classList.toggle("double", double);
  const b = $("layout-toggle");
  b.title = double ? tr("切换单列", "Use one column") : tr("切换双列", "Use two columns");
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", String(double));
}
// Static markup supplies the Chinese labels even before the script loads.
const staticTranslations = [];
for (const [key, attribute] of [
  ["en", null],
  ["en-label", "aria-label"],
  ["en-placeholder", "placeholder"],
]) {
  for (const node of document.querySelectorAll("[data-" + key + "]")) {
    const zh = attribute ? node.getAttribute(attribute) : node.textContent.trim();
    const en = node.getAttribute("data-" + key);
    staticTranslations.push(() => {
      if (attribute) node.setAttribute(attribute, tr(zh, en));
      else node.textContent = tr(zh, en);
    });
  }
}
function updateCalendarToggle() {
  const open = document.querySelector(".calendar").classList.contains("expanded");
  $("calendar-toggle").setAttribute("aria-expanded", String(open));
  $("calendar-toggle").textContent = open
    ? tr("收起月历 ↑", "Hide calendar ↑")
    : tr("展开月历 ↓", "Show calendar ↓");
}
function updateLoadingMessage() {
  if ($("loading").hidden) return;
  if (!state.loadError) {
    $("loading").textContent = tr("正在读取会议日程…", "Loading conference dates…");
    return;
  }
  const message =
    state.loadError === "data"
      ? tr("会议数据读取失败。", "Conference data could not be loaded. ")
      : tr("会议日程显示失败。", "The conference agenda could not be displayed. ");
  const retry = el("button", "", tr("重新加载", "Reload"));
  retry.onclick = () => location.reload();
  $("loading").replaceChildren(document.createTextNode(message), retry);
}
function updateLanguage() {
  document.documentElement.lang = state.language;
  document.title = "Conf Atlas · " + tr("CCF 会议日历", "CCF Conference Calendar");
  const toggle = $("language-toggle");
  toggle.lang = tr("en", "zh-CN");
  toggle.textContent = tr("English", "中文");
  toggle.setAttribute("aria-label", tr("Switch to English", "切换到中文"));
  for (const translate of staticTranslations) translate();
  const weekdays = tr(
    ["一", "二", "三", "四", "五", "六", "日"],
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  );
  document.querySelectorAll(".weekdays span").forEach((node, i) => {
    node.textContent = weekdays[i];
  });
  updateSelectLabels();
  for (const translate of filterTranslations) translate();
  updateCalendarToggle();
  updateTheme(document.documentElement.classList.contains("dark"));
  updateLayout($("list").classList.contains("double"));
  updateLoadingMessage();
  if (!state.loadError) render();
  if (state.detailId)
    showDetail(
      state.data.find((c) => c.id === state.detailId),
      false,
    );
}
function bind() {
  updateTheme(readSetting("theme") === "dark-mode");
  updateLayout(readSetting("agenda-layout") === "double");
  updateLanguage();
  $("language-toggle").onclick = () => {
    state.language = state.language === "en" ? "zh-CN" : "en";
    saveSetting("agenda-language", state.language);
    updateLanguage();
  };
  function closeOutsideFilter(event) {
    for (const filter of document.querySelectorAll(".multi-filter[open]")) {
      if (!filter.contains(event.target)) filter.open = false;
    }
  }
  document.addEventListener("click", closeOutsideFilter);
  document.addEventListener("focusin", closeOutsideFilter);
  document.addEventListener("keydown", (event) => {
    const filter = event.target.closest(".multi-filter[open]");
    if (event.key === "Escape" && filter) {
      filter.open = false;
      filter.querySelector("summary").focus();
    }
  });
  $("theme-toggle").onclick = () => {
    const dark = !document.documentElement.classList.contains("dark");
    updateTheme(dark);
    saveSetting("theme", dark ? "dark-mode" : "light-mode");
  };
  $("layout-toggle").onclick = () => {
    const double = !$("list").classList.contains("double");
    updateLayout(double);
    saveSetting("agenda-layout", double ? "double" : "single");
  };
  for (const id of ["filter-sub", "filter-rank", "kind", "search-box"])
    $(id).addEventListener(id === "search-box" ? "input" : "change", () => {
      state.limit = LIMIT;
      state.selectedDay = "";
      render();
    });
  $("zone").onchange = () => {
    state.zone = $("zone").value;
    saveSetting("agenda-zone", state.zone);
    state.selectedDay = "";
    state.month = "";
    render();
  };
  document.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $("show-live").onclick = () => setView("live", true);
  $("more").onclick = () => {
    state.limit += LIMIT;
    render();
  };
  $("list").onclick = (ev) => {
    const row = ev.target.closest("[data-id]");
    if (row) showDetail(state.data.find((c) => c.id === row.dataset.id));
  };
  $("clear-day").onclick = () => {
    state.selectedDay = "";
    render();
  };
  for (const [id, delta] of [
    ["prev", -1],
    ["next", 1],
  ])
    $(id).onclick = () => {
      const d = new Date(dateNumber(state.month + "-01"));
      d.setUTCMonth(d.getUTCMonth() + delta);
      state.month = dateKey(d).slice(0, 7);
      state.selectedDay = "";
      render();
    };
  $("calendar-reset").onclick = () => {
    state.month = "";
    state.selectedDay = "";
    render();
  };
  $("calendar-toggle").onclick = () => {
    document.querySelector(".calendar").classList.toggle("expanded");
    updateCalendarToggle();
  };
  $("days").onclick = (ev) => {
    const day = ev.target.closest("[data-day]");
    if (!day || day.disabled) return;
    if (state.view !== "deadlines") $("kind").value = "";
    state.view = "deadlines";
    state.selectedDay = day.dataset.day;
    state.limit = LIMIT;
    render();
    $("schedule").scrollIntoView({ block: "start" });
  };
  $("close").onclick = () => $("detail").close();
  $("detail").onclick = (ev) => {
    if (ev.target === $("detail")) $("detail").close();
  };
  $("detail").addEventListener("close", () => {
    state.detailId = "";
    const url = new URL(location.href);
    url.searchParams.delete("conf");
    history.replaceState(null, "", url);
  });
  $("to-top").onclick = (ev) => {
    ev.preventDefault();
    window.scrollTo({ top: 0 });
  };
}
async function loadData() {
  let stage = "data";
  try {
    const response = await fetch("conferences.json", { cache: "no-cache" });
    if (!response.ok) throw Error(response.status);
    state.data = await response.json();
    if (!state.data.length) throw Error("Empty conference dataset");
    stage = "display";
    const fields = [...new Set(state.data.map((c) => c.sub))].sort();
    const ranks = [...new Set(state.data.map((c) => c.ccfRank))].sort();
    initMultiFilter("filter-sub", fields);
    initMultiFilter("filter-rank", ranks);
    render();
    $("loading").hidden = true;
    $("app").hidden = false;
    const id = new URL(location.href).searchParams.get("conf"),
      c = state.data.find((c) => c.id === id);
    if (c) showDetail(c, false);
  } catch (error) {
    console.error(error);
    state.loadError = stage;
    $("loading").hidden = false;
    updateLoadingMessage();
  }
}
bind();
loadData();
function refresh() {
  if (document.hidden || $("detail").open) return;
  const active = document.activeElement;
  render();
  if (!active || active.isConnected) return;
  const { entry, day } = active.dataset;
  const selector = entry
    ? '[data-entry="' + CSS.escape(entry) + '"]'
    : day
      ? '[data-day="' + CSS.escape(day) + '"]'
      : null;
  const replacement = selector ? document.querySelector(selector) : document.getElementById(active.id);
  replacement?.focus({ preventScroll: true });
}
setInterval(refresh, 30000);
document.addEventListener("visibilitychange", refresh);
