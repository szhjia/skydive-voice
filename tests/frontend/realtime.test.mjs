import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceSession,VoiceError,validate,responseEvent,signalCall,messageFor,waitForIce,MODEL,VOICES} from '../../src/frontend/realtime.mjs';
import {mount,browserProfile} from '../../src/frontend/app.js';

const input={apiKey:'offline-test-only',text:'任务已完成。',voice:'marin'};
const tick=()=>new Promise(r=>setTimeout(r,12));

function harness({blocked=false, signal, timeoutMs=1000, persistent=false, lifetimeMs, drainMs=0}={}){
  const states=[],sent=[],revoked=[];let calls=0,closed=0,played=0,stopTrack=0;
  let recorder,pc,dc;
  const session=new VoiceSession({timeoutMs,persistent,lifetimeMs,drainMs,onState:s=>states.push(s),
    signal:async args=>{calls++;return signal?signal(args):'v=0\r\nFAKE';},
    urls:{createObjectURL:()=> 'blob:offline-only',revokeObjectURL:u=>revoked.push(u)},
    audioFactory:()=>({pause(){},removeAttribute(){},load(){},async play(){played++;if(blocked&&played===1)throw Object.assign(new Error('private'),{name:'NotAllowedError'});}}),
    recorderFactory:()=>recorder={state:'inactive',mimeType:'audio/webm',start(){this.state='recording';},stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['FAKE-AUDIO'])});this.onstop?.();}},
    peerFactory:()=>pc={localDescription:null,iceGatheringState:'complete',addTransceiver:(kind,config)=>{assert.equal(kind,'audio');assert.equal(config.direction,'recvonly');},
      createDataChannel:label=>{assert.equal(label,'oai-events');return dc={readyState:'connecting',send:s=>sent.push(JSON.parse(s)),close(){this.readyState='closed';}};},
      createOffer:async()=>({type:'offer',sdp:'v=0\r\nFAKE-OFFER'}),setLocalDescription:async function(o){this.localDescription=o;},
      setRemoteDescription:async a=>{assert.equal(a.type,'answer');pc.ontrack?.({streams:[{getTracks:()=>[{stop(){stopTrack++;}}]}]});dc.readyState='open';dc.onopen?.();},
      close(){closed++;}}
  });
  return {session,states,sent,revoked,get calls(){return calls;},get played(){return played;},get closed(){return closed;},get stoppedTracks(){return stopTrack;},
    event:x=>dc.onmessage?.({data:typeof x==='string'?x:JSON.stringify(x)}),
    ended:()=>session.audio.onended(),
    ready:()=>dc.onmessage?.({data:'{"type":"session.created"}'}),
    done:()=>{dc.onmessage?.({data:'{"type":"response.done","response":{"status":"completed"}}'});dc.onmessage?.({data:'{"type":"output_audio_buffer.stopped"}'});}};
}

test('fixed supported model, 10 Realtime voices and exact text event without Key',()=>{
  assert.equal(MODEL,'gpt-realtime-2.1-mini');assert.equal(VOICES.length,10);
  const e=responseEvent(input.text);assert.equal(e.type,'response.create');
  assert.equal(e.response.conversation,'none');assert.deepEqual(e.response.output_modalities,['audio']);
  assert.deepEqual(e.response.tools,[]);assert.equal(e.response.tool_choice,'none');
  assert.equal(e.response.input[0].content[0].text,input.text);
  assert.ok(!JSON.stringify(e).includes(input.apiKey));
});
test('validation rejects empty/header-injection/unsupported voices and long text',()=>{
  for(const patch of [{apiKey:''},{apiKey:'fake\r\nheader'},{apiKey:'fake key'},{text:' '},{text:'中'.repeat(2001)},{voice:'nova'}]){
    assert.throws(()=>validate({...input,...patch}),VoiceError);
  }
  validate({...input,text:'😀'.repeat(2000)});
});
test('signaling POST has only expected data, no URL key, no credentials/redirect/cache',async()=>{
  let captured;
  const sdp=await signalCall({...input,sdp:'v=0\r\nFAKE',token:'fake-local-token'},async(url,opts)=>{
    captured={url,opts};return new Response(JSON.stringify({sdp:'v=0\r\nFAKE-ANSWER'}));
  });
  assert.equal(sdp,'v=0\r\nFAKE-ANSWER');assert.equal(captured.url,'/api/call');
  assert.deepEqual(JSON.parse(captured.opts.body),{apiKey:input.apiKey,sdp:'v=0\r\nFAKE',voice:'marin'});
  assert.equal(captured.opts.credentials,'omit');assert.equal(captured.opts.cache,'no-store');assert.equal(captured.opts.redirect,'error');
});
for(const [status,code] of [[400,'400'],[401,'401'],[403,'403'],[404,'404'],[429,'429'],[500,'server']]){
  test(`HTTP ${status} is mapped without upstream error/key leakage`,async()=>{
    await assert.rejects(signalCall({...input},async()=>new Response(JSON.stringify({message:input.apiKey,code:input.apiKey}),{status})),e=>{
      assert.equal(e.code,code);assert.ok(!messageFor(e.code).includes(input.apiKey));return true;
    });
  });
}
test('quota, network and malformed SDP are handled safely',async()=>{
  await assert.rejects(signalCall(input,async()=>new Response('{"code":"insufficient_quota"}',{status:429})),{code:'insufficient_quota'});
  await assert.rejects(signalCall(input,async()=>{throw new Error(input.apiKey);}),{code:'network'});
  await assert.rejects(signalCall(input,async()=>new Response('{"sdp":"bad"}')),{code:'network'});
});
test('no inference before session.created; one response; closes before playback and replays locally',async()=>{
  const h=harness();await h.session.start(input);assert.equal(h.sent.length,0);
  h.ready();h.ready();assert.equal(h.sent.length,1);h.done();await tick();
  assert.equal(h.calls,1);assert.equal(h.played,1);assert.equal(h.closed,1);assert.equal(h.stoppedTracks,1);
  assert.equal(h.session.phase,'playing');h.ended();assert.equal(h.session.phase,'ready');
  await h.session.replay();assert.equal(h.played,2);assert.equal(h.calls,1);
  h.session.stop();assert.deepEqual(h.revoked,['blob:offline-only']);assert.equal(h.session.blob,null);
});
test('browser autoplay blocked preserves audio for manual replay without another call',async()=>{
  const h=harness({blocked:true});await h.session.start(input);h.ready();h.done();await tick();
  assert.equal(h.session.phase,'blocked');assert.ok(h.session.blob);await h.session.replay();
  assert.equal(h.played,2);assert.equal(h.calls,1);h.session.stop();
});
test('response.done alone does not truncate media; output buffer must drain',async()=>{
  const h=harness();await h.session.start(input);h.ready();
  h.event({type:'response.done',response:{status:'completed'}});await tick();assert.equal(h.played,0);
  h.event({type:'output_audio_buffer.stopped'});await tick();assert.equal(h.played,1);h.session.stop();
});
test('cancel during signaling aborts and ignores late results',async()=>{
  let resolve,signal;
  const h=harness({signal:args=>{signal=args.signal;return new Promise(r=>{resolve=r;});}});
  const pending=h.session.start(input);await tick();h.session.stop();assert.equal(signal.aborted,true);
  resolve('v=0\r\nLATE');await pending;assert.equal(h.sent.length,0);assert.equal(h.session.phase,'idle');assert.equal(h.played,0);
});
test('double clicks cannot open duplicate sessions',async()=>{
  const h=harness();await h.session.start(input);await h.session.start(input);assert.equal(h.calls,1);h.session.stop();
});
test('timeout releases transport and does not retry',async()=>{
  const h=harness({timeoutMs:5});await h.session.start(input);await tick();
  assert.equal(h.session.phase,'error');assert.equal(h.states.at(-1).code,'timeout');assert.equal(h.calls,1);assert.equal(h.closed,1);
});
for(const event of [{type:'error',error:{message:input.apiKey}},{type:'response.done',response:{status:'incomplete'}},'not json']){
  test(`Realtime failure ${typeof event==='string'?'malformed':event.type} releases media without playback`,async()=>{
    const h=harness();await h.session.start(input);h.ready();h.event(event);await tick();
    assert.equal(h.session.phase,'error');assert.equal(h.played,0);assert.equal(h.closed,1);
    assert.ok(!JSON.stringify(h.states).includes(input.apiKey));
  });
}
test('audio decoder errors release object URL',async()=>{
  const h=harness();await h.session.start(input);h.ready();h.done();await tick();h.session.audio.onerror();
  assert.equal(h.session.phase,'error');assert.equal(h.session.blob,null);assert.equal(h.revoked.length,1);
});

