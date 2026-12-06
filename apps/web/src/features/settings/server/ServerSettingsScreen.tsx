import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  BAN_REASON_MAX_LENGTH,
  BANNED_WORD_MAX_LENGTH,
  EMOJI_NAME_MAX_LENGTH,
  EMOJI_UPLOAD_ACCEPT,
  ANIMATED_IMAGE_UPLOAD_ACCEPT,
  IMAGE_UPLOAD_ACCEPT,
  MUTE_DURATIONS,
  PERMISSION_BITS,
  SERVER_DESCRIPTION_MAX_LENGTH,
  SERVER_NAME_MAX_LENGTH,
  canInServer,
  canSeeSettingsSection,
  errorMessageFor,
  memberActionsIn,
  notificationLevelLabel,
  useNotificationPreference,
  type NotificationLevel,
  isLocalCategoryId,
  OVERRIDE_CHOICES,
  useChannelOverridesAdmin,
  useCreateCategoryMutation,
  useCreateChannelMutation,
  useDeleteCategoryMutation,
  useDeleteChannelMutation,
  useServerBoostQuery,
  readFileHead,
} from '@discordia/core';
import type { MemberActions, OverrideState, ServerEmoji } from '@discordia/core';
import type { Category, Channel, ChannelType, Role, Server, ServerMember } from '../../../types';
import { ActionLink, BlockButton, ConfirmDialog, EmptyState, ServerIcon, ServerStrip, Skeleton, SquareAvatar, UnderlineInput } from '../../../ui';
import { useServerMembersAdmin } from '../../moderation/useServerMembersAdmin';
import { useServerBansAdmin } from '../../moderation/useServerBansAdmin';
import { useBannedWordsAdmin } from '../../moderation/useBannedWordsAdmin';
import { useServerEmojisAdmin } from '../../moderation/useServerEmojisAdmin';
import { Choice, Feedback, SettingsCell, SettingsRow, SettingsScreen, Switch, type SettingsSection } from '../SettingsScreen';
import type { ServerSettingsProps } from './useServerSettingsState';
import { PERMISSION_CATEGORIES, PRESET_ROLE_COLORS } from './shared';
import { useServerSettingsState, type ServerSettingsState } from './useServerSettingsState';
import { showToast, useUIStore } from '../../../app/uiStore';
import { MemberGrowthChart } from '../../servers/MemberGrowthChart';
import { ServerActivityMetrics } from '../../servers/ServerActivityMetrics';
import { AuditLogViewer } from './audit';
import { BoostCells } from './BoostCells';
import { VanityInviteCell } from './VanityInviteCell';
import { ReportsQueue } from './ReportsQueue';
import styles from './ServerSettingsScreen.module.css';

type Section =
  | 'overview'
  | 'roles'
  | 'members'
  | 'bans'
  | 'channels'
  | 'moderation'
  | 'reports'
  | 'notifications'
  | 'emojis'
  | 'boost';

const SECTIONS: SettingsSection<Section>[] = [
  { id: 'overview', label: 'Resumen', items: ['Ícono', 'Banner', 'Nombre y descripción', 'Números', 'Actividad del servidor', 'Crecimiento de miembros'] },
  { id: 'roles', label: 'Roles', items: ['Crear rol', 'Roles', 'Editar rol', 'Permisos'] },
  { id: 'members', label: 'Miembros', items: ['Asignar roles', 'Silenciar', 'Expulsar', 'Banear'] },
  { id: 'bans', label: 'Baneos', items: ['Usuarios baneados', 'Revocar'] },
  { id: 'channels', label: 'Canales', items: ['Crear canal', 'Canales por categoría'] },
  { id: 'moderation', label: 'Moderación', items: ['Palabras bloqueadas', 'Registro de auditoría'] },
  { id: 'reports', label: 'Reportes', items: ['Reportes de los miembros', 'Resolver', 'Descartar'] },
  { id: 'notifications', label: 'Notificación', items: ['Frecuencia', 'Silenciar servidor'] },
  { id: 'emojis', label: 'Emojis', items: ['Emojis del servidor'] },
  { id: 'boost', label: 'Mejoras', items: ['Nivel', 'Ventajas', 'Invitación personalizada'] },
];

export interface ServerSettingsScreenProps extends ServerSettingsProps {
  /** INVITAR en el menú: abre la invitación al servidor. */
  onInvite?: () => void;
  /** ELIMINAR (si sos la dueña) o ABANDONAR en el menú: piden confirmación afuera. */
  onDeleteServer?: () => void;
  onLeaveServer?: () => void;
}

/**
 * Ajustes del servidor del rediseño, sobre SettingsScreen (mismo esqueleto que los de usuario,
 * sección 3 de docs/TODO-REDISENO.md). Roles, miembros (con expulsar y silenciar), baneos y canales van
 * contra el backend (hooks de core), igual que la identidad del servidor (ícono, banner, nombre y descripción).
 * RESUMEN solo lo ven el dueño y quien tiene Gestionar servidor o Administrador.
 */
export function ServerSettingsScreen({ onInvite, onDeleteServer, onLeaveServer, ...props }: ServerSettingsScreenProps) {
  const s = useServerSettingsState(props);
  const isOwner = s.serverState.ownerId === s.user.id;
  // Solo las secciones y acciones que el usuario puede usar (el backend las vuelve a chequear)
  const server = props.server ?? s.serverState;
  const sections = SECTIONS.filter((sec) => canSeeSettingsSection(server, s.user.id, sec.id));
  // Abrir en una sección pedida (el aviso de un reporte abre "reportes"), si el usuario la puede ver
  const requestedSection = useUIStore((st) => st.serverSettingsSection);
  const canSeeRequested = requestedSection !== null && sections.some((sec) => sec.id === requestedSection);
  const [section, setSection] = useState<Section>(
    canSeeRequested ? requestedSection : (sections[0]?.id ?? 'notifications')
  );
  useEffect(() => {
    if (requestedSection === null) return;
    if (canSeeRequested) setSection(requestedSection);
    useUIStore.setState({ serverSettingsSection: null });
  }, [requestedSection, canSeeRequested]);
  const memberActions = memberActionsIn(server, s.user.id);

  const actions = [
    ...(onInvite ? [{ label: 'Invitar', onPress: onInvite }] : []),
    ...(isOwner && onDeleteServer ? [{ label: 'Eliminar', onPress: onDeleteServer }] : []),
    ...(!isOwner && onLeaveServer ? [{ label: 'Abandonar', onPress: onLeaveServer }] : []),
  ];

  return (
    <SettingsScreen
      title="Ajustes del servidor"
      identity={
        <div className={styles.identity}>
          <ServerIcon server={{ name: s.serverName, iconUrl: s.serverIcon }} size={32} />
          <div>
            <p className={styles.identityName}>{s.serverName}</p>
            <p className={styles.meta}>ajustes del servidor/</p>
          </div>
        </div>
      }
      sections={sections}
      active={section}
      onSelect={setSection}
      actions={actions}
      onClose={() => props.onClose?.()}
    >
      {section === 'overview' && <OverviewSection s={s} />}
      {section === 'roles' && <RolesSection s={s} server={server} />}
      {section === 'members' && (
        <MembersSection
          serverId={s.serverState.id}
          ownerId={s.serverState.ownerId}
          currentUserId={s.user.id}
          permissions={memberActions}
        />
      )}
      {section === 'bans' && <BansSection serverId={s.serverState.id} />}
      {/* El servidor de las props (no el estado local): se actualiza cuando el backend confirma */}
      {section === 'channels' && props.server && <ChannelsSection server={props.server} />}
      {section === 'moderation' && <ModerationSection s={s} />}
      {section === 'reports' && (
        <SettingsCell title="Reportes" wide>
          <ReportsQueue serverId={s.serverState.id} channelName={(id) => channelNameIn(server, id)} />
        </SettingsCell>
      )}
      {section === 'notifications' && <NotificationsSection serverId={s.serverState.id} />}
      {section === 'emojis' && <EmojisSection serverId={s.serverState.id} />}
      {section === 'boost' && <BoostSection s={s} server={server} />}
    </SettingsScreen>
  );
}

