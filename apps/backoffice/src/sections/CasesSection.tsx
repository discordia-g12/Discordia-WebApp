import { useState } from 'react';
import { ActionLink, BlockButton, Choice, ConfirmDialog, EmptyState, Skeleton, UnderlineInput } from '@web/ui';
import {
  CASE_DEFAULT_DAYS,
  MODERATION_ACTION_LABEL,
  REPORT_STATUS_LABEL,
  caseFileErrorMessage,
  formatMetricValue,
  isForbidden,
  isUnauthorized,
  platformAccountLabel,
  serverSuspensionErrorMessage,
  suspensionErrorMessage,
  useLiftServerSuspension,
  useReactivateAccount,
  useServerCaseFile,
  useUserCaseFile,
  type AccountStateFilter,
  type CaseReports,
  type ModerationHistory,
  type ServerReport,
  type ServerStateFilter,
} from '@discordia/core';
import { Cell, Note, Row } from '../layout/Cell';
import { DialogPortal } from '../layout/DialogPortal';
import { FieldList, StatGrid } from '../layout/blocks';
import { AccountsTable } from './AccountsTable';
import { DeleteServerCell } from './DeleteServerCell';
import { ServersTable } from './ServersTable';
import { StateTag } from './StateTag';
import { SuspendAccountCell } from './SuspendAccountCell';
import { SuspendServerCell } from './SuspendServerCell';
import { formatDate } from './types';
import styles from './sections.module.css';

type CaseTarget = 'user' | 'server';

const TARGET_OPTIONS: { value: CaseTarget; label: string }[] = [
  { value: 'user', label: 'usuario' },
  { value: 'server', label: 'servidor' },
];

/** Lo que tiene abierto el staff: un usuario o un servidor, por id. */
type OpenCase = { target: 'user'; id: string } | { target: 'server'; id: string };

/** Pedido de completar un formulario de acción (suspender, eliminar); la key cambia en cada pedido. */
type Prefill<T> = (T & { key: number }) | null;

/**
 * EXPEDIENTES: "Ver expediente de investigación de usuario o servidor". Se busca con los mismos listados de
 * USUARIOS y SERVIDORES y se abre el expediente, que arma Notification-Audit-Metrics (ADR-009) con la cuenta
 * (Auth-User), los servidores (Server-Roles), la actividad (Chat) y la moderación (registro de auditoría).
 *
 * Desde el expediente se puede suspender, reactivar o eliminar (los formularios de siempre, completados) y saltar
 * de un usuario a sus servidores o de un servidor a su dueño. Si una fuente no respondió, esa parte dice "sin
 * datos" y un aviso lo aclara. Los reportes son los que hacen los miembros (historia #62, ADR-010 de Notification).
 */
export function CasesSection() {
  const [target, setTarget] = useState<CaseTarget>('user');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<OpenCase | null>(null);

  const openCase = (next: OpenCase) => {
    setOpen(next);
    setTarget(next.target);
  };

  return (
    <>
      <Cell title="Buscar expediente" feature={target === 'user' ? 'cases.user' : 'cases.server'} wide>
        <div className={styles.filters}>
          <Choice
            label="Tipo de expediente"
            options={TARGET_OPTIONS}
            value={target}
            onChange={(value) => {
              setTarget(value);
              setSearch('');
            }}
          />
          <UnderlineInput
            label="buscar"
            type="search"
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={target === 'user' ? 'email, @usuario o nombre' : 'nombre o id del servidor'}
          />
        </div>

        {target === 'user' ? (
          <AccountsTable
            search={search}
            state={'all' satisfies AccountStateFilter}
            renderActions={(account) => (
              <ActionLink
                onPress={() => openCase({ target: 'user', id: account.userId })}
                aria-label={`Abrir el expediente de ${platformAccountLabel(account)}`}
              >
                abrir expediente
              </ActionLink>
            )}
          />
        ) : (
          <ServersTable
            search={search}
            state={'all' satisfies ServerStateFilter}
            renderActions={(server) => (
              <ActionLink
                onPress={() => openCase({ target: 'server', id: server.id })}
                aria-label={`Abrir el expediente de ${server.name}`}
              >
                abrir expediente
              </ActionLink>
            )}
          />
        )}
      </Cell>

      {open === null && (
        <Cell title="Expediente" wide>
          <EmptyState
            title="ningún expediente abierto"
            hint={`buscá un ${target === 'user' ? 'usuario' : 'servidor'} y elegí "abrir expediente"`}
          />
        </Cell>
      )}
      {open?.target === 'user' && (
        <UserCase key={open.id} userId={open.id} onOpenServer={(id) => openCase({ target: 'server', id })} />
      )}
      {open?.target === 'server' && (
        <ServerCase key={open.id} serverId={open.id} onOpenUser={(id) => openCase({ target: 'user', id })} />
      )}
    </>
  );
}

