// Uso: node portales.js AAAA-MM-DD
// Baja las ventas de casas, departamentos y terrenos de Santa Rosa y Toay publicadas en Zonaprop y MercadoLibre,
// las cruza con el relevamiento anterior y escribe portales-AAAA-MM-DD.json
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const FECHA = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(FECHA || '')) throw new Error('Falta la fecha: node portales.js AAAA-MM-DD');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const BBOX = { s: -36.70, w: -64.42, n: -36.56, e: -64.22 };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Con curl y no con fetch: Zonaprop le devuelve 403 al fetch de Node
async function bajar(url) {
  const html = execFileSync('curl', ['-sSfL', '-A', UA, '-H', 'Accept-Language: es-AR', url], { encoding: 'utf8', maxBuffer: 64 << 20 });
  await sleep(1500);
  return html;
}

// Devuelve el objeto JSON que empieza en la posición i del texto y la posición donde termina
function objetoEn(s, i) {
  let d = 0, q = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (q) { if (c === '\\') k++; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if (c === '{') d++;
    else if (c === '}' && --d === 0) return [JSON.parse(s.slice(i, k + 1)), k + 1];
  }
  throw new Error('JSON sin cerrar');
}

const dentro = (lat, lon) => lat > BBOX.s && lat < BBOX.n && lon > BBOX.w && lon < BBOX.e;
// Un precio de relleno ("US$ 1", "US$ 100") no es un precio: va como null y se anota lo que figuraba
const absurdo = (monto, moneda) => monto != null && monto < (moneda === 'USD' ? 5000 : 5000000);
function limpiar(f) { if (absurdo(f.precio, f.moneda)) { f.precio_nota = `Figura ${f.moneda} ${f.precio}`; f.precio = null; } return f; }
const numero = v => v == null || v === '' ? null : +String(v).replace(/\./g, '').replace(',', '.');

async function zonaprop() {
  const filas = {};
  const TIPOS = { casas: 'casa', 'quintas-vacacionales': 'casa', departamentos: 'depto', terrenos: 'terreno' };
  for (const [slug, tipo] of Object.entries(TIPOS)) {
    for (const loc of ['santa-rosa-la-pampa', 'toay']) {
      for (let pg = 1; pg < 30; pg++) {
        const html = await bajar(`https://www.zonaprop.com.ar/${slug}-venta-${loc}${pg > 1 ? '-pagina-' + pg : ''}.html`);
        const i = html.indexOf('window.__PRELOADED_STATE__');
        if (i < 0) throw new Error(`Zonaprop cambió la página (${slug} ${loc} ${pg})`);
        const lista = objetoEn(html, html.indexOf('{', i))[0].listStore?.listPostings || [];
        const nuevos = lista.filter(p => !filas['zp-' + p.postingId]);
        let agregados = 0;
        for (const p of nuevos) {
          let g = p.postingLocation?.postingGeolocation?.geolocation;
          // El centro de Santa Rosa que pone el portal cuando no encuentra la dirección
          if (g?.latitude === -36.620922 && g.longitude === -64.2912369) g = null;
          const nombres = [];
          for (let l = p.postingLocation?.location; l; l = l.parent) nombres.push(l.name);
          const enZona = g ? dentro(g.latitude, g.longitude) : nombres.includes('Santa Rosa') || nombres.includes('Toay');
          if (!enZona) continue;
          const precio = p.priceOperationTypes?.[0]?.prices?.[0];
          const f = p.mainFeatures || {};
          filas['zp-' + p.postingId] = {
            id: 'zp-' + p.postingId, fuente: 'Zonaprop', tipo,
            inmobiliaria: p.publisher?.publisherTypeId === '1' ? 'Particular' : p.publisher?.name || null,
            titulo: (p.title || p.generatedTitle || '').replace(/&sup2;/g, '²') || null,
            // A veces trae la dirección de Google entera: "Urquiza 417, L6300EAI Santa Rosa, La Pampa, Argentina"
            direccion: (p.postingLocation?.address?.name || '').replace(/(^|, )(L\d{4}\w* )?(Santa Rosa|Toay), La Pampa.*$/, '') || null,
            localidad: nombres.includes('Toay') ? 'Toay' : 'Santa Rosa',
            lat: g ? g.latitude : null, lon: g ? g.longitude : null,
            precision: g ? (p.postingLocation.address?.visibility === 'EXACT' ? 'exacta' : 'barrio') : null,
            precio: precio ? precio.amount : null, moneda: precio ? (precio.currency === 'USD' ? 'USD' : 'ARS') : null,
            sup_total: numero(f.CFT100?.value), sup_cubierta: numero(f.CFT101?.value), dorm: numero(f.CFT2?.value),
            estado: p.reserved ? 'reservado' : 'disponible',
            url: 'https://www.zonaprop.com.ar' + p.url
          };
          agregados++;
        }
        // Pasado el final, Zonaprop rellena con avisos de otras localidades
        if (!agregados) break;
      }
    }
  }
  return Object.values(filas);
}