/** Nombre de un canal del servidor (en una categoría o suelto), para la cola de reportes. */
function channelNameIn(server: Server, channelId: string): string | undefined {
  const channels = [...(server.channels ?? []), ...(server.categories ?? []).flatMap((category) => category.channels)];
  return channels.find((channel) => channel.id === channelId)?.name;
}

/** Subir un archivo con una acción de texto (_cambiar ícono, _subir emoji). */
function FileAction({
  label,
  accept,
  onChange,
  disabled = false,
  describedBy,
}: {
  label: string;
  accept: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  describedBy?: string;
}) {
  return (
    <label className={`${styles.fileAction} ${disabled ? styles.fileActionDisabled : ''}`}>
      _{label}
      <input type="file" accept={accept} onChange={onChange} disabled={disabled} aria-describedby={describedBy} className={styles.srOnly} />
    </label>
  );
}

// ==========================================
// RESUMEN
// ==========================================

function OverviewSection({ s }: { s: ServerSettingsState }) {
  const boostInfo = useServerBoostQuery(s.serverState.id);
  // Beneficios de las mejoras: ícono animado (nivel 1) y banner (nivel 2). El backend los vuelve a verificar
  const animatedIcon = s.serverState.boostLevel >= 1;
  const bannerUnlocked = s.serverState.boostLevel >= 2;
  const channels = s.categories.reduce((n, c) => n + c.channels.length, 0);
  return (
    <>
      {/* El ícono sí se guarda (PUT /servers/{id}/icon, dueño o Gestionar servidor), apenas se elige */}
      <SettingsCell title="Ícono">
        <div className={styles.iconRow}>
          <ServerIcon server={{ name: s.serverName, iconUrl: s.serverIcon }} size="lg" label={s.serverName} />
          <FileAction
            label={s.iconBusy ? 'subiendo…' : 'cambiar ícono'}
            accept={animatedIcon ? ANIMATED_IMAGE_UPLOAD_ACCEPT : IMAGE_UPLOAD_ACCEPT}
            onChange={s.handleIconUpload}
            disabled={s.iconBusy}
            describedBy="server-icon-message"
          />
          {s.serverIcon && (
            <ActionLink onPress={s.handleRemoveIcon} disabled={s.iconBusy}>
              quitar ícono
            </ActionLink>
          )}
        </div>
        {s.iconError ? (
          <Feedback tone="error">/ {s.iconError}</Feedback>
        ) : (
          <p id="server-icon-message" className={styles.meta}>
            / {animatedIcon ? 'JPEG, PNG, WebP o GIF animado' : 'JPEG, PNG o WebP'}, hasta 5 MB. Se guarda al elegirlo y se
            recorta al centro.{!animatedIcon && ' Con el nivel 1 de mejoras, el ícono puede ser animado.'}
          </p>
        )}
      </SettingsCell>

      {/* Banner: el fondo de la franja del servidor en la barra, con el ícono encima. Mismo flujo que el ícono */}
      <SettingsCell title="Banner">
        <div className={styles.bannerPreview}>
          {s.serverBanner ? (
            <img src={s.serverBanner} alt={`Banner de ${s.serverName}`} className={styles.bannerImage} />
          ) : (
            <span className={styles.meta}>sin banner</span>
          )}
        </div>
        <div className={styles.iconRow}>
          {/* Cómo queda en la barra de servidores: solo para ver, no se puede tocar */}
          <div inert className={styles.stripPreview}>
            <ServerStrip server={{ name: s.serverName, iconUrl: s.serverIcon, banner: s.serverBanner }} />
          </div>
          {bannerUnlocked && (
            <FileAction
              label={s.bannerBusy ? 'subiendo…' : 'cambiar banner'}
              accept={IMAGE_UPLOAD_ACCEPT}
              onChange={s.handleBannerUpload}
              disabled={s.bannerBusy}
              describedBy="server-banner-message"
            />
          )}
          {s.serverBanner && (
            <ActionLink onPress={s.handleRemoveBanner} disabled={s.bannerBusy}>
              quitar banner
            </ActionLink>
          )}
        </div>
        {s.bannerError ? (
          <Feedback tone="error">/ {s.bannerError}</Feedback>
        ) : (
          <p id="server-banner-message" className={styles.meta}>
            /{' '}
            {bannerUnlocked
              ? 'JPEG, PNG o WebP, hasta 5 MB. Se guarda al elegirlo y se recorta al centro en 16:9.'
              : 'El banner es un beneficio del nivel 2 de mejoras (sección Mejoras).'}
          </p>
        )}
      </SettingsCell>

      {/* PATCH /servers/{id}: el backend valida (1 a 100 caracteres, sin vacío) y avisa al resto con server.updated */}
      <SettingsCell title="Nombre y descripción">
        <form
          className={styles.overviewForm}
          onSubmit={(e) => {
            e.preventDefault();
            void s.handleSaveOverview();
          }}
        >
          <UnderlineInput
            label="nombre del servidor"
            value={s.serverName}
            maxLength={SERVER_NAME_MAX_LENGTH}
            onChange={(e) => s.setServerName(e.target.value)}
          />
          <UnderlineInput
            label="descripción"
            value={s.serverDescription}
            maxLength={SERVER_DESCRIPTION_MAX_LENGTH}
            placeholder="Contale a quien llega de qué se trata"
            onChange={(e) => s.setServerDescription(e.target.value)}
          />
          {s.overviewError && <Feedback tone="error">/ {s.overviewError}</Feedback>}
          {s.saveSuccess && !s.overviewDirty && <Feedback>/ guardado</Feedback>}
          <BlockButton type="submit" loading={s.isSaving} disabled={!s.overviewDirty}>
            Guardar
          </BlockButton>
        </form>
      </SettingsCell>

      {/* Sin "miembros": el servidor no trae la lista (se pide paginada en MIEMBROS) y el número daría 0 */}
      <SettingsCell title="Números">
        <dl className={styles.stats}>
          <div>
            <dt>canales</dt>
            <dd>{channels}</dd>
          </div>
          <div>
            <dt>roles</dt>
            <dd>{s.roles.length}</dd>
          </div>
          <div>
            <dt>nivel</dt>
            <dd>{s.serverState.boostLevel}</dd>
          </div>
          <div>
            <dt>mejoras</dt>
            <dd>{boostInfo.data?.activeBoosts ?? '—'}</dd>
          </div>
        </dl>
      </SettingsCell>

      <SettingsCell title="Actividad del servidor" wide>
        <ServerActivityMetrics serverId={s.serverState.id} serverName={s.serverState.name} />
      </SettingsCell>
      <SettingsCell title="Crecimiento de miembros" wide>
        <MemberGrowthChart serverId={s.serverState.id} />
      </SettingsCell>
    </>
  );
}