function fakeDocument(){
  const ids=['toast','toast-message','live','connect','connection','connection-label','mode','language','save','clear','sample','api-key','voice','speak','status','notification-text'];
  ids.push('codex-setup','codex-dialog','codex-title','codex-guide','codex-privacy',
    'prompt-panel','codex-copy','codex-close','codex-feedback');
  const elements=Object.fromEntries(ids.map(id=>[id,{value:'',disabled:false,hidden:false,textContent:'',listeners:{},addEventListener(name,fn){this.listeners[name]=fn;},fire(name,event={}){return this.listeners[name]?.(event);}}]));
  elements.connection.dataset={};
  elements.sample.dataset={};
  elements.wave={d:'idle',getAttribute(name){return this[name];},setAttribute(name,value){this[name]=value;}};
  elements.toast.classList={toggle(name,on){elements.toast[name]=on;}};
  for (const id of ['language','api-key','voice','codex-close']) {
    elements[id].setAttribute=(name,value)=>{elements[id][name]=value;};
  }
  elements['codex-dialog'].showModal=function(){this.open=true;};
  elements['codex-dialog'].close=function(){this.open=false;this.fire('close');};
  elements.voice.append=()=>{};
  return {elements,documentElement:{},createElement:()=>({}),getElementById:id=>elements[id]};
}
test('UI load/input/select/Enter and synthetic clicks never trigger real transport; clear/dispose reset key',async()=>{
  const doc=fakeDocument();const h=harness();
  const tool=mount(doc,{mock:false,token:'fake-local-token'},{signal:h.session.signal,peerFactory:h.session.peerFactory,
    notificationFetch:async(url,opts)=>{
      assert.equal(url,'/api/verify');assert.equal(JSON.parse(opts.body).apiKey,input.apiKey);
      return Response.json({verified:true});
    },
    recorderFactory:h.session.recorderFactory,audioFactory:h.session.audioFactory,urls:h.session.urls});
  const e=doc.elements;e['api-key'].value=input.apiKey;
  e['api-key'].fire('input');e.voice.fire('change');e['api-key'].fire('keydown',{key:'Enter'});e.speak.fire('click',{isTrusted:false});await tick();
  assert.equal(h.calls,0);
  await e.save.fire('click',{isTrusted:true});await e.clear.fire('click',{isTrusted:true});assert.equal(e['api-key'].value,'');
  e['api-key'].value=input.apiKey;tool.dispose();assert.equal(e['api-key'].value,'');
});
test('invalid new input releases any previous audio',async()=>{
  const h=harness();await h.session.start(input);h.ready();h.done();await tick();h.ended();
  await h.session.start({...input,text:''});assert.equal(h.session.blob,null);assert.equal(h.session.phase,'error');
});

