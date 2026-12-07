# ADR-005: Monorepo con npm workspaces y lógica compartida en `@discordia/core`

- **Estado:** Aceptado
- **Fecha:** 22/10/2026

## Contexto

La web estaba en la raíz del repo y la mobile en `discordia-mobile/`. Mobile reutilizaba la API de la web
con un alias (`@shared/*` → `../src/*`, por `watchFolders` de Metro), y eso trajo dos problemas:

- El código compartido resolvía `react` desde el `node_modules` de la web (React 18) y mobile usaba React 19:
  un hook compartido cargaba dos copias de React y fallaba con "Invalid hook call". Por eso la voz tenía hooks
  duplicados ([ADR-001](ADR-001-voz-en-mobile.md)).
- Parte del código compartido usaba `import.meta.env` de Vite, que Metro no soporta.

Mobile además copiaba los DTO y tenía sus propias versiones de hooks de datos (moderación, miembros) y del
chat en tiempo real. Con el rediseño ([ADR-002](ADR-002-lenguaje-visual.md)) también había que compartir los
tokens de diseño, y el backoffice iba a ser un tercer cliente.

## Decisión

1. **Un monorepo con npm workspaces:** `apps/web`, `apps/backoffice`, `apps/mobile`, `packages/core` y
   `packages/tokens`. Un solo `package-lock.json`, una sola versión de React y TypeScript, un
   `tsconfig.base.json` y una sola configuración de ESLint.
2. **`@discordia/core` concentra la lógica sin interfaz:** cliente de la API, tipos de dominio, hooks de
   React Query, sesión, chat en tiempo real ([ADR-006](ADR-006-cliente-de-tiempo-real.md)), voz y
   llamadas. Core no usa APIs de una plataforma.
3. **Lo que depende de la plataforma entra por adaptadores:** `AuthAdapter` (Auth0 SPA en la web, token en
   memoria en mobile), `VoicePlatform` (LiveKit, audio y permisos) y `setApiMock()` para los datos de
   prueba, que la web registra solo con `VITE_USE_MOCK`. Los datos de prueba están en el subpath
   `@discordia/core/testing`, fuera del bundle de producción.
4. **La interfaz no se comparte:** cada app tiene sus componentes, con el mismo catálogo (ADR-002).
5. **Sin cambios para el deploy:** `npm run build` de la raíz deja la web en `dist/`, y `Dockerfile` y
   `Dockerfile.dev` siguen en la raíz. Cloudflare Pages y el orquestador no se tocaron.

## Alternativas descartadas

- **Seguir con el alias `@shared` hacia la web:** es lo que había. Mantenía dos copias de React y obligaba a
  evitar `import.meta.env` y a duplicar hooks en mobile.
- **Copiar tipos y lógica en cada cliente:** los DTO de mobile ya habían divergido de los de la web. Con tres
  clientes, cada cambio de la API se hacía tres veces.
- **Compartir también la interfaz con React Native Web:** descartado en ADR-002.

## Consecuencias

- Un cambio en la API, en la sesión o en el chat en tiempo real se hace una vez y llega a los tres clientes.
  La voz dejó de estar duplicada.
- Las dependencias se instalan solo desde la raíz, y React, React Native y TypeScript tienen que quedar en una
  sola versión (`npm ls react`). Expo no soporta copias duplicadas de React.
- `npx expo start` en la raíz falla (la raíz no es un proyecto de Expo): hay que usar `npm run mobile`.
- El CI corre typecheck y lint de los cinco workspaces y arma el bundle de mobile con Metro, así que un cambio
  en core que rompe a mobile falla en el PR.
- Pendiente: los modelos de interfaz de mobile (`User`, `Server`, `Message`, ...) todavía difieren de los de
  core, y sus datos de prueba siguen en `apps/mobile/src/data/mock.ts`.
