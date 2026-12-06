import {
  dmActions,
  isProfileUnavailable,
  useMutualServersQuery,
  usePresenceQuery,
  usePublicProfileQuery,
  useUserPremiumQuery,
  type PublicProfile,
} from '@discordia/core';
import { ActionLink, EmptyState, Modal, ModalActions, ServerIcon, Skeleton, SquareAvatar } from '../../ui';
import { openDirectChat } from '../friends/openDirectChat';
import { profileToUser } from '../friends/profileUser';
import { relationshipLinks, useRelationshipActions } from '../friends/useRelationshipActions';
import { PremiumBadge } from './PremiumBadge';
import styles from './UserProfileModal.module.css';

export interface UserProfileModalProps {
  userId: string;
  currentUserId?: string;
  onClose: () => void;
  onEditProfile?: () => void;
  /**
   * Reportar a este usuario a los moderadores del servidor abierto (historia #62). Solo se pasa adentro de un
   * servidor: en el inicio no hay a quién reportarlo. Recibe el id con el que se abrió y el nombre a mostrar.
   */
  onReport?: (userId: string, displayName: string) => void;
}

/**
 * Perfil público de otro usuario (rediseño): el nombre en display, una franja con el avatar cuadrado encima,
 * el estado con barra final, la bio, desde cuándo está, los servidores en común y las acciones. Suspendido o
 * inexistente: "perfil no disponible", igual en los dos casos.
 */
export function UserProfileModal({ userId, currentUserId, onClose, onEditProfile, onReport }: UserProfileModalProps) {
  const { data: profile, isLoading, error, refetch } = usePublicProfileQuery(userId);

  if (isLoading) {
    return (
      <Modal title="Perfil" onClose={onClose}>
        <Skeleton lines={5} label="Cargando perfil" />
      </Modal>
    );
  }

  if (!profile) {
    return (
      <Modal title="Perfil" onClose={onClose}>
        {isProfileUnavailable(error) ? (
          <EmptyState title="perfil no disponible" hint="esta cuenta no se puede ver" />
        ) : (
          <>
            <EmptyState title="no se pudo cargar el perfil" hint="revisá tu conexión e intentá de nuevo" />
            <ModalActions>
              <ActionLink onPress={() => refetch()}>reintentar</ActionLink>
            </ModalActions>
          </>
        )}
      </Modal>
    );
  }

  return (
    <LoadedProfile
      openedId={userId}
      profile={profile}
      isSelf={userId === currentUserId}
      onClose={onClose}
      onEditProfile={onEditProfile}
      onReport={onReport}
    />
  );
}

function LoadedProfile({
  openedId,
  profile,
  isSelf,
  onClose,
  onEditProfile,
  onReport,
}: {
  /** El id con el que se abrió: los miembros están guardados con el `sub` crudo, que puede no ser el canónico. */
  openedId: string;
  profile: PublicProfile;
  isSelf: boolean;
  onClose: () => void;
  onEditProfile?: () => void;
  onReport?: (userId: string, displayName: string) => void;
}) {
  const relationship = useRelationshipActions();
  const { data: presence } = usePresenceQuery([profile.id]);
  // Payments guarda Premium con el `sub` del token, que es el id con el que se abrió
  const { data: premium } = useUserPremiumQuery(openedId);
  const user = profileToUser(profile, presence);
  const can = dmActions({ relationship: profile.relationship });
  const since = new Date(profile.createdAt).toLocaleDateString('es-AR', { year: 'numeric', month: 'long', day: 'numeric' });

  const message = () => {
    onClose();
    openDirectChat(openedId);
  };

  return (
    <Modal title={user.displayName} description={`@${user.username}`} onClose={onClose}>
      <div className={styles.card}>
        <div className={styles.banner} aria-hidden="true" />
        <div className={styles.avatar}>
          <SquareAvatar user={user} size={80} status={user.status} />
        </div>
        <p className={styles.status}>{user.customStatus || (user.status === 'online' ? 'Conectado' : 'Desconectado')}/</p>
        {premium?.premium && <PremiumBadge className={styles.premium} />}
      </div>

      <section className={styles.section} aria-label="Sobre mí">
        <h3 className={styles.label}>Sobre mí /</h3>
        <p className={user.bio ? undefined : styles.empty}>{user.bio || '/ todavía no escribió nada'}</p>
      </section>

      <section className={styles.section} aria-label="En Discordia desde">
        <h3 className={styles.label}>En Discordia desde /</h3>
        <p>{since}</p>
      </section>

      {!isSelf && <MutualServers userId={openedId} />}

      <ModalActions>
        {isSelf ? (
          onEditProfile && <ActionLink onPress={onEditProfile}>editar perfil</ActionLink>
        ) : (
          <span className={styles.links}>
            {can.canMessage && <ActionLink onPress={message}>enviar mensaje</ActionLink>}
            {relationshipLinks(profile, relationship).map(({ label, onPress }) => (
              <ActionLink key={label} onPress={onPress}>
                {label}
              </ActionLink>
            ))}
            {onReport && <ActionLink onPress={() => onReport(openedId, user.displayName)}>reportar</ActionLink>}
          </span>
        )}
      </ModalActions>
    </Modal>
  );
}

function MutualServers({ userId }: { userId: string }) {
  const { data: servers, isLoading, isError, refetch } = useMutualServersQuery(userId);

  return (
    <section className={styles.section} aria-label="Servidores en común">
      <h3 className={styles.label}>Servidores en común /</h3>
      {isLoading ? (
        <Skeleton lines={1} label="Cargando servidores en común" />
      ) : isError ? (
        <ActionLink onPress={() => refetch()}>reintentar</ActionLink>
      ) : servers?.length ? (
        <ul className={styles.servers}>
          {servers.map((server) => (
            <li key={server.id} className={styles.server}>
              <ServerIcon server={server} size="sm" />
              {server.name}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>/ ninguno por ahora</p>
      )}
    </section>
  );
}
