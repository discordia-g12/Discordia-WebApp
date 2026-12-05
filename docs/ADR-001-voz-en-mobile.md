# ADR-001: Voz en mobile con LiveKit y development build

- **Estado:** Aceptado (decisiones 5 y 6 originales reemplazadas el 22/10/2026, ver Consecuencias)
- **Fecha:** 04/10/2026

## Contexto

La voz usa LiveKit (ADR 0007 general, en `discordia-orchestrator/docs/adr/`): el voice-service firma un token y el cliente se conecta directo a
la SFU. En la web alcanza con `livekit-client`, porque el navegador trae WebRTC. En React Native hacen falta
`@livekit/react-native` y `@livekit/react-native-webrtc`, que tienen código nativo.

El equipo probaba la app con **Expo Go**, que solo trae los módulos nativos del SDK de Expo. El ADR 0009 general ya
anticipaba que WebRTC iba a requerir un *development build*. Historias #1, #2, #3, #4, #16 y #22.

## Decisión

1. **Development build para la voz.** Se agregan `expo-dev-client`, los paquetes de LiveKit y sus config
   plugins (con los textos de permisos en `app.json`). El APK de desarrollo (`eas build --profile
   development`) se genera una vez y se regenera solo ante cambios nativos; el JavaScript se sigue cargando
   desde Metro.
2. **Expo Go sigue sirviendo para todo menos la voz.** Al arrancar se verifica si existe
   `NativeModules.WebRTCModule` (`apps/mobile/src/utils/voice.ts`). Si no existe, no se registra LiveKit y
   al tocar un canal de voz se muestra un aviso.
3. **LiveKit se carga con `require` en tiempo de ejecución**, solo si hay módulo nativo. Un `import`
   estático lo cargaría también en Expo Go.
4. **`npm start` = `expo start --go`** y `npm run start:dev` para el development build: con
   `expo-dev-client` instalado, `npx expo start` arranca en modo development build y su QR no abre en Expo Go.
5. **Hooks de voz compartidos con la web** (`useVoiceRoom`, `useVoicePresence` en `@discordia/core`). Lo
   que cambia por plataforma (cargar LiveKit, abrir la sesión de audio, pedir el micrófono en Android,
   reproducir el audio en la web) lo aporta un adaptador `VoicePlatform`. Si se niega el micrófono, el
   usuario entra silenciado en lugar de fallar el join.
6. **Teléfono físico en desarrollo:** `LIVEKIT_PUBLIC_URL` y `LIVEKIT_NODE_IP` del orquestador apuntan a la
   IP de la computadora en la red local, un único valor para navegador, emulador y teléfono.

## Alternativas descartadas

- **Voz que funcione en Expo Go:** no existe; todo SDK de voz/video (LiveKit, Agora, Daily) requiere código
  nativo.
- **Obligar a todo el equipo a usar el development build:** cambia el flujo de todos aunque no toquen voz.
- **Detectar Expo Go con `Constants.executionEnvironment`:** en SDK 57 no distingue Expo Go de un
  development build.
- **Hooks de voz separados para mobile:** fue la primera versión, porque el código compartido cargaba dos
  copias de React y usaba `import.meta.env` de Vite. Con el monorepo (una sola copia de React 19 y core sin
  `import.meta.env`) se unificaron.
- **`10.0.2.2` como host de LiveKit para el emulador:** la URL pública es una sola y esa dirección no existe
  para el navegador ni para un teléfono.

## Consecuencias

- Para probar voz en el teléfono hay que instalar el development build una vez; el link de EAS se comparte.
  Para todo lo demás alcanza Expo Go.
- Un cambio en la lógica de voz llega a web y mobile; solo los adaptadores son por plataforma.
- Pendiente: recordar mute/deafen en mobile. `VoicePlatform.prefs` lo soporta, pero necesita un storage
  síncrono y `AsyncStorage` no lo es.
- La voz en mobile se verificó a mano en Android con un development build. iOS no se probó.
- La app pasó a Expo SDK 58 / React Native 0.88 (31/10/2026). Lo de `Constants.executionEnvironment` se
  comprobó en SDK 57; la detección por `NativeModules.WebRTCModule` no depende de eso.
