/* Montgomery-area watersheds (|S9-P22): the 37 HUC-12 watersheds around Montgomery, from USGS's Watershed
 * Boundary Dataset (watersheds.json): their outlines and names, their larger watersheds, and where each one's
 * water goes. An item's map (its Watersheds switch) and the explorer (#/watersheds) both draw from here.
 * Names sit inside the part of each watershed on the screen, as on the litter app's map (|S7-P8). */
(function () {
  'use strict';
  var data = null, asked = null, byHuc = {};

  // The file, once: inside the preview it's in the page already (window.MCEW_SHEDS).
  function load() {
    if (data) return Promise.resolve(data);
    if (asked) return asked;
    var got = window.MCEW_SHEDS ? Promise.resolve(window.MCEW_SHEDS) :
      fetch('watersheds.json?v=1').then(function (r) { if (!r.ok) throw new Error('The watersheds didn\'t load. Try again.'); return r.json(); });
    asked = got.then(function (d) {
      data = d;
      d.features.forEach(function (f) { byHuc[f.properties.huc12] = f; });
      return d;
    }, function (err) { asked = null; throw err.message ? err : new Error('The watersheds didn\'t load. Try again.'); });
    return asked;
  }
  function polygons(f) { var g = f.geometry || {}; return g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; }
  // [x, y] inside a ring of [x, y] points (x is longitude).
  function inside(x, y, ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  // The watershed a place is in, or null: inside a polygon's outer ring, and not in one of its holes.
  function at(lat, lng) {
    if (!data) return null;
    for (var k = 0; k < data.features.length; k++) {
      var f = data.features[k], ps = polygons(f);
      for (var p = 0; p < ps.length; p++) {
        if (!inside(lng, lat, ps[p][0])) continue;
        var hole = false;
        for (var h = 1; h < ps[p].length; h++) if (inside(lng, lat, ps[p][h])) hole = true;
        if (!hole) return f;
      }
    }
    return null;
  }
  function byCode(code) { return byHuc[code] || null; }
  // Where a watershed's water goes, from USGS's own table: its larger watersheds (its HUC-10, then its HUC-8),
  // the watershed it flows into, and the larger watersheds it passes through after its own, to the bay.
  function about(f) {
    var p = f.properties, lv = data.levels;
    return { larger: [lv[p.huc12.slice(0, 10)], lv[p.huc12.slice(0, 8)]], into: { code: p.to, name: p.toName, ours: !!byHuc[p.to] },
      on: p.down.map(function (k) { return lv[k]; }) };
  }

  /* ── On a map ── */
  var NAME_ZOOM = 11, NAME_ROOM = 12;
  function clipRing(pts, x0, y0, x1, y1) {   // Sutherland–Hodgman, against the screen's edges
    var L = window.L;
    var edges = [function (p) { return p.x >= x0; }, function (p) { return p.x <= x1; }, function (p) { return p.y >= y0; }, function (p) { return p.y <= y1; }];
    var cuts = [function (a, b) { return L.point(x0, a.y + (b.y - a.y) * (x0 - a.x) / (b.x - a.x)); }, function (a, b) { return L.point(x1, a.y + (b.y - a.y) * (x1 - a.x) / (b.x - a.x)); },
      function (a, b) { return L.point(a.x + (b.x - a.x) * (y0 - a.y) / (b.y - a.y), y0); }, function (a, b) { return L.point(a.x + (b.x - a.x) * (y1 - a.y) / (b.y - a.y), y1); }];
    var out = pts;
    for (var e = 0; e < 4 && out.length; e++) {
      var inp = out, keep = edges[e];
      out = [];
      for (var i = 0; i < inp.length; i++) {
        var a = inp[(i + inp.length - 1) % inp.length], b = inp[i];
        if (keep(b)) { if (!keep(a)) out.push(cuts[e](a, b)); out.push(b); } else if (keep(a)) out.push(cuts[e](a, b));
      }
    }
    return out;
  }
  function ringArea(r) { var s = 0; for (var i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j].x + r[i].x) * (r[j].y - r[i].y); return Math.abs(s / 2); }
  function inScreenRing(p, r) {
    var c = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > p.y) !== (r[j].y > p.y) && p.x < (r[j].x - r[i].x) * (p.y - r[i].y) / (r[j].y - r[i].y) + r[i].x) c = !c;
    return c;
  }
  function edgeDist(p, r) {
    var best = Infinity;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      var a = r[j], b = r[i], dx = b.x - a.x, dy = b.y - a.y, t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
      var ex = a.x + t * dx - p.x, ey = a.y + t * dy - p.y, d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  // The point inside the ring farthest from its edges, where a name hw by hh (half its width and height) fits whole.
  function openPoint(r, hw, hh) {
    var L = window.L, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, best = null;
    r.forEach(function (p) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    var fits = function (p) {
      return [[0, 0], [-hw, 0], [hw, 0], [0, -hh], [0, hh], [-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]].every(function (d) { return inScreenRing(L.point(p.x + d[0], p.y + d[1]), r); });
    };
    var look = function (cx, cy, w, h, n) {
      for (var i = 0; i <= n; i++) for (var j = 0; j <= n; j++) {
        var p = L.point(cx - w / 2 + w * i / n, cy - h / 2 + h * j / n);
        if (!fits(p)) continue;
        var d = edgeDist(p, r);
        if (!best || d > best.d) best = { x: p.x, y: p.y, d: d };
      }
    };
    look((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 16);
    if (best) look(best.x, best.y, (x1 - x0) / 8, (y1 - y0) / 8, 8);
    return best;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // The outlines and names on a Leaflet map, one set per map. With fill (the explorer), each watershed is lightly
  // shaded and a picked one stands out; without (an item's map), outlines only. Either way they take no taps:
  // a tap reaches the map, where the explorer finds the watershed and an admin places a pin.
  function layer(map, opts) {
    if (map._mcewSheds) return map._mcewSheds;
    var L = window.L, fill = !!(opts && opts.fill), picked = '';
    if (!map.getPane('mcewSheds')) { map.createPane('mcewSheds'); map.getPane('mcewSheds').style.zIndex = 410; }
    var group = L.layerGroup(), names = L.layerGroup().addTo(group), feats = [];
    var style = function (on) { return { color: '#1d4ed8', weight: on ? 4 : 2, opacity: 0.85, fill: fill, fillColor: '#1d4ed8', fillOpacity: on ? 0.2 : 0.04 }; };
    data.features.forEach(function (f) {
      var name = f.properties.name, g = L.geoJSON(f, { pane: 'mcewSheds', interactive: false, style: function () { return style(false); } }).addTo(group);
      feats.push({ code: f.properties.huc12, name: name, shape: g, bounds: g.getBounds(),
        rings: polygons(f).map(function (p) { return p[0].map(function (c) { return L.latLng(c[1], c[0]); }); }),
        marker: L.marker(g.getBounds().getCenter(), { pane: 'mcewSheds', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'shed-name', html: '<span>' + esc(name) + '</span>', iconSize: null }) }) });
    });
    // Each name inside the part of its watershed on the screen, at that part's most open point, found again as the
    // map moves. None on a sliver too thin to hold it, and none zoomed out past the city, where they'd crowd.
    function place() {
      if (!map.hasLayer(group) || !map._loaded) return;   // no view yet: names are placed once the map has one
      var size = map.getSize(), view = map.getBounds(), near = map.getZoom() >= NAME_ZOOM;
      feats.forEach(function (f) {
        var best = null, hw = f.name.length * 3.3 + 6, hh = 9;   // the name's size as the stylesheet draws it: 11px bold, 4px each side
        if (near && view.intersects(f.bounds) && size.x > 2 * hw + 8) f.rings.forEach(function (ring) {
          var pts = [], last = null;
          ring.forEach(function (ll) { var p = map.latLngToContainerPoint(ll); if (!last || Math.abs(p.x - last.x) + Math.abs(p.y - last.y) >= 2) { pts.push(p); last = p; } });
          var c = clipRing(pts, 4, 4, size.x - 4, size.y - 4);
          if (c.length < 3 || ringArea(c) < 900) return;
          var o = openPoint(c, hw, hh);
          if (o && (!best || o.d > best.d)) best = o;
        });
        if (best && best.d >= NAME_ROOM) { f.marker.setLatLng(map.containerPointToLatLng([best.x, best.y])); if (!names.hasLayer(f.marker)) f.marker.addTo(names); }
        else if (names.hasLayer(f.marker)) names.removeLayer(f.marker);
      });
    }
    map.on('moveend resize', place);
    map._mcewSheds = {
      on: function () { group.addTo(map); place(); },
      off: function () { map.removeLayer(group); },
      // One watershed stands out; '' for none. Returns its bounds.
      pick: function (code) {
        picked = code || '';
        var out = null;
        feats.forEach(function (f) { var on = f.code === picked; f.shape.setStyle(style(on)); if (on) { f.shape.bringToFront(); out = f.bounds; } });
        return out;
      },
      picked: function () { return picked; }
    };
    return map._mcewSheds;
  }
  function bounds() { var b = data.bounds; return [[b[1], b[0]], [b[3], b[2]]]; }

  window.MCEWSheds = { load: load, at: at, byCode: byCode, about: about, layer: layer, bounds: bounds };
})();
