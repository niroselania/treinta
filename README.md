# Caja y Ventas

Punto de venta simple para comercios: ventas, inventario, caja diaria, gastos y fiados.
Todos los datos se guardan en una **base de datos en el servidor**, así que cualquier
computadora, tablet o celular que abra la app ve la misma información.

- Interfaz: React + Vite + Tailwind.
- Servidor: Node.js 24 (sin dependencias externas) con base de datos **SQLite** integrada.
- Un solo contenedor Docker. La base vive en el volumen `/data` (archivo `caja.db`).

## Funciones

- **Vender** (pantalla principal): grilla de productos con foto, precio y disponibles, filtro por categoría,
  búsqueda, orden (nombre, precio, stock, más vendidos) y canasta a la derecha.
  - **Lector de código de barras**: escaneá en cualquier momento y el producto se suma a la canasta.
  - **Nueva venta libre**: cobrar un monto que no está en el inventario.
  - **Nuevo gasto** y **Abrir / Cerrar caja** (arqueo con efectivo esperado vs. contado).
  - Cobro con efectivo (con vuelto), transferencia, tarjeta o fiado, descuento % y comprobante para imprimir.
- **Balance**: ingresos, egresos y resultado por día, semana, mes o año; anular ventas, reimprimir comprobantes, cierres de caja.
- **Estadísticas**: ventas por día/mes, ticket promedio, ganancia, productos más vendidos, formas de pago y gastos por categoría.
- **Inventario**: productos con foto, categoría, código de barras, costo, precio, ganancia y aviso de stock bajo; entradas de mercadería.
- **Clientes**: saldo de fiados, registro de pagos y recordatorio por WhatsApp.
- **Proveedores**: contactos y lo pagado a cada uno (asociado a los gastos).
- **Configuraciones**: nombre del negocio y descarga de copia de seguridad.
- Las pantallas se actualizan solas cada 15 segundos para ver lo que cargan otros equipos.

## Base de datos

Todo se guarda en el servidor, en el volumen `/data`:

- `caja.db`: base SQLite con las tablas `products`, `sales`, `sale_lines`, `expenses`, `payments`,
  `stock_moves`, `cash_sessions`, `customers`, `suppliers` y `settings`.
- `imagenes/`: las fotos de los productos (se achican a 480 px antes de subirlas).

Si ya tenías una versión anterior instalada, la base se actualiza sola al arrancar y no se pierde nada.
Los productos eliminados se ocultan pero no se borran, para no perder el historial de ventas.

Con la base vacía, el primer arranque carga 12 productos de ejemplo. Para arrancar sin ellos,
poné `SEED_DEMO: "false"` en el compose **antes del primer despliegue**.

## Correr en tu máquina (Node 22.13 o superior)

```bash
npm install
npm run server     # API + base en ./data (puerto 3000)
npm run dev        # interfaz en http://localhost:5173 (en otra terminal)
```

Para probarlo como en producción: `npm run build && npm start` → http://localhost:3000

## Subir a GitHub

```bash
git init
git add .
git commit -m "Caja y Ventas con base de datos"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/caja-ventas.git
git push -u origin main
```

(Primero creá el repositorio vacío `caja-ventas` en github.com → New repository.)

## Publicar en Portainer

### Opción A — Stack desde el repositorio (Portainer compila la imagen)

1. Portainer → **Stacks** → **Add stack**.
2. Nombre: `caja-ventas`. Método: **Repository**.
3. Repository URL: `https://github.com/TU_USUARIO/caja-ventas`
   (si el repo es privado, activá **Authentication** con tu usuario y un Personal Access Token).
4. Repository reference: `refs/heads/main`. Compose path: `docker-compose.yml`.
5. **Deploy the stack**. La app queda en `http://IP-DEL-SERVIDOR:8080`.

Para actualizar después de un `git push`: abrí el stack → **Pull and redeploy**
(o activá **GitOps updates**). Los datos no se pierden: quedan en el volumen `caja-datos`.

### Opción B — Imagen publicada en GitHub Container Registry

1. Al hacer push a `main`, la acción `.github/workflows/docker.yml` publica
   `ghcr.io/TU_USUARIO/caja-ventas:latest`.
2. Si el paquete es privado, en Portainer → **Registries** agregá `ghcr.io` con tu usuario y un token con permiso `read:packages`.
3. Portainer → **Stacks** → **Add stack** → **Web editor**, pegá `docker-compose.ghcr.yml`
   (cambiando `TU_USUARIO`) y desplegá.

### Puerto y proxy inverso

En el compose, cambiá **solo el número de la izquierda** de `"8080:3000"` (el de la derecha siempre es 3000).
Evitá puertos que los navegadores bloquean, como 6000, 6665-6669 o 5060: usá por ejemplo 8080, 8085, 3080 o 9000. Con Nginx Proxy Manager o Traefik,
apuntá al puerto 3000 del contenedor.

## Copias de seguridad

Lo más simple: **Configuraciones → Descargar copia** (baja la base completa en un archivo `.db`).
Las fotos no van en esa copia; para guardar todo, copiá el volumen completo:

```bash
docker run --rm -v caja-ventas_caja-datos:/data -v "$PWD":/backup alpine \
  sh -c "tar czf /backup/caja-datos.tgz -C /data ."
```

(El nombre del volumen puede variar según el nombre del stack: revisalo en Portainer → **Volumes**.)

## Seguridad

La app no tiene usuario ni contraseña: cualquiera que llegue a la dirección puede usarla.
Publicala solo en tu red local o VPN, o detrás de un proxy con autenticación.

## Estructura

```
server/server.mjs          API, base de datos SQLite y fotos
src/pages/vender.tsx       pantalla de venta, canasta, cobro y comprobante
src/pages/balance.tsx      balance, gastos, cobros y cierres de caja
src/pages/estadisticas.tsx estadísticas
src/pages/inventario.tsx   productos, fotos y entradas de mercadería
src/pages/clientes.tsx     clientes y fiados
src/pages/proveedores.tsx  proveedores
src/pages/configuracion.tsx datos del negocio y copia de seguridad
src/lib/pos-data.ts        tipos y llamadas a la API
Dockerfile                 compila la interfaz y arma el contenedor del servidor
docker-compose.yml         stack para Portainer (compila desde el código, con volumen de datos)
docker-compose.ghcr.yml    stack para Portainer (usa la imagen de ghcr.io)
```
