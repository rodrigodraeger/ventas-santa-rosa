// Uso: node webs.js AAAA-MM-DD
// Baja las ventas de casas, departamentos y terrenos que publica cada inmobiliaria en su propia web,
// las cruza con el relevamiento anterior y escribe webs-AAAA-MM-DD.json (mismo formato que portales-*.json)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const FECHA = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(FECHA || '')) throw new Error('Falta la fecha: node webs.js AAAA-MM-DD');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Hasta tres intentos: algunas webs devuelven a veces una página de espera o cortan la conexión.
// Un 404 es el final del listado y no se reintenta.
async function bajar(url) {
  let error;
  for (let i = 0; i < 3; i++) {
    try {
      const html = execFileSync('curl', ['-sSfL', '-m', '40', '-A', UA, '-H', 'Accept-Language: es-AR', url], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
      await sleep(1200);
      if (!/Please wait while your request is being verified/.test(html)) return html;
      error = new Error('la web pide verificación anti-robot');
    } catch (e) {
      error = e;
      if (/\b404\b/.test(String(e.stderr || ''))) throw e;
    }
    await sleep(4000);
  }
  throw error;
}

const texto = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8211;|&#8212;/g, '-').replace(/&#[0-9]+;/g, ' ')
  .replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

// Cada web: el listado de ventas página por página, dónde empieza cada tarjeta (corte), el patrón del enlace al aviso
// y de qué elemento sale cada dato (clases CSS de esa web). Lo que una web no trae se busca en el texto de la tarjeta.
const TOKKO1 = { corte: '<li prop-id=', titulo: 'prop-desc-tipo-ub', dir: 'prop-desc-dir', precio: 'prop-valor-nro', dorm: 'prop-data2' };
const RH = { corte: '<article class="rh_list_card', titulo: 'rh_list_card__title|<h3', op: 'status', precio: 'price' };
const WEBS = [
  { clave: 'fernandezpropiedades', nombre: 'Fernández Propiedades', ...TOKKO1, pagina: n => `https://www.fernandezpropiedades.com/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.fernandezpropiedades.com' },
  { clave: 'daianareinhard_ni', nombre: 'Daiana Reinhard', ...TOKKO1, pagina: n => `https://www.daianareinhard.com.ar/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.daianareinhard.com.ar' },
  { clave: 'yoffe_propiedades', nombre: 'Yoffe Propiedades', corte: '<a href="/p/', titulo: 'prop_dir', dir: 'prop_titulo', precio: 'prop_operation', pagina: n => `https://www.yoffepropiedades.com.ar/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /^([^"]+)"/, base: 'https://www.yoffepropiedades.com.ar/p/' },
  { clave: 'dominguezdai', nombre: 'Daiana Domínguez', corte: 'prop-id="', titulo: 'prop-card-red-text|<h4', dir: 'card-address', precio: 'fp_price', op: 'prop-card-operation-tag', pagina: n => `https://www.ddnegociosinmobiliarios.com/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.ddnegociosinmobiliarios.com' },
  { clave: 'inmobiliaria.robertoflores', nombre: 'Roberto Flores', corte: '<div class="item">', titulo: '<h2', precio: 'precio', pagina: n => `https://robertoflores.com.ar/s/venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(https:\/\/robertoflores\.com\.ar\/[a-z0-9-]+\/\d+)"/ },
  { clave: 'moranvillabr', nombre: 'Morán Villa', ...RH, pagina: n => `https://moranvilla.com.ar/propiedad/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/moranvilla\.com\.ar\/propiedad\/[^"/]+\/)"/, hasta: 25 },
  { clave: 'rhnegociosinmobiliarios', nombre: 'Heit Propiedades', ...RH, pagina: n => `https://heitpropiedades.com.ar/en-venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/heitpropiedades\.com\.ar\/property\/[^"/]+\/)"/ },
  { clave: 'inmobiliaria.cairnie', nombre: 'Cairnie Propiedades', corte: '<article class="rh_prop_card', titulo: '<h3', op: 'rh_prop_card__status', precio: 'rh_prop_card__price', pagina: n => `https://cairnie.com.ar/Estatus%20de%20la%20propiedad/venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/cairnie\.com\.ar\/propiedad\/[^"/]+\/)"/ },
  { clave: 'alberdi.inmo', nombre: 'Alberdi Inmobiliaria', corte: 'class="views-row"', titulo: 'field-title', dir: 'field-direccion', op: 'field-operacion', usd: 'field-precio-usd', ars: 'field-precio-ars', total: 'field-sup-total', cubierta: 'field-sup-cubierta', dorm: 'field-dormitorios', pagina: n => `https://alberdiinmobiliaria.com.ar/propiedades?page=${n - 1}`, enlace: /href="(\/propiedades\/[a-z0-9-]+)"/, base: 'https://alberdiinmobiliaria.com.ar' },
  { clave: 'ascheribienesraices', nombre: 'Ascheri Bienes Raíces', corte: 'e-loop-item ', titulo: '<h1', precio: '<h2', pagina: n => `https://ascheribienesraices.com.ar/ventas-2/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/ascheribienesraices\.com\.ar\/producto\/[^"/]+\/)"/ },
  { clave: 'inmobiliaria.normavilla', nombre: 'Inmobiliaria Norma Villa', corte: 'listing_wrapper blog2v', titulo: 'blog_unit_title', pagina: n => `https://inmobiliarianormavilla.com.ar/propiedades/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/inmobiliarianormavilla\.com\.ar\/propiedades\/[^"/]+\/)"/ },
  { clave: 'pellegrinobienesraices', nombre: 'Pellegrino Bienes Raíces', corte: 'jet-listing-grid__item', titulo: '<h3', pagina: n => `https://pellegrinobr.com.ar/propiedades/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/pellegrinobr\.com\.ar\/propiedades\/[^"/]+\/)"/ },
  // Webs sumadas con el padrón de inmobiliarias (23/12/2026). En éstas la tarjeta empieza en el enlace al aviso.
  { clave: 'francofiordapropiedades', nombre: 'Franco Fiorda Propiedades', corte: '<a href="/p/', titulo: 'prop_dir', dir: 'prop_titulo', precio: 'prop_operation', pagina: n => `https://www.francofiordapropiedades.com.ar/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /^([^"]+)"/, base: 'https://www.francofiordapropiedades.com.ar/p/' },
  { clave: 'masinmobiliaria', nombre: 'MAS Inmobiliaria', corte: 'href="/propiedad/', pagina: n => `https://masinmobiliaria.com.ar/propiedades?operacion=VENTA${n > 1 ? '&page=' + n : ''}`, enlace: /^([^"]+)"/, base: 'https://masinmobiliaria.com.ar/propiedad/' },
  { clave: 'pampaurbana', nombre: 'Pampa Urbana', corte: '<article class="brxe-npwmnx', titulo: '<h2', pagina: n => `https://pampaurbana.ar/propiedades/operacion/venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/pampaurbana\.ar\/propiedad\/[^"]+)"/ },
  { clave: 'perloinmobiliaria', nombre: 'Perlo Inmobiliaria', corte: 'href="https://perloinmobiliaria.com.ar/properties/', titulo: '<h3', pagina: n => `https://perloinmobiliaria.com.ar/properties/search?type=venta${n > 1 ? '&page=' + n : ''}`, enlace: /^(\d+)"/, base: 'https://perloinmobiliaria.com.ar/properties/' },
  { clave: 'franconegociosinmobiliarios', nombre: 'Franco Negocios Inmobiliarios', corte: 'href="https://franconegociosinmobiliarios.com.ar/?property=', pagina: n => `https://franconegociosinmobiliarios.com.ar/?property_status=venta${n > 1 ? '&paged=' + n : ''}`, enlace: /^([a-z0-9-]+)"/, base: 'https://franconegociosinmobiliarios.com.ar/?property=' },
  // Webs sumadas el 24/12/2026
  { clave: 'leonardolang.inmobiliaria', nombre: 'Leonardo Lang', corte: 'prop-id="', titulo: 'prop-card-red-text|<h4', dir: 'card-address', precio: 'fp_price', op: 'prop-card-operation-tag', pagina: n => `https://www.langcamposypropiedades.com.ar/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.langcamposypropiedades.com.ar' },
  { clave: 'mariapicoinmobiliaria', nombre: 'María Pico', ...TOKKO1, pagina: n => `https://www.mariapicoinmobiliaria.com.ar/Venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.mariapicoinmobiliaria.com.ar' },
  { clave: 'pinogalant', nombre: 'Pino Galant', corte: '<article class="pg-card">', titulo: 'pg-card-type|pg-card-bar-address', dir: 'pg-card-bar-address', precio: 'pg-card-price', pagina: n => `https://pinogalant.com.ar/propiedades?operation=venta${n > 1 ? '&page=' + n : ''}`, enlace: /href="(\/propiedades\/\d+)"/, base: 'https://pinogalant.com.ar' },
  { clave: 'pspropiedades', nombre: 'Pablo Segovia Propiedades', corte: '<a href="https://ps-propiedades.com.ar/propiedades/', titulo: 'bg-secondary text-white|text-gray-900 text-lg', precio: 'text-secondary font-semibold', pagina: n => `https://ps-propiedades.com.ar/propiedades/ventas${n > 1 ? '?page=' + n : ''}`, enlace: /^([^"]+)"\s+class="group/, base: 'https://ps-propiedades.com.ar/propiedades/' },
  { clave: 'tierrabuenainmobiliaria', nombre: 'Tierra Buena', corte: '<div class="aviso">', titulo: 'titulo', dir: 'dir', op: 'op', precio: 'precio', dorm: 'dorm', pagina: () => 'https://tierrabuena.com.ar/', hasta: 1, preparar: tarjetasTierraBuena, enlace: /href="(#p-[^"]+)"/, base: 'https://tierrabuena.com.ar/' },
];

// Tierra Buena trae los avisos en una lista de JavaScript dentro de la página: se pasan a tarjetas
function tarjetasTierraBuena(html) {
  const lista = html.slice(html.indexOf('const PROPS = ['), html.indexOf('const PROP_WA'));
  return lista.split(/\{id:"/).slice(1).map(b => {
    const dato = k => (b.match(new RegExp(`\\b${k}:"([^"]*)"`)) || [])[1] || '';
    const n = k => (b.match(new RegExp(`\\b${k}:(\\d+)`)) || [])[1] || '';
    if (!/santa rosa|toay|cuesta del sur/i.test(dato('loc'))) return '';
    return `<div class="aviso"><a href="#p-${b.slice(0, b.indexOf('"'))}"></a><p class="titulo">${dato('tipo')}: ${dato('titulo')}</p><p class="dir">${dato('dir')}</p><p class="op">${dato('op')}</p><p class="precio">${n('precio') ? dato('mon') + ' ' + n('precio') : 'Consultar'}</p><p class="dorm">${n('dorm')}</p> ${dato('loc')} ${dato('medidas')}</div>`;
  }).join('');
}

// Texto del primer elemento con esa clase (o etiqueta, si empieza con <); con "|" se prueban varias y se juntan
function de(card, sel) {
  if (!sel) return null;
  const partes = sel.split('|').map(s => {
    const re = s.startsWith('<') ? new RegExp(`${s}[^>]*>([\\s\\S]*?)</${s.slice(1)}>`, 'i')
      : new RegExp(`class="[^"]*\\b${s}\\b[^"]*"[^>]*>([\\s\\S]*?)</(?:div|span|p|a|h\\d|li|td)>`, 'i');
    const m = card.match(re);
    return m ? texto(m[1]) : '';
  }).filter(Boolean);
  return partes.length ? partes.join(' ') : null;
}

// Fuera de Santa Rosa y Toay: lo que nombra otra localidad no entra
const OTRAS = /anguil|catril[oó]|bernasconi|ataliva roca|macach[ií]n|la gloria|winifreda|castex|quem[uú]|general pico|gral\.? pico|capital federal|caba\b|belgrano, capital|naic[oó]|victorica|uriburu|lonquimay|doblas|miguel can[eé]|realic[oó]|guatrach[eé]|santa isabel|mauricio mayer|unanue|villa maza|c[oó]rdoba\b|mendoza\b|bariloche|alpachiri|jacinto arauz|colonia bar[oó]n|intendente alvear|ingeniero luiggi|trenel|toay\s*-\s*ruta 35/i;

function tipoDe(t) {
  const s = t.toLowerCase();
  if (/\blocal\b|oficina|galp[oó]n|cochera|fondo de comercio|campo\b|chacra|\bha\.|hect[aá]rea|dep[oó]sito|edificio comercial|multirrenta|multirenta|complejo|hotel|hostel|caba[ñn]a|sal[oó]n|estaci[oó]n de servicio/.test(s)) return null;
  if (/departamento|depto|dpto|monoambiente|d[uú]plex|\bph\b/.test(s)) return 'depto';
  if (/terreno|\blote/.test(s)) return 'terreno';
  if (/casa/.test(s) && !/quinta/.test(s)) return 'casa';
  return null;
}
const num = s => s == null ? null : +String(s).replace(/\.(?=\d{3}\b)/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
const absurdo = (monto, moneda) => monto != null && monto < (moneda === 'USD' ? 5000 : 5000000);

function precioDe(t) {
  if (!t) return { precio: null, moneda: null };
  const usd = t.match(/(?:USD|U\$S|U\$D|US\$|u\$s)\s?\$?\s?([\d.,]+)/i) || t.match(/([\d.,]{5,})\s?(?:USD|U\$S|U\$D)\b/i);
  if (usd) return { precio: num(usd[1]), moneda: 'USD' };
  const ars = t.match(/(?:ARS|\$)\s?([\d.,]{6,})/);
  if (ars) return { precio: num(ars[1]), moneda: 'ARS' };
  return { precio: null, moneda: null };
}

// Calle y número (o "al 600") dentro de un texto. Antes se cortan las palabras que no son parte de una calle.
const RUIDO = /(?:^|[\s,.:;(/])(?:en|venta|vendo|vende|calle|sobre|s\/|casa|casas|departamentos?|depto|dpto|monoambientes?|terrenos?|lotes?|loteo|d[uú]plex|ubicaci[oó]n|ubicad[oa]|santa rosa|la pampa|capital|toay|[aá]rea|habitaciones|dormitorios?|dorm\.?|edificio|barrio|b°|u\$s|usd|ars|precio|ref\.?|ver propiedad|piso|planta|alta|baja|entre|esquina|esq\.?|frente|a estrenar|excelente|oportunidad|categor[ií]a|mza|manzana)(?=$|[\s,.:;)])/gi;
function calle(t) {
  if (!t) return null;
  const limpio = t.replace(/\b(?:N\.?\s?[°º]|Nro\.?)\s?/gi, ' ').replace(/[–—|•🏡🏢📍✔️❇️🔷]/g, ' | ').replace(RUIDO, ' | ');
  const m = limpio.match(/((?:Av(?:da|enida)?\.?\s)?(?:\d{1,2}\s(?:de|De|DE)\s)?[A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ.']+(?:\s[\wÁÉÍÓÚÑáéíóúñ.']+){0,3}?)\s+(?:[Aa][Ll]\s)?(\d{2,5})(?!\d|[.,]\d|\s?m[²2]|\s?(?:mts|ha|USD|U\$S))/);
  if (!m || /^\d+$/.test(m[1])) return null;
  return `${m[1]} ${m[2]}`.replace(/\s+/g, ' ').trim();
}

function aviso(web, url, card) {
  const t = texto(card);
  const slug = decodeURIComponent(url.split('/').filter(Boolean).pop()).replace(/[-_]+/g, ' ');
  const titulo = de(card, web.titulo) || slug;
  const op = de(card, web.op);
  // Solo ventas: si la web marca la operación, tiene que decir venta
  if (op && !/venta/i.test(op)) return null;
  if (!op && /alquiler|alquilad[oa]/i.test(`${titulo} ${slug} ${t.slice(0, 600)}`) && !/venta/i.test(`${titulo} ${slug}`)) return null;
  if (/\bvendid[oa]\b/i.test(`${titulo} ${t.slice(0, 300)}`)) return null;
  // El tipo sale de la frase "Casa en venta" si la hay; si no, del título; "Sup. terreno" no cuenta como terreno
  const frase = (t.match(/(casa quinta|casa|departamento|monoambiente|d[uú]plex|ph|terreno|lote|local|oficina|galp[oó]n|chacra|campo|quinta)s?\s+en\s+(?:permuta,\s*)?venta/i) || [])[0];
  const sinSup = t.slice(0, 300).replace(/(?:sup(?:erficie)?\.?\s*(?:de\s*)?terreno|terreno\s*:)/gi, ' ');
  const tipo = frase ? tipoDe(frase) : tipoDe(`${titulo} ${slug}`) || tipoDe(sinSup);
  if (!tipo) return null;
  const lugar = `${titulo} ${slug} ${de(card, web.dir) || ''} ${t.slice(0, 400)}`;
  if (OTRAS.test(lugar)) return null;
  let { precio, moneda } = web.usd ? precioDe('USD ' + (de(card, web.usd) || '')) : precioDe(de(card, web.precio) || t);
  if (web.usd && !precio) ({ precio, moneda } = precioDe('$ ' + (de(card, web.ars) || '')));
  const m2 = [...t.matchAll(/([\d.,]+)\s?m(?:²|2|ts2)(?![\d])/gi)].map(m => num(m[1])).filter(v => v > 10 && v < 100000);
  const cubTxt = de(card, web.cubierta) || (t.match(/(?:cubierta|construida)[^\d]{0,15}([\d.,]+)/i) || [])[1];
  const totTxt = de(card, web.total) || (t.match(/(?:terreno|superficie total|sup\. total)[^\d]{0,15}([\d.,]+)\s?m/i) || [])[1];
  const cub = num((String(cubTxt || '').match(/[\d.,]+/) || [])[0]) || null;
  const tot = num((String(totTxt || '').match(/[\d.,]+/) || [])[0]) || null;
  const dormTxt = de(card, web.dorm) || (t.match(/(\d+)\s*dorm/i) || t.match(/(?:dormitorios|habitaciones)\s*:?\s*(\d+)/i) || [])[1];
  const dorm = dormTxt && /^\s*\d+\s*$/.test(dormTxt) && +dormTxt <= 10 ? +dormTxt : null;
  const direccion = calle(de(card, web.dir)) || calle(titulo) || calle(t.slice(0, 500));
  const f = {
    id: `web-${web.clave}-${url.replace(/\/$/, '').split(/[/=]/).pop().slice(0, 60)}`,
    fuente: 'Web', tipo, inmobiliaria: web.nombre, titulo: titulo.slice(0, 160),
    direccion,
    localidad: /toay|lowo|cuesta del sur|la macarena|la 33\b/i.test(lugar) ? 'Toay' : 'Santa Rosa',
    lat: null, lon: null, precision: null,
    precio, moneda,
    sup_total: tot && tot > 10 ? tot : tipo === 'terreno' ? m2[0] ?? null : null,
    sup_cubierta: tipo === 'terreno' ? null : cub && cub > 10 ? cub : m2.find(v => v !== tot) ?? null,
    dorm: tipo === 'terreno' || !dorm ? null : dorm,
    estado: /reservad/i.test(`${titulo} ${op || ''}`) ? 'reservado' : 'disponible',
    url
  };
  if (absurdo(f.precio, f.moneda)) { f.precio_nota = `Figura ${f.moneda} ${f.precio}`; f.precio = null; }
  return f;
}

async function leerWeb(web) {
  const filas = {};
  for (let n = 1; n <= (web.hasta || 15); n++) {
    let html;
    try { html = await bajar(web.pagina(n)); } catch (e) { if (n === 1) throw e; break; }
    // Algunas webs devuelven de vez en cuando una página corta sin avisos: se pide otra vez antes de dar el listado por terminado
    if (web.preparar) html = web.preparar(html);
    if (!html.includes(web.corte)) { await sleep(5000); try { html = await bajar(web.pagina(n)); } catch (e) { if (n === 1) throw e; break; } }
    // Si una tarjeta tiene varios enlaces al mismo aviso (foto, título, botón), sus pedazos se juntan
    const tarjetas = new Map();
    for (const card of html.split(web.corte).slice(1)) {
      const m = card.match(web.enlace);
      if (!m) continue;
      const url = (web.base && !m[1].startsWith('http') ? web.base : '') + m[1];
      if (url in filas) continue;
      tarjetas.set(url, (tarjetas.get(url) || '') + web.corte + card.slice(0, 15000));
    }
    const nuevos = tarjetas.size;
    for (const [url, card] of tarjetas) filas[url] = aviso(web, url, card);
    // Una primera página sin ninguna tarjeta es una página de espera o un cambio de diseño, no una web vacía
    if (n === 1 && !nuevos) throw new Error('la primera página no trae avisos');
    if (!nuevos) break;
  }
  return Object.values(filas).filter(Boolean);
}

(async () => {
  const caidos = [];
  const hoy = [];
  for (const web of WEBS) {
    try {
      const filas = await leerWeb(web);
      console.log(`${web.nombre}: ${filas.length} ventas de casas, deptos y terrenos en Santa Rosa y Toay`);
      hoy.push(...filas);
    } catch (e) { caidos.push(web.nombre); console.log(`NO SE PUDO LEER ${web.nombre}: ${e.message}`); }
  }
  const previos = fs.readdirSync(DIR).filter(f => /^webs-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `webs-${FECHA}.json`).sort();
  const antes = previos.length ? JSON.parse(fs.readFileSync(path.join(DIR, previos.at(-1)), 'utf8')) : [];
  const viejo = Object.fromEntries(antes.map(f => [f.id, f]));
  const salida = hoy.map(f => ({ ...f, primera_vez: viejo[f.id]?.primera_vez || FECHA, ultima_vez: FECHA }));
  // Lo que estaba en la web y ya no aparece se da por retirado, salvo que esa web no se haya podido leer hoy
  const vistos = new Set(hoy.map(f => f.id));
  // Si una web pierde de golpe más de la mitad de sus avisos (y eran 8 o más), el listado se cortó a mitad de camino: no se dan bajas
  for (const web of WEBS) {
    const tenia = antes.filter(f => f.inmobiliaria === web.nombre && f.estado !== 'retirado');
    const siguen = tenia.filter(f => vistos.has(f.id)).length;
    if (!caidos.includes(web.nombre) && tenia.length >= 8 && siguen < tenia.length / 2) {
      caidos.push(web.nombre);
      console.log(`LECTURA INCOMPLETA ${web.nombre}: siguen ${siguen} de ${tenia.length}; no se dan bajas`);
    }
  }
  for (const f of antes) {
    if (vistos.has(f.id)) continue;
    if (caidos.includes(f.inmobiliaria) || f.estado === 'retirado') { salida.push(f); continue; }
    // El listado a veces se saltea avisos: solo se da de baja si la ficha ya no existe o dice vendido
    let baja = false;
    try {
      const html = await bajar(f.url);
      const titulo = texto((html.match(/<title[^>]*>[\s\S]*?<\/title>/i) || [''])[0] + ' ' + (html.match(/<h1[\s\S]*?<\/h1>/i) || [''])[0]);
      baja = /vendid[oa]|no encontrad|not found/i.test(titulo);
    } catch (e) { baja = /\b(404|410)\b/.test(String(e.stderr || '')); }
    if (baja) console.log(`BAJA ${f.inmobiliaria}: ${f.url}`);
    salida.push(baja ? { ...f, estado: 'retirado', retirado: FECHA } : f);
  }
  fs.writeFileSync(path.join(DIR, `webs-${FECHA}.json`), JSON.stringify(salida, null, 1));

  const consultasPath = path.join(DIR, 'geo-consultas.json');
  const consultas = JSON.parse(fs.readFileSync(consultasPath, 'utf8'));
  for (const f of hoy) {
    if (consultas[f.id] || !f.direccion) continue;
    consultas[f.id] = { a: f.direccion + (f.localidad === 'Toay' ? ', Toay' : '') };
  }
  fs.writeFileSync(consultasPath, JSON.stringify(consultas, null, 1));
  console.log(`${hoy.length} avisos en ${WEBS.length - caidos.length} webs; ${hoy.filter(f => !viejo[f.id]).length} nuevos`);
})();
