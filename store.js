// Where data/dishes.json is read and written. Both stores return { list, tag }; the tag names
// the version that was read, and a write is refused ("conflict") when the file has moved on.
(() => {
  'use strict';

  const FILE = 'data/dishes.json';
  const fail = (code, message) => Object.assign(new Error(message), { code });

  function parse(text) {
    let list;
    try { list = JSON.parse(text); } catch { throw fail('bad', `${FILE} is not valid JSON. Fix it and reload.`); }
    if (list !== null && !Array.isArray(list)) throw fail('bad', `${FILE} should be a list of dishes. Fix it and reload.`);
    return list;
  }

  async function request(url, options) {
    try { return await fetch(url, { cache: 'no-store', ...options }); } catch { throw fail('offline', 'No connection.'); }
  }

  /* ---------- local server ---------- */

  const local = {
    name: 'local', place: FILE, delay: 250,
    async read() {
      const res = await request('/api/dishes');
      if (!res.ok) throw fail('bad', `Could not read ${FILE}.`);
      return { list: parse(await res.text()), tag: res.headers.get('ETag') };
    },
    async write(list, tag) {
      const res = await request('/api/dishes', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body: JSON.stringify(list) });
      if (res.status === 412) throw fail('conflict', 'The file was changed elsewhere.');
      if (!res.ok) throw fail('bad', `Could not write ${FILE}.`);
      return res.headers.get('ETag');
    }
  };

  /* ---------- GitHub ---------- */

  // Dishes live on their own branch, so saving one does not rebuild the site.
  const BRANCH = 'data';
  const TOKEN = 'cookbook.token';

  const encode = text => btoa(Array.from(new TextEncoder().encode(text), b => String.fromCharCode(b)).join(''));
  const decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

  const github = repo => {
    const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
    async function call(query, options = {}, token = localStorage.getItem(TOKEN)) {
      if (!token) throw fail('auth', 'This device needs a GitHub token.');
      const res = await request(url + query, { ...options, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` } });
      if (res.ok) return res.json();
      if (res.status === 401) throw fail('auth', 'GitHub did not accept the token. It may have expired.');
      if (res.status === 409 || res.status === 422) throw fail('conflict', 'The file was changed elsewhere.');
      if (res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0') throw fail('offline', 'GitHub asks to slow down.');
      if (res.status === 403) throw fail('auth', `The token needs Contents: Read and write on ${repo}.`);
      if (res.status === 404) throw fail('auth', `The token can't see ${FILE} in ${repo}. Check that this repository is selected.`);
      throw fail('offline', `GitHub answered with error ${res.status}.`);
    }
    return {
      name: repo, place: 'GitHub', delay: 3000,
      hasToken: () => Boolean(localStorage.getItem(TOKEN)),
      async connect(token) { // keeps the token only if it works
        await call(`?ref=${BRANCH}`, {}, token);
        localStorage.setItem(TOKEN, token);
      },
      async read() {
        const file = await call(`?ref=${BRANCH}`);
        return { list: parse(decode(file.content)), tag: file.sha };
      },
      async write(list, tag) {
        const body = { message: 'Update dishes', branch: BRANCH, sha: tag, content: encode(JSON.stringify(list, null, 2) + '\n') };
        return (await call('', { method: 'PUT', body: JSON.stringify(body) })).content.sha;
      },
      tokenPage: `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: 'Cookbook', target_name: repo.split('/')[0], expires_in: '365', contents: 'write' })}`
    };
  };

  window.STORE = window.REPO ? github(window.REPO) : local;
})();
