# Ventas Santa Rosa y Toay

Mapa de casas, departamentos y terrenos en venta en Santa Rosa y Toay. La página es `index.html` y se publica en GitHub Pages desde `main`.

## Pasada

1. `node datos/portales.js AAAA-MM-DD`. Baja las ventas de Zonaprop y MercadoLibre. Las cruza con el `portales-*.json` anterior y escribe `datos/portales-AAAA-MM-DD.json`:
   - Lo que sigue publicado actualiza `ultima_vez`.
   - Lo que dejó de aparecer pasa a `retirado`. No se sabe si se vendió.
   - Si un portal no se puede leer (captcha o bloqueo), el script lo avisa con "NO SE PUDO LEER" y deja sus avisos como estaban. Un captcha no se resuelve ni se esquiva: se reintenta otro día.
2. `node datos/geocodificar.js`, solo para los avisos sin coordenadas. Zonaprop trae coordenadas; MercadoLibre no. Las correcciones a mano van en `geo-correcciones.json`, con la clave del aviso.
3. Cambiar `FECHA` en `datos/armar.js` y correr `node datos/armar.js`.

## Datos

- Cada aviso de `portales-*.json` tiene estos campos:
  - `id`: `zp-` o `ml-` más el número del portal.
  - `fuente`, `tipo` (`casa`, `depto` o `terreno`), `inmobiliaria` (el publicador del portal, o "Particular").
  - `direccion`, `localidad`, `lat`, `lon`, `precision`.
  - `precio`, `moneda` (`USD` o `ARS`, nunca se mezclan), `sup_total`, `sup_cubierta`, `dorm`.
  - `estado` (`disponible`, `reservado` o `retirado`), `primera_vez`, `ultima_vez`, `url`.
- `armar.js` marca como repetida la misma propiedad en dos portales: mismo tipo, precio y superficie total. Se muestra una sola vez.
- `cuentas.txt` y `webs.json` son las inmobiliarias de Santa Rosa y Toay, copiadas del mapa de alquileres. Las nuevas encontradas en los portales llevan una nota con lo que falta verificar.
- Pendiente: sumar los avisos de venta de Instagram y de las webs de cada inmobiliaria, con el mismo criterio que el mapa de alquileres.
- No inventar datos: lo que el portal no dice va como `null`.