test('ICE gathering waits for completion and cancellation releases listeners',async()=>{
  const pc=new EventTarget();pc.iceGatheringState='gathering';
  const controller=new AbortController();let finished=false;
  const pending=waitForIce(pc,controller.signal).then(()=>{finished=true;});
  await tick();assert.equal(finished,false);pc.iceGatheringState='complete';
  pc.dispatchEvent(new Event('icegatheringstatechange'));await pending;assert.equal(finished,true);
  pc.iceGatheringState='gathering';const other=new AbortController();
  const cancelled=waitForIce(pc,other.signal);other.abort();await assert.rejects(cancelled,{code:'network'});
});
test('a personal click starts only the injected fake transport; duplicate click and field changes do not',async()=>{
  const previousPC=globalThis.RTCPeerConnection,previousRecorder=globalThis.MediaRecorder;
  globalThis.RTCPeerConnection=class {};globalThis.MediaRecorder=undefined;
  const h=harness(),doc=fakeDocument();let tool;
  try {
    tool=mount(doc,{mock:false,token:'fake-local-token'},{signal:h.session.signal,peerFactory:h.session.peerFactory,
      Context:PreviewContext,streamPlayer:fakeStreamPlayer,
      notificationFetch:async(url,opts)=>{
        assert.equal(url,'/api/verify');assert.equal(JSON.parse(opts.body).apiKey,input.apiKey);
        return Response.json({verified:true});
      },
      recorderFactory:h.session.recorderFactory,audioFactory:h.session.audioFactory,urls:h.session.urls});
    doc.elements['api-key'].value=input.apiKey;
    doc.elements['api-key'].fire('input');
    assert.equal(doc.elements.speak.disabled,true);
    await doc.elements.save.fire('click',{isTrusted:true});
    assert.equal(doc.elements['api-key'].value,'');
    assert.equal(h.calls,0);
    doc.elements.speak.fire('click',{isTrusted:true});await tick();
    assert.equal(h.calls,1);doc.elements.speak.fire('click',{isTrusted:true});
    doc.elements.voice.fire('change');doc.elements['api-key'].fire('input');await tick();assert.equal(h.calls,1);
    await doc.elements.clear.fire('click',{isTrusted:true});assert.equal(tool.session.phase,'idle');assert.equal(doc.elements['api-key'].value,'');
  } finally {tool?.dispose();globalThis.RTCPeerConnection=previousPC;globalThis.MediaRecorder=previousRecorder;}
});
test('duplicate completed/drained events do not stop the recorder twice',async()=>{
  const h=harness();await h.session.start(input);h.ready();h.done();h.done();await tick();
  assert.equal(h.played,1);assert.equal(h.session.phase,'playing');h.session.stop();
});

import {messages, resolveLanguage, codexSetup} from '../../src/frontend/i18n.mjs';
test('copying a setup prompt does not depend on credentials, speech or local services',async()=>{
  const doc=fakeDocument(),e=doc.elements,writes=[],requests=[];
  const app=mount(doc,{mock:true,desktop:false,token:'fake-local-token'},{
    languages:['en'],notificationFetch:async url=>requests.push(url)
  });
  try {
    doc.defaultView={navigator:{clipboard:{writeText:async text=>writes.push(text)}}};
    e['api-key'].value=input.apiKey;
    e['api-key'].fire('input');
    e['notification-text'].textContent='Private task detail';
    assert.equal(e['codex-setup'].disabled,false);
    assert.equal(e.live.hidden,false);
    assert.equal(e.connect.hidden,true);
    assert.equal(e.connection.hidden,true);
    e['codex-setup'].fire('click');
    await e['codex-copy'].fire('click',{isTrusted:false});
    e['codex-close'].fire('click');
    assert.deepEqual(writes,[]);
    for (const lang of ['en','zh','ja','ko']) {
      e.language.value=lang;e.language.fire('change');
      const setup=codexSetup(lang);
      assert.equal(e['codex-setup'].textContent,setup.configure);
      e['codex-setup'].fire('click');
      assert.equal(e['codex-title'].textContent,setup.configure);
      assert.equal(e['prompt-panel'].textContent,setup.promptText);
      assert.equal(e['codex-copy'].textContent,setup.copyPrompt);
      await e['codex-copy'].fire('click',{isTrusted:true});
      assert.equal(writes.at(-1),setup.promptText);
      assert.equal(e['codex-feedback'].textContent,setup.copied);
      assert.equal(e['codex-feedback'].hidden,false);
      e['codex-close'].fire('click');
      for (const value of [input.apiKey,'fake-local-token','Private task detail']) {
        assert.equal(writes.at(-1).includes(value),false);
      }
    }
    assert.equal(writes.length,4);
    assert.equal(app.session.phase,'idle');
    assert.deepEqual(requests,[]);
  } finally {app.dispose();}
});
test('language negotiation, translations and fixed localized samples',()=>{
  for(const [tag,lang] of [['en-GB','en'],['ko-KR','ko'],['zh-Hant-TW','zh'],['ja-JP','ja'],['de','en']]){
    assert.equal(resolveLanguage(['bad_tag',tag]),lang);
    assert.deepEqual(Object.keys(messages[lang]).sort(),Object.keys(messages.en).sort());
  }
  assert.equal(resolveLanguage([]),'en');
  assert.equal(new Set(Object.values(messages).map(x=>x.sample)).size,4);
  assert.equal(messages.zh.sample,'Hi，我是你的 Skydive 语音助手。');
  for(const t of Object.values(messages)){
    assert.ok(t.sample.includes('Skydive'));
    assert.ok(t.mock && t.mockHint);
    assert.equal(Object.hasOwn(t,'cost'),false);
    assert.equal(new Set([t.off,t.opening,t.on,t.standby]).size,4);
    for(const status of [t.off,t.opening,t.on,t.standby]){
      assert.match(status,/Codex/);
      assert.doesNotMatch(status,/CLI|命令行/);
    }
    for (const id of ['intro','alert','preview','use','used']) assert.equal(Object.hasOwn(t,id),false);
  }
});
test('desktop credentials remain native and only a direct click sends the fixed translated sample',async()=>{
  const prior=[globalThis.RTCPeerConnection,globalThis.MediaRecorder];
  globalThis.RTCPeerConnection=class {};globalThis.MediaRecorder=undefined;
  const h=harness(),doc=fakeDocument(),e=doc.elements,posts=[];
  let call,tool;
  try {
    tool=mount(doc,{keychain:true,saved:true,desktop:true,mock:false,token:'local'},{
      Context:PreviewContext,streamPlayer:fakeStreamPlayer,drainMs:0,languages:['ja-JP'],signal:async args=>{call=args;return 'v=0\r\nFAKE';},
      peerFactory:h.session.peerFactory,recorderFactory:h.session.recorderFactory,
      audioFactory:h.session.audioFactory,urls:h.session.urls,
      notificationFetch:async(url,opts)=>{
        if(url==='/api/notifications')return Response.json({items:[]});
        if(url==='/api/voice'){
          assert.deepEqual(JSON.parse(opts.body),{voice:'ash'});
          return Response.json({voice:'ash'});
        }
        posts.push([url,JSON.parse(opts.body)]);
        return Response.json({saved:!JSON.parse(opts.body).clear});
      }
    });
    assert.equal(e.language.value,'ja');
    assert.equal(e.sample.textContent,messages.ja.sample);
    assert.equal(e['api-key'].placeholder,messages.ja.stored);
    assert.equal(e['api-key']['aria-label'],messages.ja.key);
    assert.equal(e.voice['aria-label'],messages.ja.voice);
    assert.equal(e.mode.hidden,true);
    assert.equal(e.mode.textContent,'');
    assert.equal(e.connection.hidden,false);
    assert.equal(e.connection.title,messages.ja.connectionHint);
    assert.equal(e['connection-label'].textContent,messages.ja.off);
    assert.equal(e['api-key'].value,'');
    assert.equal(e.speak.disabled,false);
    e.language.value='ko';e.language.fire('change');
    assert.equal(e.sample.textContent,messages.ko.sample);
    e.voice.value='ash';await e.voice.fire('change');
    e.speak.fire('click',{isTrusted:false});assert.equal(call,undefined);
    e.speak.fire('click',{isTrusted:true});await tick();h.ready();
    assert.equal(call.apiKey,undefined);
    assert.equal(call.voice,'ash');
    assert.equal(h.sent[0].response.input[0].content[0].text,messages.ko.sample);
    assert.equal(h.sent[0].response.input[0].content[0].text,e.sample.textContent);
    assert.equal(tool.session.turn.context.started,1);
    assert.equal(tool.session.recorder,null);
    h.event({type:'output_audio_buffer.started'});
    assert.equal(tool.session.phase,'playing');
    h.done();await tick();
    assert.equal(tool.session.blob,null);assert.equal(h.closed,0);
    assert.equal(tool.session.phase,'connected');
    assert.equal(e.status.textContent,'');
    assert.equal(e.speak.textContent,messages.ko.test);
    assert.equal(e.mode.hidden,true);
    assert.equal(e.connection.dataset.state,'off');
    assert.equal(e['connection-label'].textContent,messages.ko.off);
    assert.equal(e.connect.disabled,false);
    assert.equal(h.sent.length,1);
    assert.equal(posts.length,0);
    e.speak.fire('click',{isTrusted:true});await tick();
    assert.equal(h.sent.length,2);
    assert.equal(h.closed,0);
    assert.equal(h.sent[1].response.input[0].content[0].text,messages.ko.sample);
    assert.equal(tool.session.turn.context.started,1);
    assert.equal(tool.session.recorder,null);
    h.event({type:'output_audio_buffer.started'});
    assert.equal(tool.session.phase,'playing');
    h.done();await tick();
    assert.equal(tool.session.blob,null);assert.equal(h.closed,0);
    assert.equal(posts.length,0);
    await e.clear.fire('click',{isTrusted:true});
    assert.equal(e.speak.disabled,true);
    for (const lang of ['en','zh','ja','ko']) {
      e.language.value=lang;e.language.fire('change');
      assert.equal(e['api-key'].placeholder,messages[lang].key);
      assert.equal(e['api-key']['aria-label'],messages[lang].key);
      assert.equal(e.voice['aria-label'],messages[lang].voice);
    }
    assert.equal(messages.zh.key,'OpenAI API 密钥');
    e['api-key'].value=input.apiKey;e['api-key'].fire('input');
    await e.save.fire('click',{isTrusted:false});assert.equal(posts.length,1);
    await e.save.fire('click',{isTrusted:true});
    assert.deepEqual(posts,[['/api/key',{clear:true}],['/api/key',{apiKey:input.apiKey}]]);
    assert.equal(e['api-key'].value,'');assert.equal(e.speak.disabled,false);
  } finally {tool?.dispose();[globalThis.RTCPeerConnection,globalThis.MediaRecorder]=prior;}
});