/** Carga o error del expediente, en su celda. */
function CaseStatus({
  title,
  isPending,
  error,
  isFetching,
  target,
  onRetry,
}: {
  title: string;
  isPending: boolean;
  error: unknown;
  isFetching: boolean;
  target: CaseTarget;
  onRetry: () => void;
}) {
  const authError = isForbidden(error) || isUnauthorized(error);
  return (
    <Cell title={title} wide>
      {isPending ? (
        <Skeleton lines={4} label="Cargando el expediente" />
      ) : (
        <div className={styles.form}>
          <p role="alert" className={styles.statusError}>
            {caseFileErrorMessage(error, target)}
          </p>
          {!authError && (
            <BlockButton loading={isFetching} onPress={onRetry}>
              Reintentar
            </BlockButton>
          )}
        </div>
      )}
    </Cell>
  );
}

function PartialWarning() {
  return (
    <p role="status" className={styles.warning}>
      Algunos servicios no respondieron: lo que dice "sin datos" puede no estar completo. Probá de nuevo en un rato.
    </p>
  );
}

/**
 * Reportes de los miembros (historia #62): los que recibió el usuario en cualquier servidor o los del servidor.
 * Muestra el resumen y los más recientes, con el motivo y la copia del mensaje tomada al reportarlo.
 */
