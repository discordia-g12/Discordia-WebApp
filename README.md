# Discordia-WebApp

Clientes de Discordia: la web, el backoffice del staff y la app mobile, en un monorepo con npm workspaces.
Cómo encajan con el backend: [arquitectura del sistema](https://github.com/discordia-g12/.github/blob/main/docs/architecture/system_architecture.md).

![Servidor y chat en la web](docs/capturas/web-servidor-chat-claro.jpg)

## Stack

- **Web y backoffice:** React + Vite. Producción en Cloudflare Pages.
- **Mobile:** Expo SDK 58 / React Native 0.88. Voz con LiveKit.
- **Compartido:** React Query, Auth0, TypeScript en todo el repo.

```text
apps/
├── web/        cliente web                         → apps/web/README.md
├── backoffice/ administración de la plataforma (staff) → apps/backoffice/README.md
└── mobile/     app mobile (Expo)                   → apps/mobile/README.md
packages/
├── core/       API, tipos, sesión y auth, hooks de datos, chat en tiempo real, voz
└── tokens/     tokens de diseño: tokens.css (web) y nativeTheme() (mobile)
docs/           ADRs y capturas
```

## Requisitos

- Node 22 (`.nvmrc`). Con nvm: `nvm use`.
- Dependencias **una sola vez, desde la raíz**: `npm install`. No correrlo adentro de `apps/*`: hay un único
  `package-lock.json` y una sola copia de React para todos los clientes.
- Un backend, según lo que se quiera probar:

| Opción | Cómo | Para qué |
|---|---|---|
| Sin backend | `VITE_USE_MOCK=true npm run dev` | Interfaz. Entra con cualquier email y contraseña, con datos de ejemplo |
| Backend local | En `discordia-orchestrator`: `docker compose -f deploy/docker-compose.yml up -d --build`. Kong queda en `localhost:8000`, el default de `.env.example` | Desarrollo de punta a punta |
| Producción | `VITE_API_URL=https://api.discordia.lol` en `apps/web/.env` | Probar contra datos reales. **Todo lo que se haga queda guardado** |

El login es el de Auth0 (tenant de desarrollo del equipo), salvo en modo mock.

## Correr en local

```bash
npm install
cp apps/web/.env.example apps/web/.env
npm run dev                 # web:        http://localhost:5173
npm run dev:backoffice      # backoffice: http://localhost:5174
npm run mobile              # mobile: expo start --go (QR para Expo Go)
```

- Variables de la web: [`apps/web/README.md`](apps/web/README.md). Login y rol staff del backoffice:
  [`apps/backoffice/README.md`](apps/backoffice/README.md). Development build, voz y push en mobile:
  [`apps/mobile/README.md`](apps/mobile/README.md).
- **No correr `npx expo start` en la raíz:** falla con `Unable to resolve module ../../App` y deja un
  `tsconfig.json` y un `.expo/` sueltos (borrarlos). Usar `npm run mobile -- -c`.

## Tests

```bash
npm test             # unitarios de todos los workspaces (Vitest), incluye axe-core
npm run typecheck    # TypeScript de todos los workspaces
npm run lint         # ESLint de todo el monorepo (eslint.config.mjs)
npm run test:e2e     # end-to-end de la web con Playwright (ver e2e.md)
npm run build        # build de la web en dist/ (raíz, donde lo buscan Cloudflare Pages y el Dockerfile)
```

## Diseño

Lenguaje visual propio, editorial / suizo: grilla de líneas finas, Schibsted Grotesk, radio 0, bloques negros
invertidos y un degradé de cielo de fondo, con modo noche. Web y mobile comparten tokens y catálogo de
componentes (mismos nombres y props). Decisiones: [ADR-002](docs/ADR-002-lenguaje-visual.md).

| Acceso | Inicio | Modo noche |
|---|---|---|
| ![Acceso](docs/capturas/web-acceso-claro.jpg) | ![Inicio](docs/capturas/web-inicio-claro.jpg) | ![Chat en modo noche](docs/capturas/web-servidor-chat-oscuro.jpg) |

| Ajustes | Catálogo de componentes | Mobile web |
|---|---|---|
| ![Ajustes de usuario](docs/capturas/web-ajustes-claro.jpg) | ![Catálogo](docs/capturas/web-catalogo.jpg) | ![Chat en mobile web](docs/capturas/mobile-web-chat-claro.jpg) |

**Tokens.** Colores, degradés, tipografía, espaciado y movimiento están en `packages/tokens/src`. Los
componentes usan solo tokens. Después de cambiar uno, regenerar el CSS y commitearlo con el cambio (si no,
falla un test): `npm run build:css -w @discordia/tokens`. `contrast.test.ts` verifica que cada par
texto/fondo llegue a WCAG AA en los dos temas.

**Accesibilidad y rendimiento.**
- Foco visible en todo lo interactivo, modales con el foco atrapado (Escape cierra), pestañas con flechas y
  `prefers-reduced-motion` respetado (fundidos de 150 ms, sin intro).
- `npm test` corre axe-core sobre el catálogo y las pantallas principales (inicio, chat, ajustes, crear
  servidor y mobile web).
- Lighthouse sobre el build, pantalla de acceso (24/10/2026): rendimiento 99 en escritorio y 91 en mobile,
  accesibilidad 100. Buenas prácticas 77, por la cookie de terceros del login silencioso de Auth0.
- Bundle partido: react, motion, auth0 y react-query en chunks propios. Ajustes y perfil se cargan aparte
  (con precarga), y livekit recién al entrar a un canal de voz.

## Agregar una dependencia

```bash
npm install <paquete> -w @discordia/web      # o @discordia/mobile, @discordia/core, @discordia/tokens
```

React, React Native y TypeScript tienen que quedar en una sola versión para todo el repo (Expo no soporta
copias duplicadas de React): verificarlo con `npm ls react`.

## Deploy

- **CI** (`.github/workflows/ci.yml`, push y PR a `main` y `develop`): typecheck, lint, `npm audit`
  (informativo), tests, build de web y backoffice, bundle de mobile con Metro y build de la imagen de Docker.
- **Web y backoffice:** Cloudflare Pages publica solo en cada push a `main`.
- **Mobile:** builds con EAS ([`apps/mobile/README.md`](apps/mobile/README.md)).
- `Dockerfile` (nginx) y `Dockerfile.dev` (Vite con recarga) los usa el compose del orquestador.

## Documentación

- [ADR-001: Voz en mobile](docs/ADR-001-voz-en-mobile.md) — development build, Expo Go y hooks compartidos con adaptador por plataforma.
- [ADR-002: Lenguaje visual](docs/ADR-002-lenguaje-visual.md) — estética, tokens y catálogo compartido.
- [ADR-003: Login del backoffice](docs/ADR-003-login-backoffice.md) — aplicación de Auth0 propia y acceso solo staff.
- [ADR-004: Reacciones y catálogo de emojis](docs/ADR-004-reacciones-y-catalogo-de-emojis.md).
- [ADR-005: Monorepo y core compartido](docs/ADR-005-monorepo-y-core-compartido.md) — workspaces, `@discordia/core` y adaptadores por plataforma.
- [ADR-006: Cliente de tiempo real](docs/ADR-006-cliente-de-tiempo-real.md) — sockets de canal e inbox, reconexión y caché de React Query.
- [e2e.md](e2e.md) — arquitectura y uso de los tests end-to-end.
