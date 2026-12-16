import {VoiceSession, signalCall, VOICES, validate} from './realtime.mjs';
import {attachPicker} from "./pickers.mjs";
import {messages, resolveLanguage, messageFor, codexSetup} from './i18n.mjs';
import {createMock} from './mock.mjs';
import {bindNotifications, liveClient} from './notifications.mjs';
import {bindCaptions} from './captions.mjs';

// Only an opaque browser identifier is persisted here. The API key stays in Keychain.
export function browserProfile(browser) {
  const name = 'skydive-voice.web-profile';
  return {
    headers(create = false) {
      try {
        let id = browser.localStorage.getItem(name);
        if (!/^[a-f0-9]{64}$/.test(id ?? '')) {
          if (!create) return {};
          const bytes = browser.crypto.getRandomValues(new Uint8Array(32));
          id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
          browser.localStorage.setItem(name, id);
        }
        return {'X-Voice-Profile':id};
      } catch {
        if (create) throw new Error('storage');
        return {};
      }
    }
  };
}

function createToasts(doc) {
  const el = id => doc.getElementById(id);
  let toastTimer;
  const toast = el('toast');
  function dismissToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    el('toast-message').textContent = '';
  }
  function showToast(message, failed = false) {
    dismissToast();
    toast.classList.toggle('failed', failed);
    toast.hidden = false;
    el('toast-message').textContent = message;
    toastTimer = setTimeout(dismissToast, 2000);
  }
  return {showToast, dismissToast};
}

export function bindCodexSetup(doc, {dismissToast}) {
  const el = id => doc.getElementById(id);
  const dialog = el('codex-dialog'), feedback = el('codex-feedback');
  const panel = el('prompt-panel');
  let text, timer, active = true, pending = false, revision = 0;

  function clearFeedback() {
    clearTimeout(timer);
    feedback.hidden = true;
    feedback.textContent = '';
  }
  async function copy(event) {
    if (!event.isTrusted || !active || pending || !dialog.open) return;
    const version = revision;
    pending = true;
    let failed = false;
    try {
      await doc.defaultView.navigator.clipboard.writeText(text.promptText);
    } catch {
      failed = true;
    } finally {
      pending = false;
    }
    if (!active || version !== revision || !dialog.open) return;
    if (failed) {
      panel.focus();
      doc.getSelection()?.selectAllChildren(panel);
    }
    clearFeedback();
    feedback.textContent = failed ? text.manual : text.copied;
    feedback.hidden = false;
    timer = setTimeout(clearFeedback, 2000);
  }
  el('codex-setup').addEventListener('click', () => {
    dismissToast();
    revision++;
    clearFeedback();
    dialog.showModal();
    panel.scrollTop = 0;
  });
  el('codex-copy').addEventListener('click', copy);
  el('codex-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', clearFeedback);
  return {
    translate(language) {
      revision++;
      clearFeedback();
      text = codexSetup(language);
      el('codex-setup').textContent = el('codex-title').textContent = text.configure;
      el('codex-setup').disabled = false;
      el('codex-guide').textContent = text.guide;
      el('codex-privacy').textContent = text.privacy;
      el('codex-copy').textContent = text.copyPrompt;
      el('codex-close').setAttribute('aria-label', text.close);
      panel.textContent = text.promptText;
      panel.scrollTop = 0;
    },
    dispose() { active = false; clearFeedback(); }
  };
}