function ReportsCell({
  title,
  reports,
  describe,
  link,
}: {
  title: string;
  reports: CaseReports | null;
  describe: (report: ServerReport) => string;
  /** Acceso directo desde cada reporte a otro expediente (el del reportado, o el del servidor donde pasó). */
  link: { label: string; ariaLabel: (report: ServerReport) => string; onOpen: (report: ServerReport) => void };
}) {
  return (
    <Cell title={title} wide>
      <StatGrid
        stats={[
          { label: 'reportes', value: reports ? formatMetricValue(reports.summary.total) : 'sin datos' },
          { label: 'pendientes', value: reports ? formatMetricValue(reports.summary.pending) : 'sin datos', hint: 'sin revisar por moderadores' },
        ]}
      />
      {reports === null && (
        <p role="alert" className={styles.statusError}>
          No pudimos leer los reportes.
        </p>
      )}
      {reports && reports.items.length === 0 && (
        <EmptyState title="sin reportes" hint="los mensajes y usuarios que reporten los miembros" />
      )}
      {reports && reports.items.length > 0 && (
        <ul className={styles.accountList} aria-label={title}>
          {reports.items.map((report) => (
            <li key={report.id}>
              <Row
                title={`${report.targetType === 'message' ? 'mensaje' : 'usuario'} · ${REPORT_STATUS_LABEL[report.status]} · ${formatDate(report.createdAt)}`}
                description={[
                  describe(report),
                  `motivo: ${report.reason}`,
                  report.message ? `mensaje: "${report.message.content || 'sin texto'}"` : null,
                  report.reviewNote ? `nota: ${report.reviewNote}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                <ActionLink onPress={() => link.onOpen(report)} aria-label={link.ariaLabel(report)}>
                  {link.label}
                </ActionLink>
              </Row>
            </li>
          ))}
        </ul>
      )}
      {reports?.hasMore && <Note>Se muestran los {reports.items.length} reportes más recientes; el resumen cuenta todos.</Note>}
    </Cell>
  );
}

/** Historial de moderación: resumen y las acciones más recientes. `describe` dice dónde, a quién y quién. */
function ModerationCell({
  title,
  history,
  describe,
}: {
  title: string;
  history: ModerationHistory | null;
  describe: (entry: ModerationHistory['items'][number]) => string;
}) {
  return (
    <Cell title={title} wide>
      <StatGrid
        stats={[
          { label: 'baneos', value: history ? formatMetricValue(history.summary.bans) : 'sin datos' },
          { label: 'expulsiones', value: history ? formatMetricValue(history.summary.kicks) : 'sin datos' },
          { label: 'silencios', value: history ? formatMetricValue(history.summary.mutes) : 'sin datos' },
          {
            label: 'mensajes borrados',
            value: history ? formatMetricValue(history.summary.deletedMessages) : 'sin datos',
            hint: 'por moderadores',
          },
        ]}
      />
      {history === null && (
        <p role="alert" className={styles.statusError}>
          No pudimos leer el registro de moderación.
        </p>
      )}
      {history && history.items.length === 0 && (
        <EmptyState title="sin acciones de moderación" hint="baneos, expulsiones, silencios y mensajes borrados" />
      )}
      {history && history.items.length > 0 && (
        <ul className={styles.accountList} aria-label={title}>
          {history.items.map((entry) => (
            <li key={entry.id}>
              <Row
                title={`${MODERATION_ACTION_LABEL[entry.action] ?? entry.action} · ${formatDate(entry.createdAt)}`}
                description={[describe(entry), entry.reason ? `motivo: ${entry.reason}` : null].filter(Boolean).join(' · ')}
              />
            </li>
          ))}
        </ul>
      )}
      {history?.hasMore && <Note>Se muestran las {history.items.length} acciones más recientes; el resumen cuenta todas.</Note>}
    </Cell>
  );
}

function UserCase({ userId, onOpenServer }: { userId: string; onOpenServer: (serverId: string) => void }) {
  const query = useUserCaseFile(userId);
  const reactivate = useReactivateAccount();
  const [confirmReactivate, setConfirmReactivate] = useState(false);
  const [suspendPrefill, setSuspendPrefill] = useState<Prefill<{ user: string }>>(null);

  if (!query.data) {
    return (
      <CaseStatus
        title="Expediente de usuario"
        target="user"
        isPending={query.isPending}
        error={query.error}
        isFetching={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const file = query.data;
  const { account, activity, servers } = file;
  // Sin email (cuentas viejas de Auth) el nombre sale del @usuario o, si falta todo, del id
  const label = account ? platformAccountLabel({ ...account, email: account.email ?? account.userId }) : file.userId;
  const serverNames = new Map((servers ?? []).map((s) => [s.id, s.name]));

  const doReactivate = async () => {
    try {
      await reactivate.mutateAsync(file.userId);
    } catch {
      // El error queda en reactivate.error y se muestra abajo
    } finally {
      setConfirmReactivate(false);
    }
  };

  return (
    <>
      <Cell title={`Expediente de ${label}`} wide>
        {file.partial && <PartialWarning />}
        <FieldList
          fields={[
            { label: 'id', value: file.userId },
            { label: 'email', value: account?.email ?? 'sin datos' },
            {
              label: 'estado de la cuenta',
              value: account ? <StateTag state={account.isSuspended ? 'suspended' : 'active'} /> : 'sin datos',
            },
            ...(account?.isSuspended
              ? [
                  {
                    label: 'suspensión',
                    value: [
                      account.suspendedAt ? `desde el ${formatDate(account.suspendedAt)}` : null,
                      account.suspendedBy ? `por ${account.suspendedBy}` : null,
                      account.suspensionReason,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  },
                ]
              : []),
            { label: 'fecha de registro', value: account?.createdAt ? formatDate(account.createdAt) : 'sin datos' },
            {
              label: 'último mensaje',
              value: activity ? (activity.lastMessageAt ? formatDate(activity.lastMessageAt) : 'nunca escribió') : 'sin datos',
            },
          ]}
        />
        <StatGrid
          stats={[
            { label: 'mensajes', value: activity ? formatMetricValue(activity.messages) : 'sin datos', hint: `últimos ${CASE_DEFAULT_DAYS} días` },
            { label: 'mensajes borrados', value: activity ? formatMetricValue(activity.deletedMessages) : 'sin datos', hint: 'de esos mensajes' },
            { label: 'canales', value: activity ? formatMetricValue(activity.channels) : 'sin datos', hint: 'donde escribió' },
            { label: 'conversaciones directas', value: activity ? formatMetricValue(activity.directMessages) : 'sin datos' },
          ]}
        />
        {account && (
          <span className={styles.links}>
            {account.isSuspended ? (
              <ActionLink
                onPress={() => {
                  reactivate.reset();
                  setConfirmReactivate(true);
                }}
                disabled={reactivate.isPending}
                aria-label={`Reactivar a ${label}`}
              >
                reactivar
              </ActionLink>
            ) : (
              <ActionLink
                onPress={() => setSuspendPrefill({ user: account.userId, key: Date.now() })}
                aria-label={`Suspender a ${label}`}
              >
                suspender
              </ActionLink>
            )}
          </span>
        )}
        {reactivate.isError && (
          <p role="alert" className={styles.statusError}>
            {suspensionErrorMessage(reactivate.error, 'reactivate')}
          </p>
        )}
        {reactivate.isSuccess && (
          <p role="status" className={styles.success}>
            {label} volvió a estar activa.
          </p>
        )}
      </Cell>

      <Cell title="Servidores">
        {servers === null && (
          <p role="alert" className={styles.statusError}>
            No pudimos traer sus servidores.
          </p>
        )}
        {servers && servers.length === 0 && <EmptyState title="no está en ningún servidor" />}
        {servers && servers.length > 0 && (
          <ul className={styles.accountList} aria-label={`Servidores de ${label}`}>
            {servers.map((server) => (
              <li key={server.id}>
                <Row
                  title={server.name}
                  description={[
                    server.isOwner ? 'dueño' : 'miembro',
                    server.joinedAt ? `desde el ${formatDate(server.joinedAt)}` : null,
                    `${formatMetricValue(server.memberCount)} miembros`,
                    server.isSuspended ? 'suspendido' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  <ActionLink onPress={() => onOpenServer(server.id)} aria-label={`Abrir el expediente de ${server.name}`}>
                    ver expediente
                  </ActionLink>
                </Row>
              </li>
            ))}
          </ul>
        )}
      </Cell>

      <ReportsCell
        title="Reportes recibidos"
        reports={file.reports}
        describe={(report) => `en ${serverNames.get(report.serverId) ?? report.serverId} · reportó ${report.reporterId}`}
        link={{
          label: 'ver servidor',
          ariaLabel: (report) => `Abrir el expediente del servidor ${serverNames.get(report.serverId) ?? report.serverId}`,
          onOpen: (report) => onOpenServer(report.serverId),
        }}
      />

      <ModerationCell
        title="Sanciones recibidas"
        history={file.moderation}
        describe={(entry) => `en ${serverNames.get(entry.serverId) ?? entry.serverId} · por ${entry.actorId}`}
      />

      {suspendPrefill && <SuspendAccountCell prefill={suspendPrefill} />}

      {confirmReactivate && (
        <DialogPortal>
          <ConfirmDialog
            action="reactivate-user"
            targetName={label}
            onConfirm={doReactivate}
            onCancel={() => setConfirmReactivate(false)}
          />
        </DialogPortal>
      )}
    </>
  );
}

function ServerCase({ serverId, onOpenUser }: { serverId: string; onOpenUser: (userId: string) => void }) {
  const query = useServerCaseFile(serverId);
  const lift = useLiftServerSuspension();
  const [confirmLift, setConfirmLift] = useState(false);
  const [suspendPrefill, setSuspendPrefill] = useState<Prefill<{ serverId: string; name: string }>>(null);
  const [deletePrefill, setDeletePrefill] = useState<Prefill<{ serverId: string; name: string }>>(null);

  // Con error se muestra el error aunque haya datos viejos: después de eliminarlo desde acá, el refetch da 404
  if (!query.data || query.isError) {
    return (
      <CaseStatus
        title="Expediente de servidor"
        target="server"
        isPending={query.isPending}
        error={query.error}
        isFetching={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const file = query.data;
  const { server, activity } = file;

  const doLift = async () => {
    try {
      await lift.mutateAsync(server.id);
    } catch {
      // El error queda en lift.error y se muestra abajo
    } finally {
      setConfirmLift(false);
    }
  };

  const count = (value: number | null | undefined) => (activity ? formatMetricValue(value) : 'sin datos');

  return (
    <>
      <Cell title={`Expediente de ${server.name}`} wide>
        {file.partial && <PartialWarning />}
        <FieldList
          fields={[
            { label: 'id', value: server.id },
            { label: 'estado', value: <StateTag state={server.isSuspended ? 'suspended' : 'active'} /> },
            ...(server.isSuspended
              ? [
                  {
                    label: 'suspensión',
                    value: [
                      server.suspendedAt ? `desde el ${formatDate(server.suspendedAt)}` : null,
                      server.suspendedBy ? `por ${server.suspendedBy}` : null,
                      server.suspensionReason,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  },
                ]
              : []),
            {
              label: 'dueño',
              value: (
                <ActionLink onPress={() => onOpenUser(server.ownerId)} aria-label={`Abrir el expediente del dueño (${server.ownerId})`}>
                  {server.ownerId}
                </ActionLink>
              ),
            },
            { label: 'fecha de creación', value: server.createdAt ? formatDate(server.createdAt) : 'sin datos' },
            { label: 'cantidad de miembros', value: formatMetricValue(server.memberCount) },
            { label: 'nivel de mejoras', value: String(server.boostLevel) },
          ]}
        />
        <StatGrid
          stats={[
            { label: 'mensajes enviados', value: count(activity?.messagesSent), hint: `últimos ${CASE_DEFAULT_DAYS} días` },
            { label: 'miembros activos', value: count(activity?.activeMembers), hint: 'escribieron al menos una vez' },
            { label: 'nuevos miembros', value: count(activity?.newMembers) },
          ]}
        />
        <span className={styles.links}>
          {server.isSuspended ? (
            <ActionLink
              onPress={() => {
                lift.reset();
                setConfirmLift(true);
              }}
              disabled={lift.isPending}
              aria-label={`Levantar la suspensión de ${server.name}`}
            >
              levantar suspensión
            </ActionLink>
          ) : (
            <ActionLink
              onPress={() => setSuspendPrefill({ serverId: server.id, name: server.name, key: Date.now() })}
              aria-label={`Suspender ${server.name}`}
            >
              suspender
            </ActionLink>
          )}
          <ActionLink
            onPress={() => setDeletePrefill({ serverId: server.id, name: server.name, key: Date.now() })}
            aria-label={`Eliminar ${server.name}`}
          >
            eliminar
          </ActionLink>
        </span>
        {lift.isError && (
          <p role="alert" className={styles.statusError}>
            {serverSuspensionErrorMessage(lift.error, 'lift')}
          </p>
        )}
        {lift.isSuccess && (
          <p role="status" className={styles.success}>
            {server.name} volvió a estar activo.
          </p>
        )}
      </Cell>

      <ReportsCell
        title="Reportes en el servidor"
        reports={file.reports}
        describe={(report) => `a ${report.targetUserId} · reportó ${report.reporterId}`}
        link={{
          label: 'ver reportado',
          ariaLabel: (report) => `Abrir el expediente de ${report.targetUserId}`,
          onOpen: (report) => onOpenUser(report.targetUserId),
        }}
      />

      <ModerationCell
        title="Moderación en el servidor"
        history={file.moderation}
        describe={(entry) => [entry.targetId ? `a ${entry.targetId}` : null, `por ${entry.actorId}`].filter(Boolean).join(' · ')}
      />

      {suspendPrefill && <SuspendServerCell prefill={suspendPrefill} />}
      {deletePrefill && <DeleteServerCell prefill={deletePrefill} />}

      {confirmLift && (
        <DialogPortal>
          <ConfirmDialog
            action="lift-server-suspension"
            targetName={server.name}
            onConfirm={doLift}
            onCancel={() => setConfirmLift(false)}
          />
        </DialogPortal>
      )}
    </>
  );
}
