import { describe, it, expect, beforeEach } from 'vitest';
import { useUIStore } from '../../../app/uiStore';
import { openDestination } from '../notificationActions';

describe('openDestination', () => {
  beforeEach(() => {
    useUIStore.setState({ selectedServerId: 'home', appView: 'home', serverSettingsSection: null, openThread: null });
  });

  it('un reporte (historia #62) abre la cola en los ajustes de ese servidor, sin abrir hilos', () => {
    openDestination({ kind: 'reports', serverId: 's1', reportId: 'r1' });

    const ui = useUIStore.getState();
    expect(ui.selectedServerId).toBe('s1');
    expect(ui.appView).toBe('server-settings');
    expect(ui.serverSettingsSection).toBe('reports');
    expect(ui.openThread).toBeNull();
  });

  it('un mensaje de un canal sigue llevando al chat', () => {
    openDestination({ kind: 'channel', serverId: 's1', channelId: 'c1', threadId: null, messageId: 'm1' });

    const ui = useUIStore.getState();
    expect(ui.appView).toBe('chat');
    expect(ui.selectedChannelId).toBe('c1');
  });
});
