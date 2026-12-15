import {VoiceSession, signalCall, VOICES, validate} from './realtime.mjs';
import {messages, resolveLanguage, messageFor} from './i18n.mjs';
import {createMock} from './mock.mjs';
import {bindNotifications, saveClip} from './notifications.mjs';

export function mount(doc, mode, deps = {}) {
  const el = id => doc.getElementById(id);
  const key = el('api-key'), voice = el('voice'), language = el('language');
  const native = !!mode.keychain && !mode.mock;
  const request = deps.notificationFetch ?? fetch;
  let active = true, writing = false, memoryKey = '', saved = native && mode.saved === true;
  let state = {phase:'idle'}, feedback = '', error = mode.saved === null ? 'keychain' : '';
  let t, isAlert = false;

  function render() {
    const busy = ['connecting','generating','playing'].includes(state.phase);
    const dirty = key.value.length > 0;
    key.placeholder = saved ? (native ? t.stored : t.session) : t.placeholder;
    key.disabled = voice.disabled = language.disabled = busy || writing;
    el('save').hidden = saved && !dirty;
    el('save').disabled = !dirty || busy || writing;
    el('clear').hidden = !saved || dirty;
    el('clear').disabled = writing;
    el('speak').disabled = writing || (!busy && state.phase !== 'blocked' && (dirty || (!saved && !mode.mock)));
    el('speak').textContent = busy ? t.stop : state.phase === 'blocked' ? t.play : t.test;
    el('alert-row').hidden = !mode.desktop || feedback === 'used' ||
      (state.phase !== 'ready' && !(isAlert && (busy || state.phase === 'blocked')));
    el('test-alert').hidden = isAlert;
    el('test-alert').disabled = dirty || writing;
    el('save-clip').hidden = !isAlert || state.phase !== 'ready';
    el('save-clip').disabled = writing;
    el('status').textContent = t[feedback] || (busy ? t[state.phase] : '');
    el('error').hidden = !error;
    el('error').textContent = error ? messageFor(error, language.value) : '';
  }

  function translate() {
    t = messages[language.value];
    doc.documentElement.lang = language.value === 'zh' ? 'zh-Hans' : language.value;
    language.setAttribute('aria-label', t.language);
    for (const [id, text] of Object.entries({
      intro:t.intro, 'key-label':t.key, save:t.save, clear:t.clear, 'voice-label':t.voice,
      sample:t.sample, 'alert-text':t.alert, 'test-alert':t.preview, 'save-clip':t.use, mode:mode.mock ? t.mock : t.cost
    })) el(id).textContent = text;
    render();
  }

  const transport = mode.mock ? createMock() : {
    signal: args => signalCall({...args, token:mode.token}),
    peerFactory: () => new RTCPeerConnection({iceServers:[]})
  };
  const session = new VoiceSession({
    ...transport, recorderFactory: stream => new MediaRecorder(stream), audioFactory: () => new Audio(),
    onState: next => {
      state = next;
      error = next.code || '';
      feedback = '';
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
  voice.value = VOICES[0];
  key.value = '';
  translate();
  language.addEventListener('change', () => { session.stop(); translate(); });
  voice.addEventListener('change', () => { if (!voice.disabled) session.stop(); });
  key.addEventListener('input', () => { error = ''; render(); });

  async function updateKey(clear) {
    if (!active || writing) return;
    const value = clear ? '' : key.value;
    if (!clear) {
      try { validate({apiKey:value, text:t.sample, voice:voice.value}); }
      catch { error = 'key'; render(); return; }
    }
    writing = true;
    session.stop();
    try {
      if (native) {
        const response = await request('/api/key', {
          method:'POST', headers:{'Content-Type':'application/json', 'X-Local-Token':mode.token},
          body:JSON.stringify(clear ? {clear:true} : {apiKey:value}),
          credentials:'omit', cache:'no-store', redirect:'error'
        });
        if (!response.ok || (await response.json()).saved !== !clear) throw new Error();
      }
      if (!active) return;
      memoryKey = native ? '' : value;
      saved = !clear;
      key.value = '';
    } catch { error = 'keychain'; }
    finally { writing = false; render(); }
  }

  el('save').addEventListener('click', event => event.isTrusted && updateKey(false));
  el('clear').addEventListener('click', event => event.isTrusted && updateKey(true));
  el('speak').addEventListener('click', event => preview(event, false));
  el('test-alert').addEventListener('click', event => {
    if (mode.desktop && state.phase === 'ready' && !isAlert) preview(event, true);
  });
  function preview(event, alert) {
    if (!active || !event.isTrusted || el('speak').disabled) return;
    if (['connecting','generating','playing'].includes(state.phase)) return session.stop();
    if (state.phase === 'blocked') return session.replay();
    if (!mode.mock && (typeof RTCPeerConnection === 'undefined' || typeof MediaRecorder === 'undefined')) {
      error = 'capability'; render(); return;
    }
    isAlert = alert;
    session.start({apiKey:native ? undefined : memoryKey || (mode.mock ? 'offline' : ''),
      useKeychain:native, text:alert ? t.alert : t.sample, voice:voice.value});
  }
  el('save-clip').addEventListener('click', async event => {
    if (!active || !event.isTrusted || !mode.desktop || !isAlert || writing || state.phase !== 'ready' || !session.blob) return;
    writing = true;
    error = '';
    render();
    try {
      await saveClip(session.blob, mode.token, request, deps.Context);
      feedback = 'used';
    } catch { error = 'cache'; }
    finally { writing = false; render(); }
  });
  const notices = bindNotifications(doc, mode, () => t.offline, request);
  return {session, dispose() {
    active = false;
    notices.dispose();
    memoryKey = key.value = '';
    saved = false;
    session.stop();
  }};
}

if (typeof window !== 'undefined') {
  let tool;
  window.addEventListener('pagehide', () => tool?.dispose());
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  const headers = window.__voiceToken ? {'X-Local-Token':window.__voiceToken} : {};
  fetch('/mode.json', {headers, cache:'no-store', credentials:'omit', redirect:'error'})
    .then(response => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(mode => {
      if (typeof mode.mock !== 'boolean' || typeof mode.token !== 'string') throw new Error();
      tool = mount(document, mode);
    }).catch(() => {
      document.getElementById('status').textContent = messages[resolveLanguage(navigator.languages)].init;
    });
}
