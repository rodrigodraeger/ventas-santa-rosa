// Uso: node armar.js  (junta portales-AAAA-MM-DD.json + geo-cache.json y escribe ../index.html)
const fs = require('fs');
const path = require('path');
const { cerrar } = require('./clave.js');

const DIR = __dirname;
const FECHA = '2026-12-25';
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

// Cada fuente aporta su último relevamiento hasta FECHA: portales (Zonaprop y MercadoLibre), webs de las inmobiliarias
// e Instagram (este último se carga desde una sesión con acceso a Chrome; si no hay archivo, no suma nada)
const ultimo = prefijo => fs.readdirSync(DIR).filter(f => new RegExp(`^${prefijo}-\\d{4}-\\d{2}-\\d{2}\\.json$`).test(f) && f <= `${prefijo}-${FECHA}.json`).sort().at(-1);
const archivos = ['portales', 'webs', 'instagram'].map(ultimo).filter(Boolean);
const filas = archivos.flatMap(leer).filter(f => !correcciones[f.id]?.excluir);
console.log(`Fuentes: ${archivos.join(', ')}`);
for (const f of filas) {
  if (f.id in correcciones) Object.assign(f, correcciones[f.id]);
  if (f.precio && !['USD', 'ARS'].includes(f.moneda)) throw new Error(`${f.id}: precio sin moneda válida (${f.moneda})`);
  // Una corrección con lat null deja el aviso sin ubicación
  if (consultas[f.id] && !('lat' in (correcciones[f.id] || {}))) {
    const g = cache[JSON.stringify(consultas[f.id])];
    if (g === undefined) throw new Error(`Falta geocodificar ${f.id}: corré node geocodificar.js`);
    // El mapa de la ficha de una web suele marcar la cuadra o el barrio: si la altura cae cerca, vale más
    if (g && (f.lat == null || (f.precision === 'ficha' && /exacta|altura/.test(g.precision) && distancia(g, f) < 300))) Object.assign(f, { lat: g.lat, lon: g.lon, precision: g.precision });
  }
  f.metros = f.lat != null ? distancia(PLAZA, f) : null;
  // En un departamento cuentan sus metros; en casas y terrenos, los del lote
  const m2 = f.tipo === 'depto' ? f.sup_total || f.sup_cubierta : f.sup_total;
  f.usd_m2 = f.moneda === 'USD' && f.precio && m2 ? Math.round(f.precio / m2) : null;
}

const disponibles = filas.filter(f => f.estado === 'disponible');
const porId = new Map(filas.map(f => [f.id, f]));
for (const f of filas) if (f.duplicadoDe && !porId.has(f.duplicadoDe)) throw new Error(`${f.id} figura como repetido de ${f.duplicadoDe}, que no existe`);

