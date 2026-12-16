// Dropbox sync for Planner.
// Your data is saved as one file, planner-data.json, in your own Dropbox
// (inside Apps/<your app name>/). Nothing is sent anywhere else.
const DropboxSync = (() => {
  const LS_TOKEN = 'planner.dbx.refresh';
  const LS_VERIFIER = 'planner.dbx.verifier';
  const FILE = '/planner-data.json';
  let accessToken = null, accessExpires = 0;

  const redirectUri = () => location.origin + location.pathname;
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const randomString = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

  async function startConnect(appKey) {
    const verifier = randomString();
    localStorage.setItem(LS_VERIFIER, verifier);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const p = new URLSearchParams({
      client_id: appKey, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
      token_access_type: 'offline', redirect_uri: redirectUri()
    });
    location.href = 'https://www.dropbox.com/oauth2/authorize?' + p.toString();
  }

  // Call on page load. Finishes sign-in if Dropbox just sent us back with ?code=
  async function finishConnectIfReturning(appKey) {
    const q = new URLSearchParams(location.search);
    const code = q.get('code');
    if (!code || !appKey) return false;
    const verifier = localStorage.getItem(LS_VERIFIER);
    history.replaceState(null, '', redirectUri() + location.hash);
    if (!verifier) return false;
    const body = new URLSearchParams({ code, grant_type: 'authorization_code', code_verifier: verifier, client_id: appKey, redirect_uri: redirectUri() });
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body });
    if (!r.ok) throw new Error('Dropbox sign-in failed (' + r.status + ')');
    const j = await r.json();
    localStorage.setItem(LS_TOKEN, j.refresh_token);
    localStorage.removeItem(LS_VERIFIER);
    accessToken = j.access_token; accessExpires = Date.now() + (j.expires_in - 60) * 1000;
    return true;
  }

  const isConnected = () => !!localStorage.getItem(LS_TOKEN);
  function disconnect() { localStorage.removeItem(LS_TOKEN); accessToken = null; }

  async function token(appKey) {
    if (accessToken && Date.now() < accessExpires) return accessToken;
    const refresh = localStorage.getItem(LS_TOKEN);
    if (!refresh) throw new Error('Not connected to Dropbox');
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: appKey });
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body });
    if (!r.ok) { if (r.status === 400 || r.status === 401) disconnect(); throw new Error('Dropbox token refresh failed (' + r.status + ')'); }
    const j = await r.json();
    accessToken = j.access_token; accessExpires = Date.now() + (j.expires_in - 60) * 1000;
    return accessToken;
  }

  // Returns { data, rev } or null if the file does not exist yet.
  async function download(appKey) {
    const t = await token(appKey);
    const r = await fetch('https://content.dropboxapi.com/2/files/download', {
      method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': JSON.stringify({ path: FILE }) }
    });
    if (r.status === 409) return null;
    if (!r.ok) throw new Error('Dropbox download failed (' + r.status + ')');
    const meta = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}');
    return { data: JSON.parse(await r.text()), rev: meta.rev };
  }

  async function upload(appKey, data) {
    const t = await token(appKey);
    const r = await fetch('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: FILE, mode: 'overwrite', mute: true }) },
      body: JSON.stringify(data)
    });
    if (!r.ok) throw new Error('Dropbox upload failed (' + r.status + ')');
    return (await r.json()).rev;
  }

  async function remoteRev(appKey) {
    const t = await token(appKey);
    const r = await fetch('https://api.dropboxapi.com/2/files/get_metadata', {
      method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: FILE })
    });
    if (r.status === 409) return null;
    if (!r.ok) throw new Error('Dropbox check failed (' + r.status + ')');
    return (await r.json()).rev;
  }

  return { startConnect, finishConnectIfReturning, isConnected, disconnect, download, upload, remoteRev, redirectUri };
})();