export function mount(doc, mode, deps = {}) {
  const el = id => doc.getElementById(id);
  const key = el('api-key'), voice = el('voice'), language = el('language');
  const keychain = !!mode.keychain && !mode.mock;
  const profileHeaders = create => keychain && mode.webKeychain
    ? deps.profile.headers(create) : {};
  const pickers = doc.defaultView ? [attachPicker(language), attachPicker(voice)] : [];
  const request = deps.notificationFetch ?? fetch;
  let active = true, writing = false, memoryKey = '', saved = keychain && mode.saved === true;
  let state = {phase:'idle'};
  let t, live = null, opening = false, output = null;
  let generation = 0;
  let checking = false;
  const {showToast, dismissToast} = createToasts(doc);
  const setup = bindCodexSetup(doc, {dismissToast});
  const captions = bindCaptions(doc);
  const report = code => {
    if (active) showToast(messageFor(code, language.value), true);
  };
  const client = liveClient(mode.token, request);
  const credentials = () => ({
    apiKey:keychain ? undefined : memoryKey || (mode.mock ? 'offline' : ''),
    useKeychain:keychain, voice:voice.value
  });

  function render() {
    const busy = ['connecting','generating','playing'].includes(state.phase);
    const dirty = key.value.length > 0;
    el('live').hidden = false;
    el('connection').hidden = el('connect').hidden = !mode.desktop;
    // A warm preview alone cannot receive notifications. Codex reads project instructions separately.
    const connection = opening ? 'opening' : !live ? 'off' : state.connected ? 'on'
      : state.phase === 'connecting' ? 'opening' : 'standby';
    el('connection').dataset.state = connection;
    el('connection-label').textContent = t[connection];
    el('connect').textContent = opening || live ? t.disconnect : t.connect;
    el('connect').disabled = writing || (!live && !opening && (busy || dirty || (!saved && !mode.mock)));
    key.placeholder = saved ? (keychain ? t.stored : t.session) : t.key;
    key.disabled = voice.disabled = language.disabled = busy || opening || writing;
    for (const sync of pickers) sync();
    el('save').hidden = saved && !dirty;
    el('save').textContent = checking ? t.checking : t.save;
    el('save').disabled = !dirty || busy || writing;
    el('clear').hidden = !saved || dirty;
    el('clear').disabled = writing;
    el('speak').disabled = writing || opening || (!busy && (dirty || (!saved && !mode.mock)));
    el('speak').textContent = busy ? t.stop : t.test;
    el('status').textContent = busy && connection !== 'opening' ? t[state.phase] : '';
  }

  function translate() {
    t = messages[language.value];
    setup.translate(language.value);
    doc.documentElement.lang = language.value === 'zh' ? 'zh-Hans' : language.value;
    language.setAttribute('aria-label', t.language);
    key.setAttribute('aria-label', t.key);
    voice.setAttribute('aria-label', t.voice);
    el('clear').textContent = t.clear;
    captions.reset(t.sample);
    el('connection').title = t.connectionHint;
    el('mode').hidden = !mode.mock;
    el('mode').textContent = mode.mock ? t.mock : '';
    el('mode').title = mode.mock ? t.mockHint : '';
    render();
  }

  const transport = mode.mock ? createMock() : {
    signal: args => signalCall({...args, token:mode.token}, (url, options) =>
      request(url, {...options, headers:{...options.headers, ...profileHeaders(false)}})),
    peerFactory: () => new RTCPeerConnection({iceServers:[]})
  };
  const session = new VoiceSession({
    ...transport, persistent:!!mode.desktop, streamPlayer: () => new Audio(),
    onPlayback: captions.frame,
    onState: next => {
      state = next;
      if (next.phase !== 'playing') captions.reset(t.sample);
      if (mode.desktop && next.phase === 'connected' && !opening && !live) session.coolDown();
      if (next.code) report(next.code);
      render();
    }, ...deps
  });

  language.value = resolveLanguage(deps.languages ?? globalThis.navigator?.languages);
  for (const value of VOICES) {
    const option = doc.createElement('option');
    option.value = value;
    option.textContent = value[0].toUpperCase() + value.slice(1);
    voice.append(option);
  }
  voice.value = VOICES.includes(mode.voice) ? mode.voice : VOICES[0];
  let storedVoice = voice.value;
  key.value = '';
  translate();
  if (mode.saved === null) report('keychain');
  language.addEventListener('change', () => { session.discardPreview(); translate(); });
  voice.addEventListener('change', async () => {
    if (voice.disabled || voice.value === storedVoice) return;
    session.stop();
    if (!mode.desktop) { storedVoice = voice.value; render(); return; }
    writing = true;
    render();
    try {
      const response = await request('/api/voice', {
        method:'POST', headers:{'Content-Type':'application/json','X-Local-Token':mode.token},
        body:JSON.stringify({voice:voice.value}), credentials:'omit', cache:'no-store', redirect:'error'
      });
      if (!response.ok || (await response.json()).voice !== voice.value) throw new Error();
      storedVoice = voice.value;
    } catch {
      voice.value = storedVoice;
      report('preference');
    } finally { writing = false; render(); }
  });
  key.addEventListener('input', () => { dismissToast(); render(); });

  function disconnect() {
    ++generation;
    opening = false;
    live?.close();
    live = null;
    output?.close().catch(() => {});
    output = null;
    session.stop();
  }

  async function speakLocal(text, expires) {
    if (!active || !live || session.busy || opening || writing || key.value) return 'busy';
    if (output.state !== 'running') { report('audio'); return 'failed'; }
    return await session.speak({...credentials(),text},output,expires) ? 'played' : 'failed';
  }

  el('connect').addEventListener('click', async event => {
    if (!active || !mode.desktop || !event.isTrusted || el('connect').disabled) return;
    if (live || opening) return disconnect();
    const attempt = ++generation;
    opening = true;
    render();
    try {
      output = new (deps.Context ?? AudioContext)();
      await output.resume();
      if (generation !== attempt) return;
      if (!await session.connect(credentials())) {
        if (generation === attempt) disconnect();
        return;
      }
      if (generation !== attempt) return;
      const channel = await client.open();
      if (generation !== attempt) { channel.close(); return; }
      live = channel;
      opening = false;
      render();
      await channel.listen(speakLocal);
    } catch {
      if (generation === attempt) { disconnect(); report('offline'); }
    }
  });

  async function updateKey(clear) {
    if (!active || writing) return;
    dismissToast();
    const value = clear ? '' : key.value;
    if (!clear) {
      try { validate({apiKey:value, text:t.sample, voice:voice.value}); }
      catch { showToast(t.invalid, true); return; }
    }
    writing = true;
    checking = !clear && !mode.mock;
    render();
    try {
      if (keychain || (!clear && !mode.mock)) {
        const response = await request(keychain ? '/api/key' : '/api/verify', {
          method:'POST', headers:{'Content-Type':'application/json', 'X-Local-Token':mode.token, ...profileHeaders(!clear)},
          body:JSON.stringify(clear ? {clear:true} : {apiKey:value}),
          credentials:'omit', cache:'no-store', redirect:'error'
        });
        const result = await response.json();
        if (!active) return;
        if (!response.ok) {
          const code = result.code === 'keychain' ? 'keychain' :
            [401,403,404,429].includes(response.status) ? String(response.status) : 'network';
          report(code);
          return;
        }
        if (keychain ? result.saved !== !clear : result.verified !== true) throw new Error();
      }
      if (!active) return;
      disconnect();
      memoryKey = keychain ? '' : value;
      saved = !clear;
      key.value = '';
      showToast(clear ? t.removed : mode.mock ? t.demoSaved : t.verified);
    } catch (err) {
      if (active) showToast(err?.message === 'storage' ? t.storage : t.network, true);
    } finally {
      checking = writing = false;
      if (active) render();
    }
  }

  el('save').addEventListener('click', event => event.isTrusted && updateKey(false));
  el('clear').addEventListener('click', event => event.isTrusted && updateKey(true));
  el('speak').addEventListener('click', event => {
    if (!active || !event.isTrusted || el('speak').disabled) return;
    if (['connecting','generating','playing'].includes(state.phase)) return session.stop();
    dismissToast();
    const Context = deps.Context ?? globalThis.AudioContext;
    if ((!mode.mock && typeof RTCPeerConnection === 'undefined') ||
        !Context) {
      report('capability'); return;
    }
    return session.start({...credentials(), text:t.sample}, Context);
  });
  const notices = bindNotifications(doc, mode, () => report('offline'), request);
  return {session, dispose() {
    active = false;
    dismissToast();
    setup.dispose();
    notices.dispose();
    memoryKey = key.value = '';
    saved = false;
    disconnect();
  }};
}