// La misma propiedad publicada en dos portales o por dos inmobiliarias. Se juntan los avisos del mismo tipo que tienen:
// - el mismo precio y la misma superficie total, a menos de 400 metros o sobre la misma calle;
// - la misma calle y altura, aunque el precio sea otro. En un edificio hay varios departamentos: ahí también tiene que coincidir el precio;
// - el mismo precio y la misma cuadra o esquina, si los dormitorios y las superficies no se contradicen.
// Dos avisos de la web de una misma inmobiliaria son siempre dos propiedades, y también dos lotes con distinto número:
// en los loteos hay muchos con precio y medida iguales.
const COMUNES = /^(?:av\w{0,2}|avenida|calle|pje|psje|pasaje|gral|general|cnel|coronel|dr|doctor|pte|pres|presidente|ing|ingeniero|san|santa|barrio|villa|club|campo|lote|loteo|mza|manzana|casa|edificio|esquina|del|las|los|norte|sur|este|oeste)$/;
const callesDe = f => new Set((f.direccion || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/,|\s(?:y|e|e\/|entre|esq\w*|casi)\s/)[0].split(/[^a-z]+/).filter(p => p.length > 2 && !COMUNES.test(p)));
const alturaDe = f => { const n = +((f.direccion || '').match(/\b\d{2,5}\b(?! de )/) || [])[0]; return n % 100 ? n : null; };
const loteDe = f => (`${f.titulo} ${f.direccion}`.match(/\blote (\d+)/i) || [])[1];
const parecidos = (x, y) => !x || !y || Math.abs(x - y) <= 0.1 * Math.max(x, y);
function misma(a, b) {
  if (a.tipo !== b.tipo || (a.fuente === 'Web' && b.fuente === 'Web' && a.inmobiliaria === b.inmobiliaria)) return false;
  if (loteDe(a) && loteDe(b) && loteDe(a) !== loteDe(b)) return false;
  const metros = a.lat != null && b.lat != null ? distancia(a, b) : null;
  const calle = [...callesDe(a)].some(p => callesDe(b).has(p));
  if (metros > 400 && !calle) return false;
  const precio = a.precio && a.precio === b.precio && a.moneda === b.moneda;
  if (precio && a.sup_total && a.sup_total === b.sup_total && (metros != null && metros < 400 || calle)) return true;
  const puerta = calle && alturaDe(a) && alturaDe(a) === alturaDe(b) && !(metros > 400);
  if (puerta && a.tipo !== 'depto') return true;
  return precio && (puerta || calle && metros != null && metros < 150) && parecidos(a.dorm, b.dorm) && parecidos(a.sup_total, b.sup_total) && parecidos(a.sup_cubierta, b.sup_cubierta);
}
const fuera = filas.filter(f => f.estado !== 'disponible');
const raiz = f => f.duplicadoDe ? raiz(porId.get(f.duplicadoDe)) : f;
const vistos = [];
for (const f of [...disponibles, ...fuera]) {
  const igual = !f.duplicadoDe && vistos.find(g => raiz(g) !== f && misma(g, f));
  if (igual) f.duplicadoDe = raiz(igual).id;
  vistos.push(f);
}
// Todos los repetidos apuntan al mismo aviso; si ese ya se retiró, lo releva el primero que sigue publicado
const relevo = {};
for (const f of disponibles.filter(f => f.duplicadoDe)) {
  const r = raiz(f);
  if (r.estado !== 'retirado') f.duplicadoDe = r.id;
  else if (relevo[r.id]) f.duplicadoDe = relevo[r.id];
  else { relevo[r.id] = f.id; delete f.duplicadoDe; }
}

const [a, m, d] = FECHA.split('-');
// Los títulos vienen de los portales: se escapan para que un "</script>" no corte la página
const js = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
// Un aviso caído de una propiedad que sigue publicada en otro lado no va al registro
const registro = fuera.filter(f => !f.duplicadoDe);
const html = fs.readFileSync(path.join(DIR, 'plantilla.html'), 'utf8')
  .replace('/*DATOS*/[]', () => js(disponibles))
  .replace('/*FUERA*/[]', () => js(registro))
  .replace('/*PLAZA*/{}', () => js(PLAZA))
  .replace(/__FECHA__/g, `${+d} de ${MESES[m - 1]} de ${a}`);
fs.writeFileSync(path.join(DIR, '..', 'index.html'), cerrar(html));
// Copia abierta para probar en esta máquina; .gitignore la deja afuera del repo
fs.writeFileSync(path.join(DIR, '..', 'sin-clave.html'), html);

const unicos = disponibles.filter(f => !f.duplicadoDe);
const cuenta = t => unicos.filter(f => f.tipo === t).length;
console.log(`${unicos.length} propiedades disponibles (${cuenta('casa')} casas, ${cuenta('depto')} deptos, ${cuenta('terreno')} terrenos), ${unicos.filter(f => f.lat != null).length} en el mapa, ${disponibles.length - unicos.length} repetidas`);
console.log(`${registro.length} fuera del mapa (${registro.filter(f => f.estado === 'reservado').length} reservadas, ${registro.filter(f => f.estado === 'retirado').length} retiradas)`);