// ==========================================
// ROLES
// ==========================================

function ColorSwatches({ value, onChange, disabled }: { value: string | null; onChange: (color: string) => void; disabled?: boolean }) {
  return (
    <div className={styles.swatches} role="radiogroup" aria-label="Color del rol">
      {PRESET_ROLE_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          className={styles.swatch}
          style={{ background: color }}
          onClick={() => onChange(color)}
          disabled={disabled}
        />
      ))}
    </div>
  );
}

function RolesSection({ s, server }: { s: ServerSettingsState; server: Server }) {
  const role = s.activeRole as Role | undefined;
  const channels = (server.categories ?? []).flatMap((cat) => cat.channels);
  return (
    <>
      <SettingsCell title="Crear rol">
        <form className={styles.form} onSubmit={s.handleCreateRole}>
          <UnderlineInput
            label="nombre del rol"
            value={s.newRoleName}
            maxLength={100}
            onChange={(e) => s.setNewRoleName(e.target.value)}
            disabled={s.createRoleMutation.isPending}
          />
          <ColorSwatches value={s.newRoleColor} onChange={(c) => s.setNewRoleColor(s.newRoleColor === c ? null : c)} disabled={s.createRoleMutation.isPending} />
          <BlockButton type="submit" disabled={!s.newRoleName.trim()} loading={s.createRoleMutation.isPending}>
            Crear rol
          </BlockButton>
          {s.roleError && <Feedback tone="error">/ {s.roleError}</Feedback>}
        </form>
      </SettingsCell>

      <SettingsCell title={`Roles — ${s.roles.length}`}>
        {s.rolesQuery.isLoading && <Skeleton lines={4} label="Cargando roles" />}
        {s.rolesQuery.isError && (
          <Feedback tone="error">
            / No se pudieron cargar los roles. <ActionLink onPress={() => s.rolesQuery.refetch()}>reintentar</ActionLink>
          </Feedback>
        )}
        <ul className={styles.roleList} data-testid="role-list">
          {s.roles.map((r, idx) => (
            <li key={r.id} className={styles.roleRowItem}>
              <button
                type="button"
                className={`${styles.roleItem} ${role?.id === r.id ? styles.roleItemActive : ''}`}
                onClick={() => s.setActiveRoleId(r.id)}
                aria-current={role?.id === r.id ? 'true' : undefined}
                data-testid={`role-item-${r.name}`}
              >
                <span className={styles.roleColor} style={{ background: r.color || 'transparent' }} aria-hidden="true" />
                {r.name}
                {r.isDefault && <span className={styles.meta}> por defecto</span>}
              </button>
              <div className={styles.roleOrderButtons}>
                <button
                  type="button"
                  aria-label={`Subir ${r.name}`}
                  disabled={idx === 0 || s.reorderRolesMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation();
                    s.handleMoveRole(r.id, -1);
                  }}
                  className={styles.orderButton}
                  data-testid={`role-up-${r.name}`}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  aria-label={`Bajar ${r.name}`}
                  disabled={idx === s.roles.length - 1 || s.reorderRolesMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation();
                    s.handleMoveRole(r.id, 1);
                  }}
                  className={styles.orderButton}
                  data-testid={`role-down-${r.name}`}
                >
                  <ArrowDown size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </SettingsCell>

      {role && (
        <SettingsCell title={`Editar rol — ${role.name}`} wide>
          <div className={styles.roleEditor}>
            <div className={styles.form}>
              <UnderlineInput
                label="nombre"
                value={s.activeName}
                maxLength={100}
                onChange={(e) => s.handleChangeRoleInfo(role, { name: e.target.value })}
                disabled={role.isDefault || s.isSavingRole}
                hint={role.isDefault ? 'El rol por defecto no se puede renombrar.' : undefined}
                error={s.isRoleNameInvalid ? 'El nombre no puede quedar vacío.' : undefined}
              />
              <div>
                <p className={styles.fieldLabel}>color</p>
                <div className={styles.colorRow}>
                  <ColorSwatches value={s.activeColor} onChange={(c) => s.handleChangeRoleInfo(role, { color: c })} disabled={s.isSavingRole} />
                  <input
                    type="color"
                    aria-label="Otro color"
                    className={styles.colorInput}
                    value={s.activeColor}
                    onChange={(e) => s.handleChangeRoleInfo(role, { color: e.target.value })}
                    disabled={s.isSavingRole}
                  />
                </div>
              </div>
              {!role.isDefault && (
                <p className={styles.links}>
                  <ActionLink onPress={() => s.handleSetDefaultRole(role)} disabled={s.setDefaultRoleMutation.isPending}>
                    hacer rol por defecto
                  </ActionLink>
                  {s.roles.length > 1 && (
                    <ActionLink onPress={() => s.handleDeleteRole(role)} disabled={s.deleteRoleMutation.isPending}>
                      eliminar rol
                    </ActionLink>
                  )}
                </p>
              )}

              <div>
                <ActionLink
                  onPress={() => s.setMembersExpandedRoleId(s.isMembersExpanded ? null : role.id)}
                  aria-expanded={s.isMembersExpanded}
                >
                  {`${s.isMembersExpanded ? 'ocultar' : 'ver'} miembros${s.roleMembersQuery.data ? ` (${s.roleMembersQuery.data.length})` : ''}`}
                </ActionLink>
                {s.isMembersExpanded && (
                  <div className={styles.roleMembers}>
                    {s.roleMembersQuery.isLoading && <Skeleton lines={2} label="Cargando miembros" />}
                    {s.roleMembersQuery.isError && <Feedback tone="error">/ No se pudieron cargar los miembros.</Feedback>}
                    {s.roleMembersQuery.isSuccess && s.roleMembersQuery.data.length === 0 && (
                      <p className={styles.meta}>/ ningún miembro tiene este rol.</p>
                    )}
                    {s.roleMembersQuery.data?.map((m) => (
                      <p key={m.id} className={styles.memberLine}>
                        <strong>{m.nickname || s.roleMemberProfiles[m.userId]?.displayName || 'Usuario'}</strong>
                        <span className={styles.meta}> se unió el {new Date(m.joinedAt).toLocaleDateString('es-AR')}</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className={styles.permissions}>
              {PERMISSION_CATEGORIES.map((cat) => (
                <section key={cat.category} aria-label={cat.category}>
                  <p className={styles.fieldLabel}>{cat.category} /</p>
                  {cat.permissions.map((perm) => {
                    const supported = perm.id in PERMISSION_BITS;
                    return (
                      <SettingsRow key={perm.id} title={perm.name} description={supported ? perm.desc : `${perm.desc} (todavía no disponible)`}>
                        <Switch
                          label={perm.name}
                          checked={s.activePermissions.includes(perm.id)}
                          onChange={() => supported && !s.isSavingRole && s.handleTogglePermission(role, perm.id)}
                        />
                      </SettingsRow>
                    );
                  })}
                </section>
              ))}
            </div>
          </div>

          {(s.hasUnsavedRole || s.roleEditError) && (
            <div className={styles.saveBar} role="status">
              <span>{s.roleEditError ? `/ ${s.roleEditError}` : 'tenés cambios sin guardar/'}</span>
              <span className={styles.links}>
                <ActionLink onPress={() => s.discardRoleDrafts(role.id)} disabled={s.isSavingRole}>
                  descartar
                </ActionLink>
                <span className={styles.saveButton}>
                  <BlockButton onPress={() => s.handleSaveRole(role)} loading={s.isSavingRole} disabled={s.isRoleNameInvalid}>
                    Guardar cambios
                  </BlockButton>
                </span>
              </span>
            </div>
          )}
        </SettingsCell>
      )}

      {/* key: al cambiar de rol se descarta lo que no se guardó */}
      {role && <ChannelOverridesCell key={role.id} serverId={server.id} role={role} channels={channels} />}
    </>
  );
}

/**
 * Excepciones de permisos del rol en un canal (#18): cada permiso se permite, se niega o se hereda de los
 * permisos generales del rol. Solo vale en ese canal; los permisos del rol no cambian. Estado y reglas en
 * core (useChannelOverridesAdmin), los mismos que mobile.
 */
function ChannelOverridesCell({ serverId, role, channels }: { serverId: string; role: Role; channels: Channel[] }) {
  const o = useChannelOverridesAdmin(serverId, role, channels);
  const { channel, overridesQuery } = o;

  return (
    <SettingsCell title={`Permisos por canal — ${role.name}`} wide>
      {channels.length === 0 ? (
        <p className={styles.meta}>/ el servidor no tiene canales.</p>
      ) : (
        <div className={styles.form}>
          <p className={styles.meta}>
            Lo que cambies acá vale solo en el canal elegido: los permisos generales del rol no cambian.
          </p>
          <label className={styles.selectField}>
            <span className={styles.fieldLabel}>canal</span>
            <select value={o.channelId} onChange={(e) => o.selectChannel(e.target.value)} disabled={o.busy} data-testid="override-channel">
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  •{ch.name} ({ch.type === 'voice' ? 'voz' : 'texto'})
                </option>
              ))}
            </select>
          </label>

          {overridesQuery.isLoading && <Skeleton lines={3} label="Cargando permisos del canal" />}
          {overridesQuery.isError && (
            <Feedback tone="error">
              / No se pudieron cargar los permisos del canal.{' '}
              <ActionLink onPress={() => overridesQuery.refetch()}>reintentar</ActionLink>
            </Feedback>
          )}

          {channel && overridesQuery.isSuccess && (
            <div className={styles.permissions}>
              {o.permissions.map((perm) => (
                <SettingsRow key={perm.id} title={perm.name} description={perm.desc}>
                  <Choice<OverrideState>
                    label={`${perm.name} en •${channel.name}`}
                    options={OVERRIDE_CHOICES}
                    value={o.stateOf(perm.id)}
                    onChange={(state) => o.setState(perm.id, state)}
                  />
                </SettingsRow>
              ))}
            </div>
          )}

          <p className={styles.links}>
            {o.hasOverride && !o.dirty && (
              <ActionLink onPress={o.handleRemove} disabled={o.busy}>
                quitar excepción
              </ActionLink>
            )}
            {o.dirty && (
              <ActionLink onPress={o.discard} disabled={o.busy}>
                descartar
              </ActionLink>
            )}
          </p>
          {o.dirty && (
            <BlockButton onPress={o.handleSave} loading={o.busy}>
              Guardar permisos del canal
            </BlockButton>
          )}
          {o.error && <Feedback tone="error">/ {o.error}</Feedback>}
          {o.notice && <Feedback>{o.notice}</Feedback>}
        </div>
      )}
    </SettingsCell>
  );
}

// ==========================================
// MIEMBROS
// ==========================================

function MembersSection({
  serverId,
  ownerId,
  currentUserId,
  permissions,
}: {
  serverId: string;
  ownerId: string;
  currentUserId: string;
  permissions: MemberActions;
}) {
  const m = useServerMembersAdmin(serverId);
  const isOwnerViewing = ownerId === currentUserId;
  return (
    <SettingsCell title={`Miembros${m.membersQuery.data ? ` — ${m.total}` : ''}`} wide>
      <UnderlineInput label="buscar miembros" value={m.search} onChange={(e) => m.setSearch(e.target.value)} placeholder="nombre o apodo" />
      {m.search.trim() && m.hasNextPage && <p className={styles.meta}>/ La búsqueda solo incluye los miembros ya cargados: bajá para cargar más.</p>}
      {isOwnerViewing && m.pendingTransfer && m.pendingTransfer.status === 'PENDING' && (
        <Feedback>
          / Solicitud de transferencia de propiedad pendiente.{' '}
          <ActionLink onPress={() => m.handleCancelTransfer(m.pendingTransfer!.id)} disabled={m.isMutating}>
            cancelar solicitud
          </ActionLink>
        </Feedback>
      )}
      {!isOwnerViewing && m.pendingTransfer && m.pendingTransfer.targetUserId === currentUserId && m.pendingTransfer.status === 'PENDING' && (
        <Feedback>
          / Te ofrecieron la propiedad de este servidor.{' '}
          <ActionLink onPress={() => m.handleAcceptTransfer(m.pendingTransfer!.id)} disabled={m.isMutating}>
            aceptar
          </ActionLink>
          {' · '}
          <ActionLink onPress={() => m.handleRejectTransfer(m.pendingTransfer!.id)} disabled={m.isMutating}>
            rechazar
          </ActionLink>
        </Feedback>
      )}
      {m.error && <Feedback tone="error">/ {m.error}</Feedback>}
      {m.notice && <Feedback>{m.notice}</Feedback>}
      {m.membersQuery.isLoading && <Skeleton lines={5} label="Cargando miembros" />}
      {m.membersQuery.isError && (
        <Feedback tone="error">
          / No se pudieron cargar los miembros. <ActionLink onPress={() => m.membersQuery.refetch()}>reintentar</ActionLink>
        </Feedback>
      )}
      {m.membersQuery.isSuccess && (
        <div ref={m.listRef} className={styles.list}>
          {m.filteredMembers.length === 0 && (
            <EmptyState
              title={m.search.trim() ? 'sin resultados' : 'sin miembros'}
              hint={m.search.trim() ? 'ningún miembro cargado coincide' : 'invitá a alguien al servidor'}
            />
          )}
          {m.filteredMembers.map((member) => (
            <MemberRow
              key={member.id}
              m={m}
              member={member}
              isOwner={member.userId === ownerId}
              isMe={member.userId === currentUserId}
              isOwnerViewing={isOwnerViewing}
              permissions={permissions}
            />
          ))}
          <div ref={m.sentinelRef} />
          {m.isFetchingNextPage && <Skeleton lines={2} label="Cargando más miembros" />}
        </div>
      )}
      {m.transferMember && (
        <ConfirmDialog
          action="transfer-ownership"
          targetName={m.displayName(m.transferMember)}
          onConfirm={() => m.handleTransferOwnership(m.transferMember!)}
          onCancel={() => m.setTransferMember(null)}
        />
      )}
    </SettingsCell>
  );
}

function MemberRow({
  m,
  member,
  isOwner,
  isMe,
  isOwnerViewing,
  permissions,
}: {
  m: ReturnType<typeof useServerMembersAdmin>;
  member: ServerMember;
  isOwner: boolean;
  isMe: boolean;
  isOwnerViewing: boolean;
  permissions: MemberActions;
}) {
  const name = m.displayName(member);
  const memberRoles = member.roleIds
    .map((id) => m.rolesById.get(id))
    .filter((r): r is Role => Boolean(r))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const assignable = m.roles.filter((r) => !r.isDefault && !member.roleIds.includes(r.id));

  return (
    <div className={styles.memberRow}>
      <div className={styles.memberMain}>
        <SquareAvatar user={{ displayName: name, username: name }} size={28} />
        <p className={styles.memberName}>
          <strong>{name}</strong>
          {isOwner && <span className={styles.meta}> dueña/o del servidor</span>}
        </p>
        <ul className={styles.chips} aria-label={`Roles de ${name}`}>
          {memberRoles.map((role) => (
            <li key={role.id} className={styles.chip}>
              <span className={styles.roleColor} style={{ background: role.color || 'transparent' }} aria-hidden="true" />
              {role.name}
              {!role.isDefault && permissions.manageRoles && (
                <button type="button" onClick={() => m.handleRemove(member, role)} disabled={m.isMutating} aria-label={`Quitar el rol ${role.name}`}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
        <span className={styles.links}>
          {permissions.manageRoles && (
            <ActionLink
              onPress={() => {
                m.setBanMemberId(null);
                m.setPickerMemberId(m.pickerMemberId === member.id ? null : member.id);
              }}
              disabled={m.isMutating}
              aria-expanded={m.pickerMemberId === member.id}
            >
              rol +
            </ActionLink>
          )}
          {/* Dueña/o y una/o misma/o: el backend lo rechaza, así que no se ofrece */}
          {!isOwner && !isMe && (
            <>
              {permissions.mute && (
                <ActionLink
                  onPress={() => m.openModerationPanel(member, 'mute')}
                  disabled={m.isMutating}
                  aria-expanded={m.moderationPanel?.memberId === member.id && m.moderationPanel.kind === 'mute'}
                >
                  silenciar
                </ActionLink>
              )}
              {permissions.kick && (
                <ActionLink
                  onPress={() => m.openModerationPanel(member, 'kick')}
                  disabled={m.isMutating}
                  aria-expanded={m.moderationPanel?.memberId === member.id && m.moderationPanel.kind === 'kick'}
                >
                  expulsar
                </ActionLink>
              )}
              {permissions.ban && (
                <ActionLink onPress={() => m.openBanPanel(member)} disabled={m.isMutating} aria-expanded={m.banMemberId === member.id}>
                  banear
                </ActionLink>
              )}
              {isOwnerViewing && (
                <ActionLink onPress={() => m.setTransferMember(member)} disabled={m.isMutating}>
                  transferir
                </ActionLink>
              )}
            </>
          )}
        </span>
      </div>

      {m.pickerMemberId === member.id && (
        <div className={styles.panel}>
          {assignable.length === 0 ? (
            <p className={styles.meta}>/ no hay más roles para asignar.</p>
          ) : (
            <ul className={styles.chips} aria-label="Asignar rol">
              {assignable.map((role) => (
                <li key={role.id}>
                  <button type="button" className={styles.chipButton} onClick={() => m.handleAssign(member, role.id)}>
                    <span className={styles.roleColor} style={{ background: role.color || 'transparent' }} aria-hidden="true" />
                    {role.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {m.moderationPanel?.memberId === member.id && m.moderationPanel.kind === 'mute' && (
        <div className={styles.panel}>
          <p className={styles.meta}>/ Silenciar a {name}: no va a poder escribir ni hablar en el servidor.</p>
          <Choice
            label="Duración del silencio"
            options={MUTE_DURATIONS.map((d) => ({ value: String(d.seconds), label: d.label }))}
            value={String(m.muteDuration)}
            onChange={(value) => m.setMuteDuration(value === 'null' ? null : Number(value))}
          />
          <UnderlineInput label="motivo (opcional)" value={m.moderationReason} maxLength={500} onChange={(e) => m.setModerationReason(e.target.value)} />
          <span className={styles.links}>
            <ActionLink onPress={() => m.setModerationPanel(null)}>cancelar</ActionLink>
            {/* El backend no dice quién está silenciado: se ofrece quitarlo siempre */}
            <ActionLink onPress={() => m.handleUnmute(member)} disabled={m.unmuteMutation.isPending}>
              quitar silencio
            </ActionLink>
            <BlockButton onPress={() => m.handleMute(member)} loading={m.muteMutation.isPending}>
              Silenciar
            </BlockButton>
          </span>
        </div>
      )}

      {m.moderationPanel?.memberId === member.id && m.moderationPanel.kind === 'kick' && (
        <div className={styles.panel}>
          <p className={styles.meta}>/ ¿Expulsar a {name}? Va a salir del servidor, pero puede volver con una invitación.</p>
          <UnderlineInput label="motivo (opcional)" value={m.moderationReason} maxLength={500} onChange={(e) => m.setModerationReason(e.target.value)} />
          <span className={styles.links}>
            <ActionLink onPress={() => m.setModerationPanel(null)}>cancelar</ActionLink>
            <BlockButton tone="danger" onPress={() => m.handleKick(member)} loading={m.kickMutation.isPending}>
              Expulsar
            </BlockButton>
          </span>
        </div>
      )}

      {m.banMemberId === member.id && (
        <div className={styles.panel}>
          <p className={styles.meta}>/ ¿Banear a {name}? Va a salir del servidor y no va a poder volver hasta que se revoque el baneo.</p>
          <UnderlineInput label="motivo (opcional)" value={m.banReason} maxLength={BAN_REASON_MAX_LENGTH} onChange={(e) => m.setBanReason(e.target.value)} />
          <span className={styles.links}>
            <ActionLink onPress={() => m.setBanMemberId(null)}>cancelar</ActionLink>
            <BlockButton tone="danger" onPress={() => m.handleBan(member)} loading={m.banMutation.isPending}>
              Banear
            </BlockButton>
          </span>
        </div>
      )}
    </div>
  );
}

// ==========================================
// BANEOS
// ==========================================

function BansSection({ serverId }: { serverId: string }) {
  const b = useServerBansAdmin(serverId);
  return (
    <SettingsCell title={`Baneos${b.bansQuery.data ? ` — ${b.bans.length}` : ''}`} wide>
      <UnderlineInput label="buscar baneos" value={b.search} onChange={(e) => b.setSearch(e.target.value)} placeholder="nombre" />
      {b.error && <Feedback tone="error">/ {b.error}</Feedback>}
      {b.notice && <Feedback>{b.notice}</Feedback>}
      {b.bansQuery.isLoading && <Skeleton lines={3} label="Cargando baneos" />}
      {b.bansQuery.isError &&
        (b.isForbidden ? (
          <EmptyState title="sin permiso" hint='necesitás el permiso "Banear miembros" para ver y revocar baneos' />
        ) : (
          <Feedback tone="error">
            / No se pudieron cargar los baneos. <ActionLink onPress={() => b.bansQuery.refetch()}>reintentar</ActionLink>
          </Feedback>
        ))}
      {b.bansQuery.isSuccess && (
        <div className={styles.list}>
          {b.filteredBans.length === 0 && (
            <EmptyState
              title={b.search.trim() ? 'sin resultados' : 'no hay baneos'}
              hint={b.search.trim() ? 'nadie baneado coincide con la búsqueda' : 'los usuarios que banees aparecerán aquí'}
            />
          )}
          {b.filteredBans.map((ban) => {
            const name = b.displayName(ban);
            const confirming = b.confirmUserId === ban.userId;
            return (
              <div key={ban.id} className={styles.memberMain}>
                <SquareAvatar user={{ displayName: name, username: name }} size={28} />
                <p className={styles.memberName}>
                  <strong>{name}</strong>
                  <span className={styles.meta}>
                    {' '}
                    {ban.reason ? `motivo: ${ban.reason}` : 'sin motivo'} · {new Date(ban.createdAt).toLocaleDateString('es-AR')}
                  </span>
                </p>
                <span className={styles.links}>
                  {confirming ? (
                    <>
                      <ActionLink onPress={() => b.setConfirmUserId(null)}>cancelar</ActionLink>
                      <BlockButton onPress={() => b.handleUnban(ban)} loading={b.unbanMutation.isPending}>
                        Revocar
                      </BlockButton>
                    </>
                  ) : (
                    <ActionLink onPress={() => b.setConfirmUserId(ban.userId)} disabled={b.unbanMutation.isPending} aria-label={`Revocar el baneo de ${name}`}>
                      revocar baneo
                    </ActionLink>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </SettingsCell>
  );
}

// ==========================================
// CANALES (contra el backend, con los mismos hooks que la barra lateral)
// ==========================================

/** Crear y borrar canales y categorías. Los mensajes de error son los de los modales de la barra lateral. */
function useChannelsAdmin(server: Server) {
  const createChannel = useCreateChannelMutation();
  const deleteChannel = useDeleteChannelMutation();
  const createCategory = useCreateCategoryMutation();
  const deleteCategory = useDeleteCategoryMutation();
  // Solo categorías reales: la general es local y equivale a "sin categoría"
  const realCategories = server.categories.filter((c) => !isLocalCategoryId(c.id));

  const [channelName, setChannelName] = useState('');
  const [channelType, setChannelType] = useState<ChannelType>('text');
  const [categoryId, setCategoryId] = useState<string>('');
  const [categoryName, setCategoryName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, ok: string, errors: Record<number, string>, fallback: string) => {
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(ok);
      return true;
    } catch (err) {
      setError(errorMessageFor(err, errors, fallback));
      return false;
    }
  };

  const handleCreateChannel = async (e: FormEvent) => {
    e.preventDefault();
    const name = channelName.trim();
    if (!name) return;
    const created = await run(
      () => createChannel.mutateAsync({ serverId: server.id, payload: { name, type: channelType, parentId: categoryId || undefined } }),
      `Se creó •${name}.`,
      {
        400: 'Ya existe un canal con ese nombre en esta categoría.',
        403: 'No tenés permisos para crear canales en este servidor.',
        404: 'La categoría ya no existe.',
      },
      'No se pudo crear el canal.'
    );
    if (created) setChannelName('');
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    const name = categoryName.trim();
    if (!name) return;
    const created = await run(
      () => createCategory.mutateAsync({ serverId: server.id, payload: { name } }),
      `Se creó la categoría ${name}.`,
      { 403: 'No tenés permisos para crear categorías en este servidor.' },
      'No se pudo crear la categoría.'
    );
    if (created) setCategoryName('');
  };

  // Se confirma con el modal del rediseño (encima de los ajustes), no con el confirm del navegador
  const handleDeleteChannel = (channel: Channel) => {
    useUIStore.getState().openConfirm('delete-channel', channel.name, '', async () => {
      await run(
        () => deleteChannel.mutateAsync({ serverId: server.id, channelId: channel.id }),
        `Se eliminó •${channel.name}.`,
        { 403: 'No tenés permisos para eliminar canales en este servidor.' },
        'No se pudo eliminar el canal.'
      );
    });
  };

  const handleDeleteCategory = (category: Category) => {
    useUIStore.getState().openConfirm('delete-category', category.name, '', async () => {
      await run(
        () => deleteCategory.mutateAsync({ serverId: server.id, categoryId: category.id }),
        `Se eliminó la categoría ${category.name}.`,
        { 403: 'No tenés permisos para eliminar categorías en este servidor.' },
        'No se pudo eliminar la categoría.'
      );
    });
  };

  return {
    realCategories,
    channelName,
    setChannelName,
    channelType,
    setChannelType,
    categoryId,
    setCategoryId,
    categoryName,
    setCategoryName,
    error,
    notice,
    creatingChannel: createChannel.isPending,
    creatingCategory: createCategory.isPending,
    deleting: deleteChannel.isPending || deleteCategory.isPending,
    handleCreateChannel,
    handleCreateCategory,
    handleDeleteChannel,
    handleDeleteCategory,
  };
}

function ChannelsSection({ server }: { server: Server }) {
  const c = useChannelsAdmin(server);
  return (
    <>
      <SettingsCell title="Crear canal">
        <form className={styles.form} onSubmit={c.handleCreateChannel}>
          <UnderlineInput label="nombre del canal" value={c.channelName} placeholder="nuevo-canal" onChange={(e) => c.setChannelName(e.target.value)} />
          <Choice<ChannelType>
            label="Tipo de canal"
            options={[
              { value: 'text', label: 'texto' },
              { value: 'voice', label: 'voz' },
            ]}
            value={c.channelType}
            onChange={c.setChannelType}
          />
          <label className={styles.selectField}>
            <span className={styles.fieldLabel}>categoría</span>
            <select value={c.categoryId} onChange={(e) => c.setCategoryId(e.target.value)}>
              <option value="">sin categoría</option>
              {c.realCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <BlockButton type="submit" disabled={!c.channelName.trim()} loading={c.creatingChannel}>
            Crear canal
          </BlockButton>
        </form>
        <form className={styles.form} onSubmit={c.handleCreateCategory}>
          <UnderlineInput label="nueva categoría" value={c.categoryName} onChange={(e) => c.setCategoryName(e.target.value)} />
          <BlockButton type="submit" disabled={!c.categoryName.trim()} loading={c.creatingCategory}>
            Crear categoría
          </BlockButton>
        </form>
        {c.error && <Feedback tone="error">/ {c.error}</Feedback>}
        {c.notice && <Feedback>{c.notice}</Feedback>}
      </SettingsCell>

      <SettingsCell title="Canales por categoría">
        {server.categories.map((cat) => {
          const local = isLocalCategoryId(cat.id);
          return (
            <div key={cat.id}>
              <p className={`${styles.fieldLabel} ${styles.categoryRow}`}>
                <span>{local ? 'Sin categoría' : cat.name} /</span>
                {!local && (
                  <ActionLink onPress={() => c.handleDeleteCategory(cat)} disabled={c.deleting} aria-label={`Eliminar la categoría ${cat.name}`}>
                    eliminar
                  </ActionLink>
                )}
              </p>
              {cat.channels.length === 0 ? (
                <p className={styles.meta}>/ sin canales</p>
              ) : (
                <ul className={styles.channelList}>
                  {cat.channels.map((ch) => (
                    <li key={ch.id}>
                      <span>
                        •{ch.name} <span className={styles.meta}>{ch.type === 'voice' ? 'voz' : 'texto'}</span>
                      </span>
                      <ActionLink onPress={() => c.handleDeleteChannel(ch)} disabled={c.deleting} aria-label={`Eliminar ${ch.name}`}>
                        eliminar
                      </ActionLink>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </SettingsCell>
    </>
  );
}

// ==========================================
// MODERACIÓN
// ==========================================

function ModerationSection({ s }: { s: ServerSettingsState }) {
  return (
    <>
      <BannedWordsCell serverId={s.serverState.id} />
      <SettingsCell title="Registro de auditoría" wide>
        <AuditLogViewer serverId={s.serverState.id} />
      </SettingsCell>
    </>
  );
}

/**
 * Palabras y frases prohibidas del servidor: los mensajes que las contienen no se publican y el autor ve el motivo.
 * Rige para los mensajes que se envíen desde que se guarda el cambio.
 */
function BannedWordsCell({ serverId }: { serverId: string }) {
  const w = useBannedWordsAdmin(serverId);
  const busy = w.addMutation.isPending || w.removeMutation.isPending;
  return (
    <SettingsCell title={`Palabras bloqueadas${w.wordsQuery.data ? ` — ${w.words.length}` : ''}`} wide>
      <form
        className={styles.form}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void w.handleAdd();
        }}
      >
        <UnderlineInput
          label="agregar palabra o frase"
          value={w.draft}
          maxLength={BANNED_WORD_MAX_LENGTH}
          onChange={(e) => w.setDraft(e.target.value)}
          hint="los mensajes que la tengan no se publican; no distingue mayúsculas ni acentos"
        />
        <BlockButton type="submit" loading={w.addMutation.isPending} disabled={!w.draft.trim() || busy}>
          Agregar
        </BlockButton>
      </form>
      {w.error && <Feedback tone="error">/ {w.error}</Feedback>}
      {w.wordsQuery.isLoading && <Skeleton lines={3} label="Cargando palabras bloqueadas" />}
      {w.wordsQuery.isError &&
        (w.isForbidden ? (
          <EmptyState title="sin permiso" hint='necesitás el permiso "Gestionar mensajes" o "Gestionar servidor" para ver y cambiar la lista' />
        ) : (
          <Feedback tone="error">
            / No se pudo cargar la lista. <ActionLink onPress={() => w.wordsQuery.refetch()}>reintentar</ActionLink>
          </Feedback>
        ))}
      {w.wordsQuery.isSuccess && (
        <>
          {w.words.length > 5 && (
            <UnderlineInput label="buscar palabras" value={w.search} onChange={(e) => w.setSearch(e.target.value)} />
          )}
          <div className={styles.list}>
            {w.filteredWords.length === 0 && (
              <EmptyState
                title={w.search.trim() ? 'sin resultados' : 'no hay palabras bloqueadas'}
                hint={w.search.trim() ? 'ninguna palabra de la lista coincide' : 'las palabras que agregues aparecerán aquí'}
              />
            )}
            {w.filteredWords.map((item) => (
              <div key={item.id} className={styles.memberMain}>
                <p className={styles.memberName}>
                  <strong>{item.word}</strong>
                  <span className={styles.meta}> · {new Date(item.createdAt).toLocaleDateString('es-AR')}</span>
                </p>
                <span className={styles.links}>
                  <ActionLink onPress={() => w.handleRemove(item)} disabled={busy}>
                    quitar
                  </ActionLink>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </SettingsCell>
  );
}

// ==========================================
// NOTIFICACIÓN
// ==========================================

function NotificationsSection({ serverId }: { serverId: string }) {
  const pref = useNotificationPreference({ scopeType: 'server', serverId });
  const fail = (err: unknown) =>
    showToast(errorMessageFor(err, {}, 'No se pudo guardar la preferencia'), 'danger');

  if (pref.isLoading) return <Skeleton lines={3} label="Cargando preferencias" />;

  return (
    <>
      <SettingsCell title="Frecuencia">
        <Choice
          label="Notificaciones del servidor"
          options={(['all', 'mentions', 'none'] as const).map((level) => ({ value: level, label: notificationLevelLabel(level) }))}
          value={pref.effective.level}
          onChange={(level) => pref.setLevel(level as NotificationLevel).catch(fail)}
        />
        <p className={styles.meta}>/ Un canal con su propio nivel (campana del canal) le gana a este.</p>
      </SettingsCell>
      <SettingsCell title="Silenciar servidor">
        <SettingsRow title="Silenciar" description="No vas a recibir avisos de este servidor.">
          <Switch label="Silenciar servidor" checked={pref.muted} onChange={(muted) => pref.setMuted(muted).catch(fail)} />
        </SettingsRow>
        {pref.muted && (
          <Choice
            label="durante"
            options={MUTE_DURATIONS.map((d) => ({ value: String(d.seconds), label: d.label }))}
            // Con fecha de fin no hay opción exacta (ya corrió): se ve el "hasta" de abajo
            value={pref.mutedUntil ? '' : 'null'}
            onChange={(value) =>
              pref
                .setMuted(true, value === 'null' ? null : new Date(Date.now() + Number(value) * 1000).toISOString())
                .catch(fail)
            }
          />
        )}
        {pref.muted && pref.mutedUntil && (
          <p className={styles.meta}>/ hasta {new Date(pref.mutedUntil).toLocaleString()}</p>
        )}
      </SettingsCell>
    </>
  );
}

// ==========================================
// EMOJIS
// ==========================================

/**
 * Emojis personalizados del servidor: se cargan (PNG, WebP o GIF de hasta 5 MB, con un nombre) y se eliminan.
 * Hay un cupo según el nivel de mejoras. Al eliminar, el emoji deja de poder usarse en mensajes nuevos y los
 * que ya lo usan no cambian (Server-Roles).
 */
function EmojisSection({ serverId }: { serverId: string }) {
  const e = useServerEmojisAdmin(serverId);
  const [toDelete, setToDelete] = useState<ServerEmoji | null>(null);
  const busy = e.uploadMutation.isPending || e.deleteMutation.isPending;
  const previewUri = e.candidate?.previewUri;

  // La vista previa es un object URL: se libera al cambiar de imagen o al salir
  useEffect(() => {
    return () => {
      if (previewUri) URL.revokeObjectURL(previewUri);
    };
  }, [previewUri]);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Permite volver a elegir el mismo archivo
    event.target.value = '';
    if (!file) return;
    // Los primeros bytes, para revisar que sea de verdad PNG, WebP o GIF. Si no se pueden leer, revisa el backend
    const head = await readFileHead(file).catch(() => undefined);
    e.chooseImage({ file, fileName: file.name, type: file.type, size: file.size, previewUri: URL.createObjectURL(file), head });
  };

  const counter = e.emojisQuery.isSuccess ? ` — ${e.emojis.length} / ${e.limit}` : '';
  return (
    <SettingsCell title={`Emojis del servidor${counter}`} wide>
      {e.isForbidden ? (
        <EmptyState title="sin permiso" hint="solo los miembros del servidor pueden ver sus emojis" />
      ) : (
        <>
          <form
            className={styles.form}
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              void e.handleUpload();
            }}
          >
            <div className={styles.iconRow}>
              {previewUri && <img className={styles.emojiPreview} src={previewUri} alt="Vista previa del emoji" />}
              <FileAction
                label={previewUri ? 'cambiar imagen' : 'elegir imagen'}
                accept={EMOJI_UPLOAD_ACCEPT}
                onChange={handleFile}
                disabled={busy || e.isFull}
                describedBy="emoji-upload-message"
              />
              {e.candidate && (
                <ActionLink onPress={e.clearCandidate} disabled={busy}>
                  cancelar
                </ActionLink>
              )}
            </div>
            {e.candidate && (
              <>
                <UnderlineInput
                  label="nombre del emoji"
                  value={e.name}
                  maxLength={EMOJI_NAME_MAX_LENGTH}
                  onChange={(event) => e.setName(event.target.value)}
                  hint={e.nameError ?? 'letras, números y guiones bajos; se usa así: :nombre:'}
                />
                <BlockButton type="submit" loading={e.uploadMutation.isPending} disabled={!e.canUpload || busy}>
                  Subir emoji
                </BlockButton>
              </>
            )}
            <p id="emoji-upload-message" className={styles.meta}>
              {e.isFull
                ? '/ No quedan lugares: eliminá un emoji o subí el nivel de mejoras del servidor.'
                : '/ PNG, WebP o GIF de hasta 5 MB. Se guarda a 128×128 px; el GIF conserva su animación.'}
            </p>
          </form>
          {e.error && <Feedback tone="error">/ {e.error}</Feedback>}
          {e.emojisQuery.isLoading && <Skeleton lines={3} label="Cargando emojis" />}
          {e.emojisQuery.isError && (
            <Feedback tone="error">
              / No se pudieron cargar los emojis. <ActionLink onPress={() => e.emojisQuery.refetch()}>reintentar</ActionLink>
            </Feedback>
          )}
          {e.emojisQuery.isSuccess &&
            (e.emojis.length === 0 ? (
              <EmptyState title="sin emojis" hint="elegí una imagen para crear el primero" />
            ) : (
              <ul className={styles.emojis}>
                {e.emojis.map((emoji) => (
                  <li key={emoji.id}>
                    <img src={emoji.imageUrl} alt="" />
                    <span>
                      :{emoji.name}:{emoji.animated ? <span className={styles.meta}> · animado</span> : null}
                    </span>
                    <ActionLink onPress={() => setToDelete(emoji)} disabled={busy} aria-label={`Eliminar ${emoji.name}`}>
                      eliminar
                    </ActionLink>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
      {toDelete && (
        <ConfirmDialog
          action="delete-emoji"
          targetName={toDelete.name}
          onConfirm={async () => {
            await e.handleDelete(toDelete);
            setToDelete(null);
          }}
          onCancel={() => setToDelete(null)}
        />
      )}
    </SettingsCell>
  );
}

// ==========================================
// MEJORAS
// ==========================================


function BoostSection({ s, server }: { s: ServerSettingsState; server: Server }) {
  return (
    <>
      <BoostCells serverId={s.serverState.id} />
      {/* El nivel que aplicó Server-Roles: es quien valida la invitación (puede ir unos segundos atrás de Payments) */}
      <VanityInviteCell
        serverId={s.serverState.id}
        level={server.boostLevel ?? 0}
        code={server.vanityInviteCode}
        canManage={canInServer(server, s.user.id, 'MANAGE_SERVER')}
      />
    </>
  );
}