export function startWindowDrag(event, handler) {
  if (!handler || !event.isTrusted || event.button !== 0 || event.detail !== 1 ||
      event.target.closest('input, button, select, option, .picker, label, textarea, a, dialog, [contenteditable], #notification-text, #toast')) return;
  event.preventDefault();
  handler.postMessage(null);
}

if (typeof window !== 'undefined') {
  let tool;
  if (window.__voiceToken) {
    document.documentElement.classList.add('desktop');
    if (window.__voiceDev) {
      document.title = 'Skydive Voice Dev';
      document.querySelector('h1').textContent = document.title;
    }
    document.addEventListener('mousedown', event =>
      startWindowDrag(event, window.webkit?.messageHandlers?.svDrag));
  }
  window.addEventListener('pagehide', () => tool?.dispose());
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  const profile = browserProfile(window);
  const headers = window.__voiceToken ? {'X-Local-Token':window.__voiceToken} : profile.headers();
  fetch('/mode.json', {headers, cache:'no-store', credentials:'omit', redirect:'error'})
    .then(response => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(mode => {
      if (typeof mode.mock !== 'boolean' || typeof mode.token !== 'string') throw new Error();
      tool = mount(document, mode, {profile});
    }).catch(() => {
      createToasts(document).showToast(messages[resolveLanguage(navigator.languages)].init, true);
    });
}