async function mercadolibre() {
  const filas = {};
  for (const loc of ['santa-rosa', 'toay']) {
    for (let desde = 1; desde < 2000; desde += 48) {
      const html = await bajar(`https://inmuebles.mercadolibre.com.ar/venta/la-pampa/${loc}/${desde > 1 ? `_Desde_${desde}_NoIndex_True` : ''}`);
      const vendedor = {}, publicado = {};
      if (/abuse-captcha|suspicious-traffic|account-verification/.test(html)) throw new Error('MercadoLibre pidió verificación anti-robot');
      // product_list es un arreglo de objetos con el vendedor y la fecha de publicación de cada aviso
      for (let k = html.indexOf('"product_list":[') + 16; k > 15 && html[k] === '{';) {
        const [o, fin] = objetoEn(html, k);
        vendedor[o.id] = o.seller?.name || null;
        publicado[o.id] = o.date_posted || null;
        k = html[fin] === ',' ? fin + 1 : fin;
      }
      let nuevos = 0;
      for (let i = 0; (i = html.indexOf('"polycard":{', i)) >= 0;) {
        i += 11;
        const [p] = objetoEn(html, i);
        const id = 'ml-' + p.metadata.id;
        if (filas[id]) continue;
        nuevos++;
        const comp = Object.fromEntries(p.components.map(c => [c.type, c[c.type]]));
        const cabeza = (comp.headline?.text || '').toLowerCase();
        const tipo = /departamento/.test(cabeza) ? 'depto' : /casa|quinta/.test(cabeza) ? 'casa' : /terreno|lote/.test(cabeza) ? 'terreno' : null;
        const lugar = comp.location?.text || '';
        if (!tipo || !/santa rosa|toay/i.test(lugar)) continue;
        const attr = (comp.attributes_list?.texts || []).join(' | ');
        const sup = attr.match(/([\d.,]+) m² (totales|cubiertos)/g) || [];
        const precio = comp.price?.current_price;
        filas[id] = {
          id, fuente: 'MercadoLibre', tipo,
          inmobiliaria: vendedor[p.metadata.id] || 'Particular',
          titulo: comp.title?.text || null,
          direccion: lugar.split(',')[0].replace(/\s+entre\s+.*/i, '').trim() || null,
          localidad: /toay/i.test(lugar) ? 'Toay' : 'Santa Rosa',
          lat: null, lon: null, precision: null,
          precio: precio ? precio.value : null, moneda: precio ? (precio.currency === 'USD' ? 'USD' : 'ARS') : null,
          sup_total: numero((sup.find(s => /totales/.test(s)) || '').split(' ')[0]),
          sup_cubierta: numero((sup.find(s => /cubiertos/.test(s)) || '').split(' ')[0]),
          dorm: numero((attr.match(/(\d+) dorm/) || [])[1]),
          estado: 'disponible',
          publicado: publicado[p.metadata.id] || null,
          url: 'https://' + p.metadata.url
        };
      }
      if (!nuevos) break;
    }
  }
  // Cero avisos es una lectura fallida, no un portal vacío: sin esto se darían de baja todos
  if (!Object.keys(filas).length) throw new Error('MercadoLibre no devolvió ningún aviso');
  return Object.values(filas);
}

(async () => {
  // Si un portal no se puede leer (captcha, bloqueo), se avisa y sus avisos anteriores quedan como estaban
  const caidos = [];
  const leer = async (nombre, fn) => { try { return await fn(); } catch (e) { caidos.push(nombre); console.log(`NO SE PUDO LEER ${nombre}: ${e.message}`); return []; } };
  const hoy = [...await leer('Zonaprop', zonaprop), ...await leer('MercadoLibre', mercadolibre)].map(limpiar);
  const previos = fs.readdirSync(DIR).filter(f => /^portales-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `portales-${FECHA}.json`).sort();
  const antes = previos.length ? JSON.parse(fs.readFileSync(path.join(DIR, previos.at(-1)), 'utf8')) : [];
  const viejo = Object.fromEntries(antes.map(f => [f.id, f]));
  const salida = hoy.map(f => ({ ...f, primera_vez: viejo[f.id]?.primera_vez || FECHA, ultima_vez: FECHA }));
  // Lo que estaba publicado y ya no aparece se da por retirado: puede estar vendido, pero el portal no lo dice
  const vistos = new Set(hoy.map(f => f.id));
  for (const f of antes) if (!vistos.has(f.id)) salida.push(!caidos.includes(f.fuente) && (f.estado === 'disponible' || f.estado === 'reservado') ? { ...f, estado: 'retirado', retirado: FECHA } : f);
  fs.writeFileSync(path.join(DIR, `portales-${FECHA}.json`), JSON.stringify(salida, null, 1));

  // Las direcciones sin coordenadas van a geocodificar.js
  const consultasPath = path.join(DIR, 'geo-consultas.json');
  const consultas = JSON.parse(fs.readFileSync(consultasPath, 'utf8'));
  for (const f of hoy) {
    if (f.lat != null || consultas[f.id] || !f.direccion) continue;
    const esquina = f.direccion.match(/^(.+?)\s+y\s+(.+)$/i);
    consultas[f.id] = /\d/.test(f.direccion) ? { a: f.direccion + (f.localidad === 'Toay' ? ', Toay' : '') }
      : esquina ? { x: [esquina[1], esquina[2]] } : { p: f.direccion + ', ' + f.localidad };
  }
  fs.writeFileSync(consultasPath, JSON.stringify(consultas, null, 1));

  const n = e => salida.filter(f => f.estado === e).length;
  console.log(`Zonaprop ${hoy.filter(f => f.fuente === 'Zonaprop').length}, MercadoLibre ${hoy.filter(f => f.fuente === 'MercadoLibre').length}`);
  console.log(`${hoy.filter(f => !viejo[f.id]).length} nuevos, ${n('retirado') - antes.filter(f => f.estado === 'retirado').length} retirados desde el relevamiento anterior`);
})();
