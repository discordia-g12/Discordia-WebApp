# ADR-002: Lenguaje visual propio y tokens de diseño compartidos

- **Estado:** Aceptado
- **Fecha:** 25/10/2026

## Contexto

Hasta octubre de 2026 la web y la mobile se veían como un clon de Discord: gris oscuro, `#5865f2`, avatares
redondos y burbujas. Los colores estaban en `index.css` y en `apps/mobile/src/theme/` con valores distintos
en cada plataforma, y la web tenía más de 1400 estilos en línea y 741 colores hex sueltos. El objetivo era
una identidad propia, con transiciones y efectos, sin perder accesibilidad ni duplicar trabajo entre web y
mobile.

La referencia es el PDF `Rediseño de discord.pdf` (capturas en [`design/`](design/README.md)). No cubre
modales, toasts, estados de carga y vacíos, DMs, modo oscuro ni mobile, y su gris de texto (`#b8babc`) da
1.3–1.7:1 sobre el fondo celeste.

## Decisión

1. **Estilo editorial / suizo.** Grilla de líneas de 1px, tipografía protagonista, radio 0, sin sombras.
   El acento son los bloques negros invertidos. Avatares cuadrados, servidores como franjas, palabras
   gigantes como navegación y marca de agua. Microcopy con barra final (`Conectado/`) y acciones con guion
   bajo (`_editar`). Lo que el PDF no muestra se deriva de estas reglas.
2. **Una sola fuente de verdad: `packages/tokens`.** Colores, degradés, tipografía (Schibsted Grotesk),
   espaciado, líneas y movimiento en TypeScript, con dos salidas: `tokens.css` para la web (generado y
   versionado; un test falla si quedó desactualizado) y `nativeTheme(scheme)` para mobile. Los componentes
   solo usan tokens.
3. **Contraste AA verificado en CI.** El gris del PDF se reemplazó por `--color-text-muted` (`#50565c`) y
   `--color-text-display-inactive` (`#6b7177`, solo texto ≥ 24px). `contrast.test.ts` mide cada par
   texto/fondo en los dos temas y sobre cada parada del degradé.
4. **Modo noche con los mismos tokens**, por `data-theme` en `<html>`. Sin elección guardada sigue al
   sistema.
5. **Mismo catálogo de componentes, implementación propia en cada plataforma.** Los mismos nombres y props
   en `apps/web/src/ui` (React DOM + CSS Modules) y `apps/mobile/src/ui` (React Native), con catálogo
   navegable en `?catalogo`.
6. **Movimiento con propósito y reducible.** `motion` en la web; `Animated` y `LayoutAnimation` en mobile,
   sin dependencias nativas nuevas. Solo se animan `transform` y `opacity`. Con reducir movimiento, todo
   queda en fundidos de 150 ms y se omite la intro.
7. **Migración detrás de un flag y corte sin convivencia.** La web migró con `data-ui="nuevo"` (solo en
   desarrollo); al terminar se borraron el flag, las vistas viejas (~11.500 líneas) y los tokens de
   Discord. Mobile se migró en el lugar.

## Alternativas descartadas

- **Mantener la estética de Discord con otra paleta:** seguía viéndose como un clon.
- **Usar el gris del PDF tal cual:** no cumple WCAG AA.
- **React Native Web (un solo código de interfaz):** obliga a reescribir ~24 mil líneas de la web, y los
  efectos (texto gigante recortado, degradés animados) son más difíciles fuera del DOM. No llegaba a la
  entrega.
- **Tailwind u otra librería de componentes:** la web ya usaba CSS Modules, y una librería genérica trae
  radios, sombras y estilos que el diseño elimina.
- **Tokens duplicados a mano por plataforma:** es lo que había y había divergido.
- **Reemplazar todo de una vez, sin flag:** Cloudflare Pages publica desde `main`; habría bloqueado los
  merges durante semanas o publicado pantallas a medias.

## Consecuencias

- Cambiar un color, una medida o una duración es cambiar un token: llega a web y mobile, y el test de
  contraste lo valida en los dos temas.
- Un componente usado en las dos plataformas tiene que existir en los dos catálogos con la misma API. Es más
  trabajo que compartir código, pero cada plataforma conserva sus efectos.
- Accesibilidad controlada en tres niveles: contraste de tokens, axe-core en los tests de la web y
  Lighthouse. Medición del 24/10/2026 sobre la pantalla de acceso: rendimiento 99 (escritorio) y 91
  (mobile), accesibilidad 100; buenas prácticas 77 por la cookie de terceros del login silencioso de Auth0.
- Pendiente: probar la app nativa en Android e iOS reales. Se verificó en Expo web, a 390 px y en los dos
  temas.