function streamOutput() {
  return {
    state:'running', started:0, ended:0, destination:{}, currentTime:0,
    createAnalyser() {
      return {connect(){},disconnect(){},getFloatTimeDomainData:buffer=>{
        buffer.fill(this.silent ? 0 : this.level ?? 0.01);
      }};
    },
    createMediaStreamSource() {
      return {connect:()=>this.started++,disconnect:()=>this.ended++};
    }
  };
}

function fakeStreamPlayer() {
  return {async play(){this.playing=true;},pause(){this.playing=false;}};
}

class PreviewContext {
  constructor() { Object.assign(this,streamOutput()); }
  async resume() { this.state='running'; }
  async close() { this.state='closed'; }
}

test('local audio gates preview captions across stop, error and late events',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const doc=fakeDocument(),e=doc.elements,h=harness();
  const app=mount(doc,{mock:true,token:'local'},{
    Context:PreviewContext,streamPlayer:fakeStreamPlayer,languages:['zh'],
    signal:h.session.signal,peerFactory:h.session.peerFactory
  });
  const click=()=>e.speak.fire('click',{isTrusted:true});
  try {
    for(const action of ['stop','error','dispose']) {
      await click();
      const context=app.session.turn.context;
      context.silent=true;
      h.ready();
      h.event({type:'response.created',response:{id:action}});
      h.event({type:'response.output_audio_transcript.delta',response_id:'old',delta:'STALE'});
      h.event({type:'response.output_audio_transcript.delta',response_id:action,delta:'你好，世界。'});
      h.event({type:'output_audio_buffer.started'});
      t.mock.timers.tick(80);
      assert.equal(e.sample.textContent,messages.zh.sample);
      assert.equal(e.wave.d,'idle');
      context.silent=false;
      t.mock.timers.tick(40);
      assert.equal(e.sample.textContent,'你');
      const wave=e.wave.d;
      assert.notEqual(wave,'idle');
      context.level=.1;
      context.currentTime=.24;
      t.mock.timers.tick(40);
      assert.equal(e.sample.textContent,'你好，');
      assert.notEqual(e.wave.d,wave);
      context.level=.0015;
      context.currentTime=.9;
      t.mock.timers.tick(40);
      assert.equal(e.sample.textContent,'你好，');
      const stale=app.session.turn.checkSignal;
      if(action==='stop')await click();
      if(action==='error')h.event({type:'error'});
      if(action==='dispose')app.dispose();
      stale();
      h.event({type:'response.output_audio_transcript.done',transcript:'STALE'});
      t.mock.timers.tick(1000);
      assert.equal(e.wave.d,'idle');
      assert.equal(e.sample.textContent,messages.zh.sample);
      assert.equal(app.session.turn,null);
      assert.equal(context.state,'closed');
    }
    assert.equal(h.sent.length,3);
  } finally {app.dispose();}
});

