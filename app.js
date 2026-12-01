"use strict";

const preferredLanguages = { zh: "简体中文", en: "English US", ko: "한국어", de: "Deutsch" };
const languages = Object.fromEntries(rowFields.slice(2).map((field, index) => [field, preferredLanguages[field] ?? columns[index + 2]]));
const historicalRows = [
  ["DEMO_SYS_0001","Settings","显示亮度","Display brightness","화면 밝기","Displayhelligkeit"],
  ["DEMO_SYS_0002","Settings","恢复默认设置","Restore defaults","기본값 복원","Standardeinstellungen wiederherstellen"],
  ["DEMO_PARK_0001","Parking","请留意周围环境","Check your surroundings","주변을 확인하세요","Achten Sie auf Ihre Umgebung"],
  ["DEMO_PARK_0002","Parking","停车辅助待命","Parking assist ready","주차 보조 준비","Parkassistent bereit"],
  ["DEMO_MEDIA_0001","Media","连接音频设备","Connect an audio device","오디오 기기를 연결하세요","Audiogerät verbinden"],
  ["DEMO_MEDIA_0002","Media","播放已暂停","Playback paused","재생 일시 중지","Wiedergabe angehalten"],
  ["DEMO_OTA_0001","OTA","更新将在 %s 分钟后开始","Update starts in %s minutes","%s분 후 업데이트를 시작합니다","Update startet in %s Minuten"],
  ["DEMO_OTA_0002","OTA","查看更新说明","View release notes","업데이트 안내 보기","Versionshinweise anzeigen"],
  ["DEMO_SYS_0002","Maintenance","重置维护提醒","Reset maintenance reminder","정비 알림 초기화","Wartungserinnerung zurücksetzen"],
];
const storageKey = "virtual-ivi-master-db-v2";
const versions = ["V9.7", "V9.8", "V9.9", "V10.0"];
const tabs = { work: "文言工作台", modules: "模块明细", versions: "版本管理", branches: "分支交付", transfer: "导入导出", activity: "操作记录", guide: "使用说明" };
const ui = { view: "work", search: "", module: "", lang: "en", row: null, base: "V10.0", page: 0, target: "V10.0", file: null };
const el = (id) => document.getElementById(id);
const clone = (value) => structuredClone(value);
function seed() {
  const rows = historicalRows.map(([id,module,zh,en,ko,de], i) => ({ key: "demo-" + (i + 1), id, module, zh, en, ko, de }));
  const snapshots = versions.map((version, i) => {
    const data = i === 3 ? makeTemplateRows(seedRows) : clone(rows.slice(0, [7,8,8][i])).map((row) => ({ ...emptyLanguages(), ...row }));
    if (i < 3) data[2].en = "Check the area around the vehicle";
    if (i === 0) data[0].en = "Screen brightness";
    return { version, parent: versions[i-1] ?? null, rows: data, at: new Date(Date.UTC(2026, 10, 15 + i * 3)).toISOString() };
  });
  return {
    releases: snapshots, draft: { base: "V10.0", revision: 0, token: "initial", rows: clone(snapshots.at(-1).rows) },
    branches: [{ name: "Legacy", bound: "V9.7", note: "旧平台维护" }, { name: "Maintenance", bound: "V9.9", note: "量产维护" }, { name: "Development", bound: "V10.0", note: "开发验证" }],
    log: [{ action: "导入虚拟测试表 Master_DB · " + seedRows.length + " 条", at: "2026-12-01T06:00:00Z" }],
  };
}
const moduleFields = {
  customer: "客户负责人", product: "产品经理", hmi: "HMI", developer: "开发", qa: "测试", repository: "文言代码仓库路径",
};

