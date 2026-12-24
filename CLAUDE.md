# Ventas Santa Rosa y Toay

Mapa de casas, departamentos y terrenos en venta en Santa Rosa y Toay. La página es `index.html` y se publica en GitHub Pages desde `main`.

## Pasada

1. `node datos/portales.js AAAA-MM-DD`. Baja las ventas de Zonaprop y MercadoLibre. Las cruza con el `portales-*.json` anterior y escribe `datos/portales-AAAA-MM-DD.json`:
   - Lo que sigue publicado actualiza `ultima_vez`.
   - Lo que dejó de aparecer pasa a `retirado`. No se sabe si se vendió.
   - Si un portal no se puede leer (captcha o bloqueo), el script lo avisa con "NO SE PUDO LEER" y deja sus avisos como estaban. Un captcha no se resuelve ni se esquiva: se reintenta otro día.
2. `node datos/webs.js AAAA-MM-DD`. Baja las ventas publicadas en la web propia de cada inmobiliaria (22 webs, lista `WEBS` dentro del script) y escribe `datos/webs-AAAA-MM-DD.json` con el mismo formato y el mismo cruce: lo que dejó de estar en la web pasa a `retirado`. Si una web no se puede leer (página de espera anti-robot, caída), avisa "NO SE PUDO LEER" y sus avisos quedan como estaban; no se esquiva, se reintenta otro día. Para sumar una web: agregarla a `WEBS` con su listado de ventas, el corte de cada tarjeta y el patrón del enlace.
3. Instagram: no se puede bajar desde una sesión en la nube. Se hace desde una sesión con Claude en Chrome y la sesión de Instagram iniciada: recorrer las cuentas de `datos/cuentas.txt` (posteos, historias y destacadas, y comentarios de los posteos ya cargados) y escribir `datos/instagram-AAAA-MM-DD.json` con el mismo formato, `fuente: "Instagram"`, `id: "ig-<cuenta>-<código del posteo>"` y `url` al posteo. Lo marcado como VENDIDO o RESERVADO va con ese estado.
4. `node datos/geocodificar.js`, solo para los avisos sin coordenadas. Zonaprop trae coordenadas; MercadoLibre no. Las correcciones a mano van en `geo-correcciones.json`, con la clave del aviso; sirven para cualquier campo (título, dirección, precio) y, si no traen `lat`, el aviso se ubica con su consulta. Con `lat` en `null` queda sin ubicación, y con `duplicadoDe` se marca a mano como repetido de otro aviso.
5. Cambiar `FECHA` en `datos/armar.js` y correr `node datos/armar.js`. Toma el último archivo de cada fuente (`portales-`, `webs-`, `instagram-`) hasta esa fecha.

En la nube, Node sale por el proxy con `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`. Si Nominatim corta, volver a correr `geocodificar.js`: guarda lo que ya resolvió.

## Datos

- Cada aviso de `portales-*.json` tiene estos campos:
  - `id`: `zp-` o `ml-` más el número del portal; `web-<inmobiliaria>-<aviso>` para las webs; `ig-` para Instagram.
  - `fuente`, `tipo` (`casa`, `depto` o `terreno`), `inmobiliaria` (el publicador del portal, o "Particular").
  - `direccion`, `localidad`, `lat`, `lon`, `precision`.
  - `precio`, `moneda` (`USD` o `ARS`, nunca se mezclan), `sup_total`, `sup_cubierta`, `dorm`.
  - `estado` (`disponible`, `reservado` o `retirado`), `primera_vez`, `ultima_vez`, `url`.
- `armar.js` marca como repetida la misma propiedad en dos portales: mismo tipo, precio y superficie total. Se muestra una sola vez.
- `inmobiliarias.json` es el padrón de inmobiliarias y corredores de Santa Rosa y Toay (115 al 24/12/2026): nombre, Instagram, Facebook, web, portales, dirección, teléfono, matrícula y de dónde salió cada dato. Lo no confirmado va `null` o en `nota` como "posible: …". `cuentas.txt` son sus cuentas de Instagram. `webs.json` es la lista anterior, copiada del mapa de alquileres.
- Webs que todavía no se leen: Pellegrino (a veces pide verificación anti-robot), Marusich (Wix), Del Río y Ciudad (verificación anti-robot), Clavero y Lasierra (caídas el 23/12), Pablo Emilio (precios de años atrás), Gallego Cazaux (carga los avisos con JavaScript), Alberdi (el 24/12 respondió sin avisos), Hus, Lorda y Brusatti (mezclan avisos de años atrás), Rivera (listado vacío), y las que no respondieron: Ingelhorn, Invierta, Kenf, Mauro Martín, Rodolfo Rosa, SR Inversiones.
- No inventar datos: lo que el portal no dice va como `null`.