test('web preview streams the exact visible Chinese greeting once, without recording or decoding a file',async()=>{
  const h=harness(),doc=fakeDocument(),e=doc.elements;
  const prior=globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection=class {};
  const app=mount(doc,{mock:false,keychain:true,saved:true,desktop:false,token:'fake'},{
    languages:['zh-CN'],Context:PreviewContext,streamPlayer:fakeStreamPlayer,drainMs:0,signal:h.session.signal,
    peerFactory:h.session.peerFactory,recorderFactory:()=>assert.fail('must not record'),
    audioFactory:()=>assert.fail('must not replay a blob')
  });
  try {
    await e.speak.fire('click',{isTrusted:true});
    const context=app.session.turn.context;
    assert.equal(h.calls,1);
    h.ready();
    assert.equal(context.started,1);
    assert.equal(h.sent.length,1);
    assert.equal(e.sample.textContent,'Hi，我是你的 Skydive 语音助手。');
    assert.equal(h.sent[0].response.input[0].content[0].text,e.sample.textContent);
    assert.match(h.sent[0].response.instructions,/verbatim/);
    h.event({type:'output_audio_buffer.started'});
    assert.equal(e.status.textContent,messages.zh.playing);
    assert.equal(e.sample.textContent,'Hi，');
    assert.notEqual(e.wave.d,'idle');
    h.done();await tick();
    assert.equal(e.sample.textContent,messages.zh.sample);
    assert.equal(e.wave.d,'idle');
    assert.equal(context.ended,1);assert.equal(context.state,'closed');
    assert.equal(h.closed,1);assert.equal(h.stoppedTracks,1);
    assert.equal(app.session.phase,'idle');assert.equal(app.session.blob,null);
    assert.equal(e.status.textContent,'');assert.equal(e.speak.textContent,messages.zh.test);
    assert.equal(h.sent.length,1);
  } finally {app.dispose();globalThis.RTCPeerConnection=prior;}
});

test('stopping during audio activation prevents a late speech request',async()=>{
  const h=harness();
  let resume,closed=0;
  class Deferred extends PreviewContext {
    resume(){return new Promise(resolve=>resume=resolve);}
    async close(){closed++;}
  }
  const start=h.session.start(input,Deferred);
  h.session.stop();resume();await start;
  assert.equal(closed,1);assert.equal(h.calls,0);assert.equal(h.session.phase,'idle');
});

test('web playback failure only displays a localized two-second toast, without sending a request',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const doc=fakeDocument(),e=doc.elements,h=harness();
  class Denied extends PreviewContext { async resume(){throw new Error(input.apiKey);} }
  const app=mount(doc,{mock:true,desktop:false,token:'fake'},{
    languages:['zh'],Context:Denied,signal:h.session.signal,peerFactory:h.session.peerFactory
  });
  try {
    await e.speak.fire('click',{isTrusted:true});
    assert.equal(h.calls,0);assert.equal(e.status.textContent,'');
    assert.equal(e.toast.failed,true);assert.equal(e.toast.hidden,false);
    assert.equal(e['toast-message'].textContent,'无法播放这段音频。');
    assert.equal(e.speak.textContent,messages.zh.test);
    t.mock.timers.tick(2000);
    assert.equal(e.toast.hidden,true);assert.equal(e['toast-message'].textContent,'');
  } finally {app.dispose();}
});
test('prewarm without inference, then stream two independent turns with one signaling call',async()=>{
  const h=harness({persistent:true}), output=streamOutput();
  try {
    const opening=h.session.connect(input);
    await tick();assert.equal(h.session.connected,false);
    h.ready();assert.equal(await opening,true);assert.equal(h.sent.length,0);
    for (const text of ['first','second']) {
      const playing=h.session.speak({...input,text},output);
      assert.equal(h.sent.at(-1).response.input[0].content[0].text,text);
      assert.equal(h.sent.at(-1).response.conversation,'none');
      assert.equal(await h.session.speak(input,output),false);
      h.event({type:'response.created',response:{id:text}});
      h.event({type:'response.done',response:{id:'stale',status:'incomplete'}});
      h.event({type:'output_audio_buffer.stopped',response_id:text});
      assert.equal(h.session.phase,'generating');
      h.event({type:'response.done',response:{id:text,status:'completed'}});
      assert.equal(await playing,true);
      assert.equal(h.session.connected,true);assert.equal(h.session.blob,null);
    }
    assert.equal(h.sent.length,2);assert.equal(h.calls,1);assert.equal(h.closed,0);
    assert.equal(output.started,2);assert.equal(output.ended,2);
    assert.equal(h.played,0);
  } finally {h.session.stop();}
  assert.equal(h.closed,1);assert.equal(h.stoppedTracks,1);
});

test('local speech outlasts server drain, including a pause before the last word',async t=>{
  const h=harness({persistent:true,timeoutMs:5000,drainMs:650}),output=streamOutput();
  try {
    t.mock.timers.enable({apis:['setTimeout','setInterval']});
    const opening=h.session.connect(input);
    await new Promise(resolve=>setImmediate(resolve));h.ready();await opening;
    const playing=h.session.speak(input,output);
    h.done();
    const advance=(ms,silent)=>{
      output.silent=silent;
      output.currentTime+=ms/1000;
      t.mock.timers.tick(ms);
    };
    advance(650,false);
    assert.equal(output.ended,0);
    assert.equal(h.session.phase,'playing');
    advance(400,true);
    advance(120,false);
    advance(500,true);
    assert.equal(output.ended,0);
    assert.equal(await h.session.speak(input,output),false);
    advance(300,true);
    assert.equal(await playing,true);
    assert.equal(output.ended,1);
    assert.equal(h.session.phase,'connected');
    assert.equal(h.sent.length,1);
    assert.equal(h.calls,1);
  } finally {h.session.stop();}
});

test('silent CLI output fails instead of acknowledging played or sending a second request',async t=>{
  const h=harness({persistent:true,timeoutMs:5000,drainMs:650}),output=streamOutput();
  try {
    t.mock.timers.enable({apis:['setTimeout','setInterval']});
    const opening=h.session.connect(input);
    await new Promise(resolve=>setImmediate(resolve));h.ready();await opening;
    output.silent=true;
    const playing=h.session.speak(input,output);
    h.event({type:'output_audio_buffer.started'});
    h.done();
    output.currentTime=3;
    t.mock.timers.tick(3000);
    assert.equal(await playing,false);
    assert.equal(h.states.at(-1).code,'silent');
    assert.equal(h.states.some(s=>s.phase==='playing'),false);
    assert.equal(h.sent.length,1);
    assert.equal(output.ended,1);
  } finally {h.session.stop();}
});

