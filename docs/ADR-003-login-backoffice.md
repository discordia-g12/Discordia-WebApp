# ADR-003: Login del backoffice con el mismo acceso que la web

- **Estado:** Aceptado. Reemplaza la primera versión de este ADR (Universal Login de Auth0).
- **Fecha:** 03/11/2026

## Contexto

El backoffice (`apps/backoffice`, `backoffice.discordia.lol`) es una app aparte de la web que solo usa el
staff. Por qué es una app aparte, cómo se asigna el rol y quién autoriza qué está en
[`Gateway/docs/ADR-002-rol-staff-backoffice.md`](https://github.com/discordia-g12/Gateway/blob/develop/docs/ADR-002-rol-staff-backoffice.md).
Este ADR decide cómo inicia sesión.

La primera versión redirigía al Universal Login de Auth0. Se veía distinta al resto de Discordia (el
Branding de Auth0 no llega al [ADR-002](ADR-002-lenguaje-visual.md)) y no ofrecía Google. Se había elegido
porque la contraseña no pasaba por el backoffice, la 2FA quedaba a cargo de Auth0 y Auth0 desaconseja
*password-realm* en el navegador. Cuando la web sumó su propia 2FA (TOTP en Auth-User-Service), esa razón
dejó de pesar.

## Decisión

1. **El mismo acceso que la web.** `AccessScreen` usa los mismos componentes que el login de la web:
   email y contraseña, Google, "¿Olvidaste tu contraseña?". Sin registro: las cuentas staff son cuentas de
   Discordia con el rol.
2. **Email y contraseña con *password-realm*, con una aplicación de Auth0 propia del backoffice.** Así la
   Action de login distingue un login del backoffice y rechaza a quien no es staff; el backoffice muestra
   "Esta cuenta no es staff".
3. **Google por redirección** con `connection: 'google-oauth2'`, sin pasar por la pantalla de Auth0.
4. **2FA, la misma de la web**, también al recargar con la sesión de Google. A diferencia de la web, si la
   2FA no se puede consultar, no se entra.
5. **Token solo en memoria.** Con contraseña, al recargar se vuelve a pedir. Con Google, se renueva en el
   iframe oculto (`prompt=none`).
6. **Recupero de contraseña** con el mismo endpoint y los mismos mensajes que la web.

## Alternativas descartadas

- **Universal Login con el Branding de Auth0:** lo más seguro (la contraseña no pasa por nuestra página),
  pero la personalización no llega al lenguaje visual y el login del staff seguiría siendo distinto.
- **Pantalla propia que solo redirija a Universal Login:** la contraseña se escribe igual en la pantalla de
  Auth0, el paso que importa.
- **Reusar la aplicación de Auth0 de la web:** la Action no podría distinguir el backoffice y no podría
  rechazar a quien no es staff.
- **Token en `sessionStorage` como la web:** evita pedir la contraseña al recargar, pero deja al alcance de
  un XSS el token de una cuenta que puede suspender usuarios y borrar servidores.

## Consecuencias

- La contraseña del staff pasa por `backoffice.discordia.lol` (va directo a Auth0 por HTTPS, no se guarda),
  igual que en la web.
- **La 2FA es de interfaz:** el token de Auth0 ya vale para la API antes de ingresar el código. Para
  exigirla en el servidor, el paso siguiente es la MFA de Auth0 para esta aplicación
  (`api.multifactor.enable` en la Action).
- Configuración de Auth0 nueva para "Discordia Backoffice" (grant *Password*, origen en *Allowed Web
  Origins*, conexión de Google): ver [`apps/backoffice/README.md`](../apps/backoffice/README.md).
- Con contraseña, cada recarga pide entrar de nuevo. Con Google, solo si el navegador bloquea la cookie de
  Auth0 (Safari, Firefox estricto).
- Un cambio en el login de la web hay que llevarlo al backoffice: comparten componentes y lógica de core,
  pero el CSS de la pantalla está duplicado en `AccessScreen.module.css`.
