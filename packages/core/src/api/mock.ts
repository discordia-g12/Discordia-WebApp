import type { InboxEvent } from '../realtime/inboxSocket';
import type {
  Conversation,
  FriendRequest,
  FriendRequests,
  Message,
  MessageAttachment,
  MutualServer,
  PublicProfile,
  Server,
} from '../types';
import type { Call, CallJoinResponse } from './calls';
import type { UserPremium } from './payments';
import type { ConversationWith, StartConversationRequest, StartConversationResponse } from './conversations';
import type { SendFriendRequestPayload } from './friends';
import type { GetMessagesOptions } from './messages';
import type { PreferredStatus, PresenceMap } from './presence';
import type { CreateServerRequest } from './servers';
import type {
  TwoFactorActivateResponse,
  TwoFactorDisableResponse,
  TwoFactorRegenerateResponse,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
  TwoFactorVerifyResponse,
} from './twoFactor';
import type { CreateProfileRequest, UserProfile } from './users';

/**
 * Respuestas simuladas para desarrollar sin backend. Las registra cada app (la web, con VITE_USE_MOCK en
 * desarrollo): core no conoce los datos de prueba ni las variables de entorno de cada plataforma.
 */
export interface ApiMock {
  getMyProfile(): Promise<UserProfile>;
  upsertMyProfile(payload: CreateProfileRequest): Promise<UserProfile>;
  getUsersBulk(userIds: string[]): Promise<UserProfile[]>;
  requestPasswordReset(email: string): Promise<void>;
  changePassword?(currentPassword: string, newPassword: string): Promise<void>;
  getServers?(): Promise<Server[]>;
  createServer?(payload: CreateServerRequest): Promise<Server>;
  getTwoFactorStatus?(): Promise<TwoFactorStatusResponse>;
  setupTwoFactor?(): Promise<TwoFactorSetupResponse>;
  activateTwoFactor?(code: string): Promise<TwoFactorActivateResponse>;
  verifyTwoFactor?(code: string): Promise<TwoFactorVerifyResponse>;
  disableTwoFactor?(password: string): Promise<TwoFactorDisableResponse>;
  regenerateRecoveryCodes?(): Promise<TwoFactorRegenerateResponse>;
  getPublicProfile?(userId: string): Promise<PublicProfile>;
  getMutualServers?(userId: string): Promise<MutualServer[]>;
  getUserPremium?(userId: string): Promise<UserPremium>;
  getFriends?(): Promise<PublicProfile[]>;
  removeFriend?(userId: string): Promise<void>;
  getFriendRequests?(): Promise<FriendRequests>;
  sendFriendRequest?(payload: SendFriendRequestPayload): Promise<FriendRequest | null>;
  acceptFriendRequest?(requestId: string): Promise<PublicProfile>;
  declineFriendRequest?(requestId: string): Promise<void>;
  cancelFriendRequest?(requestId: string): Promise<void>;
  getBlocks?(): Promise<PublicProfile[]>;
  blockUser?(userId: string): Promise<void>;
  unblockUser?(userId: string): Promise<void>;
  getConversations?(): Promise<Conversation[]>;
  getConversationWith?(userId: string): Promise<ConversationWith>;
  startConversation?(payload: StartConversationRequest): Promise<StartConversationResponse>;
  acceptConversation?(conversationId: string): Promise<Conversation>;
  declineConversation?(conversationId: string): Promise<void>;
  getPresence?(userIds: string[]): Promise<PresenceMap>;
  getMyStatus?(): Promise<PreferredStatus>;
  setMyStatus?(status: PreferredStatus): Promise<PreferredStatus>;
  getMessages?(channelId: string, options?: GetMessagesOptions): Promise<Message[]>;
  sendMessage?(channelId: string, content: string, attachments?: MessageAttachment[]): Promise<Message>;
  deleteMessage?(channelId: string, messageId: string): Promise<Message>;
  toggleReaction?(channelId: string, messageId: string, emoji: string, emojiId?: string): Promise<Message>;
  setMessagePinned?(channelId: string, messageId: string, pinned: boolean): Promise<Message>;
  getPinnedMessages?(channelId: string): Promise<Message[]>;
  markChannelRead?(channelId: string): Promise<void>;
  /** Reemplaza al socket inbox: el mock le entrega los eventos a `onEvent`. Devuelve cómo desuscribirse. */
  subscribeInbox?(onEvent: (event: InboxEvent) => void): () => void;
  /**
   * Llamadas privadas. Sin LiveKit: con el mock, usePrivateCall no entra a la sala (las credenciales son de
   * mentira) y la llamada se ve igual en la interfaz.
   */
  startCall?(conversationId: string): Promise<CallJoinResponse>;
  acceptCall?(callId: string): Promise<CallJoinResponse>;
  declineCall?(callId: string): Promise<void>;
  endCall?(callId: string): Promise<void>;
  getCurrentCall?(): Promise<Call | null>;
}

let apiMock: ApiMock | null = null;

export function setApiMock(mock: ApiMock | null): void {
  apiMock = mock;
}

export function getApiMock(): ApiMock | null {
  return apiMock;
}