test('a preview waits for late media and output latency on the audio clock',async t=>{
  const h=harness({persistent:true,timeoutMs:6000,drainMs:650});
  try {
    t.mock.timers.enable({apis:['setTimeout','setInterval']});
    await h.session.start(input,PreviewContext);
    const context=h.session.turn.context;
    context.silent=true;
    context.outputLatency=0.9;
    context.baseLatency=0.1;
    h.ready();h.done();
    context.currentTime=0.7;t.mock.timers.tick(700);
    assert.equal(context.ended,0);
    context.silent=false;
    context.currentTime=1;t.mock.timers.tick(300);
    assert.equal(h.session.phase,'playing');
    context.silent=true;
    context.currentTime=1.7;t.mock.timers.tick(1200);
    assert.equal(context.ended,0);
    context.currentTime=2.1;t.mock.timers.tick(400);
    assert.equal(context.ended,1);
    assert.equal(context.state,'closed');
    assert.equal(h.session.phase,'connected');
  } finally {h.session.stop();}
});

test('cancelling a draining turn prevents its timers from ending the next turn',async t=>{
  const h=harness({timeoutMs:5000,drainMs:650});
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  try {
    await h.session.start(input,PreviewContext);h.ready();h.done();
    const first=h.session.turn.context;
    h.session.stop();
    assert.equal(first.ended,1);
    await h.session.start(input,PreviewContext);h.ready();
    const next=h.session.turn.context;
    t.mock.timers.tick(1200);
    assert.equal(next.ended,0);
    assert.equal(h.session.phase,'playing');
    assert.equal(h.sent.length,2);
  } finally {h.session.stop();}
});

test('warm previews create new recordings without signaling again, new voice creates new peer',async()=>{
  const h=harness({persistent:true});
  try {
    await h.session.start(input);h.ready();h.done();await tick();h.ended();
    const recording=h.session.blob;
    await h.session.start(input);h.done();await tick();h.ended();
    assert.notEqual(recording,h.session.blob);assert.equal(h.played,2);
    assert.equal(h.calls,1);assert.equal(h.sent.length,2);
    await h.session.start({...input,voice:'verse'});
    assert.equal(h.calls,2);assert.equal(h.closed,1);
    assert.equal(h.sent.length,2);h.ready();assert.equal(h.sent.length,3);
  } finally {h.session.stop();}
});

test('idle expiry reconnects only on demand, cancellation and errors do not repeat a turn',async()=>{
  const h=harness({persistent:true,lifetimeMs:5}),output=streamOutput();
  try {
    const opening=h.session.connect(input);await tick();h.ready();await opening;
    await tick();assert.equal(h.session.connected,false);assert.equal(h.calls,1);
    const pending=h.session.speak(input,output);await tick();h.ready();h.session.stop();
    assert.equal(await pending,false);assert.equal(output.ended,1);
    assert.equal(h.calls,2);assert.equal(h.sent.length,1);
    const next=h.session.speak(input,output);await tick();h.ready();h.event({type:'error'});
    assert.equal(await next,false);await tick();assert.equal(h.calls,3);assert.equal(h.sent.length,2);
  } finally {h.session.stop();}
});

test('desktop speech is opt-in and Disconnect releases the peer and local listener',async()=>{
  const doc=fakeDocument(),e=doc.elements,h=harness(),requests=[];
  class Context {
    constructor(){Object.assign(this,streamOutput());}
    async resume(){} async close(){}
  }
  let turns=0;
  const tool=mount(doc,{mock:true,desktop:true,token:'local',voice:'sage'},{
    Context,streamPlayer:fakeStreamPlayer,languages:['en'],drainMs:0,signal:h.session.signal,peerFactory:h.session.peerFactory,
    notificationFetch:async(url,opts)=>{
      if(url==='/api/notifications')return Response.json({items:[]});
      assert.equal(url,'/api/live');
      assert.equal(opts.headers['X-Local-Token'],'local');
      const data=JSON.parse(opts.body);requests.push(data);
      if(data.op==='enable')return Response.json({session:'private'});
      if(data.op==='next'){
        if(!turns++)return Response.json({id:'one',text:'Dynamic speech',expires:Date.now()+10000});
        return new Promise((_,reject)=>opts.signal.addEventListener('abort',reject));
      }
      return Response.json({});
    }
  });
  try {
    assert.equal(e.voice.value,'sage');
    assert.equal(e.mode.hidden,false);
    assert.equal(e.mode.textContent,'Demo');
    assert.equal(e.mode.title,'Test tone only');
    assert.equal(e.connection.dataset.state,'off');
    await e.connect.fire('click',{isTrusted:false});assert.equal(h.calls,0);
    const listener=e.connect.fire('click',{isTrusted:true});
    assert.equal(e.connection.dataset.state,'opening');
    assert.equal(e['connection-label'].textContent,messages.en.opening);
    await tick();h.ready();await tick();
    assert.equal(h.sent.length,1);assert.equal(h.sent[0].response.input[0].content[0].text,'Dynamic speech');
    h.event({type:'output_audio_buffer.started'});
    assert.equal(e.sample.textContent.trim(),'Dynamic');
    assert.notEqual(e.wave.d,'idle');
    h.event({type:'response.output_audio_transcript.done',transcript:'Updated text'});
    tool.session.turn.context.currentTime=1;
    tool.session.turn.checkSignal();
    assert.equal(e.sample.textContent,'Updated text');
    h.done();await tick();
    assert.equal(e.sample.textContent,messages.en.sample);
    assert.equal(e.wave.d,'idle');
    assert.equal(e.connection.dataset.state,'on');
    assert.equal(e['connection-label'].textContent,messages.en.on);
    assert.equal(requests[2].result,'played');
    await e.connect.fire('click',{isTrusted:true});await listener;
    assert.equal(e.connection.dataset.state,'off');
    assert.equal(e['connection-label'].textContent,messages.en.off);
    assert.equal(requests.at(-1).op,'disable');
    assert.equal(h.closed,1);
  } finally {tool.dispose();}
});

