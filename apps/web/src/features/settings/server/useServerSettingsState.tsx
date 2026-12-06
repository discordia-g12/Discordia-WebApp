import React, { useState } from 'react';
import { Server, Channel, User, ChannelType } from '../../../types';
import {
  imageBlobContentError,
  imageFileError,
  serverBannerErrorMessage,
  serverIconErrorMessage,
  serverSettingsErrorMessage,
  serverSettingsValidationError,
  updateServer,
  useRolesAdmin,
} from '@discordia/core';
import { TabType } from './shared';
import { useServerBanner, useServerIcon } from '../../servers/serverActions';
import { showToast } from '../../../app/uiStore';

/** Lo que recibe la pantalla de ajustes del servidor. */
export interface ServerSettingsProps {
  server?: Server;
  currentUser?: User;
  onClose?: () => void;
  onUpdateServer?: (updatedServer: Server) => void;
}


/** Estado y handlers de ServerSettings: viven en el componente y lo comparten todas sus pestañas. */
export function useServerSettingsState(props: ServerSettingsProps) {
  const {
    server: initialServer,
    currentUser: initialUser,
    onClose,
    onUpdateServer,
  } = props;
  const currentServer: Server | null = initialServer || null;
  const user = initialUser || ({ id: '' } as User);

  const [serverState, setServerState] = useState<Server>({ ...currentServer } as Server);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  // Overview Tab States
  const [serverName, setServerName] = useState(serverState.name);
  const [serverDescription, setServerDescription] = useState(serverState.description || '');
  const [serverIcon, setServerIcon] = useState(serverState.iconUrl || '');
  const [iconBusy, setIconBusy] = useState(false);
  const [iconError, setIconError] = useState<string | null>(null);
  const serverIconActions = useServerIcon();
  const [serverBanner, setServerBanner] = useState(serverState.banner || '');
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const serverBannerActions = useServerBanner();
  const [overviewError, setOverviewError] = useState<string | null>(null);
  // Nombre y descripción guardados: el formulario compara contra esto para saber si hay cambios
  const [savedName, setSavedName] = useState(serverState.name);
  const [savedDescription, setSavedDescription] = useState(serverState.description || '');
  const overviewDirty = serverName.trim() !== savedName || serverDescription.trim() !== savedDescription;

  // Roles: estado y reglas de core (los mismos que mobile); acá se confirma con el diálogo del navegador
  const rolesAdmin = useRolesAdmin(serverState.id, { confirm: (message) => window.confirm(message) });

  // Members Tab States
  const [members] = useState<User[]>(serverState.members || []);

  // Channels Tab States
  const [categories, setCategories] = useState(serverState.categories || []);
  const [showCreateChannelModal, setShowCreateChannelModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState<ChannelType>('text');
  const [newChannelCategory, setNewChannelCategory] = useState(categories[0]?.id || 'cat-text');

  // Moderation Tab States
  const [explicitFilter, setExplicitFilter] = useState(true);
  const [spamFilter, setSpamFilter] = useState(true);
  const [requireEmail, setRequireEmail] = useState(true);
  const [require2FA, setRequire2FA] = useState(false);


  // Mejoras: nivel, boostear y retirar son reales (BoostCells, Payments)

  // Ícono: se guarda apenas se elige (PUT /servers/{id}/icon) y se muestra el que devuelve la API
  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Permite volver a elegir el mismo archivo
    e.target.value = '';
    if (!file || iconBusy) return;

    // Con nivel 1 de mejoras el ícono puede ser animado (GIF)
    const animated = { allowAnimated: serverState.boostLevel >= 1 };
    // Tipo declarado y tamaño, y después el contenido real (sus primeros bytes)
    const error = imageFileError(file, animated) ?? (await imageBlobContentError(file, animated));
    if (error) {
      setIconError(error);
      return;
    }

    setIconBusy(true);
    setIconError(null);
    try {
      setServerIcon((await serverIconActions.change(serverState.id, file)) || '');
      showToast('Ícono actualizado', 'success');
    } catch (err) {
      setIconError(serverIconErrorMessage(err));
    } finally {
      setIconBusy(false);
    }
  };

  const handleRemoveIcon = async () => {
    if (iconBusy) return;
    setIconBusy(true);
    setIconError(null);
    try {
      setServerIcon((await serverIconActions.remove(serverState.id)) || '');
      showToast('Ícono quitado', 'success');
    } catch (err) {
      setIconError(serverIconErrorMessage(err));
    } finally {
      setIconBusy(false);
    }
  };

  // Banner: igual que el ícono, se guarda apenas se elige (PUT /servers/{id}/banner)
  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || bannerBusy) return;

    const error = imageFileError(file) ?? (await imageBlobContentError(file));
    if (error) {
      setBannerError(error);
      return;
    }

    setBannerBusy(true);
    setBannerError(null);
    try {
      setServerBanner((await serverBannerActions.change(serverState.id, file)) || '');
      showToast('Banner actualizado', 'success');
    } catch (err) {
      setBannerError(serverBannerErrorMessage(err));
    } finally {
      setBannerBusy(false);
    }
  };

  const handleRemoveBanner = async () => {
    if (bannerBusy) return;
    setBannerBusy(true);
    setBannerError(null);
    try {
      setServerBanner((await serverBannerActions.remove(serverState.id)) || '');
      showToast('Banner quitado', 'success');
    } catch (err) {
      setBannerError(serverBannerErrorMessage(err));
    } finally {
      setBannerBusy(false);
    }
  };

  // Nombre y descripción: PATCH /servers/{id} con lo que cambió. Si el backend lo rechaza (permisos o datos
  // inválidos) se muestra el motivo y no se toca nada: ni el caché ni lo guardado
  const handleSaveOverview = async () => {
    if (isSaving) return;
    const payload: { name?: string; description?: string } = {};
    if (serverName.trim() !== savedName) payload.name = serverName;
    if (serverDescription.trim() !== savedDescription) payload.description = serverDescription;
    if (Object.keys(payload).length === 0) return;

    const invalid = serverSettingsValidationError(payload);
    if (invalid) {
      setOverviewError(invalid);
      return;
    }

    setIsSaving(true);
    setOverviewError(null);
    try {
      const updated = await updateServer(serverState.id, payload);
      setServerState((prev) => ({ ...prev, name: updated.name, description: updated.description }));
      setServerName(updated.name);
      setSavedName(updated.name);
      setServerDescription(updated.description || '');
      setSavedDescription(updated.description || '');
      onUpdateServer?.(updated);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err) {
      setOverviewError(serverSettingsErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  // Create channel handler
  const handleCreateChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim()) return;

    const channelToAdd: Channel = {
      id: `c-${Date.now()}`,
      serverId: serverState.id,
      name: newChannelName.toLowerCase().replace(/\s+/g, '-'),
      type: newChannelType,
      categoryId: newChannelCategory,
    };

    const updatedCategories = categories.map((cat) => {
      if (cat.id === newChannelCategory) {
        return {
          ...cat,
          channels: [...cat.channels, channelToAdd],
        };
      }
      return cat;
    });

    setCategories(updatedCategories);
    setNewChannelName('');
    setShowCreateChannelModal(false);
  };

  // Delete channel
  const handleDeleteChannel = (catId: string, chanId: string) => {
    const confirmed = window.confirm('¿Eliminar este canal?');
    if (!confirmed) return;

    const updatedCategories = categories.map((cat) => {
      if (cat.id === catId) {
        return {
          ...cat,
          channels: cat.channels.filter((ch) => ch.id !== chanId),
        };
      }
      return cat;
    });
    setCategories(updatedCategories);
  };

  return {
    ...rolesAdmin,

    initialServer,
    initialUser,
    onClose,
    onUpdateServer,
    currentServer,
    user,
    serverState,
    setServerState,
    activeTab,
    setActiveTab,
    sidebarCollapsed,
    setSidebarCollapsed,
    isSaving,
    setIsSaving,
    saveSuccess,
    setSaveSuccess,
    serverName,
    setServerName,
    serverDescription,
    setServerDescription,
    serverIcon,
    setServerIcon,
    members,
    categories,
    setCategories,
    showCreateChannelModal,
    setShowCreateChannelModal,
    newChannelName,
    setNewChannelName,
    newChannelType,
    setNewChannelType,
    newChannelCategory,
    setNewChannelCategory,
    explicitFilter,
    setExplicitFilter,
    spamFilter,
    setSpamFilter,
    requireEmail,
    setRequireEmail,
    require2FA,
    setRequire2FA,
    handleIconUpload,
    handleRemoveIcon,
    iconBusy,
    iconError,
    serverBanner,
    handleBannerUpload,
    handleRemoveBanner,
    bannerBusy,
    bannerError,
    overviewDirty,
    overviewError,
    handleSaveOverview,
    handleCreateChannel,
    handleDeleteChannel,
  };
}

export type ServerSettingsState = ReturnType<typeof useServerSettingsState>;
