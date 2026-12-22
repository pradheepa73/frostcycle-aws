// Adds "Start a draw" and "Verify a draw" buttons to any page. One <script src="nav.js" defer></script> line is all a page needs.
(function () {
  if (document.getElementById('fc-nav')) return;
  var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'nav.css'; document.head.appendChild(l);
  var n = document.createElement('nav'); n.id = 'fc-nav'; n.setAttribute('aria-label', 'FrostCycle draw');
  [['Start a draw', 'start.html', 'fc-go'], ['Verify a draw', 'verifier.html', '']].forEach(function (x) {
    var a = document.createElement('a'); a.href = x[1]; a.textContent = x[0]; if (x[2]) a.className = x[2]; n.appendChild(a);
  });
  document.body.appendChild(n);
})();
