import { vi } from 'vitest';

/*
 * El SDK real de Auth0 deja timers (SuperTokensLock) que corren después de que se desarma jsdom y tiran
 * "window is not defined" como rechazo sin manejar, y eso hace fallar la corrida aunque pasen los tests.
 * Cualquier test que importe la sesión web (los sockets piden token) lo dispara. En jsdom el SDK
 * igual no puede renovar nada: se reemplaza por uno que falla al toque, como sin sesión.
 */
vi.mock('@auth0/auth0-spa-js', () => ({
  Auth0Client: class {
    getTokenSilently = () => Promise.reject(new Error('login_required'));
    getIdTokenClaims = () => Promise.resolve(undefined);
    getUser = () => Promise.resolve(undefined);
    handleRedirectCallback = () => Promise.reject(new Error('login_required'));
    loginWithRedirect = () => Promise.resolve();
    logout = () => Promise.resolve();
  },
}));
