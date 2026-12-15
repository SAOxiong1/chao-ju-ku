(function () {
  "use strict";
  var D = window.CHAO_DATA;
  var FAV_KEY = "chao-ju-ku:favorites";
  var ITEMS_KEY = "chao-ju-ku:my-items";
  var AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|flac)(\?.*)?$/i;

  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

  var favorites = new Set(load(FAV_KEY, []));
  var myItems = load(ITEMS_KEY, []); // {id,title,url,kind,category,note,createdAt}
  var tab = "direct"; // 直接听为默认首屏
  var query = "";
  var showAdd = false;
  var opened = new Set(); // direct ids with iframe loaded
  var editingId = null;
  var confirmDeleteId = null;

  var TABS = [
    { key: "direct", label: "直接听" },
    { key: "mine", label: "我的收纳" },
    { key: "favorites", label: "我的收藏" },
    { key: "albums", label: "平台入口·需跳" },
    { key: "plays", label: "经典剧目" }
  ];
  // 国内可直听（B站）排前面，国外源排后面并标注。
  function isDomestic(d) { return d.sourceLabel === "Bilibili"; }
  var DIRECT_SECTIONS = [
    { title: "国内可直听 · B站全剧", domestic: true, group: "全剧视频" },
    { title: "国内可直听 · B站选段/唱段", domestic: true, group: "选段/唱段" },
    { title: "国外源 · 老唱片 MP3（国内网络可能打不开）", domestic: false, group: "老唱片 MP3" },
    { title: "国外源 · 全剧视频（国内网络可能打不开）", domestic: false, group: "全剧视频" },
    { title: "国外源 · 选段/唱段（国内网络可能打不开）", domestic: false, group: "选段/唱段" }
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function formatPlays(n) {
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, "") + " 万";
    return String(n);
  }
  function match() {
    if (!query) return true;
    for (var i = 0; i < arguments.length; i++) {
      var t = arguments[i];
      if (t && String(t).toLowerCase().indexOf(query) !== -1) return true;
    }
    return false;
  }
  function notice(msg) {
    var el = document.getElementById("notice");
    el.textContent = msg; el.hidden = !msg;
  }
  function favBtn(key, label) {
    var active = favorites.has(key);
    return '<button type="button" class="fav" data-fav="' + esc(key) + '" aria-pressed="' + active +
      '" aria-label="' + (active ? "取消收藏" : "收藏") + esc(label) + '">' + (active ? "♥" : "♡") + "</button>";
  }

  function directCard(d) {
    var badge = isDomestic(d) ? "国内可直听 · B站" : "国外源 · 国内网络可能打不开";
    var player;
    if (d.kind === "mp3") {
      player = '<audio controls preload="none" src="' + esc(d.playUrl) + '" aria-label="播放「' + esc(d.title) + '」"></audio>';
    } else if (opened.has(d.id)) {
      player = '<iframe class="player' + (d.kind === "bandcamp" ? " bandcamp" : "") + '" src="' + esc(d.playUrl) +
        '" title="播放「' + esc(d.title) + '」" loading="lazy" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    } else {
      player = '<button type="button" class="btn-play" data-open="' + esc(d.id) + '" aria-label="在页内播放「' + esc(d.title) + '」">▶ 点开就在这里' +
        (d.kind === "video" ? "看" : "听") + "</button>";
    }
    return '<li class="card"><div class="card-top"><span class="badge ' + (isDomestic(d) ? "badge-accent" : "badge-soft") + '">' + badge + "</span>" +
      favBtn("direct:" + d.id, "「" + d.title + "」") + "</div>" +
      "<h4>" + esc(d.title) + '</h4><p class="meta">' + esc(d.meta) + '</p><p class="desc">' + esc(d.desc) + "</p>" +
      '<div class="play-area">' + player + "</div>" +
      '<p class="source">来源：<a href="' + esc(d.sourceUrl) + '" target="_blank" rel="noreferrer">' + esc(d.sourceLabel) +
      "</a>（免费流播，不下载转存）</p></li>";
  }

  function albumCard(a) {
    var meta = a.category + " · " + (a.episodes ? a.episodes + " 集/首" : "集数待核") + " · " +
      (a.plays != null ? "播放 " + formatPlays(a.plays) : "热度待核");
    var links;
    if (a.links.length) {
      links = '<div class="links"><p class="jump-label">需跳平台收听</p>' + a.links.map(function (l) {
        return '<a class="btn-play" href="' + esc(l.url) + '" target="_blank" rel="noreferrer" aria-label="' +
          esc(l.label) + "「" + esc(a.title) + "」\">▶ " + esc(l.label) + " ↗</a>";
      }).join("") + "</div>";
    } else {
      links = '<p class="no-link">平台入口待核，先记在目录里</p>';
    }
    return '<li class="card"><div class="card-top"><span class="badge badge-soft">' + esc(meta) + "</span>" +
      favBtn("album:" + a.id, "专辑「" + a.title + "」") + "</div>" +
      "<h4>" + esc(a.title) + '</h4><p class="desc">' + esc(a.desc) + "</p>" + links + "</li>";
  }

  function playRow(p) {
    return '<li class="card"><div class="play-row"><span class="play-seal" aria-hidden="true">' + esc(p.title.slice(0, 1)) + "</span>" +
      '<div class="play-main"><div class="play-head"><h4>《' + esc(p.title) + "》" +
      (p.alias ? '<span class="alias">（' + esc(p.alias) + "）</span>" : "") +
      '<span class="play-meta">' + esc(p.genre) + " · " + esc(p.form) + " · " + esc(p.basis) + "</span></h4>" +
      favBtn("play:" + p.title, "剧目「" + p.title + "」") + "</div>" +
      '<p class="desc">' + esc(p.synopsis) + "</p>" +
      '<button type="button" class="btn-ghost" data-copy="' + esc(p.title) + '" aria-label="复制「潮剧 ' + esc(p.title) + '」去喜马拉雅搜索">⧉ 复制剧名去搜</button>' +
      "</div></div></li>";
  }

  function myItemCard(i) {
    var kindLabel = i.kind === "audio" ? "MP3 链接" : "链接";
    var head = '<div class="card-top"><span class="badge badge-soft">' + kindLabel + " · " + esc(i.category) + "</span>" +
      favBtn("user:" + i.id, "「" + i.title + "」") + "</div>";
    if (editingId === i.id) {
      return '<li class="card">' + head +
        '<form data-edit-form="' + i.id + '">' +
        '<label>名称<input name="title" aria-label="名称" maxlength="120" value="' + esc(i.title) + '"></label>' +
        '<label>分类<input name="category" aria-label="分类" maxlength="40" value="' + esc(i.category) + '"></label>' +
        '<label>备注<input name="note" aria-label="备注" maxlength="500" value="' + esc(i.note) + '"></label>' +
        '<p class="form-error" data-edit-error hidden></p>' +
        '<div class="row-actions"><button type="submit" class="btn-danger">保存</button>' +
        '<button type="button" class="btn-small" data-edit-cancel>取消</button></div></form></li>';
    }
    var play = i.kind === "audio"
      ? '<audio controls preload="none" src="' + esc(i.url) + '" aria-label="播放「' + esc(i.title) + '」" style="margin-top:.75rem"></audio>'
      : '<a class="btn-play" style="margin-top:.75rem" href="' + esc(i.url) + '" target="_blank" rel="noreferrer" aria-label="打开链接「' + esc(i.title) + '」">▶ 打开收听 ↗</a>';
    var del = confirmDeleteId === i.id
      ? '<button type="button" class="btn-danger" data-delete-confirm="' + i.id + '" aria-label="确认删除「' + esc(i.title) + '」">确认删除</button>' +
        '<button type="button" class="btn-small" data-delete-cancel>不删了</button>'
      : '<button type="button" class="btn-small" data-delete="' + i.id + '" aria-label="删除「' + esc(i.title) + '」">删除</button>';
    return '<li class="card">' + head + "<h4>" + esc(i.title) + "</h4>" +
      (i.note ? '<p class="desc">' + esc(i.note) + "</p>" : "") + play +
      '<div class="row-actions"><button type="button" class="btn-small" data-edit="' + i.id + '" aria-label="编辑「' + esc(i.title) + '」">编辑</button>' +
      del + '<span class="when">' + esc(new Date(i.createdAt).toLocaleDateString("zh-CN")) + " 收纳</span></div></li>";
  }

  function sectionTitle(icon, title, hint) {
    return '<div class="section-title"><h2><span class="ico" aria-hidden="true">' + icon + "</span> " + esc(title) + "</h2>" +
      (hint ? "<p>" + esc(hint) + "</p>" : "") + '<span class="rule" aria-hidden="true"></span></div>';
  }
  function groupTitle(title, count) {
    return '<div class="group" id="g-' + esc(title) + '"><h3>' + esc(title) + "<span>" + count + " 个</span></h3>";
  }
  function chips(cats) {
    if (cats.length < 2) return "";
    return '<div class="chips" aria-label="跳到分类">' + cats.map(function (c) {
      return '<a href="#g-' + esc(c) + '" aria-label="跳到分类「' + esc(c) + '」">' + esc(c) + "</a>";
    }).join("") + "</div>";
  }
  function empty(text) { return '<p class="empty">' + esc(text) + "</p>"; }

  function addPanel() {
    if (!showAdd) return "";
    return '<form class="add-panel" id="add-form">' +
      '<p class="note-box" style="margin-top:0">GitHub 版支持粘贴链接收纳（专辑页，或以 .mp3 结尾的音频直链，页内直接听）；上传自己的 MP3 文件暂不支持，请回 Muse 潮剧空间使用。收纳保存在本浏览器 localStorage。</p>' +
      '<label>链接（专辑页，或以 .mp3 结尾的音频直链）<input name="url" aria-label="链接" maxlength="2000" placeholder="https://…"></label>' +
      '<div class="add-grid"><label>名称<input name="title" aria-label="名称" maxlength="120" placeholder="如：荔镜记 全剧"></label>' +
      '<label>分类<input name="category" aria-label="分类" maxlength="40" value="我的收纳"></label></div>' +
      '<label>备注（可选）<input name="note" aria-label="备注" maxlength="500" placeholder="如：阿嬷最爱听这一段"></label>' +
      '<p class="form-error" id="add-error" hidden></p>' +
      '<button type="submit" class="btn-play" style="margin-top:1rem">收进潮剧库</button>' +
      '<p class="hint">只收纳你自己的链接；平台专辑请用上方入口去原平台听。</p></form>';
  }

  function render() {
    var domesticCount = D.DIRECT_ITEMS.filter(isDomestic).length;
    document.getElementById("intro").textContent =
      D.DIRECT_ITEMS.length + " 条直接听，其中 " + domesticCount + " 条是 B站国内可直听，点开就在这里播，不跳别的 App；" +
      "另有 " + (D.DIRECT_ITEMS.length - domesticCount) + " 条国外源（老唱片馆藏等），已标注，国内网络可能打不开。" +
      "为什么之前大部分不能在网页里听？喜马拉雅、汽水这些平台不提供官方嵌入播放器，音频在它们自己的版权库里，" +
      "只能跳回原平台听；能合法嵌进网页播的主要是 B站、YouTube 的官方播放器和馆藏免费流播。" +
      "这次把 B站直听补到 " + domesticCount + " 条并放在首屏，平台目录降到后面的「平台入口·需跳」页签。目录核实于 " + D.CATALOG_DATE + "。";

    document.getElementById("tabs").innerHTML = TABS.map(function (t) {
      var extra = t.key === "direct" ? " " + D.DIRECT_ITEMS.length
        : t.key === "favorites" && favorites.size ? " " + favorites.size
        : t.key === "mine" && myItems.length ? " " + myItems.length : "";
      return '<button type="button" data-tab="' + t.key + '" aria-pressed="' + (tab === t.key) + '">' + t.label + extra + "</button>";
    }).join("");

    var direct = D.DIRECT_ITEMS.filter(function (d) { return match(d.title, d.group, d.desc, d.sourceLabel); });
    var albums = D.ALBUMS.filter(function (a) { return match(a.title, a.category, a.desc); });
    var plays = D.PLAYS.filter(function (p) { return match(p.title, p.alias, p.genre, p.form, p.basis, p.synopsis); });
    var mine = myItems.filter(function (i) { return match(i.title, i.category, i.note); });
    var html = "";

    if (query || tab === "direct") {
      html += '<section aria-label="直接听">' + sectionTitle("▶", "直接听 · " + D.DIRECT_ITEMS.length + " 条", "国内可直听在前，国外源在后；组内按播放量排");
      if (!direct.length) html += empty("直接听里没有搜到这一项，换个词试试。");
      else DIRECT_SECTIONS.forEach(function (sec) {
        var items = direct.filter(function (d) { return d.group === sec.group && isDomestic(d) === sec.domestic; })
          .sort(function (a, b) { return (b.plays || -1) - (a.plays || -1); });
        if (!items.length) return;
        html += groupTitle(sec.title, items.length) + '<ul class="grid">' + items.map(directCard).join("") + "</ul></div>";
      });
      html += '<p class="intro">直听会继续往里补，优先补国内可播的 B站版。喜马拉雅等平台专辑在「平台入口·需跳」页签里，标了需跳平台，不和直接听混排；你自己的链接点右上角「收纳」放进来，也能直接听。</p></section>';
    }

    if (query || tab === "albums") {
      html += '<section aria-label="平台入口">' + sectionTitle("◎", "平台入口", "需跳平台收听；按分类分组，组内按播放量从高到低");
      if (!albums.length) html += empty("没有搜到这样的专辑，换个词试试。");
      else {
        html += chips(D.ALBUM_CATEGORIES.filter(function (c) { return albums.some(function (a) { return a.category === c; }); }));
        D.ALBUM_CATEGORIES.forEach(function (cat) {
          var group = albums.filter(function (a) { return a.category === cat; });
          if (!group.length) return;
          html += groupTitle(cat, group.length) + '<ul class="grid cols3">' + group.map(albumCard).join("") + "</ul></div>";
        });
      }
      html += "</section>";
    }

    if (query || tab === "plays") {
      html += '<section aria-label="经典剧目索引">' + sectionTitle("☰", "经典剧目", "按题材分组，组内按经典知名度排；复制剧名去喜马拉雅搜单集");
      if (!plays.length) html += empty("没有搜到这部剧，换个词试试。");
      else {
        html += chips(D.PLAY_GENRES.filter(function (g) { return plays.some(function (p) { return p.genre === g; }); }));
        D.PLAY_GENRES.forEach(function (genre) {
          var group = plays.filter(function (p) { return p.genre === genre; });
          if (!group.length) return;
          html += groupTitle(genre, group.length) + '<ul class="grid">' + group.map(playRow).join("") + "</ul></div>";
        });
      }
      html += "</section>";
    }

    if (!query && tab === "favorites") {
      var fd = direct.filter(function (d) { return favorites.has("direct:" + d.id); });
      var fa = albums.filter(function (a) { return favorites.has("album:" + a.id); });
      var fp = plays.filter(function (p) { return favorites.has("play:" + p.title); });
      var fm = mine.filter(function (i) { return favorites.has("user:" + i.id); });
      html += '<section aria-label="我的收藏">' + sectionTitle("♥", "我的收藏", favorites.size ? "共 " + favorites.size + " 项（保存在本浏览器）" : "");
      if (!(fd.length + fa.length + fp.length + fm.length)) {
        html += empty(query ? "收藏里没有搜到这一项。" : "还没收藏。点专辑或剧目旁边的爱心，就收进这里。");
      } else {
        if (fd.length) html += '<ul class="grid">' + fd.map(directCard).join("") + "</ul>";
        if (fa.length) html += '<ul class="grid cols3">' + fa.map(albumCard).join("") + "</ul>";
        if (fp.length) html += '<ul class="grid">' + fp.map(playRow).join("") + "</ul>";
        if (fm.length) html += '<ul class="grid">' + fm.map(myItemCard).join("") + "</ul>";
      }
      html += "</section>";
    }

    if (query || tab === "mine") {
      html += '<section aria-label="我的收纳">' + sectionTitle("♪", "我的收纳", "自己的链接，在这里直接听（保存在本浏览器）") + addPanel();
      if (!mine.length) html += empty(query ? "我的收纳里没有搜到这一项。" : "还没有自己的收纳。点右上角「收纳」，把链接放进来。");
      else html += '<ul class="grid">' + mine.map(myItemCard).join("") + "</ul>";
      html += "</section>";
    }

    document.getElementById("content").innerHTML = html;
    bindAddForm();
  }

  function bindAddForm() {
    var form = document.getElementById("add-form");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var err = document.getElementById("add-error");
      var title = form.elements.namedItem("title").value.trim(), urlRaw = form.elements.namedItem("url").value.trim();
      function fail(msg) { err.textContent = msg; err.hidden = false; }
      if (!title) return fail("请填写名称。");
      if (!urlRaw) return fail("请粘贴链接。");
      var url;
      try { url = new URL(urlRaw); } catch (ex) { return fail("链接格式不对，请粘贴完整的网址（以 http:// 或 https:// 开头）。"); }
      if (url.protocol !== "http:" && url.protocol !== "https:") return fail("只支持 http:// 或 https:// 开头的链接。");
      myItems.unshift({
        id: Date.now(), title: title, url: url.toString(),
        kind: AUDIO_EXT.test(url.pathname) ? "audio" : "link",
        category: form.elements.namedItem("category").value.trim() || "我的收纳",
        note: form.elements.namedItem("note").value.trim(), createdAt: new Date().toISOString()
      });
      save(ITEMS_KEY, myItems);
      showAdd = false;
      notice("已收进「我的收纳」（保存在本浏览器）。");
      render();
    });
  }

  document.getElementById("search").addEventListener("input", function (e) {
    query = e.target.value.trim().toLowerCase();
    document.getElementById("clear-search").hidden = !e.target.value;
    render();
  });
  document.getElementById("clear-search").addEventListener("click", function () {
    var s = document.getElementById("search"); s.value = ""; query = ""; this.hidden = true; render(); s.focus();
  });
  document.getElementById("add-btn").addEventListener("click", function () {
    showAdd = !showAdd; tab = "mine"; render();
    if (showAdd) { var f = document.getElementById("add-form"); if (f) f.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-tab],[data-fav],[data-open],[data-copy],[data-edit],[data-edit-cancel],[data-delete],[data-delete-confirm],[data-delete-cancel]");
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
    if (t.dataset.fav) {
      var key = t.dataset.fav;
      if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
      save(FAV_KEY, Array.from(favorites)); render(); return;
    }
    if (t.dataset.open) { opened.add(t.dataset.open); render(); return; }
    if (t.dataset.copy) {
      var title = t.dataset.copy;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText("潮剧 " + title).then(function () {
          notice("已复制「潮剧 " + title + "」，去喜马拉雅粘贴搜索就能找到。");
        }, function () { notice("复制没成功，请手动在喜马拉雅搜索「潮剧 " + title + "」。"); });
      } else notice("复制没成功，请手动在喜马拉雅搜索「潮剧 " + title + "」。");
      return;
    }
    if (t.dataset.edit) { editingId = Number(t.dataset.edit); render(); return; }
    if (t.hasAttribute("data-edit-cancel")) { editingId = null; render(); return; }
    if (t.dataset.delete) { confirmDeleteId = Number(t.dataset.delete); render(); return; }
    if (t.hasAttribute("data-delete-cancel")) { confirmDeleteId = null; render(); return; }
    if (t.dataset.deleteConfirm) {
      var id = Number(t.dataset.deleteConfirm);
      var item = myItems.find(function (i) { return i.id === id; });
      myItems = myItems.filter(function (i) { return i.id !== id; });
      favorites.delete("user:" + id);
      save(ITEMS_KEY, myItems); save(FAV_KEY, Array.from(favorites));
      confirmDeleteId = null;
      notice(item ? "已删除「" + item.title + "」。" : "已删除。");
      render();
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target.closest("[data-edit-form]");
    if (!form) return;
    e.preventDefault();
    var id = Number(form.dataset.editForm);
    var title = form.elements.namedItem("title").value.trim();
    if (!title) {
      var err = form.querySelector("[data-edit-error]");
      err.textContent = "名称不能为空，填一个名字再保存。"; err.hidden = false; return;
    }
    myItems = myItems.map(function (i) {
      return i.id === id ? Object.assign({}, i, {
        title: title, category: form.elements.namedItem("category").value.trim() || "我的收纳", note: form.elements.namedItem("note").value.trim()
      }) : i;
    });
    save(ITEMS_KEY, myItems);
    editingId = null;
    notice("已保存修改。");
    render();
  });

  render();
})();
