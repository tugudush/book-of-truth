(function () {
  var input = document.getElementById('q');
  var results = document.getElementById('results');
  var status = document.getElementById('status');
  var data = window.BOT_SEARCH_INDEX || [];
  function esc(s) {
    return s.replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function highlight(text, terms) {
    var out = esc(text);
    terms.forEach(function (t) {
      if (!t) return;
      var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function run() {
    var q = input.value.trim().toLowerCase();
    results.innerHTML = '';
    if (!q) { status.textContent = data.length + ' pages indexed.'; return; }
    var terms = q.split(/\s+/).filter(Boolean);
    var hits = [];
    for (var i = 0; i < data.length; i++) {
      var e = data[i];
      var hay = (e.title + ' ' + e.date + ' ' + e.section + ' ' + e.text).toLowerCase();
      var ok = terms.every(function (t) { return hay.indexOf(t) !== -1; });
      if (!ok) continue;
      var score = 0;
      terms.forEach(function (t) {
        if (e.title.toLowerCase().indexOf(t) !== -1) score += 10;
      });
      hits.push({ e: e, score: score });
    }
    hits.sort(function (a, b) { return b.score - a.score; });
    status.textContent = hits.length + (hits.length === 1 ? ' result' : ' results');
    hits.slice(0, 100).forEach(function (h) {
      var e = h.e;
      var lower = e.text.toLowerCase();
      var pos = lower.indexOf(terms[0]);
      var start = Math.max(0, pos - 90);
      var snippet = (start > 0 ? '…' : '') + e.text.slice(start, start + 260) + (start + 260 < e.text.length ? '…' : '');
      var div = document.createElement('div');
      div.className = 'result';
      div.innerHTML =
        '<h3><a href="' + (e.href || ('pages/' + e.slug + '.html')) + '">' + highlight(e.title, terms) + '</a></h3>' +
        '<p class="meta">' + esc(e.section) + (e.date ? ' · ' + esc(e.date) : '') + '</p>' +
        '<p>' + (pos >= 0 ? highlight(snippet, terms) : esc(snippet)) + '</p>';
      results.appendChild(div);
    });
  }
  input.addEventListener('input', run);
  run();
})();
