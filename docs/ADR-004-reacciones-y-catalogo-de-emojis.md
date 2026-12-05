# ADR-004: Reacciones con emoji y catálogo por capas

- **Estado:** Aceptado
- **Fecha:** 09/11/2026

## Contexto

La historia **[Op#48] Reacciones con emoji** pide reaccionar a mensajes en canales y DMs, con el contador
actualizado en tiempo real, quitar la reacción propia volviendo a tocar el emoji, y en canales exigir el
permiso `ADD_REACTIONS` (bit 13; sin él, `403`). En DMs las reacciones siempre están permitidas.

El frontend tenía listas fijas (`QUICK_EMOJIS` de 8 y `POPULAR_EMOJIS` de 16), sin categorías ni lugar para
los emojis personalizados por servidor (HU 75) o animados del plan Premium (HU 76).

## Decisión

1. **Contrato agnóstico del emoji.** `PUT /channels/:channelId/messages/:messageId/reactions` con cuerpo
   `{ "emoji": string, "emojiId"?: string }`. Chat-Engine acepta cualquier emoji Unicode, sin lista blanca,
   y emite `MESSAGE_REACTION_UPDATED` (canales) y `DM_MESSAGE_REACTION_UPDATED` (DMs). Un mensaje borrado
   rechaza reacciones con `400`.
2. **Permiso resuelto en Server-Roles.** `/internal/channels/{id}/access` expone `can_add_reactions`.
   Quitar una reacción propia solo exige acceso de lectura.
3. **Catálogo por capas en `@discordia/core`:** `QUICK_EMOJIS` (4, barra de un toque), `POPULAR_EMOJIS`
   (~32) y `EMOJI_CATEGORIES` (frecuentes, caritas, gestos, objetos y una sección "Servidor" reservada para
   los personalizados).
4. **Misma interacción en web y mobile, con UI propia:** en la web, barra flotante sobre el mensaje y
   `EmojiPicker` por categorías; en mobile, el long-press abre `MessageActionsModal` con los rápidos y las
   categorías. En los dos, los badges bajo el mensaje alternan la reacción.

## Alternativas descartadas

- **El emoji en la URL (`PUT .../reactions/:emoji`):** los emojis compuestos, los modificadores de variación
  (`️`) y los tonos de piel complican el encoding, y no deja lugar para el `emojiId` de un emoji
  personalizado.
- **Lista blanca de emojis en el backend:** ataría el backend al catálogo del frontend; agregar emojis o los
  personalizados obligaría a cambiar Chat-Engine.
- **Mantener las listas fijas del frontend:** sin categorías ni previsión para los emojis personalizados.

## Consecuencias

- El catálogo vive solo en el frontend: se puede ampliar, calcular frecuentes por usuario o usar un selector
  como `emoji-mart` sin tocar la base, los WebSockets ni los endpoints de Chat.
- Los emojis personalizados (HU 75) entran por `emojiId` y la sección "Servidor", sin cambiar el contrato.
- Como el backend no valida contra una lista, la validez del emoji depende de lo que mande el cliente.
