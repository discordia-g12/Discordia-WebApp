# Discordia Web

Cliente web de Discordia (React + Vite). Se levanta desde la raíz del monorepo: ver el
[README de la raíz](../../README.md).

## Configuración

`cp apps/web/.env.example apps/web/.env`. Vite toma las variables al arrancar `npm run dev`.

| Variable | Default | Descripción |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8000` | API Gateway (Kong). La URL de los WebSockets de chat y de voz sale de esta (`http` → `ws`), así también pasan por Kong |
| `VITE_AUTH0_DOMAIN` / `VITE_AUTH0_CLIENT_ID` / `VITE_AUTH0_AUDIENCE` | tenant de desarrollo | Auth0. Los defaults están en `src/platform/auth/auth0.ts`; el client ID de una SPA es público |
| `VITE_USE_MOCK` | `false` | `true`: sin backend, con datos de ejemplo. El build de producción lo ignora |
| `VITE_BACKOFFICE_URL` | `http://localhost:5174` | Backoffice, para el link del menú de usuario (solo lo ve el staff) |

En producción, Cloudflare Pages compila con `VITE_API_URL=https://api.discordia.lol` y los valores de Auth0
(Terraform del orquestador, `infra/terraform/pages.tf`).

## Componentes y tema

- Catálogo en `src/ui` (los mismos nombres y props que `apps/mobile/src/ui`). Se ve en
  `http://localhost:5173/?catalogo`, solo en desarrollo.
- Tema claro, oscuro o el del sistema (por defecto). Se elige en *Ajustes → Experiencia* o con
  `?tema=claro|oscuro|sistema`, y se recuerda en el navegador (`src/ui/theme.ts`).

## Compartir pantalla con audio

El audio de la pantalla compartida lo captura el navegador (`getDisplayMedia`), no la app. `useVoiceRoom` lo
pide siempre (`createLocalScreenTracks({ audio: true })`); si el navegador no devuelve un track de audio, la
pantalla se comparte igual, solo con video y sin error.

| Navegador | Pestaña | Ventana | Pantalla completa |
|---|---|---|---|
| Chrome / Edge en Windows o ChromeOS | Sí | No | Sí (audio del sistema) |
| Chrome / Edge en macOS o Linux | Sí | No | No |
| Firefox | No | No | No |
| Safari | No | No | No |

- En Chrome y Edge hay que marcar **"Compartir también el audio de la pestaña"** en el selector.
- Quien comparte no escucha su propio audio: para probarlo hacen falta dos clientes.
- En el receptor, `chrome://webrtc-internals` tiene que mostrar un segundo `inbound-rtp` de audio con
  `bytesReceived` subiendo.

## Notificaciones push

Web Push (ADR-008 de Notification-Audit-Metrics-Service). `public/sw.js` es el service worker (solo push, no
cachea nada) y `src/platform/push.ts` la suscripción.

- El permiso se pide al prender **Ajustes → Notificación → Notificaciones push**: suscribe con la clave VAPID
  de `GET /api/v1/notifications/push/vapid-public-key`, registra el `endpoint` y guarda `pushEnabled`. Al
  cerrar sesión se borra del backend y se desuscribe.
- Con una ventana de Discordia con foco no se muestra el aviso (avisa la bandeja). El click abre o enfoca la
  app en la conversación.
- Si el backend devuelve `publicKey: null`, el navegador no tiene push o el permiso está bloqueado, el
  interruptor queda deshabilitado con el motivo.
- iPhone y iPad: Safari solo tiene Web Push con la web instalada en la pantalla de inicio (iOS 16.4+).
- `sw.js` va con `Cache-Control: no-cache` (`nginx.conf` y `public/_headers`) para que un deploy lo actualice.

Para probar sin backend: DevTools → Application → Service Workers → **Push** con
`{"title":"t","body":"b","data":{…}}`, con la pestaña sin foco. `VITE_USE_MOCK` no simula push.

## Tests end-to-end

Playwright, en `e2e/`. Cómo funcionan y cómo correrlos: [`e2e.md`](../../e2e.md).
