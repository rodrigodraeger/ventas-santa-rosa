// Uso: node geocodificar.js  (lee geo-consultas.json, guarda resultados en geo-cache.json)
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const UA = 'mapa-inmobiliario/1.0';
// Santa Rosa y Toay
const BBOX = { s: -36.70, w: -64.42, n: -36.56, e: -64.22 };

const consultas = JSON.parse(fs.readFileSync(path.join(DIR, 'geo-consultas.json'), 'utf8'));
const cachePath = path.join(DIR, 'geo-cache.json');
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const llano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// "Urquiza al 400", "25 de Mayo 300": la altura es el número que no forma parte del nombre de la calle
const altura = q => +(q.match(/\s(\d{1,5})\b(?!\s+de\s)/) || [])[1] || null;

async function nominatim(q) {
  const loc = /toay/i.test(q) ? '' : ', Santa Rosa';
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ar&bounded=1'
    + `&viewbox=${BBOX.w},${BBOX.n},${BBOX.e},${BBOX.s}`
    + '&q=' + encodeURIComponent(q + loc + ', La Pampa');
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Nominatim ${r.status} para "${q}"`);
  const j = await r.json();
  await sleep(1100);
  if (!j.length) return null;
  return { lat: +j[0].lat, lon: +j[0].lon, tipo: j[0].addresstype, nombre: j[0].display_name };
}

async function overpass(q) {
  // Los servidores públicos de Overpass devuelven 502/504 seguido: se prueba el siguiente
  const servidores = ['https://overpass-api.de', 'https://overpass.kumi.systems', 'https://overpass.private.coffee'];
  const estados = [];
  for (let intento = 0; intento < 3; intento++) {
    for (const s of servidores) {
      try {
        const r = await fetch(s + '/api/interpreter', {
          method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent('[out:json][timeout:60];' + q)
        });
        if (r.ok) return (await r.json()).elements;
        estados.push(`${s}: ${r.status}`);
      } catch (e) {
        estados.push(`${s}: ${e.cause ? e.cause.code : e.message}`);
      }
      await sleep(3000);
    }
  }
  throw new Error(`Overpass falló: ${estados.join(', ')}`);
}

// Santa Rosa y Toay repiten nombres de calles: esquinas y alturas se buscan de un solo lado
const LADO = { santarosa: { w: -64.345, e: BBOX.e }, toay: { w: BBOX.w, e: -64.32 } };

async function interseccion(a, b, toay) {
  const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[aá]/gi, '[aá]').replace(/[eé]/gi, '[eé]')
    .replace(/[ií]/gi, '[ií]').replace(/[oó]/gi, '[oó]').replace(/[uú]/gi, '[uú]');
  const { w, e } = toay ? LADO.toay : LADO.santarosa;
  const bb = `${BBOX.s},${w},${BBOX.n},${e}`;
  const [n] = await overpass(`way["highway"]["name"~"${rx(a)}",i](${bb})->.a;way["highway"]["name"~"${rx(b)}",i](${bb})->.b;node(w.a)(w.b);out;`);
  await sleep(1500);
  return n ? { lat: n.lat, lon: n.lon, tipo: 'esquina', nombre: `${a} y ${b}` } : null;
}

// Nominatim conoce pocas alturas. En OpenStreetMap están numeradas las esquinas de muchas calles, y en la cuadrícula las
// paralelas numeran igual: la altura sale de la calle misma o, si no tiene números, de las paralelas más cercanas.
// Medido con 440 direcciones que Nominatim conoce, sin los números de la propia calle: la mitad cae a menos de 13 metros
// y nueve de cada diez a menos de 45.
const enMetros = p => ({ x: p.lon * 89400, y: p.lat * 111320 });

async function bajarPlano() {
  const bb = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
  const todo = await overpass(`(nwr["addr:housenumber"]["addr:street"](${bb});way["highway"]["name"](${bb}););out geom;`);
  const numeros = {}, tramos = [];
  for (const { tags, bounds: b, lat, lon } of todo) {
    const n = parseInt(tags['addr:housenumber']);
    if (isNaN(n)) continue;
    const calle = llano(tags['addr:street']), p = b ? { lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 } : { lat, lon };
    (numeros[calle + (p.lon < -64.335)] ??= []).push({ calle, n, ...enMetros(p) });
  }
  // Un tramo va de cada número al primero que está una cuadra más adelante
  for (const lista of Object.values(numeros)) {
    lista.sort((a, b) => a.n - b.n);
    for (const a of lista) {
      const b = lista.find(p => p.n >= a.n + 80);
      if (!b || b.n - a.n > 500) continue;
      const largo = Math.hypot(b.x - a.x, b.y - a.y);
      if (largo > (b.n - a.n) * 0.55 && largo < (b.n - a.n) * 1.9) tramos.push({ a, b, largo, ux: (b.x - a.x) / largo, uy: (b.y - a.y) / largo });
    }
  }
  return { tramos, vias: todo.filter(e => e.tags.highway && e.geometry).map(e => ({ calle: llano(e.tags.name), puntos: e.geometry })) };
}

let plano;
async function porAltura(lugar, n, toay) {
  plano ??= await bajarPlano();
  const calle = lugar.split(',').map(llano).find(c => plano.vias.some(v => v.calle === c));
  const { w, e } = toay ? LADO.toay : LADO.santarosa;
  let mejor = null;
  for (const { puntos } of plano.vias.filter(v => v.calle === calle)) for (let i = 1; i < puntos.length; i++) {
    if (puntos[i].lon < w || puntos[i].lon > e) continue;
    const p = enMetros(puntos[i - 1]), q = enMetros(puntos[i]), d = Math.hypot(q.x - p.x, q.y - p.y);
    for (let s = 0; s < d; s += 10) {
      const x = p.x + (q.x - p.x) * s / d, y = p.y + (q.y - p.y) * s / d;
      const cerca = {}; // de cada calle paralela, qué número tiene a esta altura y a cuántos metros pasa
      for (const t of plano.tramos) {
        const dx = x - t.a.x, dy = y - t.a.y;
        if (Math.abs(dx) > 900 || Math.abs(dy) > 900) continue;
        // Entre calles distintas, solo tramos de una o dos cuadras. La 13 de Caballería numera por su cuenta
        if (t.a.calle !== calle && (t.b.n - t.a.n > 260 || /circunvalacion 13/.test(t.a.calle))) continue;
        const avance = (dx * t.ux + dy * t.uy) / t.largo, lejos = Math.abs(dx * t.uy - dy * t.ux);
        if (avance < -0.1 || avance > 1.1 || lejos > 700 || Math.abs(t.ux * (q.x - p.x) + t.uy * (q.y - p.y)) < 0.966 * d) continue;
        if (!(cerca[t.a.calle]?.lejos <= lejos)) cerca[t.a.calle] = { lejos, n: t.a.n + avance * (t.b.n - t.a.n) };
      }
      const tres = cerca[calle] ? [cerca[calle]] : Object.values(cerca).sort((a, b) => a.lejos - b.lejos).slice(0, 3);
      if (!tres.length) continue;
      const medio = tres.length === 3 ? tres.map(t => t.n).sort((a, b) => a - b)[1] : tres[0].n;
      const error = Math.abs(medio - n);
      // Primero los números propios; si no hay, el punto donde más paralelas coinciden y más cerca pasan
      const costo = cerca[calle] ? error - 100 : error + 15 * (3 - tres.filter(t => Math.abs(t.n - medio) < 60).length) + tres[0].lejos / 20;
      if (error <= 40 && !(mejor?.costo <= costo)) mejor = { costo, x, y };
    }
  }
  return mejor && { lat: mejor.y / 111320, lon: mejor.x / 89400, tipo: 'altura', nombre: `${calle} ${n}`, precision: 'altura' };
}

(async () => {
  for (const [id, c] of Object.entries(consultas)) {
    const key = JSON.stringify(c);
    if (cache[key] !== undefined) continue;
    let res;
    if (c.a) {
      res = await nominatim(c.a);
      const n = altura(c.a);
      // Exacta si el resultado trae la altura: "564, Urquiza", "Frávega, 267, Coronel Gil"
      if (res) res.precision = n && res.nombre.split(', ').includes(String(n)) ? 'exacta' : 'calle';
      if (res?.precision === 'calle' && n) res = await porAltura(res.nombre, n, /toay/i.test(c.a)) || res;
    } else {
      res = c.p ? await nominatim(c.p) : await interseccion(c.x[0], c.x[1], c.toay);
      if (res) res.precision = c.p ? 'barrio' : 'esquina';
    }
    cache[key] = res;
    console.log(id, res ? `${res.precision} ${res.lat.toFixed(5)},${res.lon.toFixed(5)}` : 'SIN RESULTADO');
    fs.writeFileSync(cachePath, JSON.stringify(cache, null, 1));
  }
})();
