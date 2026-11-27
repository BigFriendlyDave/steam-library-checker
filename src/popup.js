const $ = (id) => document.getElementById(id);

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
}

function render(st) {
  const hasData = st && st.updatedAt != null;
  const count = hasData ? st.apps.length.toLocaleString() : 0;
  if (st && st.loggedIn && hasData) {
    $('status').textContent = '✅ Logged in · ' + count + ' games';
    $('detail').textContent = 'Updated ' + ago(st.updatedAt);
  } else if (hasData) {
    $('status').textContent = '⚠️ Not logged in to Steam';
    $('detail').textContent = 'Using your saved library (' + count + ' games, ' + ago(st.updatedAt) + '). Log in at store.steampowered.com to update.';
  } else {
    $('status').textContent = '⚠️ Log in to Steam in Chrome';
    $('detail').textContent = 'Log in at store.steampowered.com, then press Refresh.';
  }
  $('error').hidden = !(st && st.error);
  $('error').textContent = (st && st.error) || '';
}

function ask(type) {
  chrome.runtime.sendMessage({ type }, render);
}

$('refresh').addEventListener('click', () => {
  $('status').textContent = 'Refreshing…';
  ask('refresh');
});
ask('getOwned');
