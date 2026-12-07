// Lógica compartida entre la web y la app mobile (paso 1.2 de docs/TODO-REDISENO.md).
// Sin dependencias de plataforma: nada de import.meta.env / process.env ni APIs del DOM más allá de fetch.
// La configuración entra por configureClient (URL de la API) y configureAuth (Auth0); la plataforma
// aporta su adaptador de autenticación con setAuthAdapter.
export * from './types';
export * from './auth/adapter';
export * from './auth/config';
export * from './auth/errors';
export * from './auth/auth0';
export * from './auth/session';
export * from './auth/roles';
export * from './auth/forms';
export * from './api/client';
export * from './api/errors';
export * from './api/mock';
export * from './api/users';
export * from './api/images';
export * from './api/passwordReset';
export * from './api/passwordChange';
export * from './auth/passwordChange';
export * from './api/channelLayout';
export * from './api/servers';
export * from './api/roles';
export * from './api/moderation';
export * from './api/reports';
export * from './api/emojis';
export * from './api/serverTransfer';
export * from './api/messages';
export * from './api/threads';
export * from './chat/threads';
export * from './api/notifications';
export * from './api/payments';
export * from './api/push';
export * from './notifications/display';
export * from './notifications/preferences';
export * from './api/attachments';
export * from './api/fileSignature';
export * from './api/readStates';
export * from './api/voice';
export * from './api/twoFactor';
export * from './api/friends';
export * from './api/blocks';
export * from './api/conversations';
export * from './api/presence';
export * from './realtime/presenceSync';
export * from './api/calls';

// Hooks de React (React Query y perfiles), los mismos en web y mobile
export * from './hooks/useApi';
export * from './hooks/messageCache';
export * from './hooks/useThread';
export * from './hooks/useNotifications';
export * from './hooks/usePushSettings';
export * from './hooks/usePayments';
export * from './hooks/usePinnedMessages';
export * from './hooks/useUnread';
export * from './hooks/useUserProfiles';
export * from './hooks/useChatSocket';
export * from './hooks/inboxCache';
export * from './hooks/useFriends';
export * from './hooks/useConversations';
export * from './hooks/useMyStatus';
export * from './hooks/useInbox';

// Ajustes del servidor: roles, miembros y baneos (estado y reglas compartidos)
export * from './admin/permissions';
export * from './admin/roles';
export * from './admin/channelOverrides';
export * from './admin/members';
export * from './admin/bannedWords';
export * from './admin/serverEmojis';
export * from './audit';

// Búsqueda de mensajes de un servidor por texto y autor (ADR-004 de Chat-Engine)
export * from './search';

// Backoffice de staff: estado de la plataforma (health checks agregados por el backend)
export * from './admin/platformStatus';
export * from './admin/incidents';
export * from './admin/platformMetrics';
// Backoffice de staff: suspender y reactivar cuentas (Auth-User, ADR-002)
export * from './admin/userSuspensions';
export * from './admin/serverSuspensions';
export * from './admin/caseFiles';
export * from './api/serverMetrics';

// Chat: fechas y agrupado de los mensajes; tiempo real sin React
export * from './chat/format';
export * from './chat/mentions';
export * from './chat/emojis';
export * from './chat/reactions';
export * from './chat/customEmojis';
export * from './chat/emojiSearch';
export * from './chat/pins';
export * from './chat/system';
export * from './realtime/chatSocket';
export * from './realtime/inboxSocket';
export * from './realtime/callEvents';

// Mensajes directos: las reglas de producto, iguales en web y mobile
export * from './dm/inboxList';
export * from './dm/headerActions';
export * from './dm/actions';
export * from './dm/errors';
export * from './dm/friendRequestJoke';

// Voz: la sala y la presencia son las mismas en web y mobile; cada app registra su VoicePlatform
export * from './voice/platform';
export * from './hooks/useVoiceRoom';
export * from './hooks/useVoicePresence';

// Llamadas privadas 1 a 1: la máquina, los textos y el hook que une API, inbox y sala
export * from './calls/machine';
export * from './calls/messages';
export * from './hooks/usePrivateCall';