function registerModules(data, rows) {
  data.modules ??= [];
  const registered = new Set(data.modules.map((module) => module.name));
  for (const {module} of rows) {
    if (!module || registered.has(module)) continue;
    registered.add(module);
    data.modules.push({ id: crypto.randomUUID(), name: module, customer: "", product: "", hmi: "", developer: "", qa: "", repository: "" });
  }
}
let state;
let db;
function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageKey, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("workspace");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function write(update) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("workspace", "readwrite");
    const store = tx.objectStore("workspace");
    const request = store.get("current");
    let latest;
    let failure;
    request.onsuccess = () => {
      try {
        latest = request.result ?? seed();
        if (!latest.modules) registerModules(latest, latest.draft.rows);
        const entry = update(latest);
        if (entry) latest.log.unshift({ action: entry, at: new Date().toISOString() });
        store.put(latest, "current");
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => { state = latest; resolve(); };
    tx.onabort = () => reject(failure ?? tx.error ?? new Error("工作区保存失败。"));
  });
}
let noticeTimer;
function notice(message) {
  clearTimeout(noticeTimer);
  el("notice").textContent = message;
  noticeTimer = setTimeout(() => { el("notice").textContent = ""; }, 4200);
}
const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const time = (value) => new Date(value).toLocaleString("zh-CN");
const status = (text, warn = false) => `<span class="tag ${warn ? "warn" : ""}">${esc(text)}</span>`;
const action = (label, type, id = "", kind = "") => `<button type="button" class="${kind}" data-action="${type}" data-id="${esc(id)}">${label}</button>`;
const versionOf = (version, data = state) => data.releases.find((item) => item.version === version);
const versionOptions = (selected) => state.releases.toReversed().map(({version}) => `<option ${version === selected ? "selected" : ""}>${esc(version)}</option>`).join("");
function heading(title, summary, actions = "") {
  return `<div class="heading"><div><h1>${title}</h1><p>${summary}</p></div><div class="actions">${actions}</div></div>`;
}
function table(headers, body) {
  return `<div class="table-scroll"><table><thead><tr>${headers.map((value) => `<th scope="col">${value}</th>`).join("")}</tr></thead><tbody>${body || `<tr><td colspan="${headers.length}" class="empty">暂无数据</td></tr>`}</tbody></table></div>`;
}
function field(label, html) {
  return `<label class="field"><span>${label}</span>${html}</label>`;
}
function filteredRows() {
  const terms = ui.search.trim().toLowerCase().split(/[,\s，]+/).filter(Boolean);
  return state.draft.rows.filter((row) => (!ui.module || row.module === ui.module)
    && (!terms.length || terms.some((term) => [row.id,row.module,...Object.keys(languages).map((key) => row[key])].some((value) => value.toLowerCase().includes(term)))));
}
function workTable() {
  const rows = filteredRows();
  const counts = new Map();
  for (const {id} of state.draft.rows) counts.set(id, (counts.get(id) ?? 0) + 1);
  const pageCount = Math.max(1, Math.ceil(rows.length / 50));
  ui.page = Math.min(ui.page, pageCount - 1);
  const pageRows = rows.slice(ui.page * 50, ui.page * 50 + 50);
  return table(["文言 ID / 模块", "中文源文", languages[ui.lang]], pageRows.map((row) =>
    `<tr class="${row.key === ui.row ? "active" : ""}"><td>${action(esc(row.id), "pick", row.key, "link")}<small>${esc(row.module)} ${counts.get(row.id) > 1 ? status("重复 ID", true) : ""}</small></td><td>${esc(row.zh)}</td><td>${esc(row[ui.lang])}</td></tr>`).join(""))
    + `<div class="pagination"><span>共 ${rows.length} 条 · 第 ${ui.page + 1} / ${pageCount} 页</span><button type="button" data-action="page-prev" ${ui.page === 0 ? "disabled" : ""}>上一页</button><button type="button" data-action="page-next" ${ui.page + 1 === pageCount ? "disabled" : ""}>下一页</button></div>`;
}
function translationField(row, code) {
  return field(esc(languages[code]), `<textarea name="${esc(code)}" rows="2" dir="auto">${esc(row[code])}</textarea>`);
}
function sortedModules(data = state) {
  return data.modules.toSorted((left, right) => left.name.localeCompare(right.name, "zh-CN"));
}
function modulePicker(selectedName, optional = false) {
  const empty = optional ? "未分配" : "请选择模块";
  return `<select name="module" ${optional ? "" : "required"}>
    <option value="">${empty}</option>
    ${sortedModules().map((module) => `<option value="${esc(module.id)}" ${selectedName === module.name ? "selected" : ""}>${esc(module.name)}</option>`).join("")}
  </select>`;
}
function resolveModule(data, id, optional = false) {
  if (!id && optional) return "";
  const module = data.modules.find((entry) => entry.id === id);
  if (!module) throw new Error("请选择「模块明细」中已有的功能模块。");
  return module.name;
}
function work() {
  const modules = [...new Set(state.draft.rows.map((row) => row.module).filter(Boolean))].sort();
  const current = state.draft.rows.find(({key}) => key === ui.row);
  const editors = current ? `<div class="detail-body"><div class="actions">${status(current.id)}${status(current.module)}</div><p class="help">中文源文</p><p class="diff-text">${esc(current.zh)}</p><form id="edit-row" data-token="${esc(state.draft.token)}">
    <input type="hidden" name="key" value="${esc(current.key)}">
    ${field("功能模块", modulePicker(current.module, true))}
    ${["zh", ui.lang].map((code) => translationField(current, code)).join("")}
    <details class="other-languages"><summary>展开其他 52 个语种</summary>${Object.keys(languages).filter((code) => code !== "zh" && code !== ui.lang).map((code) => translationField(current, code)).join("")}</details>
    <div class="actions"><button class="primary" type="submit">保存修改</button>${action("复制译文", "copy-one", current.key)}${action("删除", "remove", current.key, "danger")}</div></form></div>` : '<p class="empty">从列表选择一条文言，查看并编辑各语种译文。</p>';
  return heading("文言工作台", "维护工作版本，审核翻译差异后发布给软件分支。", action("新增文言", "add") + action("发布版本", "publish", "", "primary"))
    + `<div class="metrics">${[["工作版本文言",state.draft.rows.length + " 条"],["基于版本",state.draft.base ?? "Excel 导入"],["已发布版本",state.releases.length + " 个"]].map(([title,value]) => `<div class="metric"><span>${title}</span><strong>${esc(value)}</strong></div>`).join("")}</div>
    <div class="work-grid"><section class="panel"><header class="panel-title"><h2>文言列表</h2>${action("复制检索结果","copy-list")}</header>
    <div class="toolbar"><input id="query" aria-label="搜索文言" placeholder="搜索 ID 或文言，逗号分隔可批量查 ID" value="${esc(ui.search)}">
    <select id="module" aria-label="功能模块"><option value="">全部模块</option>${modules.map((m) => `<option ${m === ui.module ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>
    <select id="language" aria-label="目标语言">${Object.entries(languages).filter(([code])=>code!=="zh").map(([code,label]) => `<option value="${esc(code)}" ${code === ui.lang ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
    <div id="work-table">${workTable()}</div></section><section class="panel"><header class="panel-title"><h2>文言详情</h2>${status("工作版本")}</header>${editors}</section></div>`;
}
function diff(base, target) {
  const old = new Map(base.rows.map((row) => [row.key,row]));
  const next = new Map(target.rows.map((row) => [row.key,row]));
  const keys = [...new Set([...old.keys(),...next.keys()])];
  return keys.flatMap((key) => {
    const before = old.get(key), after = next.get(key);
    if (!before || !after) return [{ type: after ? "新增" : "删除", name: (after ?? before).id, details: (after ?? before).zh }];
    const updates = ["id","module",...Object.keys(languages)].filter((name) => before[name] !== after[name]);
    return updates.length ? [{ type:"修改", name:after.id, details:updates.map((k) => (languages[k] ?? k) + "  " + before[k] + " → " + after[k]).join("\n") }] : [];
  });
}
function versionView() {
  const base = versionOf(ui.base) ?? state.releases[0];
  const target = versionOf(ui.target) ?? state.releases.at(-1);
  const changes = diff(base, target);
  return heading("版本管理", "已发布版本为只读快照。维护旧分支时，可从它绑定的版本创建工作版本。", action("发布当前工作版本", "publish", "", "primary"))
    + `<div class="subgrid"><section class="panel"><header class="panel-title"><h2>已发布版本</h2></header>
    ${table(["版本", "基于 / 条数", "操作"], state.releases.toReversed().map((entry) => `<tr><td><strong>${esc(entry.version)}</strong></td><td>${esc(entry.parent ?? "初始")}<small>${entry.rows.length} 条</small></td><td><div class="actions">${action("查看", "view-version", entry.version)}${action("下载 Excel", "export", entry.version)}${action("基于此版编辑", "fork", entry.version)}</div></td></tr>`).join(""))}</section>
    <section class="panel"><header class="panel-title"><h2>版本差异</h2>${status(changes.length + " 项")}</header>
    <div class="toolbar">${field("对比基线",`<select id="base">${versionOptions(base.version)}</select>`)}${field("目标版本",`<select id="target">${versionOptions(target.version)}</select>`)}</div>
    ${changes.length ? `<ul class="diff-list">${changes.map((entry) => `<li><strong class="${entry.type === "删除" ? "diff-remove" : "diff-add"}">${entry.type}</strong> ${esc(entry.name)}<div class="diff-text">${esc(entry.details)}</div></li>`).join("")}</ul>` : '<p class="empty">两个版本没有文言差异。</p>'}</section></div>`;
}
function branchView() {
  return heading("分支交付", "为每个软件分支选择已发布的文言版本，并下载完整交付表。", action("新建分支","new-branch","","primary"))
    + `<section class="panel">${table(["软件分支", "当前绑定", "交付"],state.branches.map((branch) => `<tr><td><strong>${esc(branch.name)}</strong><small>${esc(branch.note)}</small></td><td>${status(branch.bound)}<small>${versionOf(branch.bound).rows.length} 条文言</small></td><td><div class="actions">${action("切换版本","bind",branch.name)}${action("下载 Excel","branch-export",branch.name,"primary")}</div></td></tr>`).join(""))}</section>`;
}
function transferView() {
  return heading("导入导出", "下载指定版本样表，或把符合演示格式的 Excel 校验后导入工作版本。")
    + `<div class="subgrid"><section class="panel"><header class="panel-title"><h2>导入 Excel</h2></header><div class="panel-body">
    <p class="help">演示表要求工作表命名为 Master_DB，第一行按模板填写 ID、模块和 54 个语种列。可先下载空白模板。</p><input type="file" class="file" id="import-file" aria-label="选择 Excel 文件" accept=".xlsx">
    <p id="import-info" class="help">${ui.file ? esc(ui.file.name) + " · " + ui.file.rows.length + " 条" : ""}</p>
    <div class="actions"><button type="button" class="primary" id="apply-import" data-action="import" ${ui.file ? "" : "disabled"}>应用到工作版本</button></div></div></section>
    <section class="panel"><header class="panel-title"><h2>导出已发布版本</h2></header><div class="panel-body">${action("下载空白模板","template") } ${action("导出当前工作版本","export-draft")} ${field("词库版本",`<select id="export-version">${versionOptions(state.releases.at(-1).version)}</select>`)}<div class="actions">${action("下载 Excel","export-selected","","primary")}</div></div></section></div>`;
}
function activityView() {
  return heading("操作记录","查看本浏览器内的工作版本、发布与分支变更。")
    + `<section class="panel">${table(["时间","操作"],state.log.map((item) => `<tr><td>${esc(time(item.at))}</td><td class="diff-text">${esc(item.action)}</td></tr>`).join(""))}</section>`;
}
function moduleView() {
  const usage = new Map();
  for (const {module} of state.draft.rows) usage.set(module, (usage.get(module) ?? 0) + 1);
  const headers = ["功能模块", ...Object.values(moduleFields), "操作"];
  return heading("模块明细", "维护功能模块、对接人和文言代码仓库路径。新增文言时，从这里配置的模块中选择。", action("新增模块", "add-module", "", "primary"))
    + `<section class="panel module-panel">${table(headers, sortedModules().map((module) => `<tr>
      <td><strong>${esc(module.name)}</strong><small>${usage.get(module.name) ?? 0} 条文言</small></td>
      ${Object.keys(moduleFields).map((key) => `<td><span class="${key === "repository" ? "repo-path" : ""}">${esc(module[key] || "—")}</span></td>`).join("")}
      <td><div class="actions">${action("编辑","edit-module",module.id)}${action("删除","remove-module",module.id,"danger")}</div></td>
    </tr>`).join(""))}</section>`;
}
function editModule(id) {
  const original = state.modules.find((module) => module.id === id);
  if (id && !original) return;
  const form = field("模块名称", `<input name="name" required maxlength="100" value="${esc(original?.name)}">`)
    + `<div class="module-fields">${Object.entries(moduleFields).map(([key,label]) => field(label,
      `<input name="${key}" maxlength="${key === "repository" ? "500" : "100"}" value="${esc(original?.[key])}" ${key === "repository" ? 'placeholder="例如 packages.apps.EV"' : ""}>`)).join("")}</div>`;
  modal(original ? "编辑模块" : "新增模块", form, "保存模块", async (values) => {
    const name = values.get("name").trim();
    if (!name) throw new Error("请输入模块名称。");
    const updated = Object.fromEntries(Object.keys(moduleFields).map((key) => [key, values.get(key).trim()]));
    await write((data) => {
      const current = data.modules.find((module) => module.id === id);
      if (id && JSON.stringify(current) !== JSON.stringify(original)) throw new Error("模块已更新，请重新打开后再编辑。");
      if (data.modules.some((module) => module.id !== id && module.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        throw new Error("已存在同名模块。");
      }
      if (current) {
        const oldName = current.name;
        Object.assign(current, updated, {name});
        if (oldName !== name) {
          const rows = data.draft.rows.map((row) => row.module === oldName ? { ...row, module: name } : row);
          draftChange(data, rows);
        }
      } else {
        data.modules.push({ id: crypto.randomUUID(), name, ...updated });
      }
      return (original ? "编辑模块 " : "新增模块 ") + name;
    });
    if (ui.module === original?.name) ui.module = name;
  });
}
function removeModule(id) {
  const entry = state.modules.find((module) => module.id === id);
  if (!entry) return;
  const count = state.draft.rows.filter((row) => row.module === entry.name).length;
  const token = state.draft.token;
  const note = count ? "工作版本里的 " + count + " 条关联文言将转为未分配，随后可重新选择模块。" : "该模块当前没有关联文言。";
  modal("删除模块", `<p>${esc(entry.name)}</p><p class="help">${note}</p>`, "删除模块", async () => {
    await write((data) => {
      requireUnchanged(data, token);
      const current = data.modules.find((module) => module.id === id);
      if (!current || current.name !== entry.name) throw new Error("模块已更新，请重新打开后再操作。");
      data.modules = data.modules.filter((module) => module.id !== id);
      if (count) draftChange(data, data.draft.rows.map((row) => row.module === entry.name ? { ...row, module: "" } : row));
      return "删除模块 " + entry.name + (count ? "，" + count + " 条文言转为未分配" : "");
    });
    if (ui.module === entry.name) ui.module = "";
  });
}
function guideView() {
  const lessons = [
    ["查找一条文言", "点击左边的「文言工作台」。在搜索框输入一段文字或 ID，结果会出现在下面。点击结果中的 ID，右边就能看到这条文言。可以用模块下拉框缩小范围。"],
    ["管理模块与责任人", "点击「模块明细」后选择「新增模块」，填写模块名称、相关责任人和仓库路径。以后新增文言时，从功能模块下拉框选择这里的模块。已有模块可编辑或删除。"],
    ["修改译文", "在右侧找到要改的语种，直接改输入框里的字。其他语种在「展开其他 52 个语种」里。改完点「保存修改」，保存的是工作版本。"],
    ["准备或上传 Excel", "点左边的「导入导出」，点「下载空白模板」。在 Excel 打开 Master_DB，从第 2 行开始填，第一行列名和顺序照模板保留。保存后回网页选择文件，看到「校验通过」再点「应用到工作版本」，核对行数后确认。这个操作会替换当前工作版本。"],
    ["发布文言版本", "确认工作版本改对后，点「发布版本」，输入还没用过的版本号，例如 V10.1，再确认。发布后可在「版本管理」点「查看」或「下载 Excel」。"],
    ["把版本给开发分支", "进入「分支交付」，找到开发同事给你的分支名称。先点「切换版本」，选好要交付的版本并保存，再点同一行的「下载 Excel」。"],
    ["修复旧版本", "进入「版本管理」，找到旧版本并点「基于此版编辑」。确认替换当前工作版本后，只改需要修复的文言，再以新编号发布，例如 V9.7.1，最后给对应分支切换版本。"],
    ["下次接着用", "用同一台电脑和同一个浏览器打开原网址。工作版本和发布记录保存在浏览器里，其他人各有自己的数据。需要交接时，下载 Excel 再转交。"],
  ];
  return heading("使用说明", "第一次使用，可以从查找一条文言开始。")
    + `<ol class="guide-steps">${lessons.map(([title,copy]) => `<li class="panel"><h2>${title}</h2><p>${copy}</p></li>`).join("")}</ol>`;
}
const renderers = { work, modules: moduleView, versions: versionView, branches: branchView, transfer: transferView, activity: activityView, guide: guideView };
function render(view = ui.view) {
  ui.view = view;
  document.querySelectorAll("nav button").forEach((button) => {
    if (button.dataset.view === view) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  });
  el("breadcrumb").textContent = tabs[view];
  el("content").innerHTML = renderers[view]();
}
function modal(title, body, submit, callback) {
  el("dialog-title").textContent = title;
  el("dialog-body").innerHTML = body;
  el("dialog-submit").textContent = submit;
  el("dialog-form").onsubmit = async (event) => {
    event.preventDefault();
    try {
      await callback(new FormData(event.currentTarget));
      el("dialog").close();
      render();
    } catch (error) { notice(error.message); }
  };
  el("dialog").showModal();
}
function draftChange(data, rows, base = data.draft.base) {
  registerModules(data, rows);
  data.draft = { base, rows, revision: data.draft.revision + 1, token: crypto.randomUUID() };
}
function requireUnchanged(data, token) {
  if (data.draft.token !== token) throw new Error("工作版本已在另一标签页更新。请重新打开条目后再修改。");
}
function placeholders(text) {
  return (text.match(/%(?:\d+\$)?[sdif]|\{[A-Za-z0-9_]+\}/g) ?? []).sort().join(" ");
}
function validateText(row) {
  for (const code of ["en","ko","de"]) {
    if (row.zh && row[code] && placeholders(row[code]) !== placeholders(row.zh)) throw new Error(languages[code] + "的占位符需要与中文源文一致。");
  }
}
function showPublish() {
  const draft = state.draft;
  const base = versionOf(draft.base)?.rows ?? [];
  const changes = diff({rows:base}, draft);
  modal("发布词库版本", `<p class="help">基于版本 ${esc(draft.base ?? "Excel 导入")} · ${changes.length} 项变更。发布后生成可独立下载的只读快照。</p>
    ${field("版本号",'<input name="version" required placeholder="例如 V10.1 或 V9.7.1">')}`, "发布版本", async (form) => {
    const version = form.get("version").trim().toUpperCase();
    if (!/^V\d+\.\d+(?:\.\d+)?$/.test(version)) throw new Error("版本号格式应类似 V10.1 或 V9.7.1。");
    await write((data) => {
      requireUnchanged(data, draft.token);
      if (versionOf(version,data)) throw new Error("此版本号已发布。");
      if (!data.draft.rows.length) throw new Error("工作版本为空。");
      data.releases.push({ version, parent:draft.base, at:new Date().toISOString(), rows:clone(draft.rows) });
      draftChange(data, clone(draft.rows), version);
      return "发布 " + version + "，基线 " + (draft.base ?? "Excel 导入");
    });
    ui.target = version;
    ui.view = "versions";
    notice("已发布 " + version);
  });
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); notice("已复制"); }
  catch { notice("浏览器无法自动写入剪贴板，请选中文本手动复制。"); }
}
function fork(version) {
  const token = state.draft.token;
  modal("更换工作版本基线", `<p class="help">从 ${esc(version)} 创建工作版本。当前工作版本内容将被替换，已发布版本继续独立保留。</p>`, "创建工作版本", async () => {
    await write((data) => { requireUnchanged(data,token); draftChange(data, clone(versionOf(version,data).rows),version); return "基于 " + version + " 创建工作版本"; });
    ui.view = "work"; ui.row = null; ui.search = ""; ui.module = "";
  });
}
function branchDialog(name) {
  const branch = state.branches.find((item) => item.name === name);
  const extra = branch ? "" : field("分支名称",'<input name="name" maxlength="60" required>') + field("用途",'<input name="note" maxlength="120">');
  modal(branch ? "切换分支绑定版本" : "新建软件分支", extra + field("绑定已发布版本", `<select name="bound">${versionOptions(branch?.bound)}</select>`), "保存绑定", async (form) => {
    const bound = form.get("bound");
    await write((data) => {
      const branchName = name || form.get("name").trim();
      if (!branchName) throw new Error("请输入分支名称。");
      const existing = data.branches.find((item) => item.name === branchName);
      if (!branch && existing) throw new Error("该分支名称已存在。");
      if (existing) existing.bound = bound;
      else data.branches.push({ name:branchName, bound, note:form.get("note").trim() });
      return "分支 " + branchName + " 绑定 " + bound;
    });
  });
}
function importDraft() {
  if (!ui.file) return;
  const file = ui.file;
  const token = state.draft.token;
  modal("应用 Excel 到工作版本", `<p class="help">${esc(file.name)} · ${file.rows.length} 条。应用后将替换当前工作版本内容。</p>`, "应用到工作版本", async () => {
    await write((data) => { requireUnchanged(data,token); draftChange(data,file.rows,null); return "导入 " + file.rows.length + " 条文言到工作版本"; });
    ui.file = null; ui.view = "work"; ui.row = null; ui.module = ""; ui.search = "";
  });
}
const commands = {
  "add-module"() { editModule(); },
  "edit-module": editModule,
  "remove-module": removeModule,
  "page-prev"() { ui.page--; el("work-table").innerHTML = workTable(); },
  "page-next"() { ui.page++; el("work-table").innerHTML = workTable(); },
  template() { downloadWorkbook({version:"文言表模板",rows:[]}); },
  "export-draft"() { downloadWorkbook({version:"文言工作版本",rows:state.draft.rows}); },
  pick(key) { ui.row = key; render(); el("edit-row")?.querySelector("textarea")?.focus({preventScroll:true}); },
  add() {
    const token = state.draft.token;
    modal("新增文言", field("文言 ID",'<input name="id" required maxlength="100">') + field("功能模块", modulePicker()) + field("中文源文",'<textarea name="zh" rows="2" required></textarea>'), "新增", async (form) => {
      const row = { ...emptyLanguages(), key:crypto.randomUUID(), id:form.get("id").trim(), module:"", zh:form.get("zh").trim(), en:"",ko:"",de:"" };
      if (!row.id || !row.zh) throw new Error("请填写 ID 和中文源文。");
      await write((data) => { requireUnchanged(data,token); row.module = resolveModule(data, form.get("module")); draftChange(data,[...data.draft.rows,row]); return "新增 " + row.id + " · " + row.module; });
      ui.row=row.key; ui.search=""; ui.module="";
    });
  },
  remove(key) {
    const token = state.draft.token;
    const row = state.draft.rows.find((item) => item.key === key);
    modal("删除工作版本文言", `<p>${esc(row.id)} · ${esc(row.module)}</p>`, "删除", async () => {
      await write((data) => { requireUnchanged(data,token); draftChange(data,data.draft.rows.filter((item) => item.key !== key)); return "删除工作版本文言 " + row.id; });
      ui.row=null;
    });
  },
  "copy-one"(key) { copy(state.draft.rows.find((row) => row.key === key)[ui.lang]); },
  "copy-list"() { copy(filteredRows().map((row) => [row.id,row.zh,row[ui.lang]].join("\t")).join("\n")); },
  publish: showPublish, fork, bind: branchDialog, "new-branch"() { branchDialog(); }, import: importDraft,
  "view-version"(version) {
    const release = versionOf(version);
    const rows = release.rows.map((row) => `<tr><td><strong>${esc(row.id)}</strong><small>${esc(row.module)}</small></td><td>${esc(row.zh)}</td><td>${esc(row[ui.lang])}</td></tr>`).join("");
    modal("版本快照 " + version, table(["文言 ID", "中文源文", languages[ui.lang]], rows), "下载 Excel", () => downloadWorkbook(release));
  },
  export(version) { downloadWorkbook(versionOf(version)); },
  "export-selected"() { downloadWorkbook(versionOf(el("export-version").value)); },
  "branch-export"(name) { const branch = state.branches.find((entry) => entry.name === name); downloadWorkbook(versionOf(branch.bound),name); },
};

document.querySelector("nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button && state) render(button.dataset.view);
});
el("content").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (button) {
    try { commands[button.dataset.action](button.dataset.id); }
    catch (error) { notice(error.message); }
  }
});
el("content").addEventListener("input", (event) => {
  if (event.target.id === "query") { ui.search = event.target.value; ui.page = 0; el("work-table").innerHTML = workTable(); }
});
el("content").addEventListener("change", async (event) => {
  const { id, value } = event.target;
  if (["module","language","base","target"].includes(id)) {
    ui[id === "language" ? "lang" : id] = value;
    if (id === "module") ui.page = 0;
    render();
  } else if (id === "import-file") {
    const file = event.target.files[0];
    const info = el("import-info"), apply = el("apply-import");
    ui.file = null;
    apply.disabled = true;
    if (!file) return;
    info.textContent = "正在读取…";
    try {
      const rows = await readDemoWorkbook(file);
      if (event.target.files[0] !== file || !info.isConnected) return;
      ui.file = {name:file.name, rows};
      info.textContent = "校验通过 · " + rows.length + " 条。";
      apply.disabled = false;
    } catch (error) { if (info.isConnected && event.target.files[0] === file) info.textContent = error.message; }
  }
});
el("content").addEventListener("submit",async (event) => {
  if (event.target.id !== "edit-row") return;
  event.preventDefault();
  const form = new FormData(event.target);
  try {
    await write((data) => {
      requireUnchanged(data,event.target.dataset.token);
      const row = data.draft.rows.find((item) => item.key === form.get("key"));
      const original = clone(row);
      row.module = resolveModule(data, form.get("module"), true);
      for (const code of Object.keys(languages)) row[code] = form.get(code) ?? "";
      if (row.zh) validateText({ zh: row.zh, ...Object.fromEntries(["en","ko","de"].filter((code) => row.zh !== original.zh || row[code] !== original[code]).map((code) => [code, row[code]])) });
      const updates = ["module", ...Object.keys(languages)].filter((code)=>original[code]!==row[code]);
      if (!updates.length) return;
      draftChange(data,data.draft.rows);
      return "编辑 " + row.id + " · " + row.module + "\n" + updates.map((code)=>(languages[code] ?? "功能模块")+"  "+original[code]+" → "+row[code]).join("\n");
    });
    render();
    notice("已保存");
  } catch (error) { notice(error.message); }
});
el("dialog").querySelectorAll(".close,.cancel").forEach((button) => button.onclick = () => el("dialog").close());
(async () => {
  try {
    db = await openStorage();
    await write(() => {});
    render();
  } catch (error) {
    el("content").textContent = "无法加载工作区。请使用允许本机存储的浏览器。";
    notice(error.message);
  }
})();
