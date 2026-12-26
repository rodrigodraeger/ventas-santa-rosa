# Ventas Santa Rosa y Toay

Mapa de casas, departamentos y terrenos en venta en Santa Rosa y Toay. La página es `index.html` y se publica en GitHub Pages desde `main`.

## Pasada

1. `node datos/portales.js AAAA-MM-DD`. Baja las ventas de Zonaprop (casas, departamentos, terrenos y quintas, que tienen listado aparte) y MercadoLibre. Las cruza con el `portales-*.json` anterior y escribe `datos/portales-AAAA-MM-DD.json`:
   - Lo que sigue publicado actualiza `ultima_vez`.
   - Lo que dejó de aparecer pasa a `retirado`. No se sabe si se vendió.
   - Si un portal no se puede leer (captcha o bloqueo), el script lo avisa con "NO SE PUDO LEER" y deja sus avisos como estaban. Un captcha no se resuelve ni se esquiva: se reintenta otro día.
2. `node datos/webs.js AAAA-MM-DD`. Baja las ventas publicadas en la web propia de cada inmobiliaria (23 webs, lista `WEBS` dentro del script) y escribe `datos/webs-AAAA-MM-DD.json` con el mismo formato. Un aviso que salió del listado pasa a `retirado` solo si la tarjeta o la ficha dicen vendido, o si la ficha ya no existe. Si una web pierde de golpe más de la mitad de sus avisos, el script avisa "LECTURA INCOMPLETA" y no da bajas.
   - Recorre todas las páginas del listado. Las webs de Tokko siguen en `?p=2`, `?p=3`…; MAS muestra 30 avisos y el resto sale de su búsqueda (`POST /api/properties`).
   - Abre una sola vez la ficha de cada aviso nuevo (`FICHAS` dentro del script) y saca de ahí el mapa, la dirección, los dormitorios y las superficies. Lo leído pasa de una pasada a la otra.
   - Las casas quinta van como `casa`. No entran los complejos enteros, los locales, los galpones, los campos ni lo que está en otra localidad: los que descarta la ficha salen en la consola con "no entra" y conviene mirarlos.
   - Si una web no se puede leer (página de espera anti-robot, caída), avisa "NO SE PUDO LEER" y sus avisos quedan como estaban; no se esquiva, se reintenta otro día.
   - Para sumar una web: agregarla a `WEBS` con su listado de ventas, el corte de cada tarjeta y el patrón del enlace, y a `FICHAS` con las marcas de su ficha.
3. Instagram: no se puede bajar desde una sesión en la nube. Se hace desde una sesión con Claude en Chrome y la sesión de Instagram iniciada: recorrer las cuentas de `datos/cuentas.txt` (posteos, historias y destacadas, y comentarios de los posteos ya cargados) y escribir `datos/instagram-AAAA-MM-DD.json` con el mismo formato, `fuente: "Instagram"`, `id: "ig-<cuenta>-<código del posteo>"` y `url` al posteo. Lo marcado como VENDIDO o RESERVADO va con ese estado.
4. `node datos/geocodificar.js`, solo para los avisos sin coordenadas. Zonaprop y la mayoría de las webs traen coordenadas; MercadoLibre e Instagram no. Las correcciones a mano van en `geo-correcciones.json`, con la clave del aviso; sirven para cualquier campo (título, dirección, precio) y, si no traen `lat`, el aviso se ubica con su consulta. Con `lat` en `null` queda sin ubicación, con `duplicadoDe` se marca a mano como repetido de otro aviso, y con `excluir` (el motivo en pocas palabras) se saca del mapa lo que no va: complejos enteros, locales, estudios. Las fichas y los portales vuelven a traerlos en cada pasada, por eso no se borran del archivo.
5. Cambiar `FECHA` en `datos/armar.js` y correr `node datos/armar.js`. Toma el último archivo de cada fuente (`portales-`, `webs-`, `instagram-`) hasta esa fecha.

En la nube, Node sale por el proxy con `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`. Si Nominatim corta, volver a correr `geocodificar.js`: guarda lo que ya resolvió.

## Contraseña

La página publicada pide contraseña para abrir. `armar.js` la escribe cifrada con la parte pública de `datos/clave.json` (función `cerrar` de `datos/clave.js`), así que para actualizar el mapa no hace falta conocer la contraseña ni hay que pedirla, y no va escrita en ningún archivo del repo. La pantalla de entrada es `datos/entrada.html`.

Para probar los cambios, `armar.js` deja además una copia abierta en `sin-clave.html`. No se sube: está en `.gitignore`. Para confirmar que lo publicado quedó al día alcanza con comparar el archivo en línea con el del repo, sin abrirlo.

Para cambiarla: `CLAVE='...' node datos/clave.js`, copiar `datos/clave.json` al otro mapa (alquileres y ventas usan la misma, para que no la pida dos veces) y correr `node datos/armar.js` en los dos. `_config.yml` hace que GitHub Pages no sirva `datos/` ni este archivo.

## Datos

- Cada aviso de `portales-*.json`, `webs-*.json` e `instagram-*.json` tiene estos campos:
  - `id`: `zp-` o `ml-` más el número del portal; `web-<inmobiliaria>-<aviso>` para las webs; `ig-` para Instagram.
  - `fuente`, `tipo` (`casa`, `depto` o `terreno`), `inmobiliaria` (el publicador del portal, o "Particular").
  - `direccion`, `localidad`, `lat`, `lon`.
  - `precision` dice de dónde sale el pin: `exacta` (la altura está en el mapa), `altura` (calculada con la numeración de esa calle o de las paralelas), `ficha` (el punto que marca la inmobiliaria en su web), `esquina`, `calle` o `barrio`.
  - `precio`, `moneda` (`USD` o `ARS`, nunca se mezclan), `sup_total`, `sup_cubierta`, `dorm`.
  - `estado` (`disponible`, `reservado` o `retirado`), `primera_vez`, `ultima_vez`, `url`.
- `armar.js` junta la misma propiedad publicada por dos portales o dos inmobiliarias y la muestra una sola vez, con los demás avisos en "También lo publica". Tienen que ser del mismo tipo y cumplir una de estas (función `misma`):
  - igual precio y superficie total, a menos de 400 metros o sobre la misma calle;
  - misma calle y altura, aunque cambie el precio; en los departamentos también tiene que coincidir el precio, porque un edificio tiene varios;
  - igual precio y misma cuadra, si los dormitorios y las superficies no se contradicen.
  - Nunca junta dos avisos de la web de una misma inmobiliaria ni dos lotes con distinto número. Lo que la regla no ve se marca con `duplicadoDe`.
- `inmobiliarias.json` es el padrón de inmobiliarias y corredores de Santa Rosa y Toay (150 al 26/12/2026): nombre, Instagram, Facebook, web, portales, dirección, teléfono, matrícula y de dónde salió cada dato. Lo no confirmado va `null` o en `nota` como "posible: …". `cuentas.txt` son sus cuentas de Instagram. `webs.json` es la lista anterior, copiada del mapa de alquileres.
- Webs que todavía no se leen: Marusich (Wix), Del Río y Ciudad (verificación anti-robot), Clavero y Lasierra (caídas el 23/12), Pablo Emilio (precios de años atrás), Gallego Cazaux (carga los avisos con JavaScript), Hus, Lorda y Brusatti (mezclan avisos de años atrás), Rivera (listado vacío), y las que no respondieron: Ingelhorn, Invierta, Kenf, Mauro Martín, Rodolfo Rosa, SR Inversiones.
- No inventar datos: lo que el portal no dice va como `null`.
