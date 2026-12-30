/**
 * 局域网遥控台网页（单文件，APK 内嵌，由 core/lan 的 HTTP 服务原样吐出）
 * 纯原生 JS + 内联 CSS，无外部依赖（局域网环境不依赖外网 CDN）
 * 注意：本文件是 TS 模板字符串，内嵌代码里**不能出现反引号与美元大括号**，故页面脚本全用单引号 + 字符串拼接
 */
export const LAN_WEBUI_HTML: string = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0f1218">
<title>MusicFree 遥控台</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#0f1218;color:#e8ecf3;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%;touch-action:manipulation}
header{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:rgba(15,18,24,.92);border-bottom:1px solid #1f2633;backdrop-filter:blur(8px)}
.brand{font-weight:700;font-size:17px}
.conn{font-size:12px;color:#8b96a8}
.conn.ok{color:#4ade80}
.conn.bad{color:#f87171}
main{max-width:760px;margin:0 auto;padding:14px 14px 90px}
.card{background:#161b24;border:1px solid #222b3a;border-radius:14px;padding:14px}
.nowrow{display:flex;gap:12px;align-items:center}
.cover{width:64px;height:64px;flex:0 0 64px;border-radius:10px;background:#1f2735;display:flex;align-items:center;justify-content:center;overflow:hidden}
.cover img{width:100%;height:100%;object-fit:cover;display:none}
.cover .ph{font-size:26px;color:#4b576b}
.meta{min-width:0;flex:1}
.title{font-size:17px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{font-size:12.5px;color:#8b96a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}
.badge{display:inline-block;margin-top:5px;font-size:11px;padding:1px 7px;border-radius:99px;background:#233049;color:#9db7e8}
.seekwrap{display:flex;align-items:center;gap:8px;margin-top:12px}
.t{font-size:11.5px;color:#8b96a8;font-variant-numeric:tabular-nums;min-width:34px;text-align:center}
input[type=range]{-webkit-appearance:none;appearance:none;height:22px;background:transparent;flex:1;min-width:0}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:99px;background:#2b3446}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;margin-top:-6px;border-radius:50%;background:#5b8cff;border:0}
input[type=range]::-moz-range-track{height:4px;border-radius:99px;background:#2b3446}
input[type=range]::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#5b8cff;border:0}
.controls{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:10px}
.ctl{background:#1e2634;color:#e8ecf3;border:1px solid #2b3446;border-radius:10px;height:42px;min-width:46px;padding:0 10px;font-size:17px;cursor:pointer}
.ctl:active{background:#28324a}
.ctl.sm{font-size:12px;height:38px;min-width:56px}
.ctl.main{width:60px;height:52px;font-size:22px;background:#2b4f9e;border-color:#3b6ad4}
.ctl.main:active{background:#3b6ad4}
.volrow{display:flex;align-items:center;gap:8px;margin-top:8px}
.tabs{display:flex;gap:8px;margin:14px 0 10px}
.tabs button{flex:1;height:38px;border-radius:10px;border:1px solid #222b3a;background:#141922;color:#9fb0c8;font-size:14px;cursor:pointer}
.tabs button.on{background:#233049;color:#fff;border-color:#35507f}
.tab{display:none}
.tab.on{display:block}
.searchbar{display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.searchrow{display:flex;gap:8px}
.searchrow select{flex:1;min-width:0}
.install{display:flex;gap:8px;margin-bottom:8px}
select,input[type=text],input[type=search]{height:40px;border-radius:10px;border:1px solid #2b3446;background:#121822;color:#e8ecf3;padding:0 10px;font-size:16px;min-width:0;-webkit-appearance:none;appearance:none;user-select:text;-webkit-user-select:text}
input[type=text],input[type=search]{flex:1;cursor:text}
.searchbar input[type=text]{width:100%;flex:none;height:44px}
.searchbar button,.searchrow button,.install button{height:40px;padding:0 14px;border-radius:10px;border:0;background:#2b4f9e;color:#fff;font-size:14px;cursor:pointer;flex:0 0 auto}
.msg{font-size:12px;color:#8b96a8;min-height:16px}
.list{margin-top:6px;display:flex;flex-direction:column;gap:2px}
.row{display:flex;align-items:center;gap:10px;padding:8px 6px;border-radius:10px;cursor:pointer}
.row:active{background:#1c2432}
.row.cur{background:#1c2941}
.row .num{width:26px;text-align:center;color:#5d6b82;font-size:12px;flex:0 0 26px}
.grow{flex:1;min-width:0}
.t1{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t2{font-size:12px;color:#8b96a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.thumb{width:42px;height:42px;flex:0 0 42px;border-radius:8px;object-fit:cover;background:#1f2735}
.thumb.ph{display:flex;align-items:center;justify-content:center;color:#4b576b}
.grouphead{margin:14px 0 4px;font-size:12px;color:#7f8ea6;letter-spacing:.02em}
.mini{background:#1e2634;border:1px solid #2b3446;border-radius:8px;color:#c9d3e3;font-size:12px;height:30px;min-width:34px;padding:0 8px;cursor:pointer;flex:0 0 auto}
.mini.danger{color:#f8a1a1;border-color:#5a2f2f}
.mini:active{background:#28324a}
.chev{color:#5d6b82;font-size:18px}
.plhead{margin-bottom:6px}
.backbtn{height:36px;padding:0 12px;font-size:13px;border-radius:10px}
.pltitle{font-size:16px;font-weight:600;margin:6px 2px 2px}
.plactions{display:flex;gap:8px;flex-wrap:wrap;margin:6px 2px 6px}
.chk{width:22px;height:22px;flex:0 0 22px;border-radius:6px;border:1px solid #3a4760;background:#1e2634;color:#fff;font-size:13px;display:flex;align-items:center;justify-content:center}
.chk.on{background:#2b6be6;border-color:#2b6be6}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.55);display:none;align-items:flex-end;justify-content:center;z-index:8}
.modal.show{display:flex}
.sheet{background:#161b24;border:1px solid #222b3a;border-radius:16px 16px 0 0;width:100%;max-width:760px;max-height:72vh;overflow:auto;padding:14px 14px 22px}
.empty{color:#5d6b82;font-size:13px;padding:18px 4px;text-align:center}
.btwn{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dlgbtns{display:flex;gap:10px;justify-content:flex-end;margin-top:4px}
.dlgbtns button{height:38px;padding:0 18px;border-radius:10px;border:0;background:#2b4f9e;color:#fff;font-size:14px;cursor:pointer}
.dlgbtns button.ghost{background:#1e2634;color:#c9d3e3;border:1px solid #2b3446}
#dlgInput,#impUrl,#impPlugin{width:100%;margin-bottom:10px}
.prow{display:flex;align-items:center;gap:6px;padding:9px 6px;border-radius:10px}
.prow .v{color:#9db7e8;font-size:11px}
.loglist{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.logitem{font-size:12px;line-height:1.4;background:#131a24;border:1px solid #1f2836;border-radius:8px;padding:6px 8px;word-break:break-all;white-space:pre-wrap}
.logitem .lt{color:#6b7a92;margin-right:6px}
.logitem.warn{border-color:#5b4a22}
.logitem.error{border-color:#5a2f2f;color:#f8c9c9}
.logtag{display:inline-block;font-size:11px;padding:0 5px;border-radius:6px;background:#233049;color:#9db7e8;margin-right:5px}
.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%) translateY(20px);opacity:0;transition:all .2s;background:#233049;color:#fff;padding:9px 16px;border-radius:99px;font-size:13px;max-width:88vw;text-align:center;pointer-events:none;z-index:9}
.toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
.hright{display:flex;align-items:center;gap:8px}
body.light{background:#f2f5fa;color:#1b2433}
body.light header{background:rgba(255,255,255,.95);border-bottom-color:#e0e6ef}
body.light .conn{color:#5f6d84}
body.light .conn.ok{color:#1b9c4a}
body.light .conn.bad{color:#d64545}
body.light .card{background:#fff;border-color:#e0e6ef}
body.light .cover{background:#e8edf5}
body.light .cover .ph{color:#9aa8bd}
body.light .sub,body.light .t,body.light .msg,body.light .t2{color:#5f6d84}
body.light .badge{background:#e3ecfb;color:#2e5ba8}
body.light input[type=range]::-webkit-slider-runnable-track{background:#d5dce8}
body.light input[type=range]::-moz-range-track{background:#d5dce8}
body.light .ctl{background:#eef2f8;color:#1b2433;border-color:#d5dce8}
body.light .ctl:active{background:#e2e8f2}
body.light .ctl.main{background:#2b6be6;color:#fff;border-color:#2b6be6}
body.light .tabs button{background:#e9eef6;border-color:#dbe2ee;color:#4a5872}
body.light .tabs button.on{background:#2b6be6;color:#fff;border-color:#2b6be6}
body.light select,body.light input[type=text],body.light input[type=search]{background:#fff;border-color:#d5dce8;color:#1b2433}
body.light .row:active{background:#eef2f8}
body.light .row.cur{background:#dde8fb}
body.light .row .num{color:#8794a8}
body.light .thumb{background:#e8edf5}
body.light .thumb.ph{color:#9aa8bd}
body.light .grouphead{color:#6b7a92}
body.light .mini{background:#eef2f8;border-color:#d5dce8;color:#33415a}
body.light .mini:active{background:#e2e8f2}
body.light .mini.danger{color:#c0392b;border-color:#efc2bb}
body.light .chev{color:#8794a8}
body.light .chk{background:#fff;border-color:#c9d2e0;color:#1b2433}
body.light .chk.on{background:#2b6be6;border-color:#2b6be6;color:#fff}
body.light .modal{background:rgba(20,30,50,.35)}
body.light .sheet{background:#fff;border-color:#e0e6ef}
body.light .empty{color:#8794a8}
body.light .dlgbtns button.ghost{background:#eef2f8;color:#33415a;border-color:#d5dce8}
body.light .logitem{background:#fff;border-color:#e0e6ef}
body.light .logitem .lt{color:#7b889d}
body.light .logitem.warn{border-color:#e3c27a}
body.light .logitem.error{border-color:#e5a7a1;color:#b3261e}
body.light .logtag{background:#e3ecfb;color:#2e5ba8}
body.light .prow .v{color:#2e5ba8}
body.light .toast{background:#243049;color:#fff}
</style>
</head>
<body>
<header>
  <div class="brand">♪ MusicFree 遥控台</div>
  <div class="hright">
    <button id="btnTheme" class="mini" title="切换白底 / 深色">☀ 白底</button>
    <div id="conn" class="conn">连接中…</div>
  </div>
</header>
<main>
  <section class="card now">
    <div class="nowrow">
      <div class="cover"><img id="cover" alt=""><span class="ph" id="coverPh">♪</span></div>
      <div class="meta">
        <div id="title" class="title">未在播放</div>
        <div id="artist" class="sub">在下方搜索点歌</div>
        <span id="src" class="badge" style="display:none"></span>
      </div>
    </div>
    <div class="seekwrap">
      <span id="pos" class="t">0:00</span>
      <input id="seek" type="range" min="0" max="1000" step="1" value="0">
      <span id="dur" class="t">0:00</span>
    </div>
    <div class="controls">
      <button id="btnRepeat" class="ctl sm" title="循环模式">列表</button>
      <button id="btnPrev" class="ctl" title="上一首">⏮</button>
      <button id="btnPlay" class="ctl main" title="播放/暂停">▶</button>
      <button id="btnNext" class="ctl" title="下一首">⏭</button>
      <button id="btnRate" class="ctl sm" title="倍速">1x</button>
    </div>
    <div class="volrow">
      <span class="t">媒体音量</span>
      <input id="vol" type="range" min="0" max="100" step="1" value="100">
    </div>
  </section>

  <nav class="tabs">
    <button data-tab="search" class="on">搜索</button>
    <button data-tab="toplists">榜单</button>
    <button data-tab="queue">队列</button>
    <button data-tab="playlists">歌单</button>
    <button data-tab="plugins">插件</button>
    <button data-tab="logs">日志</button>
  </nav>

  <section id="tab-search" class="tab on">
    <div class="searchbar">
      <input id="q" type="text" inputmode="search" enterkeyhint="search" placeholder="歌名 / 歌手" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
      <div class="searchrow">
        <select id="pluginSel"><option value="*">全部插件</option></select>
        <button id="btnSearch">搜索</button>
      </div>
    </div>
    <div id="searchMsg" class="msg"></div>
    <div id="results" class="list"></div>
  </section>

  <section id="tab-toplists" class="tab">
    <div id="tlGroupsView">
      <div class="btwn">
        <span id="tlInfo" class="msg"></span>
        <button id="btnTlRefresh" class="mini">刷新榜单</button>
      </div>
      <div id="tlGroups" class="list"></div>
    </div>
    <div id="tlDetailView" style="display:none">
      <div class="plhead">
        <button id="tlBack" class="mini backbtn">← 返回榜单列表</button>
      </div>
      <div id="tlDetailTitle" class="pltitle"></div>
      <div class="plactions">
        <button id="tlPlayAll" class="mini">▶ 播放全部</button>
      </div>
      <div id="tlDetailMsg" class="msg"></div>
      <div id="tlDetailList" class="list"></div>
    </div>
  </section>

  <section id="tab-queue" class="tab">
    <div class="btwn">
      <span id="queueInfo" class="msg"></span>
      <button id="btnClearQueue" class="mini danger">清空队列</button>
    </div>
    <div id="queue" class="list"></div>
  </section>

  <section id="tab-playlists" class="tab">
    <div id="plListView">
      <div class="btwn">
        <span id="plInfo" class="msg"></span>
        <span class="plactions" style="margin:0">
          <button id="btnNewPlaylist" class="mini">新建歌单</button>
          <button id="btnImportMusic" class="mini">导入单曲</button>
          <button id="btnImportPlaylist" class="mini">导入歌单</button>
        </span>
      </div>
      <div id="plList" class="list"></div>
    </div>
    <div id="plDetailView" style="display:none">
      <div class="plhead">
        <button id="plBack" class="mini backbtn">← 返回歌单列表</button>
      </div>
      <div id="plDetailTitle" class="pltitle"></div>
      <div id="plDetailActions" class="plactions">
        <button id="plPlayAll" class="mini">▶ 播放全部</button>
        <button id="plMulti" class="mini">多选下载</button>
        <button id="plRename" class="mini">歌单改名</button>
        <button id="plDesc" class="mini">改简介</button>
        <button id="plDelete" class="mini danger">删除歌单</button>
      </div>
      <div id="plSelBar" class="plactions" style="display:none">
        <span id="plSelInfo" class="msg"></span>
        <button id="plDlSel" class="mini">下载所选</button>
        <button id="plSelAll" class="mini">全选</button>
        <button id="plSelNone" class="mini">取消选择</button>
        <button id="plMultiExit" class="mini">退出多选</button>
      </div>
      <div id="plDlMsg" class="msg"></div>
      <div id="plDetailMsg" class="msg"></div>
      <div id="plDetailList" class="list"></div>
    </div>
  </section>

  <section id="tab-plugins" class="tab">
    <div class="install">
      <input id="pluginUrl" type="text" placeholder="插件地址：xxx.js 或 plugins.json 订阅源" autocomplete="off">
      <button id="btnInstall">安装</button>
    </div>
    <div class="btwn">
      <span id="plugMsg" class="msg"></span>
      <button id="btnUpdateAll" class="mini">全部更新</button>
    </div>
    <div id="plugins" class="list"></div>
  </section>

  <section id="tab-logs" class="tab">
    <div class="btwn">
      <span id="logInfo" class="msg"></span>
      <span class="plactions" style="margin:0">
        <button id="btnLogRefresh" class="mini">刷新</button>
        <button id="btnLogClear" class="mini danger">清空</button>
      </span>
    </div>
    <div id="logs" class="loglist"></div>
  </section>
</main>
<div id="dlg" class="modal">
  <div class="sheet">
    <div class="btwn"><b id="dlgTitle"></b></div>
    <div id="dlgText" class="msg" style="margin:8px 2px"></div>
    <input id="dlgInput" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
    <div class="dlgbtns">
      <button id="dlgCancel" class="ghost">取消</button>
      <button id="dlgOk">确定</button>
    </div>
  </div>
</div>
<div id="importDlg" class="modal">
  <div class="sheet">
    <div class="btwn"><b id="impTitle">导入</b><button id="impClose" class="mini">关闭</button></div>
    <div id="impMsg" class="msg" style="margin:8px 2px"></div>
    <select id="impPlugin"></select>
    <input id="impUrl" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
    <div class="dlgbtns">
      <button id="impCancel" class="ghost">取消</button>
      <button id="impGo">解析</button>
    </div>
  </div>
</div>
<div id="plPicker" class="modal">
  <div class="sheet">
    <div class="btwn"><b>加入歌单</b><button id="plPickerClose" class="mini">关闭</button></div>
    <div id="plPickerSub" class="msg"></div>
    <div class="install">
      <input id="plNewName" type="text" placeholder="新建歌单（输入名称）" autocomplete="off">
      <button id="plNewBtn">新建并加入</button>
    </div>
    <div id="plPickerList" class="list"></div>
  </div>
</div>
<div id="toast" class="toast"></div>
<script>
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var token = '';
  try {
    token = localStorage.getItem('lan_token') || '';
    var sp = new URLSearchParams(location.search);
    if (sp.get('token')) { token = sp.get('token'); localStorage.setItem('lan_token', token); }
  } catch (e) {}
  var state = null;
  var duration = 0;
  var seeking = false;
  var volDragging = false;
  var coverUrl = '';
  var queueSig = '';
  var searchGroups = [];
  var pluginsCache = [];
  var currentTab = 'search';
  var plPickerKeys = [];
  var plCurrentId = '';
  var plDetail = null;
  var tlCurrentKey = '';
  var tlDetail = null;
  var plMultiMode = false;
  var plSelected = {};
  var dlWatchIds = [];
  var dlTimer = null;
  var rates = [1, 1.25, 1.5, 2, 0.75];
  var toastTimer = null;

  function esc(v) {
    return String(v === undefined || v === null ? '' : v)
      .split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;')
      .split('"').join('&quot;').split("'").join('&#39;');
  }
  function fmt(sec) {
    if (!sec || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' + s : s);
  }
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }
  function api(path, method, body) {
    method = method || 'GET';
    var opts = { method: method, headers: { 'Content-Type': 'application/json' } };
    if (token) opts.headers['X-Lan-Token'] = token;
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(path, opts).then(function (r) {
      if (r.status === 401) {
        return askInput('需要访问口令', '', '输入访问口令').then(function (t) {
          if (t === null || !t.trim()) throw new Error('需要口令');
          token = t.trim();
          localStorage.setItem('lan_token', token);
          return api(path, method, body);
        });
      }
      return r.json().then(function (j) { return j; }, function () { return { ok: false, error: 'HTTP ' + r.status }; });
    });
  }
  function setCover(u) {
    if (u === coverUrl) return;
    coverUrl = u;
    var img = $('cover'), ph = $('coverPh');
    if (u) { img.src = u; img.style.display = 'block'; ph.style.display = 'none'; }
    else { img.removeAttribute('src'); img.style.display = 'none'; ph.style.display = 'flex'; }
  }
  $('cover').addEventListener('error', function () { setCoverCore(''); });
  function setCoverCore(u) {
    coverUrl = u;
    var img = $('cover'), ph = $('coverPh');
    img.style.display = 'none'; ph.style.display = 'flex';
  }

  // ---------- 状态渲染 ----------
  function renderState(s) {
    state = s;
    $('conn').textContent = '已连接';
    $('conn').className = 'conn ok';
    var cur = s.current;
    if (cur) {
      $('title').textContent = cur.title || '未知曲目';
      $('artist').textContent = (cur.artist || '未知歌手') + (cur.album ? ' · ' + cur.album : '');
      $('src').textContent = cur.platform || '';
      $('src').style.display = cur.platform ? 'inline-block' : 'none';
      setCover(cur.artwork || '');
    } else {
      $('title').textContent = '未在播放';
      $('artist').textContent = '在下方搜索点歌';
      $('src').style.display = 'none';
      setCover('');
    }
    var st = s.playback || 'idle';
    var playing = st === 'playing' || st === 'loading' || st === 'buffering';
    $('btnPlay').textContent = playing ? '⏸' : '▶';
    duration = s.duration || 0;
    if (!seeking) {
      var p = s.position || 0;
      $('seek').value = duration > 0 ? Math.round(p / duration * 1000) : 0;
      $('pos').textContent = fmt(p);
    }
    $('dur').textContent = fmt(duration);
    $('btnRepeat').textContent = s.repeat === 'SHUFFLE' ? '随机' : (s.repeat === 'SINGLE' ? '单曲' : '列表');
    $('btnRate').textContent = (s.rate || 1) + 'x';
    // 系统媒体音量（手机真实音量，含用户按硬件键调的）：拖动中不回写，避免滑块被抢回
    var mv = typeof s.mediaVolume === 'number' ? s.mediaVolume : null;
    if (!volDragging && mv !== null) { $('vol').value = Math.round(mv * 100); }
    var q = s.queue || [];
    var sig = q.length + '|' + s.index + '|' + (q.length ? q[q.length - 1].key : '');
    if (sig !== queueSig) { queueSig = sig; renderQueue(s); }
    $('queueInfo').textContent = q.length ? ('共 ' + q.length + ' 首 · 当前第 ' + (s.index + 1) + ' 首') : '队列为空';
  }
  function renderQueue(s) {
    var q = s.queue || [];
    var html = '';
    for (var i = 0; i < q.length; i++) {
      var it = q[i];
      html += '<div class="row' + (i === s.index ? ' cur' : '') + '" data-qi="' + i + '">'
        + '<div class="num">' + (i + 1) + '</div>'
        + '<div class="grow"><div class="t1">' + esc(it.title) + '</div><div class="t2">' + esc(it.artist) + '</div></div>'
        + '<span class="badge">' + esc(it.platform) + '</span>'
        + '<button class="mini danger" data-rm="' + i + '" title="移除">✕</button>'
        + '</div>';
    }
    $('queue').innerHTML = html || '<div class="empty">队列为空</div>';
  }
  function poll() {
    api('/api/state').then(function (s) {
      if (s && s.ok) renderState(s);
      else { $('conn').textContent = '连接异常'; $('conn').className = 'conn bad'; }
    }).catch(function () {
      $('conn').textContent = '连接断开';
      $('conn').className = 'conn bad';
    });
  }
  setInterval(function () { if (!document.hidden) poll(); }, 1000);

  // ---------- 播放控制 ----------
  function act(path, body, okMsg) {
    return api(path, 'POST', body || {}).then(function (r) {
      if (r && r.ok) { if (okMsg) toast(okMsg); setTimeout(poll, 250); }
      else toast('失败：' + ((r && r.error) || '未知错误'));
      return r;
    }).catch(function (e) { toast('失败：' + (e && e.message ? e.message : e)); });
  }
  $('btnPlay').onclick = function () { act('/api/toggle'); };
  $('btnPrev').onclick = function () { act('/api/prev'); };
  $('btnNext').onclick = function () { act('/api/next'); };
  $('btnRepeat').onclick = function () { act('/api/repeat'); };
  $('btnRate').onclick = function () {
    var cur = (state && state.rate) || 1;
    var idx = rates.indexOf(cur);
    var next = rates[(idx + 1) % rates.length];
    act('/api/rate', { rate: next }, '倍速 ' + next + 'x');
  };
  $('seek').addEventListener('input', function () {
    seeking = true;
    $('pos').textContent = fmt(duration * (this.value / 1000));
  });
  $('seek').addEventListener('change', function () {
    var pos = duration * (this.value / 1000);
    seeking = false;
    act('/api/seek', { position: pos });
  });
  $('vol').addEventListener('input', function () {
    volDragging = true;
  });
  $('vol').addEventListener('change', function () {
    var label = '媒体音量 ' + this.value + '%';
    act('/api/volume', { volume: this.value / 100 }, label).then(function () {
      volDragging = false;
      setTimeout(poll, 200);
    });
  });

  // ---------- 标签页 ----------
  var tabs = document.querySelectorAll('.tabs button');
  for (var ti = 0; ti < tabs.length; ti++) {
    tabs[ti].onclick = function () {
      var name = this.getAttribute('data-tab');
      currentTab = name;
      for (var i = 0; i < tabs.length; i++) tabs[i].className = tabs[i] === this ? 'on' : '';
      var panes = document.querySelectorAll('.tab');
      for (var j = 0; j < panes.length; j++) panes[j].className = panes[j].id === 'tab-' + name ? 'tab on' : 'tab';
      if (name === 'plugins') loadPlugins();
      if (name === 'queue') poll();
      if (name === 'playlists' && !plCurrentId) loadPlaylists();
      if (name === 'toplists' && !tlCurrentKey) loadTopLists();
      if (name === 'logs') loadLogs();
    };
  }

  // ---------- 搜索 ----------
  function doSearch() {
    var q = $('q').value.trim();
    if (!q) { $('searchMsg').textContent = '输入歌名或歌手'; return; }
    var sel = $('pluginSel').value;
    $('searchMsg').textContent = '搜索中…';
    $('results').innerHTML = '';
    var body = { query: q };
    if (sel && sel !== '*') body.platforms = [sel];
    api('/api/search', 'POST', body).then(function (r) {
      if (!r || !r.ok) { $('searchMsg').textContent = '搜索失败：' + ((r && r.error) || '未知错误'); return; }
      searchGroups = r.groups || [];
      var total = 0;
      for (var i = 0; i < searchGroups.length; i++) total += searchGroups[i].items.length;
      $('searchMsg').textContent = '找到 ' + total + ' 首';
      renderResults();
    }).catch(function (e) { $('searchMsg').textContent = '搜索失败：' + (e && e.message ? e.message : e); });
  }
  function renderResults() {
    var html = '';
    for (var g = 0; g < searchGroups.length; g++) {
      var grp = searchGroups[g];
      html += '<div class="grouphead">' + esc(grp.platform) + (grp.error ? ' · ' + esc(grp.error) : ' · ' + grp.items.length + ' 首') + '</div>';
      for (var i = 0; i < grp.items.length; i++) {
        var it = grp.items[i];
        html += '<div class="row" data-g="' + g + '" data-i="' + i + '">'
          + (it.artwork ? '<img class="thumb" loading="lazy" src="' + esc(it.artwork) + '" alt="">' : '<div class="thumb ph">♪</div>')
          + '<div class="grow"><div class="t1">' + esc(it.title) + '</div><div class="t2">' + esc(it.artist) + (it.album ? ' · ' + esc(it.album) : '') + ' · ' + fmt(it.duration || 0) + '</div></div>'
          + '<button class="mini" data-addpl="' + g + ':' + i + '" title="加入歌单">歌单</button>'
          + '<button class="mini" data-next="' + g + ':' + i + '" title="下一首播放（先加的排前面）">下一首</button>'
          + '<button class="mini" data-dl="' + g + ':' + i + '" title="下载到 NAS">下载</button>'
          + '</div>';
      }
    }
    $('results').innerHTML = html || '<div class="empty">没有结果</div>';
  }
  $('btnSearch').onclick = doSearch;
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
  $('results').addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-addpl') !== null) {
      var ap = t.getAttribute('data-addpl').split(':');
      var ag = parseInt(ap[0], 10), ai = parseInt(ap[1], 10);
      var aitem = searchGroups[ag] && searchGroups[ag].items[ai];
      if (aitem) openPlPicker([aitem.key]);
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-next') !== null) {
      var pair = t.getAttribute('data-next').split(':');
      var gi = parseInt(pair[0], 10), ii = parseInt(pair[1], 10);
      var item = searchGroups[gi] && searchGroups[gi].items[ii];
      if (item) act('/api/enqueueNext', { key: item.key }, '已加入下一首播放');
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-dl') !== null) {
      var dp = t.getAttribute('data-dl').split(':');
      var dg = parseInt(dp[0], 10), di = parseInt(dp[1], 10);
      var ditem = searchGroups[dg] && searchGroups[dg].items[di];
      if (ditem) startDownload([ditem.key]);
      return;
    }
    var row = t;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-g') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    var g = parseInt(row.getAttribute('data-g'), 10), i = parseInt(row.getAttribute('data-i'), 10);
    var grp = searchGroups[g];
    if (!grp) return;
    // 点搜索结果：只播这一首（不在队列里就插入队列），不用搜索结果替掉现有播放队列
    act('/api/play', { key: grp.items[i].key }, '播放：' + grp.items[i].title);
  });

  // ---------- 队列 ----------
  $('queue').addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-rm') !== null) {
      var idx = parseInt(t.getAttribute('data-rm'), 10);
      var it = state && state.queue ? state.queue[idx] : null;
      if (it) {
        queueSig = '';
        act('/api/queue/remove', { platform: it.platform, id: it.id }, '已移除');
      }
      return;
    }
    var row = t;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-qi') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    var i = parseInt(row.getAttribute('data-qi'), 10);
    var item = state && state.queue ? state.queue[i] : null;
    if (item) act('/api/play', { key: item.key }, '播放：' + item.title);
  });
  $('btnClearQueue').onclick = function () {
    askConfirm('清空队列', '清空播放队列并停止播放？', '清空').then(function (ok) {
      if (!ok) return;
      queueSig = '';
      act('/api/queue/clear', {}, '已清空');
    });
  };

  // ---------- 插件 ----------
  function loadPlugins() {
    api('/api/plugins').then(function (r) {
      if (!r || !r.ok) { $('plugMsg').textContent = '读取失败：' + ((r && r.error) || ''); return; }
      renderPlugins(r.plugins || []);
    }).catch(function (e) { $('plugMsg').textContent = '读取失败：' + (e && e.message ? e.message : e); });
  }
  function renderPlugins(list) {
    pluginsCache = list;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var stTxt = !p.enabled ? '已停用' : (p.state === 'error' ? ('异常：' + (p.errorReason || '')) : (p.state === 'ready' ? '已启用' : '已启用（按需加载）'));
      html += '<div class="prow">'
        + '<div class="grow"><div class="t1">' + esc(p.platform) + (p.version ? ' <span class="v">v' + esc(p.version) + '</span>' : '') + '</div>'
        + '<div class="t2">' + esc(p.author || '') + (p.description ? ' · ' + esc(p.description) : '') + '</div>'
        + '<div class="t2">' + esc(stTxt) + (p.searchable ? ' · 可搜索' : '') + '</div></div>'
        + '<button class="mini" data-toggle="' + i + '">' + (p.enabled ? '停用' : '启用') + '</button>'
        + '<button class="mini" data-upd="' + i + '">更新</button>'
        + '<button class="mini danger" data-del="' + i + '">卸载</button>'
        + '</div>';
    }
    $('plugins').innerHTML = html || '<div class="empty">还没有安装插件</div>';
    var sel = $('pluginSel');
    var cur = sel.value || '*';
    var opts = '<option value="*">全部插件</option>';
    for (var k = 0; k < list.length; k++) {
      if (list[k].enabled && list[k].searchable) {
        opts += '<option value="' + esc(list[k].platform) + '">' + esc(list[k].platform) + '</option>';
      }
    }
    sel.innerHTML = opts;
    sel.value = cur;
    if (sel.value !== cur) sel.value = '*';
  }
  function summarize(results) {
    if (!results || !results.length) return '没有结果';
    var parts = [];
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      if (r.ok) parts.push((r.skipped ? '跳过 ' : (r.alreadyInstalled ? '已装 ' : '成功 ')) + (r.platform || ''));
      else parts.push('失败(' + r.reason + (r.detail && r.detail.status ? ' ' + r.detail.status : '') + ')');
    }
    return parts.join('，');
  }
  $('plugins').addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var i;
    if (t.getAttribute('data-toggle') !== null) {
      i = parseInt(t.getAttribute('data-toggle'), 10);
      var p = pluginsCache[i];
      if (p) act('/api/plugins/enable', { platform: p.platform, enabled: !p.enabled }, (p.enabled ? '已停用 ' : '已启用 ') + p.platform).then(function () { setTimeout(loadPlugins, 300); });
    } else if (t.getAttribute('data-upd') !== null) {
      i = parseInt(t.getAttribute('data-upd'), 10);
      var p2 = pluginsCache[i];
      if (p2) { $('plugMsg').textContent = '正在更新 ' + p2.platform + '…'; act('/api/plugins/update', { platform: p2.platform }).then(function (r) { $('plugMsg').textContent = r && r.ok ? summarize([r.result]) : ('失败：' + ((r && r.error) || '')); setTimeout(loadPlugins, 300); }); }
    } else if (t.getAttribute('data-del') !== null) {
      i = parseInt(t.getAttribute('data-del'), 10);
      var p3 = pluginsCache[i];
      if (p3) {
        askConfirm('卸载插件', '卸载插件 ' + p3.platform + '？', '卸载').then(function (ok) {
          if (!ok) return;
          act('/api/plugins/uninstall', { platform: p3.platform }, '已卸载 ' + p3.platform).then(function () { setTimeout(loadPlugins, 300); });
        });
      }
    }
  });
  $('btnInstall').onclick = function () {
    var url = $('pluginUrl').value.trim();
    if (!url) { $('plugMsg').textContent = '粘贴插件地址'; return; }
    $('plugMsg').textContent = '正在安装…';
    api('/api/plugins/install', 'POST', { url: url }).then(function (r) {
      if (!r || !r.ok) { $('plugMsg').textContent = '安装失败：' + ((r && r.error) || ''); return; }
      $('plugMsg').textContent = summarize(r.results);
      $('pluginUrl').value = '';
      loadPlugins();
    }).catch(function (e) { $('plugMsg').textContent = '安装失败：' + (e && e.message ? e.message : e); });
  };
  $('btnUpdateAll').onclick = function () {
    $('plugMsg').textContent = '正在更新全部插件…';
    api('/api/plugins/updateAll', 'POST', {}).then(function (r) {
      $('plugMsg').textContent = r && r.ok ? summarize(r.results) : ('失败：' + ((r && r.error) || ''));
      loadPlugins();
    }).catch(function (e) { $('plugMsg').textContent = '失败：' + (e && e.message ? e.message : e); });
  };

  // ---------- 歌单 ----------
  function loadPlaylists() {
    api('/api/playlists').then(function (r) {
      if (!r || !r.ok) { $('plInfo').textContent = '读取失败：' + ((r && r.error) || ''); return; }
      renderPlaylists(r.playlists || []);
    }).catch(function (e) { $('plInfo').textContent = '读取失败：' + (e && e.message ? e.message : e); });
  }
  function renderPlaylists(list) {
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      html += '<div class="row" data-plid="' + esc(p.id) + '">'
        + (p.artwork ? '<img class="thumb" loading="lazy" src="' + esc(p.artwork) + '" alt="">' : '<div class="thumb ph">' + (p.kind === 'favorite' ? '♥' : '♪') + '</div>')
        + '<div class="grow"><div class="t1">' + esc(p.title) + '</div><div class="t2">' + (p.musicCount || 0) + ' 首' + (p.description ? ' · ' + esc(p.description) : '') + '</div></div>'
        + '<span class="chev">›</span>'
        + '</div>';
    }
    $('plList').innerHTML = html || '<div class="empty">还没有歌单，点右上角「新建歌单」</div>';
    $('plInfo').textContent = list.length ? ('共 ' + list.length + ' 个歌单，点一个进入查看') : '';
  }
  function showPlaylistList() {
    plCurrentId = '';
    plDetail = null;
    $('plDetailView').style.display = 'none';
    $('plListView').style.display = 'block';
    loadPlaylists();
  }
  function openPlaylistDetail(id) {
    plCurrentId = id;
    plDetail = null;
    if (plMultiMode) setPlMulti(false);
    $('plListView').style.display = 'none';
    $('plDetailView').style.display = 'block';
    $('plDetailTitle').textContent = '载入中…';
    $('plDetailMsg').textContent = '';
    $('plDetailList').innerHTML = '';
    api('/api/playlists/detail', 'POST', { id: id }).then(function (r) {
      if (!plCurrentId || plCurrentId !== id) return;
      if (!r || !r.ok) {
        $('plDetailTitle').textContent = '歌单读取失败';
        $('plDetailMsg').textContent = (r && r.error) || '';
        return;
      }
      plDetail = r;
      var total = r.total || 0;
      var isFav = r.playlist.kind === 'favorite';
      $('plRename').style.display = isFav ? 'none' : 'inline-block';
      $('plDelete').style.display = isFav ? 'none' : 'inline-block';
      $('plDetailTitle').textContent = r.playlist.title + '（' + total + ' 首）';
      var info = [];
      if (r.playlist.description) info.push(r.playlist.description);
      if (r.items && r.items.length < total) info.push('仅显示前 ' + r.items.length + ' 首，共 ' + total + ' 首');
      $('plDetailMsg').textContent = info.join(' · ');
      renderPlaylistDetail(r);
    }).catch(function (e) {
      $('plDetailTitle').textContent = '歌单读取失败';
      $('plDetailMsg').textContent = e && e.message ? e.message : String(e);
    });
  }
  function renderPlaylistDetail(r) {
    var items = r.items || [];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var head = '<div class="row" data-pi="' + i + '">';
      if (plMultiMode) {
        head += '<div class="chk' + (plSelected[i] ? ' on' : '') + '">' + (plSelected[i] ? '✓' : '') + '</div>';
      } else {
        head += '<div class="num">' + (i + 1) + '</div>';
      }
      var tail = plMultiMode
        ? ''
        : '<button class="mini" data-pldl="' + i + '" title="下载到 NAS">下载</button>'
          + '<button class="mini" data-plnext="' + i + '" title="下一首播放（先加的排前面）">下一首</button>'
          + '<button class="mini danger" data-plrm="' + i + '" title="移出歌单">✕</button>';
      html += head
        + (it.artwork ? '<img class="thumb" loading="lazy" src="' + esc(it.artwork) + '" alt="">' : '<div class="thumb ph">♪</div>')
        + '<div class="grow"><div class="t1">' + esc(it.title) + '</div><div class="t2">' + esc(it.artist) + (it.album ? ' · ' + esc(it.album) : '') + ' · ' + fmt(it.duration || 0) + '</div></div>'
        + tail
        + '</div>';
    }
    $('plDetailList').innerHTML = html || '<div class="empty">这个歌单还没有歌</div>';
    var selCount = 0;
    for (var sk in plSelected) { if (plSelected[sk]) selCount++; }
    $('plSelInfo').textContent = '已选 ' + selCount + ' 首';
  }
  $('plList').addEventListener('click', function (e) {
    var row = e.target;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-plid') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    openPlaylistDetail(row.getAttribute('data-plid'));
  });
  $('plBack').onclick = showPlaylistList;
  $('plRename').onclick = function () {
    if (!plDetail || !plCurrentId) return;
    var cur = plDetail.playlist.title || '';
    askInput('歌单改名', cur, '新的歌单名称').then(function (name) {
      if (name === null) return;
      name = name.trim();
      if (!name || name === cur) return;
      var pid = plCurrentId;
      api('/api/playlists/update', 'POST', { id: pid, title: name }).then(function (r) {
        if (r && r.ok) { toast('已改名：' + name); if (plCurrentId === pid) openPlaylistDetail(pid); }
        else toast('改名失败：' + ((r && r.error) || '未知错误'));
      }).catch(function (e) { toast('改名失败：' + (e && e.message ? e.message : e)); });
    });
  };
  $('plDesc').onclick = function () {
    if (!plDetail || !plCurrentId) return;
    var cur = plDetail.playlist.description || '';
    askInput('修改歌单简介', cur, '留空则清空简介').then(function (desc) {
      if (desc === null) return;
      desc = desc.trim();
      if (desc === cur) return;
      var pid = plCurrentId;
      api('/api/playlists/update', 'POST', { id: pid, description: desc }).then(function (r) {
        if (r && r.ok) { toast(desc ? '简介已更新' : '简介已清空'); if (plCurrentId === pid) openPlaylistDetail(pid); }
        else toast('修改失败：' + ((r && r.error) || '未知错误'));
      }).catch(function (e) { toast('修改失败：' + (e && e.message ? e.message : e)); });
    });
  };
  $('plDelete').onclick = function () {
    if (!plDetail || !plCurrentId) return;
    var title = plDetail.playlist.title || '';
    askConfirm('删除歌单', '删除歌单「' + title + '」？歌单里的歌曲不会被删除。', '删除').then(function (ok) {
      if (!ok) return;
      var pid = plCurrentId;
      api('/api/playlists/delete', 'POST', { id: pid }).then(function (r) {
        if (r && r.ok) { toast('已删除歌单：' + title); showPlaylistList(); }
        else toast('删除失败：' + ((r && r.error) || '未知错误'));
      }).catch(function (e) { toast('删除失败：' + (e && e.message ? e.message : e)); });
    });
  };
  $('plDetailList').addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-pldl') !== null) {
      var dIdx = parseInt(t.getAttribute('data-pldl'), 10);
      var dItem = plDetail && plDetail.items ? plDetail.items[dIdx] : null;
      if (dItem) startDownload([dItem.key]);
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-plnext') !== null) {
      var nIdx = parseInt(t.getAttribute('data-plnext'), 10);
      var nItem = plDetail && plDetail.items ? plDetail.items[nIdx] : null;
      if (nItem) act('/api/enqueueNext', { key: nItem.key }, '已加入下一首播放');
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-plrm') !== null) {
      var idx = parseInt(t.getAttribute('data-plrm'), 10);
      var it = plDetail && plDetail.items ? plDetail.items[idx] : null;
      if (!it || !plCurrentId) return;
      var pid = plCurrentId;
      api('/api/playlists/remove', 'POST', { id: pid, platform: it.platform, trackId: it.id }).then(function (r) {
        if (r && r.ok) { toast('已从歌单移出：' + it.title); if (plCurrentId === pid) openPlaylistDetail(pid); }
        else toast('移出失败：' + ((r && r.error) || '未知错误'));
      }).catch(function (e2) { toast('移出失败：' + (e2 && e2.message ? e2.message : e2)); });
      return;
    }
    var row = t;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-pi') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    if (!plDetail || !plDetail.items) return;
    var i = parseInt(row.getAttribute('data-pi'), 10);
    var item = plDetail.items[i];
    if (!item) return;
    if (plMultiMode) {
      plSelected[i] = !plSelected[i];
      renderPlaylistDetail(plDetail);
      return;
    }
    var keys = [];
    for (var k = 0; k < plDetail.items.length; k++) keys.push(plDetail.items[k].key);
    act('/api/play', { key: item.key, queue: keys }, '播放：' + item.title);
  });
  $('btnNewPlaylist').onclick = function () {
    askInput('新建歌单', '', '歌单名称').then(function (name) {
      if (name === null) return;
      name = name.trim();
      if (!name) { toast('歌单名称不能为空'); return; }
      api('/api/playlists/create', 'POST', { title: name }).then(function (r) {
        if (r && r.ok) { toast('已新建歌单：' + (r.title || name)); loadPlaylists(); }
        else toast('新建失败：' + ((r && r.error) || '未知错误'));
      }).catch(function (e) { toast('新建失败：' + (e && e.message ? e.message : e)); });
    });
  };

  // 加入歌单选择器
  function openPlPicker(keys) {
    plPickerKeys = keys || [];
    $('plPickerSub').textContent = plPickerKeys.length > 1 ? ('已选 ' + plPickerKeys.length + ' 首') : '';
    $('plNewName').value = '';
    $('plPickerList').innerHTML = '';
    $('plPicker').className = 'modal show';
    api('/api/playlists').then(function (r) {
      var list = (r && r.ok && r.playlists) ? r.playlists : [];
      var html = '';
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        html += '<div class="row" data-pick="' + esc(p.id) + '">'
          + '<div class="thumb ph">' + (p.kind === 'favorite' ? '♥' : '♪') + '</div>'
          + '<div class="grow"><div class="t1">' + esc(p.title) + '</div><div class="t2">' + (p.musicCount || 0) + ' 首</div></div>'
          + '<button class="mini">加入</button>'
          + '</div>';
      }
      $('plPickerList').innerHTML = html || '<div class="empty">还没有歌单，可在上方新建</div>';
    }).catch(function () { $('plPickerList').innerHTML = '<div class="empty">读取歌单失败</div>'; });
  }
  function closePlPicker() {
    $('plPicker').className = 'modal';
    plPickerKeys = [];
  }
  function addToPlaylist(id, title) {
    api('/api/playlists/add', 'POST', { id: id, keys: plPickerKeys }).then(function (r) {
      if (r && r.ok) {
        var msg = '已加入「' + title + '」：新增 ' + r.added + ' 首' + (r.duplicates ? '，已存在 ' + r.duplicates + ' 首' : '') + (r.invalid ? '，无效 ' + r.invalid + ' 首' : '');
        toast(msg);
        closePlPicker();
        if (plCurrentId === id) openPlaylistDetail(id);
      } else {
        toast('加入失败：' + ((r && r.error) || '未知错误'));
      }
    }).catch(function (e) { toast('加入失败：' + (e && e.message ? e.message : e)); });
  }
  $('plPickerList').addEventListener('click', function (e) {
    var row = e.target;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-pick') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    var id = row.getAttribute('data-pick');
    var t1 = row.querySelector('.t1');
    addToPlaylist(id, t1 ? t1.textContent : '');
  });
  $('plPickerClose').onclick = closePlPicker;
  $('plPicker').addEventListener('click', function (e) { if (e.target === this) closePlPicker(); });
  $('plNewBtn').onclick = function () {
    var name = $('plNewName').value.trim();
    if (!name) { $('plPickerSub').textContent = '先输入新歌单名称'; toast('先输入新歌单名称'); return; }
    api('/api/playlists/create', 'POST', { title: name }).then(function (r) {
      if (r && r.ok && r.id) addToPlaylist(r.id, r.title || name);
      else toast('新建失败：' + ((r && r.error) || '未知错误'));
    }).catch(function (e) { toast('新建失败：' + (e && e.message ? e.message : e)); });
  };

  // ---------- 页内对话框（代替 window.prompt / confirm：部分手机浏览器 / WebView 会拦掉原生弹窗）----------
  var dlgResolve = null;
  function openDlg(opts) {
    return new Promise(function (resolve) {
      dlgResolve = resolve;
      $('dlgTitle').textContent = opts.title || '';
      $('dlgText').textContent = opts.text || '';
      $('dlgText').style.display = opts.text ? 'block' : 'none';
      var input = $('dlgInput');
      if (opts.input) {
        input.style.display = 'block';
        input.value = opts.value || '';
        input.placeholder = opts.placeholder || '';
      } else {
        input.style.display = 'none';
        input.value = '';
      }
      $('dlgOk').textContent = opts.okText || '确定';
      $('dlgCancel').textContent = opts.cancelText || '取消';
      $('dlg').className = 'modal show';
      if (opts.input) { setTimeout(function () { try { input.focus(); } catch (e) {} }, 80); }
    });
  }
  function closeDlg(val) {
    $('dlg').className = 'modal';
    var r = dlgResolve;
    dlgResolve = null;
    if (r) r(val);
  }
  function dlgHasInput() { return $('dlgInput').style.display !== 'none'; }
  function askInput(title, value, placeholder) {
    return openDlg({ title: title, input: true, value: value || '', placeholder: placeholder || '' });
  }
  function askConfirm(title, text, okText) {
    return openDlg({ title: title, text: text || '', input: false, okText: okText || '确定' });
  }
  $('dlgOk').onclick = function () { closeDlg(dlgHasInput() ? $('dlgInput').value : true); };
  $('dlgCancel').onclick = function () { closeDlg(dlgHasInput() ? null : false); };
  $('dlg').addEventListener('click', function (e) { if (e.target === this) closeDlg(dlgHasInput() ? null : false); });
  $('dlgInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('dlgOk').click(); } });

  // ---------- 导入单曲 / 导入歌单（插件 importMusicItem / importPlaylist）----------
  var impKind = 'music';
  function openImportDlg(kind) {
    impKind = kind;
    $('impTitle').textContent = kind === 'music' ? '导入单曲' : '导入歌单';
    $('impMsg').textContent = '';
    $('impUrl').value = '';
    $('impUrl').placeholder = kind === 'music' ? '粘贴单曲分享链接 / ID' : '粘贴歌单分享链接 / ID';
    var list = [];
    for (var i = 0; i < pluginsCache.length; i++) {
      var p = pluginsCache[i];
      if (!p.enabled) continue;
      if (kind === 'music' ? p.importMusic : p.importPlaylist) list.push(p);
    }
    var opts = '';
    for (var k = 0; k < list.length; k++) opts += '<option value="' + esc(list[k].platform) + '">' + esc(list[k].platform) + '</option>';
    $('impPlugin').innerHTML = opts;
    $('impPlugin').style.display = list.length > 1 ? 'block' : 'none';
    if (!list.length) $('impMsg').textContent = '没有支持' + (kind === 'music' ? '导入单曲' : '导入歌单') + '的已启用插件';
    $('impGo').disabled = !list.length;
    $('importDlg').className = 'modal show';
  }
  function closeImportDlg() { $('importDlg').className = 'modal'; }
  function loadPluginsForImport(kind) {
    // 先拉一次插件列表（带 importMusic / importPlaylist 标记），再开弹窗
    api('/api/plugins').then(function (r) {
      if (r && r.ok && r.plugins) renderPlugins(r.plugins);
    }).catch(function () {}).then(function () { openImportDlg(kind); });
  }
  $('btnImportMusic').onclick = function () { loadPluginsForImport('music'); };
  $('btnImportPlaylist').onclick = function () { loadPluginsForImport('playlist'); };
  $('impClose').onclick = closeImportDlg;
  $('impCancel').onclick = closeImportDlg;
  $('importDlg').addEventListener('click', function (e) { if (e.target === this) closeImportDlg(); });
  $('impGo').onclick = function () {
    var url = $('impUrl').value.trim();
    if (!url) { $('impMsg').textContent = '先粘贴链接'; return; }
    var platform = $('impPlugin').value || '';
    $('impMsg').textContent = '解析中…';
    $('impGo').disabled = true;
    api('/api/import', 'POST', { kind: impKind, url: url, platform: platform }).then(function (r) {
      $('impGo').disabled = false;
      if (!r || !r.ok) { $('impMsg').textContent = '导入失败：' + ((r && r.error) || '未知错误'); return; }
      var items = r.items || [];
      if (!items.length) { $('impMsg').textContent = '没有解析到曲目'; return; }
      closeImportDlg();
      toast('解析到 ' + items.length + ' 首，选择要加入的歌单');
      var keys = [];
      for (var i = 0; i < items.length; i++) keys.push(items[i].key);
      openPlPicker(keys);
    }).catch(function (e) {
      $('impGo').disabled = false;
      $('impMsg').textContent = '导入失败：' + (e && e.message ? e.message : e);
    });
  };

  // ---------- 日志 ----------
  function renderLogs(data) {
    var logs = (data && data.logs) || [];
    var html = '';
    for (var i = logs.length - 1; i >= 0; i--) {
      var e = logs[i];
      var t2 = '';
      try { t2 = new Date(e.at).toTimeString().slice(0, 8); } catch (err) { t2 = ''; }
      html += '<div class="logitem ' + esc(e.level || '') + '">'
        + '<span class="lt">' + esc(t2) + '</span>'
        + '<span class="logtag">' + esc(e.tag || '') + '</span>'
        + esc(e.msg || '')
        + '</div>';
    }
    $('logs').innerHTML = html || '<div class="empty">暂无日志</div>';
    $('logInfo').textContent = logs.length ? ('最近 ' + logs.length + ' 条（最新在上，每 2 秒自动刷新）') : '暂无日志';
  }
  function loadLogs() {
    api('/api/logs').then(function (r) {
      if (!r || !r.ok) { $('logInfo').textContent = '读取日志失败：' + ((r && r.error) || ''); return; }
      renderLogs(r);
    }).catch(function (e) { $('logInfo').textContent = '读取日志失败：' + (e && e.message ? e.message : e); });
  }
  $('btnLogRefresh').onclick = function () { loadLogs(); };
  $('btnLogClear').onclick = function () {
    askConfirm('清空日志', '清空遥控台日志记录？', '清空').then(function (ok) {
      if (!ok) return;
      api('/api/logs/clear', 'POST', {}).then(function () { toast('日志已清空'); loadLogs(); });
    });
  };
  setInterval(function () { if (currentTab === 'logs' && !document.hidden) loadLogs(); }, 2000);

  // ---------- 播放全部 / 多选下载 / 下载到 NAS ----------
  function startDownload(keys) {
    if (!keys || !keys.length) return;
    api('/api/download', 'POST', { keys: keys }).then(function (r) {
      if (!r || !r.ok) { toast('下载失败：' + ((r && r.error) || '未知错误')); return; }
      toast('已加入下载队列（' + r.started + ' 首），保存到 NAS');
      dlWatchIds = r.ids || [];
      startDlWatch();
    }).catch(function (e) { toast('下载失败：' + (e && e.message ? e.message : e)); });
  }
  function startDlWatch() {
    if (dlTimer) return;
    $('plDlMsg').textContent = '下载任务进行中…';
    dlTimer = setInterval(checkDownloads, 1500);
    checkDownloads();
  }
  function checkDownloads() {
    api('/api/downloads').then(function (r) {
      if (!r || !r.ok) return;
      var jobs = r.jobs || [];
      var mine = [];
      for (var i = 0; i < jobs.length; i++) {
        for (var j = 0; j < dlWatchIds.length; j++) {
          if (jobs[i].id === dlWatchIds[j]) { mine.push(jobs[i]); break; }
        }
      }
      var pending = 0, running = null, done = 0, errors = [];
      for (var k = 0; k < mine.length; k++) {
        var jb = mine[k];
        if (jb.state === 'pending') pending++;
        else if (jb.state === 'running') running = jb;
        else if (jb.state === 'done') done++;
        else if (jb.state === 'error') errors.push((jb.title || '') + '（' + (jb.error || '') + '）');
      }
      var msg = '下载到 NAS：完成 ' + done + ' / ' + dlWatchIds.length;
      if (running) msg += ' · 正在下载：' + (running.title || '');
      if (pending) msg += ' · 排队 ' + pending + ' 首';
      if (errors.length) msg += ' · 失败 ' + errors.length + ' 首：' + errors.slice(-2).join('；');
      $('plDlMsg').textContent = msg;
      var finished = !running && !pending && (mine.length >= dlWatchIds.length || !r.active);
      if (finished) {
        clearInterval(dlTimer);
        dlTimer = null;
        dlWatchIds = [];
        if (done || errors.length) toast('下载结束：成功 ' + done + ' 首' + (errors.length ? '，失败 ' + errors.length + ' 首' : ''));
      }
    }).catch(function () {});
  }
  $('plPlayAll').onclick = function () {
    if (!plDetail || !plDetail.items || !plDetail.items.length) { toast('歌单里还没有歌'); return; }
    var first = plDetail.items[0];
    var keys = [];
    for (var i = 0; i < plDetail.items.length; i++) keys.push(plDetail.items[i].key);
    act('/api/play', { key: first.key, queue: keys }, '播放全部：' + ((plDetail.playlist && plDetail.playlist.title) || ''));
  };
  function setPlMulti(on) {
    plMultiMode = !!on;
    plSelected = {};
    $('plMulti').textContent = plMultiMode ? '退出多选' : '多选下载';
    $('plSelBar').style.display = plMultiMode ? 'flex' : 'none';
    $('plDetailActions').style.display = plMultiMode ? 'none' : 'flex';
    if (plDetail) renderPlaylistDetail(plDetail);
  }
  $('plMulti').onclick = function () { setPlMulti(!plMultiMode); };
  $('plMultiExit').onclick = function () { setPlMulti(false); };
  $('plSelAll').onclick = function () {
    if (!plDetail || !plDetail.items) return;
    for (var i = 0; i < plDetail.items.length; i++) plSelected[i] = true;
    renderPlaylistDetail(plDetail);
  };
  $('plSelNone').onclick = function () {
    plSelected = {};
    if (plDetail) renderPlaylistDetail(plDetail);
  };
  $('plDlSel').onclick = function () {
    if (!plDetail || !plDetail.items) return;
    var keys = [];
    for (var i = 0; i < plDetail.items.length; i++) { if (plSelected[i]) keys.push(plDetail.items[i].key); }
    if (!keys.length) { toast('先勾选要下载的歌曲'); return; }
    startDownload(keys);
    setPlMulti(false);
  };

  // ---------- 主题（深色 / 白底）----------
  function applyTheme() {
    var light = false;
    try { light = localStorage.getItem('lan_theme') === 'light'; } catch (e) {}
    document.body.className = light ? 'light' : '';
    $('btnTheme').textContent = light ? '☾ 深色' : '☀ 白底';
  }
  $('btnTheme').onclick = function () {
    var light = document.body.className === 'light';
    try { localStorage.setItem('lan_theme', light ? 'dark' : 'light'); } catch (e) {}
    applyTheme();
  };

  // ---------- 榜单 ----------
  function loadTopLists() {
    $('tlInfo').textContent = '载入榜单中…';
    $('tlGroups').innerHTML = '';
    api('/api/toplists').then(function (r) {
      if (!r || !r.ok) { $('tlInfo').textContent = '读取榜单失败：' + ((r && r.error) || ''); return; }
      renderTopLists(r.plugins || []);
    }).catch(function (e) { $('tlInfo').textContent = '读取榜单失败：' + (e && e.message ? e.message : e); });
  }
  function renderTopLists(plugins) {
    var html = '';
    var total = 0;
    for (var p = 0; p < plugins.length; p++) {
      var pl = plugins[p];
      html += '<div class="grouphead">' + esc(pl.platform) + (pl.error ? ' · ' + esc(pl.error) : '') + '</div>';
      var groups = pl.groups || [];
      for (var g = 0; g < groups.length; g++) {
        var grp = groups[g];
        if (grp.title) html += '<div class="grouphead" style="margin-left:6px">' + esc(grp.title) + '</div>';
        var items = grp.items || [];
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          total++;
          html += '<div class="row" data-tlkey="' + esc(it.key) + '">'
            + (it.artwork ? '<img class="thumb" loading="lazy" src="' + esc(it.artwork) + '" alt="">' : '<div class="thumb ph">♪</div>')
            + '<div class="grow"><div class="t1">' + esc(it.title || '未命名榜单') + '</div>'
            + (it.description ? '<div class="t2">' + esc(it.description) + '</div>' : (it.artist ? '<div class="t2">' + esc(it.artist) + '</div>' : ''))
            + '</div><span class="chev">›</span></div>';
        }
      }
    }
    $('tlGroups').innerHTML = html || '<div class="empty">没有可用的榜单（需要插件支持获取榜单并已启用）</div>';
    $('tlInfo').textContent = total ? ('共 ' + total + ' 个榜单，点一个查看歌曲') : '';
  }
  function showTopListGroups() {
    tlCurrentKey = '';
    tlDetail = null;
    $('tlDetailView').style.display = 'none';
    $('tlGroupsView').style.display = 'block';
    loadTopLists();
  }
  function openTopListDetail(key) {
    tlCurrentKey = key;
    tlDetail = null;
    $('tlGroupsView').style.display = 'none';
    $('tlDetailView').style.display = 'block';
    $('tlDetailTitle').textContent = '载入中…';
    $('tlDetailMsg').textContent = '';
    $('tlDetailList').innerHTML = '';
    api('/api/toplists/detail', 'POST', { key: key }).then(function (r) {
      if (!tlCurrentKey || tlCurrentKey !== key) return;
      if (!r || !r.ok) {
        $('tlDetailTitle').textContent = '榜单读取失败';
        $('tlDetailMsg').textContent = (r && r.error) || '';
        return;
      }
      tlDetail = r;
      var total = r.total || 0;
      $('tlDetailTitle').textContent = (r.title || '榜单') + '（' + total + ' 首）';
      $('tlDetailMsg').textContent = (r.items && r.items.length < total) ? ('仅显示前 ' + r.items.length + ' 首，共 ' + total + ' 首') : '';
      renderTopListDetail(r);
    }).catch(function (e) {
      $('tlDetailTitle').textContent = '榜单读取失败';
      $('tlDetailMsg').textContent = e && e.message ? e.message : String(e);
    });
  }
  function renderTopListDetail(r) {
    var items = r.items || [];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      html += '<div class="row" data-tli="' + i + '">'
        + '<div class="num">' + (i + 1) + '</div>'
        + (it.artwork ? '<img class="thumb" loading="lazy" src="' + esc(it.artwork) + '" alt="">' : '<div class="thumb ph">♪</div>')
        + '<div class="grow"><div class="t1">' + esc(it.title) + '</div><div class="t2">' + esc(it.artist) + (it.album ? ' · ' + esc(it.album) : '') + ' · ' + fmt(it.duration || 0) + '</div></div>'
        + '<button class="mini" data-tldl="' + i + '" title="下载到 NAS">下载</button>'
        + '<button class="mini" data-tlnext="' + i + '" title="下一首播放（先加的排前面）">下一首</button>'
        + '</div>';
    }
    $('tlDetailList').innerHTML = html || '<div class="empty">这个榜单没有歌曲</div>';
  }
  $('tlGroups').addEventListener('click', function (e) {
    var row = e.target;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-tlkey') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    openTopListDetail(row.getAttribute('data-tlkey'));
  });
  $('tlBack').onclick = showTopListGroups;
  $('btnTlRefresh').onclick = function () { loadTopLists(); };
  $('tlPlayAll').onclick = function () {
    if (!tlDetail || !tlDetail.items || !tlDetail.items.length) { toast('榜单里还没有歌曲'); return; }
    var first = tlDetail.items[0];
    var keys = [];
    for (var i = 0; i < tlDetail.items.length; i++) keys.push(tlDetail.items[i].key);
    act('/api/play', { key: first.key, queue: keys }, '播放全部：' + (tlDetail.title || '榜单'));
  };
  $('tlDetailList').addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-tldl') !== null) {
      var dIdx = parseInt(t.getAttribute('data-tldl'), 10);
      var dItem = tlDetail && tlDetail.items ? tlDetail.items[dIdx] : null;
      if (dItem) startDownload([dItem.key]);
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-tlnext') !== null) {
      var nIdx = parseInt(t.getAttribute('data-tlnext'), 10);
      var nItem = tlDetail && tlDetail.items ? tlDetail.items[nIdx] : null;
      if (nItem) act('/api/enqueueNext', { key: nItem.key }, '已加入下一首播放');
      return;
    }
    var row = t;
    while (row && row !== this && !(row.getAttribute && row.getAttribute('data-tli') !== null && row.className.indexOf('row') >= 0)) row = row.parentNode;
    if (!row || row === this) return;
    if (!tlDetail || !tlDetail.items) return;
    var i = parseInt(row.getAttribute('data-tli'), 10);
    var item = tlDetail.items[i];
    if (!item) return;
    var keys = [];
    for (var k = 0; k < tlDetail.items.length; k++) keys.push(tlDetail.items[k].key);
    act('/api/play', { key: item.key, queue: keys }, '播放：' + item.title);
  });

  // ---------- 启动 ----------
  applyTheme();
  poll();
  loadPlugins();
})();
</script>
</body>
</html>`;
