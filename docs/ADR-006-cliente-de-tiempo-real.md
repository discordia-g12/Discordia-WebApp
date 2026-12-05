# ADR-006: Cliente de tiempo real sobre el caché de React Query

- **Estado:** Aceptado
- **Fecha:** 05/12/2026. Documenta lo implementado entre el 23/09/2026 (primer WebSocket de chat) y el
  22/11/2026 (presencia en tiempo real).

## Contexto

Chat-Engine publica en tiempo real los mensajes de cada canal y, por usuario, lo que no depende del canal
abierto: DMs, menciones, presencia y eventos de llamadas. El cliente tiene que mostrar esos cambios sin
recargar, sobrevivir a cortes de red (requisito de resiliencia de la consigna) y no perder mensajes durante
un corte. La web y la mobile tenían cada una su propia lógica de socket (`useChatWebSocket` y
`useChannelSocket`).

## Decisión

1. **Dos tipos de conexión**, las dos a través de Kong:
   - Una por canal abierto: `/api/v1/chat/channels/{id}/ws` (`realtime/chatSocket.ts`).
   - Una por sesión, el *inbox*: `/api/v1/chat/inbox/ws` (`realtime/inboxSocket.ts`), con DMs, menciones,
     presencia y llamadas.
2. **Una sola lógica de conexión en `@discordia/core`**, usada por web y mobile
   ([ADR-005](ADR-005-monorepo-y-core-compartido.md)):
   - Reconexión con backoff de 1 s a 15 s y token nuevo en cada intento.
   - Estados explícitos (`connecting`, `reconnecting`, `closed` y, solo en canales, `removed`) para que la
     interfaz muestre el banner de reconexión.
   - Con `removed`, cuando el servidor saca al usuario (ban, expulsión, salida), no se reintenta.
3. **Recuperación sin huecos:** al reconectar, el socket del canal manda `last_message_id_seen` y el servidor
   reenvía lo que se perdió. Al volver el inbox, se refresca el historial de DMs.
4. **El caché de React Query es el estado.** Los eventos se escriben con `setQueryData` en las mismas claves
   que usan las consultas HTTP (mensajes, hilos, fijados, conversaciones). La pantalla no distingue si un
   dato llegó por HTTP o por socket.
5. **Un solo socket por sesión para lo que no es de un canal.** Los eventos de llamadas viajan por el inbox y
   `callEvents.ts` los reenvía a `usePrivateCall`, así el inbox no conoce la máquina de llamadas.
6. **Presencia por suscripción, con polling de respaldo.** Cada lista anota qué usuarios muestra
   (`presenceSync.ts`, con conteo de referencias) y el inbox se suscribe a ellos hasta un máximo. Los ids que
   sobran quedan cubiertos porque las consultas de presencia igual se refrescan cada 60 s.
7. **Sin heartbeat en el cliente:** el servidor manda pings de protocolo y el navegador o React Native los
   responden solos.

## Alternativas descartadas

- **Lógica de socket separada en cada cliente:** es lo que había, y web y mobile divergían en la reconexión.
- **Un store aparte para lo que llega en tiempo real:** el mismo dato quedaría en dos lugares, el de la
  consulta HTTP y el del socket, y habría que reconciliarlos.
- **Un socket propio para las llamadas:** una conexión más por sesión. Por eso los eventos de llamadas van
  por el inbox.

## Consecuencias

- Un corte de red se ve como "reconectando" y, al volver, no faltan mensajes del canal abierto.
- Un evento nuevo de Chat-Engine se agrega una vez en core y llega a web y mobile. Pero cada evento tiene que
  conocer la forma del caché de la consulta que actualiza (`hooks/messageCache.ts`).
- La presencia de lo que excede el máximo de suscripción y algunas listas (solicitudes de amistad cada 30 s)
  pueden llegar con hasta un minuto de atraso.
- Cada cliente mantiene una conexión por canal abierto más el inbox. La web la abre en
  `ChatConnectionProvider` y mobile en `MobileShell`.
