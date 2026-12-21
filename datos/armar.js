// Uso: node armar.js  (junta portales-AAAA-MM-DD.json + geo-cache.json y escribe ../index.html)
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const FECHA = '2026-12-21';
const PLAZA = { lat: -36.62030, lon: -64.29060 }; // Plaza San Martín
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const leer = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const consultas = leer('geo-consultas.json');
const cache = leer('geo-cache.json');
const correcciones = leer('geo-correcciones.json');

function distancia(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

const filas = leer(`portales-${FECHA}.json`);
for (const f of filas) {
  if (f.id in correcciones) Object.assign(f, correcciones[f.id]);
  else if (f.lat == null && consultas[f.id]) {
    const g = cache[JSON.stringify(consultas[f.id])];
    if (g === undefined) throw new Error(`Falta geocodificar ${f.id}: corré node geocodificar.js`);
    if (g) Object.assign(f, { lat: g.lat, lon: g.lon, precision: g.precision });
  }
  f.metros = f.lat != null ? distancia(PLAZA, f) : null;
  f.usd_m2 = f.moneda === 'USD' && f.precio && f.sup_total ? Math.round(f.precio / f.sup_total) : null;
}

// La misma propiedad publicada en dos portales o por dos inmobiliarias: mismo tipo, precio y superficie total
const vistas = {};
for (const f of filas.filter(f => f.estado === 'disponible')) {
  if (!f.precio || !f.sup_total) continue;
  const clave = [f.tipo, f.moneda, f.precio, f.sup_total].join('|');
  if (vistas[clave]) f.duplicadoDe = vistas[clave];
  else vistas[clave] = f.id;
}

const disponibles = filas.filter(f => f.estado === 'disponible');
const fuera = filas.filter(f => f.estado !== 'disponible');
const [a, m, d] = FECHA.split('-');
// Los títulos vienen de los portales: se escapan para que un "</script>" no corte la página
const js = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const html = fs.readFileSync(path.join(DIR, 'plantilla.html'), 'utf8')
  .replace('/*DATOS*/[]', () => js(disponibles))
  .replace('/*FUERA*/[]', () => js(fuera))
  .replace('/*PLAZA*/{}', () => js(PLAZA))
  .replace(/__FECHA__/g, `${+d} de ${MESES[m - 1]} de ${a}`);
fs.writeFileSync(path.join(DIR, '..', 'index.html'), html);

const unicos = disponibles.filter(f => !f.duplicadoDe);
const cuenta = t => unicos.filter(f => f.tipo === t).length;
console.log(`${unicos.length} propiedades disponibles (${cuenta('casa')} casas, ${cuenta('depto')} deptos, ${cuenta('terreno')} terrenos), ${unicos.filter(f => f.lat != null).length} en el mapa, ${disponibles.length - unicos.length} repetidas`);
console.log(`${fuera.length} fuera del mapa (${fuera.filter(f => f.estado === 'reservado').length} reservadas, ${fuera.filter(f => f.estado === 'retirado').length} retiradas)`);
