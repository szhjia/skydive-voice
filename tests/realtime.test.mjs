import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceSession,VoiceError,validate,responseEvent,signalCall,messageFor,waitForIce,MODEL,VOICES} from '../realtime.mjs';
import {mount} from '../app.js';

const input={apiKey:'offline-test-only',text:'任务已完成。',voice:'marin'};
const tick=()=>new Promise(r=>setTimeout(r,12));

function harness({blocked=false, signal, timeoutMs=1000}={}){
  const states=[],sent=[],revoked=[];let calls=0,closed=0,played=0,stopTrack=0;
  let recorder,pc,dc;
  const session=new VoiceSession({timeoutMs,drainMs:0,onState:s=>states.push(s),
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
  const ids=['alert-row','alert-text','test-alert','mode','language','intro','key-label','save','clear','voice-label','sample','api-key','voice','speak','save-clip','status','error','notification-text'];
  const elements=Object.fromEntries(ids.map(id=>[id,{value:'',disabled:false,hidden:false,textContent:'',listeners:{},addEventListener(name,fn){this.listeners[name]=fn;},fire(name,event={}){return this.listeners[name]?.(event);}}]));
  elements.language.setAttribute=()=>{};
  elements.voice.append=()=>{};
  return {elements,documentElement:{},createElement:()=>({}),getElementById:id=>elements[id]};
}
test('UI load/input/select/Enter and synthetic clicks never trigger real transport; clear/dispose reset key',async()=>{
  const doc=fakeDocument();const h=harness();
  const tool=mount(doc,{mock:false,token:'fake-local-token'},{signal:h.session.signal,peerFactory:h.session.peerFactory,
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
  globalThis.RTCPeerConnection=class {};globalThis.MediaRecorder=class {};
  const h=harness(),doc=fakeDocument();let tool;
  try {
    tool=mount(doc,{mock:false,token:'fake-local-token'},{signal:h.session.signal,peerFactory:h.session.peerFactory,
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

import {messages, resolveLanguage} from '../i18n.mjs';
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
    assert.notEqual(t.sample,t.alert);
  }
});
test('desktop credentials remain native and only a direct click sends the fixed translated sample',async()=>{
  const prior=[globalThis.RTCPeerConnection,globalThis.MediaRecorder];
  globalThis.RTCPeerConnection=class {};globalThis.MediaRecorder=class {};
  const h=harness(),doc=fakeDocument(),e=doc.elements,posts=[];
  let call,tool;
  try {
    tool=mount(doc,{keychain:true,saved:true,desktop:true,mock:false,token:'local'},{
      drainMs:0,languages:['ja-JP'],signal:async args=>{call=args;return 'v=0\r\nFAKE';},
      peerFactory:h.session.peerFactory,recorderFactory:h.session.recorderFactory,
      audioFactory:h.session.audioFactory,urls:h.session.urls,
      notificationFetch:async(url,opts)=>{
        if(url==='/api/notifications')return Response.json({items:[]});
        posts.push([url,JSON.parse(opts.body)]);
        return Response.json({saved:!JSON.parse(opts.body).clear});
      }
    });
    assert.equal(e.language.value,'ja');
    assert.equal(e['api-key'].value,'');
    assert.equal(e.speak.disabled,false);
    e.language.value='ko';e.language.fire('change');
    e.voice.value='ash';e.voice.fire('change');
    e.speak.fire('click',{isTrusted:false});assert.equal(call,undefined);
    e.speak.fire('click',{isTrusted:true});await tick();h.ready();
    assert.equal(call.apiKey,undefined);
    assert.equal(call.voice,'ash');
    assert.equal(h.sent[0].response.input[0].content[0].text,messages.ko.sample);
    h.done();await tick();tool.session.audio.onended();
    assert.equal(e['alert-row'].hidden,false);
    assert.equal(e['save-clip'].hidden,true);
    await e['save-clip'].fire('click',{isTrusted:true});
    assert.equal(posts.length,0);
    e['test-alert'].fire('click',{isTrusted:true});await tick();h.ready();
    assert.equal(h.sent[1].response.input[0].content[0].text,messages.ko.alert);
    h.done();await tick();tool.session.audio.onended();
    assert.equal(e['save-clip'].hidden,false);
    await e.clear.fire('click',{isTrusted:true});
    assert.equal(e.speak.disabled,true);
    e['api-key'].value=input.apiKey;e['api-key'].fire('input');
    await e.save.fire('click',{isTrusted:false});assert.equal(posts.length,1);
    await e.save.fire('click',{isTrusted:true});
    assert.deepEqual(posts,[['/api/key',{clear:true}],['/api/key',{apiKey:input.apiKey}]]);
    assert.equal(e['api-key'].value,'');assert.equal(e.speak.disabled,false);
  } finally {tool?.dispose();[globalThis.RTCPeerConnection,globalThis.MediaRecorder]=prior;}
});
