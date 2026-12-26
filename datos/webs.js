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
async function bajar(url, cuerpo) {
  let error;
  for (let i = 0; i < 3; i++) {
    try {
      const html = execFileSync('curl', ['-sSfL', '-m', '40', '-A', UA, '-H', 'Accept-Language: es-AR', ...(cuerpo ? ['-H', 'Content-Type: application/json', '--data', JSON.stringify(cuerpo)] : []), url], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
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
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8211;|&#8212;/g, '-').replace(/&#8217;|&rsquo;|’/g, "'").replace(/&#(?:\d+|x[\da-f]+);/gi, ' ')
  .replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

// Cada web: el listado de ventas página por página, dónde empieza cada tarjeta (corte), el patrón del enlace al aviso
// y de qué elemento sale cada dato (clases CSS de esa web). Lo que una web no trae se busca en el texto de la tarjeta.
const TOKKO1 = { corte: '<li prop-id=', titulo: 'prop-desc-tipo-ub', dir: 'prop-desc-dir', precio: 'prop-valor-nro' };
const RH = { corte: '<article class="rh_list_card', titulo: 'rh_list_card__title|<h3', op: 'status', precio: 'price' };
const WEBS = [
  { clave: 'fernandezpropiedades', nombre: 'Fernández Propiedades', ...TOKKO1, pagina: n => `https://www.fernandezpropiedades.com/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.fernandezpropiedades.com' },
  { clave: 'daianareinhard_ni', nombre: 'Daiana Reinhard', ...TOKKO1, pagina: n => `https://www.daianareinhard.com.ar/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.daianareinhard.com.ar' },
  { clave: 'yoffe_propiedades', nombre: 'Yoffe Propiedades', corte: '<a href="/p/', titulo: 'prop_dir', dir: 'prop_titulo', precio: 'prop_operation', pagina: n => `https://www.yoffepropiedades.com.ar/Venta?p=${n}`, enlace: /^([^"]+)"/, base: 'https://www.yoffepropiedades.com.ar/p/' },
  { clave: 'dominguezdai', nombre: 'Daiana Domínguez', corte: 'prop-id="', titulo: 'prop-card-red-text|<h4', dir: 'card-address', precio: 'fp_price', op: 'prop-card-operation-tag', pagina: n => `https://www.ddnegociosinmobiliarios.com/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.ddnegociosinmobiliarios.com' },
  { clave: 'inmobiliaria.robertoflores', nombre: 'Roberto Flores', corte: '<div class="item">', titulo: '<h2', precio: 'precio', pagina: n => `https://robertoflores.com.ar/s/venta${n > 1 ? '?page=' + n : ''}`, enlace: /href="(https:\/\/robertoflores\.com\.ar\/[a-z0-9-]+\/\d+)"/ },
  { clave: 'moranvillabr', nombre: 'Morán Villa', ...RH, pagina: n => `https://moranvilla.com.ar/propiedad/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/moranvilla\.com\.ar\/propiedad\/[^"/]+\/)"/, hasta: 25, tipos: n => `https://moranvilla.com.ar/wp-json/wp/v2/properties?per_page=100&page=${n}&_fields=link,class_list` },
  { clave: 'rhnegociosinmobiliarios', nombre: 'Heit Propiedades', ...RH, pagina: n => `https://heitpropiedades.com.ar/en-venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/heitpropiedades\.com\.ar\/property\/[^"/]+\/)"/ },
  { clave: 'inmobiliaria.cairnie', nombre: 'Cairnie Propiedades', corte: '<article class="rh_prop_card', titulo: '<h3', op: 'rh_prop_card__status', precio: 'rh_prop_card__price', pagina: n => `https://cairnie.com.ar/Estatus%20de%20la%20propiedad/venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/cairnie\.com\.ar\/propiedad\/[^"/]+\/)"/ },
  { clave: 'alberdi.inmo', nombre: 'Alberdi Inmobiliaria', corte: 'class="views-row"', titulo: 'field-title', dir: 'field-direccion', op: 'field-operacion', usd: 'field-precio-usd', ars: 'field-precio-ars', total: 'field-sup-total', cubierta: 'field-sup-cubierta', dorm: 'field-dormitorios', pagina: n => `https://alberdiinmobiliaria.com.ar/propiedades?page=${n - 1}`, enlace: /href="(\/propiedades\/[a-z0-9-]+)"/, base: 'https://alberdiinmobiliaria.com.ar' },
  { clave: 'ascheribienesraices', nombre: 'Ascheri Bienes Raíces', corte: 'e-loop-item ', titulo: '<h1', precio: '<h2', pagina: n => `https://ascheribienesraices.com.ar/ventas-2/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/ascheribienesraices\.com\.ar\/producto\/[^"/]+\/)"/ },
  { clave: 'inmobiliaria.normavilla', nombre: 'Inmobiliaria Norma Villa', corte: 'listing_wrapper blog2v', titulo: 'blog_unit_title', pagina: n => `https://inmobiliarianormavilla.com.ar/propiedades/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/inmobiliarianormavilla\.com\.ar\/propiedades\/[^"/]+\/)"/ },
  { clave: 'pellegrinobienesraices', nombre: 'Pellegrino Bienes Raíces', corte: 'jet-listing-grid__item', titulo: '<h3', pagina: n => `https://pellegrinobr.com.ar/propiedades/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/pellegrinobr\.com\.ar\/propiedades\/[^"/]+\/)"/ },
  // Webs sumadas con el padrón de inmobiliarias (23/12/2026). En éstas la tarjeta empieza en el enlace al aviso.
  { clave: 'francofiordapropiedades', nombre: 'Franco Fiorda Propiedades', corte: '<a href="/p/', titulo: 'prop_dir', dir: 'prop_titulo', precio: 'prop_operation', pagina: n => `https://www.francofiordapropiedades.com.ar/Venta?p=${n}`, enlace: /^([^"]+)"/, base: 'https://www.francofiordapropiedades.com.ar/p/' },
  { clave: 'masinmobiliaria', nombre: 'MAS Inmobiliaria', leer: leerMas },
  { clave: 'pampaurbana', nombre: 'Pampa Urbana', corte: '<article class="brxe-npwmnx', titulo: '<h2', pagina: n => `https://pampaurbana.ar/propiedades/operacion/venta/${n > 1 ? `page/${n}/` : ''}`, enlace: /href="(https:\/\/pampaurbana\.ar\/propiedad\/[^"]+)"/ },
  { clave: 'perloinmobiliaria', nombre: 'Perlo Inmobiliaria', corte: 'href="https://perloinmobiliaria.com.ar/properties/', titulo: '<h3', pagina: n => `https://perloinmobiliaria.com.ar/properties/search?type=venta${n > 1 ? '&page=' + n : ''}`, enlace: /^(\d+)"/, base: 'https://perloinmobiliaria.com.ar/properties/' },
  { clave: 'franconegociosinmobiliarios', nombre: 'Franco Negocios Inmobiliarios', corte: '<div class="item-listing-wrap', titulo: 'item-title', dir: 'item-address', pagina: n => `https://franconegociosinmobiliarios.com.ar/?property_status=venta${n > 1 ? '&paged=' + n : ''}`, enlace: /property=([a-z0-9-]+)"/, base: 'https://franconegociosinmobiliarios.com.ar/?property=' },
  // Webs sumadas el 24/12/2026
  { clave: 'leonardolang.inmobiliaria', nombre: 'Leonardo Lang', corte: 'prop-id="', titulo: 'prop-card-red-text|<h4', dir: 'card-address', precio: 'fp_price', op: 'prop-card-operation-tag', pagina: n => `https://www.langcamposypropiedades.com.ar/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.langcamposypropiedades.com.ar' },
  { clave: 'mariapicoinmobiliaria', nombre: 'María Pico', ...TOKKO1, pagina: n => `https://www.mariapicoinmobiliaria.com.ar/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.mariapicoinmobiliaria.com.ar' },
  { clave: 'pinogalant', nombre: 'Pino Galant', corte: '<article class="pg-card">', titulo: 'pg-card-type|pg-card-bar-address', dir: 'pg-card-bar-address', precio: 'pg-card-price', pagina: n => `https://pinogalant.com.ar/propiedades?operation=venta${n > 1 ? '&page=' + n : ''}`, enlace: /href="(\/propiedades\/\d+)"/, base: 'https://pinogalant.com.ar' },
  { clave: 'pspropiedades', nombre: 'Pablo Segovia Propiedades', corte: '<a href="https://ps-propiedades.com.ar/propiedades/', titulo: 'bg-secondary text-white|text-gray-900 text-lg', precio: 'text-secondary font-semibold', pagina: n => `https://ps-propiedades.com.ar/propiedades/ventas${n > 1 ? '?page=' + n : ''}`, enlace: /^([^"]+)"\s+class="group/, base: 'https://ps-propiedades.com.ar/propiedades/' },
  { clave: 'tierrabuenainmobiliaria', nombre: 'Tierra Buena', corte: '<div class="aviso">', titulo: 'titulo', dir: 'dir', op: 'op', precio: 'precio', dorm: 'dorm', mapa: 'mapa', pagina: () => 'https://tierrabuena.com.ar/', hasta: 1, preparar: tarjetasTierraBuena, enlace: /href="(#p-[^"]+)"/, base: 'https://tierrabuena.com.ar/' },
  // Sumada el 26/12/2026
  { clave: 'visioninmobiliariasurlp', nombre: 'Visión Inmobiliaria Sur', ...TOKKO1, pagina: n => `https://www.visioninmo.ar/Venta?p=${n}`, enlace: /href="(\/p\/\d+-[^"]+)"/, base: 'https://www.visioninmo.ar' },
];

// La ficha de cada aviso trae lo que la tarjeta del listado no muestra: mapa, dirección, dormitorios, superficies y precio.
// desde/hasta marcan qué parte del texto es del aviso (antes está el menú y después los avisos parecidos y el pie),
// mapa saca las coordenadas del HTML y dir la dirección. Con antes, el número va delante del rótulo ("3 Dormitorios 1 Baño");
// con prosa, la dirección está dentro de la descripción y no en un campo propio; con precio, el listado no lo trae y la ficha
// se vuelve a leer en cada pasada.
const MAPA_TOKKO = /openstreetmap_box"\)\)\.setView\(\[(-?[\d.]+),\s*(-?[\d.]+)\]/;
const MAPA_WP = /"lat":"(-?[\d.]+)","lng":"(-?[\d.]+)"/;
const DIR_WP = /¶ ([^¶]*, (?:La Pampa|Argentina)[^¶]*) ¶/;
const FICHA_TOKKO = { desde: /Detalles de la Propiedad ¶/, hasta: /¶ (?:SERVICIOS|AMBIENTES|ADICIONALES) ¶/, mapa: MAPA_TOKKO, dir: /Dirección ¶ ([^¶]+) ¶/ };
const FICHA_TOKKO2 = { desde: /Volver a resultados ¶/, hasta: /¶ Servicios ¶|Mostrar más/, mapa: MAPA_TOKKO, dir: /¶ ([^¶|]+)\|[^¶]* ¶ Remover/ };
const FICHAS = {
  fernandezpropiedades: FICHA_TOKKO, daianareinhard_ni: FICHA_TOKKO, yoffe_propiedades: FICHA_TOKKO, francofiordapropiedades: FICHA_TOKKO, mariapicoinmobiliaria: FICHA_TOKKO, visioninmobiliariasurlp: FICHA_TOKKO,
  dominguezdai: FICHA_TOKKO2, 'leonardolang.inmobiliaria': { ...FICHA_TOKKO2, dir: null },
  'inmobiliaria.robertoflores': { desde: /¶ Detalles del inmueble ¶ País/, hasta: /Avda\. San Martín \(Este\)|¶ Contáctanos/, mapa: /var latitude ='(-?[\d.]+)';\s*var longitude = '(-?[\d.]+)'/, prosa: true, dir: /VENTA:[^¶]*?(?:sobre calle|s\/calle|s\/|en calle|sobre) ([^¶]+?)(?: de| en)?,? (?:Santa Rosa|Toay)/ },
  moranvillabr: { desde: /¶ Inicio ¶ (?:(?:Santa Rosa|Toay|La Pampa) ¶|(?=[^¶]+ ¶ (?:Venta|Consultá)))/, hasta: /¶ (?:Propiedad Mapa|Propiedades Similares)/, mapa: MAPA_WP, dir: DIR_WP },
  'inmobiliaria.cairnie': { desde: /¶ Inicio ¶ (?:La Pampa|Santa Rosa|Toay) ¶/, hasta: /¶ Propiedades similares/, mapa: /maps\/embed\?pb=[^"]*!2d(?<lon>-?[\d.]+)!3d(?<lat>-?[\d.]+)/, prosa: true, dir: /\b(calle [^¶]+)/i },
  rhnegociosinmobiliarios: { desde: /ID de la propiedad|¶ Descripción ¶/, hasta: /¶ (?:Propiedades similares|Similar)/i, prosa: true, mapa: MAPA_WP },
  'alberdi.inmo': { desde: /Volver a propiedades ¶/, hasta: /¶ Mostrar precio/, mapa: /(-36\.\d+), (-64\.\d+)/, dir: /¶ Ubicación ¶ ([^¶]+) ¶|Ubicación: (?:Calle )?([^¶]+) ¶/ },
  ascheribienesraices: { desde: /Facebook Instagram ¶/, hasta: /¶ (?:Me interesa la propiedad|Ubicación de la propiedad)/, prosa: true, dir: /📍\s*([^¶]+)/ },
  'inmobiliaria.normavilla': { desde: /Resultados de la búsqueda ¶/, hasta: /¶ Detalles de la propiedad/, antes: true, precio: true, mapa: /data-cur_lat="(-?[\d.]+)"\s+data-cur_long="(-?[\d.]+)"/, dir: /¶ Dirección: ([^¶]+) ¶/ },
  pellegrinobienesraices: { desde: /VENDÉ TU PROPIEDAD ¶/, hasta: /Si cambiamos la forma|¶ UBICACIÓN ¶/, prosa: true, precio: true, dir: /(?:Ubicaci[oó]n:|Calle|Ubicad[oa]s? en calle|Sobre calle) ([^¶]+)/i },
  pampaurbana: { desde: /¿Necesitás ayuda\? ¶/, hasta: /¿TE INTERESA/, mapa: /&quot;latitude&quot;:&quot;(-?[\d.]+)&quot;,&quot;longitude&quot;:&quot;(-?[\d.]+)&quot;/, dir: /^([^¶]+) ¶/ },
  perloinmobiliaria: { desde: /Inicio ¶ Propiedades en venta ¶/, hasta: /¶ (?:Contactar al anunciante|Categorías)/, dir: /¶ ([^¶]+) ¶ (?:Santa Rosa|Toay|La Pampa) ?, La Pampa ¶/ },
  franconegociosinmobiliarios: { desde: /¶ Visión general ¶/, hasta: /#Inmobiliaria|¶ Dirección ¶/, antes: true, prosa: true, mapa: MAPA_WP, dir: /Ubicaci[oó]n: ([^¶]+)/ },
  pinogalant: { desde: /Propiedades › /, hasta: /¶ (?:El barrio|Agente responsable)/, antes: true, mapa: /maps\?q=(-?[\d.]+),(-?[\d.]+)&amp;z=/, dir: /^([^¶]+) ¶/ },
  pspropiedades: { desde: /¶ Ver fotos ¶/, hasta: /¿Interesado en esta propiedad/, antes: true, prosa: true, dir: /(?:Sobre calle|Ubicación: Sobre calle) ([^¶,]+)/ },
};

// Tierra Buena trae los avisos en una lista de JavaScript dentro de la página: se pasan a tarjetas
function tarjetasTierraBuena(html) {
  const lista = html.slice(html.indexOf('const PROPS = ['), html.indexOf('const PROP_WA'));
  return lista.split(/\{id:"/).slice(1).map(b => {
    const dato = k => (b.match(new RegExp(`\\b${k}:"([^"]*)"`)) || [])[1] || '';
    const n = k => (b.match(new RegExp(`\\b${k}:(\\d+)`)) || [])[1] || '';
    if (!/santa rosa|toay|cuesta del sur/i.test(dato('loc'))) return '';
    return `<div class="aviso"><a href="#p-${b.slice(0, b.indexOf('"'))}"></a><p class="titulo">${dato('tipo')}: ${dato('titulo')}</p><p class="dir">${dato('dir')}</p><p class="op">${dato('op')}</p><p class="precio">${n('precio') ? dato('mon') + ' ' + n('precio') : 'Consultar'}</p><p class="dorm">${n('dorm')}</p><p class="mapa">${dato('mapa')}</p> ${dato('loc')} ${dato('medidas')}</div>`;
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
  return partes.length ? partes.join(': ') : null;
}

// Fuera de Santa Rosa y Toay: lo que nombra otra localidad no entra
const OTRAS = /anguil|catril[oó]|bernasconi|ataliva roca|macach[ií]n|la gloria|winifreda|castex|quem[uú](?: quem[uú])?|general pico|gral\.? pico|capital federal|caba\b|belgrano, capital|naic[oó]|victorica|uriburu|lonquimay|doblas|miguel can[eé]|realic[oó]|guatrach[eé]|santa isabel|mauricio mayer|unanue|villa maza|c[oó]rdoba\b|mendoza\b|bariloche|alpachiri|jacinto arauz|colonia bar[oó]n|intendente alvear|ingeniero luiggi|trenel|recoleta|lucila del mar|nordelta|quehu[eé]|toay\s*-\s*ruta 35/i;
// Muchas también son calles de acá: "General Pico 370", "entre Castex y Hucal" o "calle Córdoba" no sacan el aviso
const COMO_CALLE = new RegExp(`\\b(?:calle|av(?:da|enida)?\\.?|entre|esq\\w*\\.?|casi|y|e/) ?(?:${OTRAS.source})|(?:${OTRAS.source}) (?:n\\S{0,3} ?)?(?:al )?\\d|\\b(?:mariano|m\\.?) castex`, 'gi');
const deOtraLocalidad = (t, re = OTRAS) => re.test(t.replace(COMO_CALLE, ' '));

// Un complejo entero no entra; un departamento en un complejo, sí
const ENTERO = /multirr?enta|complejo (?:en\b|dep|multi|de (?:\d+ )?dep)|edificio (?:comercial|en venta)/i;

// Manda la primera palabra que diga qué se vende: "Casa + local" es una casa, "Local + casa" no entra.
// Devuelve null si no es una vivienda ni un terreno, y undefined si el texto no lo dice.
function tipoDe(t) {
  const s = t.toLowerCase().replace(/club de campo/g, ' ');
  if (ENTERO.test(s)) return null;
  const m = s.match(/(departamento|depto|dpto|monoambiente|d[uú]plex|\bph\b)|(terreno|\blote)|(casa|chalet|mansi[oó]n|\bquinta\b)|\blocal|oficina|galp[oó]n|cochera|garage|chacra|\bcampo\b|\bhas?\b|hect[aá]rea|dep[oó]sito|hotel|hostel|caba[ñn]a|sal[oó]n|fondo de comercio|estaci[oó]n de servicio/);
  return !m ? undefined : m[1] ? 'depto' : m[2] ? 'terreno' : m[3] ? 'casa' : null;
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
const RUIDO = /(?:^|[\s,.:;(/])(?:en|venta|vendo|vende|calle|sobre|s\/|casa|casas|departamentos?|depto|dpto|monoambientes?|terrenos?|lotes?|loteo|d[uú]plex|ubicaci[oó]n|ubicad[oa]|santa rosa|la pampa|capital|toay|[aá]rea|habitaciones|dormitorios?|dorm\.?|edificio|barrio|b°|u\$s|usd|ars|precio|ref\.?|ver propiedad|piso|planta|alta|baja|entre|esquina|esq\.?|frente|a estrenar|excelente|oportunidad|categor[ií]a|mza|manzana|quinta|plan)(?=$|[\s,.:;)])/gi;
function calle(t) {
  if (!t) return null;
  const limpio = t.replace(/\b(?:N\.?\s?[°º]|Nro\.?)\s?/gi, ' ').replace(/[–—|•🏡🏢📍✔️❇️🔷]/g, ' | ').replace(RUIDO, ' | ');
  const m = limpio.match(/((?:Av(?:da|enida)?\.?\s)?(?:\d{1,2}\s(?:de|De|DE)\s)?[A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ.']+(?:\s[\wÁÉÍÓÚÑáéíóúñ.']+){0,3}?)\s+(?:[Aa][Ll]\s)?(\d{2,5})(?!\d|[.,]\d|\s+de\b|\s?m(?:[²2]|ts|etros)?\b|\s?(?:ha|USD|U\$S))/);
  if (!m || /^\d+$|^(?:de|a|por|unos|con)\b|bienes ra[ií]ces/i.test(m[1])) return null;
  return `${m[1]} ${m[2]}`.replace(/\s+/g, ' ').trim();
}

// Direcciones de las tarjetas que el listado marca como vendidas
const vendidos = new Set();
function aviso(web, url, card, clases) {
  const t = texto(card);
  const slug = decodeURIComponent(url.split('/').filter(Boolean).pop()).replace(/[-_]+/g, ' ');
  // "Terreno Terreno en Loteo La 33": hay webs que ponen el tipo adelante del título
  const titulo = (de(card, web.titulo) || slug).replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(\S+?):? (?=\1\b)/i, '');
  const op = de(card, web.op);
  // Solo ventas: si la web marca la operación, tiene que decir venta
  if (op && !/venta/i.test(op)) return null;
  if (!op && /alquiler|alquilad[oa]/i.test(`${titulo} ${slug} ${t.slice(0, 600)}`) && !/venta/i.test(`${titulo} ${slug}`)) return null;
  if (/\bvendid[oa]\b/i.test(`${titulo} ${t.slice(0, 300)}`)) { vendidos.add(url); return null; }
  // El tipo sale de la frase "Casa en venta" si la hay; si no, del título, de la lista de la web o de la tarjeta. "Sup. terreno"
  // no cuenta como terreno. Si ninguno lo dice, se busca en la ficha
  const nombre = `${titulo} ${slug}`;
  const frase = (`${slug} ${t}`.match(/(casa ?quinta|casa|departamento|monoambiente|d[uú]plex|ph|terreno|lote|local|oficina|galp[oó]n|chacra|campo|quinta)s?\s+en\s+(?:permuta,\s*)?venta/i) || [])[0];
  const sinSup = t.slice(0, 300).replace(/(?:sup(?:erficie)?\.?\s*(?:de\s*)?terreno|terreno\s*:)/gi, ' ');
  const tipo = ENTERO.test(nombre) ? null : [frase || '', nombre, clases || '', sinSup].map(tipoDe).find(x => x !== undefined);
  if (tipo === null) return null;
  const lugar = `${titulo} ${slug} ${de(card, web.dir) || ''} ${t.slice(0, 400)}`;
  if (deOtraLocalidad(lugar)) return null;
  let { precio, moneda } = web.usd ? precioDe('USD ' + (de(card, web.usd) || '')) : precioDe(de(card, web.precio) || t);
  if (web.usd && !precio) ({ precio, moneda } = precioDe('$ ' + (de(card, web.ars) || '')));
  const m2 = [...t.matchAll(/([\d.,]+)\s?m(?:²|2|ts2)(?![\d])/gi)].map(m => num(m[1])).filter(v => v > 10 && v < 100000);
  const cubTxt = de(card, web.cubierta) || (t.match(/(?:cubierta|construida)[^\d]{0,15}([\d.,]+)/i) || [])[1];
  const totTxt = de(card, web.total) || (t.match(/(?:terreno|superficie total|sup\. total)[^\d]{0,15}([\d.,]+)\s?m/i) || [])[1];
  const cub = num((String(cubTxt || '').match(/[\d.,]+/) || [])[0]) || null;
  const tot = num((String(totTxt || '').match(/[\d.,]+/) || [])[0]) || null;
  const dormTxt = de(card, web.dorm) || (t.match(/(\d+)\s*dorm/i) || t.match(/(?:dormitorios|habitaciones)\s*:?\s*(\d+)/i) || [])[1];
  const dorm = dormTxt && /^\s*\d+\s*$/.test(dormTxt) && +dormTxt <= 10 ? +dormTxt : null;
  const [, lat, lon] = (de(card, web.mapa) || '').match(/^(-36\.\d+),(-64\.\d+)$/) || [];
  const enLista = de(card, web.dir);
  const deMapa = enLista && WP.test(enLista) ? domicilio(enLista) : null;
  const direccion = /\d$|\b(?:casi|entre|esq\w*|y)\b/i.test(deMapa) ? deMapa : calle(enLista) || calle(titulo) || calle(t.slice(0, 500));
  const f = {
    id: `web-${web.clave}-${url.replace(/\/$/, '').split(/[/=]/).pop()}`,
    fuente: 'Web', tipo, inmobiliaria: web.nombre, titulo: titulo.slice(0, 160),
    direccion,
    localidad: /toay|lowo|cuesta del sur|la macarena|la 33\b/i.test(lugar) ? 'Toay' : 'Santa Rosa',
    lat: lat ? +lat : null, lon: lon ? +lon : null, precision: lat ? 'ficha' : null,
    precio, moneda,
    sup_total: tot && tot > 10 ? tot : tipo === 'terreno' ? m2[0] ?? null : null,
    sup_cubierta: tipo === 'terreno' ? null : cub && cub > 10 ? cub : m2.find(v => v !== tot) ?? null,
    dorm: tipo === 'terreno' || !dorm ? null : dorm,
    estado: /reservad/i.test(`${titulo} ${op || ''}`) ? 'reservado' : 'disponible',
    url
  };
  if (/en negociaci[oó]n/i.test(t)) f.negociacion = true;
  if (absurdo(f.precio, f.moneda)) { f.precio_nota = `Figura ${f.moneda} ${f.precio}`; f.precio = null; }
  return f;
}

// Texto de la ficha con ¶ en cada salto de renglón. Tokko guarda la descripción con las etiquetas escapadas: se desescapan primero.
const TILDE = { acute: '\u0301', tilde: '\u0303', uml: '\u0308' };
const renglones = h => h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr)>/gi, ' ¶ ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&')
  .replace(/&([a-z])(acute|tilde|uml);/gi, (m, l, t) => (l + TILDE[t]).normalize('NFC')).replace(/&sup2;/g, '²').replace(/&(?:ordm|deg);/g, '°').replace(/&(?:times|#215);|×/g, 'x')
  .replace(/&(?:#\w+|[a-z]+);/gi, ' ').replace(/\s+/g, ' ').replace(/(?:¶ )+/g, '¶ ').trim();

const CANTIDAD = { un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const ZONA = { s: -36.76, n: -36.55, o: -64.44, e: -64.20 };
// El centro de Toay (Pino Galant) y el de Santa Rosa (Tokko): lo que ponen cuando el lugar no está cargado
const CENTRO = /^-36\.67309\d*,-64\.3796|^-36\.620922,-64\.29123/;

// La dirección que da la ficha, sin la ciudad ni lo que la rodea. Las webs con mapa de WordPress la escriben al revés:
// "1885, Doctor Pedro Pico, Fonavi 25, Santa Rosa, Municipio de Santa Rosa, …". De una descripción solo se toma si tiene
// forma de dirección (altura o esquina): "Zona de altísima demanda" no lo es.
const WP = /^(?:(\d+), )?([^,]+),.*(?:Municipio|Departamento) /;
function domicilio(s, prosa) {
  const wp = s.match(WP);
  const d = (wp ? `${wp[2]} ${wp[1] || ''}` : s)
    .replace(/^(?:(?!\b(?:entre|esq\w*|y)\b).)*?\bcalles?\s+(?!sin nombre)/i, '').replace(/^.*?\besquina de\s+/i, '').replace(/^(?:ubicad[oa]s? )?(?:en |sobre |s\/ ?(?!n\b))/i, '')
    .replace(/[«»"]/g, '').replace(/[¡!‼👏✨(–—].*$/u, '').replace(/,?\s+(?:a (?:s[oó]lo |\d+ |una |dos |tres |pocas? )*(?:metros|cuadras?|km)|con construcci[oó]n|en (?:esquina|pleno|una?)|barrio|club de campo|zona)\b.*$/i, '')
    .replace(/(?<!\b(?:avda|cnel|gral|pres|cnia|hnos|dpto))(?<=[a-zá-ÿ]{4})\.\s.*$/i, '')
    .replace(/(?<![\wÁ-ÿ])N(?:ro)?\.?\s?[°º]?\s?(?=\d)/gi, '').replace(/\s+al\s+(?=\d)/i, ' ').replace(/ s\/ ?n(?:ro|\.)?$/i, '').replace(/(?<!\b(?:lote|manzana|mza|casa|dpto|depto)) [01]$/i, '')
    .replace(/[\s,.-]*\b(?:santa rosa|toay|la pampa(?: province)?|argentina|centro)\b[\s,.]*(?=$|,)/gi, '').replace(/[\s,.-]+$/, '').replace(/\s+/g, ' ').trim();
  if (d.length < 3 || d.length > 90 || /^municipio de$/i.test(d)) return null;
  if (!prosa) return d;
  const altura = d.match(/^(?!medidas)[^,]+ \d{2,5}(?=,)/i);
  if (altura) return altura[0];
  if (!/\b(?:entre|esq\w*|casi|y|e)\b|\s\d{2,5}$/i.test(d) || /propiedad|excelente|terreno|lotes|medidas|ubicaci|privilegiad|demanda|metros/i.test(d)) return null;
  return d;
}

// El precio de la ficha, sin contar entregas, cuotas ni expensas. La lista de lotes de un loteo se resume en el más barato.
function precioFicha(t) {
  const precios = t.split('¶').filter(r => !/entrega|anticipo|cuota|expensa|vendido/i.test(r)).map(precioDe).filter(p => p.precio && !absurdo(p.precio, p.moneda));
  if (precios.length > 3) precios.sort((a, b) => a.precio - b.precio);
  return precios[0] || { precio: null, moneda: null };
}

function leerFicha(web, html) {
  const c = FICHAS[web.clave];
  let t = renglones(html);
  const desde = t.match(c.desde);
  if (!desde) return null;
  t = t.slice(desde.index + desde[0].length).trim();
  const hasta = t.search(c.hasta);
  if (hasta > 0) t = t.slice(0, hasta);
  // Tokko repite las medidas sin decimales en el encabezado: se leen las de la tabla
  const tabla = t.slice(Math.max(0, t.search(/información (?:básica|general) ¶/i)));
  // Un número suelto detrás del rótulo no alcanza ("Terreno ¶ 13 de Caballería"): tiene que haber dos puntos o la unidad.
  // "10 x 25" son medidas de los lados, no una superficie.
  const N = '(\\d[\\d.,]*(?:, \\d\\d(?= ?m))?)(?!\\d|[.,]\\d|\\s*(?:(?:m|mts|metros)?\\.?\\s*(?:x(?![a-z])|(?:por|de frente|de fondo)\\b)|(?:ha|hect[aá]reas?)\\b))';
  const M2 = '\\s*m(?:ts|etros)?\\.?\\s?(?:[²2]|cuadrados)';
  const primero = (formas, sirve) => {
    for (const re of formas) for (const m of tabla.matchAll(new RegExp(re, 'gi'))) {
      const v = num(m[1].replace(', ', ',').replace(/[.,]+$/, ''));
      if (sirve(v)) return v;
    }
    return null;
  };
  // "Superficie cubierta: 60 m²" lleva el número detrás; "60 m² cubiertos", delante
  const superficie = (rotulo, detras = rotulo) => {
    const tras = [`(?:${rotulo}) ?(?: ¶ )?:[ ¶]*${N}`, `(?:${rotulo})[ ¶]*(?:de |es de |aprox\\.? (?:de )?)?${N}${M2}`, `(?:${rotulo}): ?[\\d.,]+ ?x ?[\\d.,]+ ?[:(=] ?${N}${M2}`];
    const delante = [`${N}${M2}[ ¶]*(?:de )?(?:${detras})`];
    return primero(c.antes ? [...delante, ...tras] : [...tras, ...delante], v => v > 10 && v < 100000);
  };
  const SUP = '(?:sup(?:erficie)?\\.?|[áa]rea)(?: total)?';
  const terreno = superficie(`${SUP}(?: del?)? (?:terreno|lote)|tamaño del lote|terreno|lote`, 'terreno|tamaño') ?? primero([`tamaño del lote ${N}`], v => v > 10);
  const total = superficie('sup(?:erficie)?\\.? total', 'totales|total|superficie total');
  const cubierta = superficie(`${SUP} (?:cubierta|construida|edificada)(?:\\/construida)?|total construido|(?<![a-záéíóú])cubierta`, '(?:metros cuadrados )?(?:cubiert|construid|edificad)[ao]s?');
  const tras = '(?:dormitorios?|habitaciones)(?:\\s*:)?[ ¶]*(\\d+)\\b(?!\\s*(?:m|baño|x))', delante = '(?<![\\d.,])(\\d+)[ ¶]*(?:amplios |cómodos )?(?:dormitorios?|dorm\\.|habitaciones)';
  const areas = [...tabla.matchAll(new RegExp(N + M2, 'gi'))].map(m => num(m[1].replace(/[.,]+$/, ''))).filter(v => v > 60 && v < 100000);
  const palabra = (tabla.match(/\b(un|uno|dos|tres|cuatro|cinco)(?: \(\d\))? (?:amplios |cómodos )?(?:dormitorios?|habitaciones)/i) || [])[1];
  const dorm = primero(c.antes ? [delante, tras] : [tras, delante], v => v > 0 && v <= 10) || CANTIDAD[(palabra || '').toLowerCase()] || null;
  const g = c.mapa && html.match(c.mapa);
  const [lat, lon] = !g ? [] : g.groups ? [+g.groups.lat, +g.groups.lon] : [+g[1], +g[2]];
  const enZona = lat > ZONA.s && lat < ZONA.n && lon > ZONA.o && lon < ZONA.e && !CENTRO.test(`${lat},${lon}`);
  const dir = c.dir && t.match(c.dir);
  return {
    texto: t, dir: dir ? domicilio(dir[1] || dir[2], c.prosa) : null,
    lat: enZona ? lat : null, lon: enZona ? lon : null, fuera: lat != null && !enZona,
    terreno, total, cubierta, area: areas[0] ?? null, dorm, ...precioFicha(t),
  };
}

// "LEANDRO N. ALEM 171" y "leandro n. alem 171" pasan a "Leandro N. Alem 171"
const prolijo = s => s && s.replace(/[\wÁ-ÿ]+/g, (p, i) => {
  if (/^[IVX]+$/.test(p) || (/[a-zá-ÿ]/.test(p) && /[A-ZÁ-Ý]/.test(s))) return p;
  const m = p.toLowerCase();
  return i && /^(?:de|del|la|las|los|y|al|entre|esquina|esq|casi)$/.test(m) ? m : m[0].toUpperCase() + m.slice(1);
});
const llano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// La dirección del aviso entre la del listado y la de la ficha. La del listado puede ser texto suelto de la tarjeta ("Plan 3000"):
// vale si en la ficha está escrita la calle con esa altura y además la ficha no tiene un campo de dirección que diga otra cosa.
function direccionDe(f, r, prosa) {
  const sinPuntos = s => llano(s).replace(/\./g, '');
  const [, via, altura] = (f.direccion || '').match(/^(.*) (\d+)$/) || [];
  if (!via || !new RegExp(sinPuntos(via).replace(/[*+?^${}()|[\]\\]/g, '\\$&') + `[^¶]{0,12}\\b${altura}\\b`).test(sinPuntos(r.texto))) return r.dir;
  if (prosa || !r.dir) return f.direccion;
  const [enFicha] = r.dir.match(/\b\d{2,5}\b(?! de )/) || [altura];
  return sinPuntos(r.dir).includes(sinPuntos(via)) && [+altura, Math.floor(altura / 100) * 100].includes(+enFicha) ? f.direccion : r.dir;
}

// Otra localidad en la ficha. Muchas también son calles de acá ("Victorica 2000", "a metros de Macachín"): cuentan detrás de "en"
const OTRAS_FICHA = new RegExp(`\\b(?:en|cerca de) (?:${OTRAS.source}|gral\\.? acha|general acha)|alta c[oó]rdoba|monte hermoso|quehu[eé]|ataliva roca|regi[oó]n: (?!la pampa)`, 'i');

// Suma a lo leído en el listado lo que dice la ficha. Devuelve null si la ficha muestra que es de otra localidad o que no es una
// vivienda ni un terreno.
function completar(web, f, r) {
  if (deOtraLocalidad(r.texto.slice(0, 700), OTRAS_FICHA)) return null;
  // En una descripción larga la primera palabra puede ser la cochera: si tiene dormitorios, es una casa
  f.tipo ??= tipoDe(r.texto) || (r.dorm ? 'casa' : null);
  if (!f.tipo) return null;
  const { antes, prosa } = FICHAS[web.clave];
  let { terreno, total, cubierta } = r;
  if (cubierta == null && f.sup_cubierta !== total) cubierta = f.sup_cubierta;
  let lote;
  // "General Manuel Savio" a secas ubica menos que un título con la altura o las esquinas
  const enFicha = direccionDe(f, r, prosa);
  const enTitulo = f.titulo.split('|').map(p => domicilio(p, true)).find(Boolean);
  if (f.tipo === 'terreno') lote = (antes ? total ?? terreno : terreno ?? total) ?? f.sup_total ?? r.area;
  else if (f.tipo === 'depto') lote = (total ?? terreno) >= (cubierta || 0) ? total ?? terreno : null;
  // En una casa el "total" puede ser lo edificado con galerías: cuenta como terreno solo si es bastante más que lo cubierto
  else lote = terreno ?? (cubierta && total >= 1.3 * cubierta ? total : null);
  const listado = f.precio != null || f.precio_nota;
  return {
    ...f, direccion: prolijo(/\d|\b(?:entre|esq\w*|casi|y)\b/i.test(enFicha) ? enFicha : enTitulo || enFicha),
    localidad: /toay|lowo|cuesta del sur|la macarena/i.test(r.texto.slice(0, 400)) ? 'Toay' : f.localidad,
    lat: r.lat, lon: r.lon, precision: r.lat == null ? null : 'ficha',
    precio: listado ? f.precio : r.precio, moneda: listado ? f.moneda : r.moneda,
    sup_total: lote, sup_cubierta: f.tipo === 'terreno' ? null : cubierta, dorm: f.tipo === 'terreno' ? null : r.dorm ?? f.dorm,
    estado: /reservad[ao]!|¶ reservad[ao] ¶/i.test(r.texto) ? 'reservado' : f.estado,
    ficha: FECHA,
  };
}

// MAS muestra 30 avisos y el resto los pide su página con esta búsqueda, que devuelve cada aviso completo: no hace falta la ficha
async function leerMas(web) {
  const filas = [];
  for (let offset = 0, total = 1; offset < total; offset += 30) {
    const r = JSON.parse(await bajar('https://masinmobiliaria.com.ar/api/properties', { offset, limit: 30, filters: { operation_type: ['VENTA'] } }));
    total = r.count;
    for (const p of r.properties) {
      const extra = Object.fromEntries(p.meta_data.map(m => [m.metaId, m.metaValue]));
      const titulo = (extra.title || p.address).replace(/\s+/g, ' ').trim();
      const tipo = tipoDe(p.propertyType.name);
      if (!tipo || tipoDe(titulo) === null || !['Santa Rosa', 'Toay'].includes(p.city.name) || OTRAS.test(p.neighborhood.name || '') || deOtraLocalidad(`${titulo} ${p.address}`)) continue;
      // El título escrito a mano ubica mejor ("Terreno en Uspallata y Tucumán") que la dirección ("Calle Uspallata"); el armado
      // por la web ("Casa en venta c/ cochera en Otros Barrios") no dice la calle
      const direccion = (!/en venta/i.test(titulo) && (titulo.match(/ en (.+)$/i) || [])[1]) || p.address;
      const enZona = p.lat > ZONA.s && p.lat < ZONA.n && p.long > ZONA.o && p.long < ZONA.e;
      const m2 = v => (+v > 10 ? +v : null);
      const cubierta = +p.coveredArea > 10 ? p.coveredArea : null;
      const lote = tipo === 'casa' ? m2(extra.land_area) ?? (p.totalArea >= 1.3 * cubierta ? m2(p.totalArea) : null) : m2(p.totalArea);
      filas.push({
        id: `web-${web.clave}-${p.propertyId}`, fuente: 'Web', tipo, inmobiliaria: web.nombre, titulo: titulo.slice(0, 160),
        direccion: prolijo(domicilio(direccion)), localidad: p.city.name,
        lat: enZona ? p.lat : null, lon: enZona ? p.long : null, precision: enZona ? 'ficha' : null,
        precio: p.hidePrice ? null : p.price || null, moneda: p.hidePrice || !p.price ? null : p.currency === 'U$D' ? 'USD' : 'ARS',
        sup_total: lote, sup_cubierta: tipo === 'terreno' ? null : cubierta, dorm: tipo === 'terreno' ? null : p.amountBedroom || null,
        estado: 'disponible', url: `https://masinmobiliaria.com.ar/propiedad/${p.propertyId}`,
      });
    }
  }
  return filas;
}

async function leerWeb(web) {
  if (web.leer) return web.leer(web);
  const filas = {};
  // Morán Villa titula muchos avisos solo con la dirección: qué es cada uno lo dice la lista de su WordPress
  const tipos = {};
  for (let n = 1, lista = [1]; web.tipos && lista.length; n++) {
    lista = JSON.parse(await bajar(web.tipos(n)));
    for (const p of lista) tipos[p.link] = p.class_list.filter(c => c.startsWith('property-type-')).join(' ');
    if (lista.length < 100) break;
  }
  for (let n = 1; n <= (web.hasta || 15); n++) {
    let html;
    try { html = await bajar(web.pagina(n)); } catch (e) { if (n === 1) throw e; break; }
    // Algunas webs devuelven de vez en cuando una página corta sin avisos: se pide otra vez antes de dar el listado por terminado
    if (web.preparar) html = web.preparar(html);
    if (!html.includes(web.corte)) { await sleep(5000); try { html = await bajar(web.pagina(n)); } catch (e) { if (n === 1) throw e; break; } }
    // Si una tarjeta tiene varios enlaces al mismo aviso (foto, título, botón), sus pedazos se juntan
    const tarjetas = new Map();
    const pedazos = html.split(web.corte).slice(1);
    // A la última tarjeta la sigue el resto de la página (menú y pie): se corta en el largo de la más larga de las otras
    const largo = Math.min(15000, Math.max(0, ...pedazos.slice(0, -1).map(p => p.length)) || 15000);
    for (const card of pedazos) {
      const m = card.match(web.enlace);
      if (!m) continue;
      const url = (web.base && !m[1].startsWith('http') ? web.base : '') + m[1];
      if (url in filas) continue;
      tarjetas.set(url, (tarjetas.get(url) || '') + web.corte + card.slice(0, largo));
    }
    const nuevos = tarjetas.size;
    for (const [url, card] of tarjetas) filas[url] = aviso(web, url, card, tipos[url]);
    // Una primera página sin ninguna tarjeta es una página de espera o un cambio de diseño, no una web vacía
    if (n === 1 && !nuevos) throw new Error('la primera página no trae avisos');
    if (!nuevos) break;
  }
  return Object.values(filas).filter(Boolean);
}

// Lo que se le pregunta al mapa: una esquina si la dirección nombra dos calles, si no la calle con su altura
function consulta(f) {
  const d = f.direccion.replace(/\be\/ ?/gi, 'entre ').replace(/ & /g, ' y ');
  const cruce = d.match(/^([^,]+?),?\s+(?:entre|esq\w*\.?|casi|y|e)\s+(?:calles? )?([^,]+?)(?:\s+(?:y|e)\s+.*|,.*)?$/i);
  if (cruce && !/\d{2,5}$/.test(cruce[1])) return { x: [cruce[1], cruce[2]].map(c => c.replace(/^(?:(?:Av(?:da|enida)?|Pje|Pasaje|Dr|Gral)\.? |[A-ZÁ-Ý]\. ?)+/i, '')), ...(f.localidad === 'Toay' && { toay: true }) };
  // "Don Bosco 358, 2° B, Edificio Beta II": el mapa solo entiende la calle y la altura
  const puerta = (d.match(/^(?:\d+ de )?[^\d,]+ \d{2,5}\b(?! de )/i) || [d])[0];
  return { a: puerta + (f.localidad === 'Toay' ? ', Toay' : '') };
}

// La ficha se lee una sola vez: lo que se sacó de ella pasa de una pasada a la otra. Se vuelve a leer si el listado no trae
// el precio o si el aviso estaba reservado.
const DE_LA_FICHA = ['direccion', 'localidad', 'lat', 'lon', 'precision', 'sup_total', 'sup_cubierta', 'dorm', 'ficha'];
async function conFicha(web, f, previa) {
  if (!FICHAS[web.clave]) return f;
  if (previa?.ficha && !FICHAS[web.clave].precio && previa.estado !== 'reservado') {
    for (const k of DE_LA_FICHA) f[k] = previa[k];
    f.tipo ??= previa.tipo;
    if (f.precio == null && !f.precio_nota) Object.assign(f, { precio: previa.precio, moneda: previa.moneda });
    return f;
  }
  let r = null;
  try { r = leerFicha(web, await bajar(f.url)); } catch (e) { console.log(`  sin ficha ${f.id}: ${e.message.split('\n')[0]}`); }
  if (r) return completar(web, f, r);
  if (previa) for (const k of [...DE_LA_FICHA, 'precio', 'moneda', 'estado']) f[k] = previa[k];
  return f;
}

(async () => {
  const previos = fs.readdirSync(DIR).filter(f => /^webs-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `webs-${FECHA}.json`).sort();
  const antes = previos.length ? JSON.parse(fs.readFileSync(path.join(DIR, previos.at(-1)), 'utf8')) : [];
  const viejo = Object.fromEntries(antes.map(f => [f.url, f]));
  const caidos = [];
  const hoy = [];
  for (const web of WEBS) {
    try {
      const filas = [];
      for (const f of await leerWeb(web)) {
        const previa = viejo[f.url];
        if (previa) f.id = previa.id;
        const completa = await conFicha(web, f, previa);
        if (completa) filas.push(completa);
        else console.log(`  no entra (otra localidad o tipo): ${f.url}`);
      }
      console.log(`${web.nombre}: ${filas.length} ventas de casas, deptos y terrenos en Santa Rosa y Toay`);
      hoy.push(...filas);
    } catch (e) { caidos.push(web.nombre); console.log(`NO SE PUDO LEER ${web.nombre}: ${e.message}`); }
  }
  const salida = hoy.map(f => ({ ...f, primera_vez: viejo[f.url]?.primera_vez || FECHA, ultima_vez: FECHA }));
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
    // El listado a veces se saltea avisos: solo se da de baja si la tarjeta o la ficha dicen vendido, o si la ficha ya no existe.
    // En las webs de Tokko y en Perlo, el enlace de un aviso que ya no está lleva a la portada sin dar error
    let baja = vendidos.has(f.url);
    if (!baja) try {
      const html = await bajar(f.url);
      const titulo = texto((html.match(/<title[^>]*>[\s\S]*?<\/title>/i) || [''])[0] + ' ' + (html.match(/<h1[\s\S]*?<\/h1>/i) || [''])[0]);
      const web = WEBS.find(w => w.nombre === f.inmobiliaria);
      baja = /vendid[oa]|no encontrad|not found/i.test(titulo) || (web.clave in FICHAS && !leerFicha(web, html));
    } catch (e) { baja = /\b(404|410)\b/.test(String(e.stderr || '')); }
    if (baja) console.log(`BAJA ${f.inmobiliaria}: ${f.url}`);
    salida.push(baja ? { ...f, estado: 'retirado', retirado: FECHA } : f);
  }
  fs.writeFileSync(path.join(DIR, `webs-${FECHA}.json`), JSON.stringify(salida, null, 1));

  const consultasPath = path.join(DIR, 'geo-consultas.json');
  const consultas = JSON.parse(fs.readFileSync(consultasPath, 'utf8'));
  for (const f of hoy) {
    if (consultas[f.id] || !f.direccion) continue;
    consultas[f.id] = consulta(f);
  }
  fs.writeFileSync(consultasPath, JSON.stringify(consultas, null, 1));
  console.log(`${hoy.length} avisos en ${WEBS.length - caidos.length} webs; ${hoy.filter(f => !viejo[f.url]).length} nuevos`);
})();
