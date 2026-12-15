// This module never imports signaling or receives the API Key.
export function pcmToWav(buffer) {
  if(!buffer.length || buffer.duration>30 || buffer.numberOfChannels<1)throw new Error('clip_length');
  const rate=24000,length=Math.floor(buffer.length*rate/buffer.sampleRate);
  if(length<1 || length>720000)throw new Error('clip_length');
  const bytes=new ArrayBuffer(44+length*2),view=new DataView(bytes);
  const ascii=(offset,s)=>[...s].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
  ascii(0,'RIFF');view.setUint32(4,36+length*2,true);ascii(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  ascii(36,'data');view.setUint32(40,length*2,true);
  const channels=Array.from({length:buffer.numberOfChannels},(_,n)=>buffer.getChannelData(n));
  for(let i=0;i<length;i++){
    const at=i*buffer.sampleRate/rate,low=Math.floor(at),high=Math.min(low+1,buffer.length-1),part=at-low;
    let sample=0;for(const channel of channels)sample+=channel[low]*(1-part)+channel[high]*part;
    sample=Math.max(-1,Math.min(1,sample/channels.length));
    view.setInt16(44+i*2,Math.round(sample*(sample<0?32768:32767)),true);
  }
  return new Blob([bytes],{type:'audio/wav'});
}

export async function saveClip(blob, token, fetchImpl=fetch, Context=AudioContext) {
  const context=new Context();
  let wav;
  try {wav=pcmToWav(await context.decodeAudioData(await blob.arrayBuffer()));}
  finally {await context.close();}
  const result=await fetchImpl('/api/clip',{method:'POST',headers:{'Content-Type':'audio/wav','X-Local-Token':token},
    body:wav,credentials:'omit',cache:'no-store',redirect:'error'});
  if(!result.ok)throw new Error('cache_save');
}

export function bindNotifications(doc, {token, desktop}, unavailable, fetchImpl=fetch) {
  if (!desktop) return {dispose() {}};
  const output = doc.getElementById('notification-text');
  let active = true, polling = false, offline = false, inbox = [];
  async function poll() {
    if (!active || polling) return;
    polling = true;
    try {
      const response = await fetchImpl('/api/notifications', {
        headers: {'X-Local-Token':token}, credentials:'omit', cache:'no-store', redirect:'error'
      });
      if (!response.ok) throw new Error();
      const {items} = await response.json();
      if (!active) return;
      inbox = inbox.concat(items.map(item => item.text).filter(text => typeof text === 'string')).slice(-10);
      output.textContent = inbox.join('\n\n');
      output.hidden = !inbox.length;
      offline = false;
    } catch {
      if (active && !offline) {
        offline = true;
        unavailable();
      }
    } finally {
      polling = false;
    }
  }
  const timer = setInterval(poll, 1000);
  poll();
  return {poll, dispose() { active = false; clearInterval(timer); }};
}

// Long-poll the authenticated loopback service only while CLI speech is enabled.
// Completing a job is a separate operation: a lost reply must never re-speak it.
export function liveClient(token, request = fetch) {
  async function post(data, signal) {
    const response = await request('/api/live', {
      method:'POST', headers:{'Content-Type':'application/json','X-Local-Token':token},
      body:JSON.stringify(data), signal, credentials:'omit', cache:'no-store', redirect:'error'
    });
    if (!response.ok) throw new Error('local');
    return response.json();
  }
  return {
    async open() {
      const {session} = await post({op:'enable'});
      if (!session) throw new Error('local');
      const controller = new AbortController();
      const {signal} = controller;
      return {
        async listen(speak) {
          while (!signal.aborted) {
            const job = await post({op:'next',session},signal);
            if (signal.aborted) return;
            if (job.closed) throw new Error('closed');
            if (!job.id) continue;
            const result = Date.now() < job.expires ? await speak(job.text, job.expires) : 'failed';
            if (!signal.aborted) await post({op:'finish',session,id:job.id,result},signal);
          }
        },
        close() {
          controller.abort();
          post({op:'disable',session}).catch(() => {});
        }
      };
    }
  };
}
