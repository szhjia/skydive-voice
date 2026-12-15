// Entirely in-browser mock. No fetch, RTCPeerConnection, microphone or API.
import {VoiceError} from './realtime.mjs';
export function createMock(scenario = () => 'success', audioContextFactory = () => new AudioContext()) {

  return {
    signal:async()=>{
      const s=scenario();
      if(['401','403'].includes(s))throw new VoiceError(s);
      if(s==='quota')throw new VoiceError('insufficient_quota');
      if(s==='network')throw new VoiceError('network');
      return 'v=0\r\nMOCK-OFFLINE-ANSWER';
    },
    peerFactory:()=>{
      let context, oscillator, gain, dc;
      const peer={localDescription:null,connectionState:'new',iceGatheringState:'complete',
        addTransceiver(){},createOffer:async()=>({type:'offer',sdp:'v=0\r\nMOCK-OFFLINE-OFFER'}),
        setLocalDescription:async function(x){this.localDescription=x;},
        createDataChannel:()=>{
          dc={readyState:'connecting',close(){dc.readyState='closed';},send:()=>{
            gain.gain.value=0.09;
            setTimeout(()=>{
              if(dc.readyState!=='open')return;
              const emit=x=>dc.onmessage?.({data:JSON.stringify(x)});
              if(scenario()==='event-error')return emit({type:'error',error:{message:'MOCK private detail'}});
              emit({type:'output_audio_buffer.started'});
              emit({type:'response.output_audio_transcript.delta',delta:'[离线提示音，不是真实语音]'});
              setTimeout(()=>{
                if(dc.readyState!=='open')return;
                gain.gain.value=0;
                emit({type:'response.done',response:{status:scenario()==='incomplete'?'incomplete':'completed'}});
                emit({type:'output_audio_buffer.stopped'});
              },400);
            },10);
          }};
          return dc;
        },
        setRemoteDescription:async()=>{
          context=audioContextFactory();
          await context.resume();
          if(dc.readyState==='closed'){await context.close();return;}
          const destination=context.createMediaStreamDestination();
          oscillator=context.createOscillator();
          gain=context.createGain();gain.gain.value=0;
          oscillator.frequency.value=440;oscillator.connect(gain);gain.connect(destination);
          peer.ontrack?.({streams:[destination.stream]});oscillator.start();
          dc.readyState='open';dc.onopen?.();
          dc.onmessage?.({data:JSON.stringify({type:'session.created'})});
        },
        close(){try{oscillator?.stop();}catch{}context?.close().catch(()=>{});dc?.close();}
      };return peer;
    }
  };
}
