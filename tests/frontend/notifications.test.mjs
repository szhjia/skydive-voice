import test from 'node:test';
import assert from 'node:assert/strict';
import {pcmToWav,saveClip,bindNotifications} from '../../src/frontend/notifications.mjs';

const buffer=()=>({length:4800,sampleRate:48000,duration:0.1,numberOfChannels:2,
  getChannelData:()=>Float32Array.from({length:4800},(_,i)=>i%2?0.2:-0.2)});
test('cache conversion downmixes/resamples to bounded canonical WAV without text/Key',async()=>{
  const wav=pcmToWav(buffer()),bytes=await wav.arrayBuffer(),v=new DataView(bytes);
  assert.equal(wav.type,'audio/wav');assert.equal(wav.size,4844);
  assert.equal(v.getUint16(22,true),1);assert.equal(v.getUint32(24,true),24000);assert.equal(v.getUint16(34,true),16);
  assert.throws(()=>pcmToWav({...buffer(),duration:31}));
});
test('saving existing audio only uploads WAV to authenticated local cache route',async()=>{
  let closed=0,requests=[];
  class Context {async decodeAudioData(){return buffer();}async close(){closed++;}}
  await saveClip(new Blob(['fake audio']),'fake-local-token',async(url,options)=>{
    requests.push({url,options});return new Response('{}');
  },Context);
  assert.equal(closed,1);assert.equal(requests.length,1);assert.equal(requests[0].url,'/api/clip');
  assert.equal(requests[0].options.headers['X-Local-Token'],'fake-local-token');
  assert.equal(requests[0].options.body.type,'audio/wav');
  assert.ok(!('apiKey' in requests[0].options));
});
test('decode failure closes context and does not upload or synthesize',async()=>{
  let closed=0,requests=0;
  class Context {async decodeAudioData(){throw new Error('fake decode');}async close(){closed++;}}
  await assert.rejects(saveClip(new Blob(['bad']),'fake',async()=>{requests++;},Context));
  assert.equal(closed,1);assert.equal(requests,0);
});
function documentStub(){
  const ids=['notification-text'];
  const nodes=Object.fromEntries(ids.map(id=>[id,{hidden:true,disabled:false,textContent:'',value:'original',
    listeners:{},addEventListener(t,f){this.listeners[t]=f;},dispatchEvent(e){this.listeners[e.type]?.(e);}}]));
  return {getElementById:id=>nodes[id],nodes};
}
test('an outage reports once until recovery and leaves displayed notifications intact',async()=>{
  const doc=documentStub();
  let failures=0,offline=false;
  const panel=bindNotifications(doc,{desktop:true,token:'fake'},()=>{failures++;},async()=>{
    if(offline)throw new Error('local');
    return Response.json({items:[{text:'Existing message'}]});
  });
  try {
    await new Promise(resolve=>setTimeout(resolve,0));
    offline=true;
    await panel.poll();await panel.poll();
    assert.equal(failures,1);
    assert.equal(doc.nodes['notification-text'].textContent,'Existing message');
    offline=false;await panel.poll();
    offline=true;await panel.poll();assert.equal(failures,2);
  } finally {panel.dispose();}
});
test('CLI inbox polling renders text safely and never reads Key or triggers synthesis',async()=>{
  const doc=documentStub(),requests=[];let polled=0;
  const content='<img src=x onerror=alert(1)> 任务已完成。';
  const panel=bindNotifications(doc,{desktop:true,token:'fake-local-token'}, ()=> 'offline',async(url,options)=>{
    requests.push(url);assert.equal(options.headers['X-Local-Token'],'fake-local-token');
    return new Response(JSON.stringify({items:polled++?[]:[{id:1,text:content}]}));
  });
  try {
    await new Promise(r=>setTimeout(r,0));
    assert.equal(doc.nodes['notification-text'].textContent,content);
    assert.equal(doc.nodes['notification-text'].hidden,false);
    assert.equal(doc.getElementById('load-notification'),undefined);
    assert.deepEqual(requests,['/api/notifications']);
  }finally{panel.dispose();}
});
test('multiple queued notifications are all displayed; inbox remains display only',async()=>{
  const doc=documentStub();let count=0;
  const panel=bindNotifications(doc,{desktop:true,token:'fake'}, ()=> 'offline',async()=>
    new Response(JSON.stringify({items:count++?[]:[{text:'first'},{text:'second'}]})));
  try {
    await new Promise(r=>setTimeout(r,0));
    assert.equal(doc.nodes['notification-text'].textContent,'first\n\nsecond');
    assert.equal(doc.getElementById('text'), undefined);
  }finally{panel.dispose();}
});