test('a lost voice peer shows standby in the selected language without reconnecting',async()=>{
  const doc=fakeDocument(),e=doc.elements,h=harness();
  class Context {
    async resume(){} async close(){}
  }
  const tool=mount(doc,{mock:true,desktop:true,token:'local'},{
    Context,streamPlayer:fakeStreamPlayer,languages:['en'],signal:h.session.signal,peerFactory:h.session.peerFactory,
    notificationFetch:async(url,opts)=>{
      if(url==='/api/notifications')return Response.json({items:[]});
      const {op}=JSON.parse(opts.body);
      if(op==='enable')return Response.json({session:'private'});
      if(op==='next')return new Promise((_,reject)=>opts.signal.addEventListener('abort',reject));
      return Response.json({});
    }
  });
  try {
    const listener=e.connect.fire('click',{isTrusted:true});
    await tick();h.ready();await tick();
    assert.equal(e.connection.dataset.state,'on');
    tool.session.lost();
    assert.equal(e.connection.dataset.state,'standby');
    assert.equal(e['connection-label'].textContent,messages.en.standby);
    assert.equal(e.connect.textContent,messages.en.disconnect);
    e.language.value='zh';e.language.fire('change');
    assert.equal(e['connection-label'].textContent,'Codex 语音待命中');
    assert.equal(h.calls,1);
    await e.connect.fire('click',{isTrusted:true});await listener;
    assert.equal(e['connection-label'].textContent,messages.zh.off);
    assert.equal(h.sent.length,0);
  } finally {tool.dispose();}
});

test('desktop listener only reports played after the local tail has gone quiet',async t=>{
  const doc=fakeDocument(),h=harness(),finished=[];
  const output=streamOutput();
  class Context {
    constructor(){return Object.assign(output,{async resume(){},async close(){}});}
  }
  const tool=mount(doc,{mock:true,desktop:true,token:'local'},{
    Context,streamPlayer:fakeStreamPlayer,signal:h.session.signal,peerFactory:h.session.peerFactory,
    notificationFetch:async(url,opts)=>{
      if(url==='/api/notifications')return Response.json({items:[]});
      const body=JSON.parse(opts.body);
      if(body.op==='enable')return Response.json({session:'fake'});
      if(body.op==='next'){
        if(!finished.length)return Response.json({id:'one',text:input.text,expires:Date.now()+5000});
        return new Promise((_,reject)=>opts.signal.addEventListener('abort',reject));
      }
      if(body.op==='finish')finished.push(body.result);
      return Response.json({});
    }
  });
  try {
    t.mock.timers.enable({apis:['setTimeout']});
    const listening=doc.elements.connect.fire('click',{isTrusted:true});
    await new Promise(resolve=>setImmediate(resolve));
    h.ready();
    await new Promise(resolve=>setImmediate(resolve));
    h.done();
    output.currentTime=0.8;t.mock.timers.tick(800);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(finished,[]);
    assert.equal(output.ended,0);
    output.silent=true;
    output.currentTime=1.6;t.mock.timers.tick(800);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(finished,['played']);
    assert.equal(h.sent.length,1);
    assert.equal(output.ended,1);
    await doc.elements.connect.fire('click',{isTrusted:true});
    await listening;
  } finally {tool.dispose();}
});

test('a stale CLI job cannot start billable speech after a delayed handshake',async()=>{
  const h=harness({persistent:true});
  try {
    const result=h.session.speak(input,streamOutput(),Date.now()-1);
    await tick();h.ready();
    assert.equal(await result,false);
    assert.equal(h.sent.length,0);
    assert.equal(h.closed,1);
  } finally {h.session.stop();}
});

test('development Save persists only the profile and a later page signals without an API key',async()=>{
  const storage = new Map();
  const browser = {localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    crypto:{getRandomValues:bytes=>bytes.fill(41)}};
  const mode={keychain:true,webKeychain:true,saved:false,mock:false,desktop:false,token:'fake'};
  const requests=[];
  const doc=fakeDocument(),profile=browserProfile(browser);
  assert.deepEqual(profile.headers(),{});
  const notificationFetch=async(url,opts)=>{
    requests.push({url,...opts});
    if(url==='/api/key')return Response.json({saved:!JSON.parse(opts.body).clear});
    assert.equal(url,'/api/call');
    return Response.json({sdp:'v=0\r\nFAKE-ANSWER'});
  };
  const first=mount(doc,mode,{profile,notificationFetch,languages:['en']});
  doc.elements['api-key'].value=input.apiKey;
  await doc.elements.save.fire('click',{isTrusted:false});
  assert.equal(requests.length,0);assert.equal(storage.size,0);
  await doc.elements.save.fire('click',{isTrusted:true});
  assert.equal(requests[0].url,'/api/key');
  assert.equal(doc.elements['api-key'].value,'');
  assert.equal(doc.elements['api-key'].placeholder,messages.en.stored);
  assert.deepEqual([...storage.values()],['29'.repeat(32)]);
  first.dispose();
  const h=harness(), second=fakeDocument();
  const next=mount(second,{...mode,saved:true},{streamPlayer:fakeStreamPlayer,profile:browserProfile(browser),notificationFetch,
    peerFactory:h.session.peerFactory,recorderFactory:h.session.recorderFactory});
  try {
    assert.equal(second.elements.speak.disabled,false);
    assert.equal(second.elements['api-key'].value,'');
    assert.equal(requests.length,1);
    await next.session.start({useKeychain:true,voice:'cedar',text:'mock'});
    assert.equal(requests[1].url,'/api/call');
    assert.deepEqual(JSON.parse(requests[1].body),{voice:'cedar',sdp:'v=0\r\nFAKE-OFFER'});
    next.session.stop();
    await second.elements.clear.fire('click',{isTrusted:true});
    assert.deepEqual(JSON.parse(requests[2].body),{clear:true});
    assert.equal(second.elements.speak.disabled,true);
    for(const req of requests)assert.equal(req.headers['X-Voice-Profile'],'29'.repeat(32));
  } finally { next.dispose(); }
});

test('blocked browser storage does not claim the key was saved',async()=>{
  const doc=fakeDocument(), e=doc.elements;
  const profile=browserProfile({get localStorage(){throw new Error('blocked');}});
  assert.deepEqual(profile.headers(),{});
  let requests=0;
  const app=mount(doc,{keychain:true,webKeychain:true,mock:false,token:'fake'},
    {profile,notificationFetch:async()=>{requests++;},languages:['en']});
  try {
    e['api-key'].value=input.apiKey;
    await e.save.fire('click',{isTrusted:true});
    assert.equal(requests,0);
    assert.equal(e.toast.hidden,false);assert.equal(e['toast-message'].textContent,messages.en.storage);
    assert.equal(e.clear.hidden,true);
    assert.equal(e.speak.disabled,true);
  } finally {app.dispose();}
});

test('failed Keychain writes show a redacted message and editing clears it',async()=>{
  const doc=fakeDocument(),e=doc.elements;
  const app=mount(doc,{keychain:true,webKeychain:true,mock:false,token:'fake'},
    {profile:{headers:()=>({'X-Voice-Profile':'1'.repeat(64)})},languages:['en'],
      notificationFetch:async()=>Response.json({code:'keychain',private:input.apiKey},{status:503})});
  try {
    e['api-key'].value=input.apiKey;
    e['api-key'].fire('input');
    await e.save.fire('click',{isTrusted:true});
    assert.equal(e.toast.hidden,false);
    assert.equal(e.toast.failed,true);
    assert.equal(e['toast-message'].textContent,messages.en.keychain);
    assert.equal(e.speak.disabled,true);
    e['api-key'].fire('input');
    assert.equal(e.toast.hidden,true);
    assert.equal(e['toast-message'].textContent,'');
  } finally { app.dispose(); }
});

test('Save verifies once before enabling speech, rejects a bad replacement and dismisses the latest toast',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const doc=fakeDocument(),e=doc.elements;
  let finish,checks=0;
  const app=mount(doc,{keychain:true,mock:false,desktop:true,token:'local',saved:false},{
    languages:['zh'],
    notificationFetch:async url=>{
      if(url==='/api/notifications')return Response.json({items:[]});
      assert.equal(url,'/api/key');checks++;
      return new Promise(resolve=>finish=resolve);
    }
  });
  const type=value=>{e['api-key'].value=value;e['api-key'].fire('input');};
  const save=()=>e.save.fire('click',{isTrusted:true});
  try {
    assert.equal(e.speak.disabled,true);assert.equal(e.connect.disabled,true);
    type('bad value');await save();
    assert.equal(checks,0);assert.equal(e.toast.failed,true);
    assert.equal(e['toast-message'].textContent,messages.zh.invalid);
    type(input.apiKey);
    const pending=save();await save();
    assert.equal(checks,1);assert.equal(e.save.textContent,messages.zh.checking);
    assert.equal(e.speak.disabled,true);assert.equal(e.connect.disabled,true);
    finish(Response.json({saved:true}));await pending;
    assert.equal(e.speak.disabled,false);assert.equal(e.connect.disabled,false);
    assert.equal(e.toast.failed,false);assert.equal(e['toast-message'].textContent,messages.zh.verified);
    t.mock.timers.tick(1999);assert.equal(e.toast.hidden,false);
    t.mock.timers.tick(1);assert.equal(e.toast.hidden,true);
    type('wrong');const rejected=save();
    finish(Response.json({code:'verification_failed',detail:input.apiKey},{status:401}));await rejected;
    assert.equal(e['toast-message'].textContent,messages.zh.auth);
    assert.equal(e.toast.failed,true);assert.equal(e.speak.disabled,true);assert.equal(e.connect.disabled,true);
    t.mock.timers.tick(2000);assert.equal(e.toast.hidden,true);
    type('');assert.equal(e['api-key'].placeholder,messages.zh.stored);
    assert.equal(e.speak.disabled,false);assert.equal(e.connect.disabled,false);
  } finally {app.dispose();}
});

test('mock mode never verifies a real key and gives demo-only feedback',async()=>{
  const doc=fakeDocument(),e=doc.elements;
  const app=mount(doc,{mock:true,desktop:false,token:'fake'},{languages:['en'],
    notificationFetch:async()=>assert.fail('mock must stay offline')});
  try {
    e['api-key'].value=input.apiKey;e['api-key'].fire('input');
    await e.save.fire('click',{isTrusted:true});
    assert.equal(e['toast-message'].textContent,messages.en.demoSaved);
    assert.equal(e['api-key'].placeholder,messages.en.session);
  } finally {app.dispose();}
});

test('a silent remote stream never claims playback even after a server started event',async()=>{
  const h=harness({persistent:true});
  const player=fakeStreamPlayer();
  h.session.streamPlayer=()=>player;
  await h.session.start(input, PreviewContext);
  const context=h.session.turn.context;
  context.silent=true;
  assert.equal(player.playing,true);
  assert.equal(player.srcObject,h.session.stream);
  assert.equal(player.muted,true);
  h.ready();
  h.event({type:'output_audio_buffer.started'});
  assert.equal(h.session.phase,'generating');
  h.done();await tick();
  assert.equal(h.states.at(-1).code,'silent');
  assert.equal(h.states.some(state=>state.phase==='playing'),false);
  assert.equal(player.playing,false);assert.equal(player.srcObject,null);
  assert.equal(context.state,'closed');assert.equal(h.calls,1);
  assert.equal(h.sent.length,1);assert.equal(h.closed,1);
});

test('streamed desktop previews reuse a peer with CLI speech and release only their own audio resources',async()=>{
  const h=harness({persistent:true}),cli=streamOutput();
  let players=0;
  h.session.streamPlayer=()=>{players++;return fakeStreamPlayer();};
  try {
    const connect=h.session.connect(input);await tick();h.ready();await connect;
    for(let i=0;i<2;i++){
      await h.session.start(input,PreviewContext);
      const context=h.session.turn.context;
      assert.equal(context.started,1);
      h.done();await tick();
      assert.equal(context.state,'closed');assert.equal(h.session.phase,'connected');
      const speak=h.session.speak(input,cli);h.done();assert.equal(await speak,true);
      assert.equal(cli.state,'running');
    }
    assert.equal(h.calls,1);assert.equal(players,1);assert.equal(h.sent.length,4);
    assert.equal(cli.started,2);assert.equal(cli.ended,2);
    assert.equal(h.played,0);
    await h.session.start({...input,voice:'sage'},PreviewContext);
    assert.equal(h.calls,2);assert.equal(h.closed,1);
    assert.equal(players,2);h.ready();assert.equal(h.sent.length,5);
  } finally {h.session.stop();}
});
