// Offline browser integration fixture. Replace mock.mjs only in a temporary
// --mock server. Two local peers exercise an actual remote audio track.
import {waitForIce} from './realtime.mjs';

// Two peers in this browser share a host. Keep their candidate exchange on
// loopback instead of relying on the machine resolving its own mDNS names.
function localDescription(sdp) {
  return sdp.replace(/^(a=candidate:\S+ \d+ \S+ \d+ )\S+\.local(?= \d+ typ host\b)/gm,
    (_, prefix) => prefix + '127.0.0.1');
}

export function createMock() {
  let sender, context;
  return {
    peerFactory() {
      const receiver = new RTCPeerConnection({iceServers:[]});
      sender = new RTCPeerConnection({iceServers:[]});
      context = new AudioContext();
      const remote = sender, source = context;
      const close = receiver.close.bind(receiver);
      receiver.close = () => { close(); remote.close(); source.close(); };
      return receiver;
    },
    async signal({sdp, signal}) {
      const peer = sender;
      await context.resume();
      const source = context.createOscillator(), gain = context.createGain();
      const destination = context.createMediaStreamDestination();
      source.frequency.value = 523;
      gain.gain.value = 0;
      source.connect(gain).connect(destination);
      source.start();
      peer.addTrack(destination.stream.getAudioTracks()[0], destination.stream);
      peer.ondatachannel = ({channel}) => {
        const send = message => {
          if (channel.readyState === 'open') channel.send(JSON.stringify(message));
        };
        const ready = () => send({type:'session.created'});
        if (channel.readyState === 'open') ready();
        else channel.onopen = ready;
        channel.onmessage = event => {
          if (JSON.parse(event.data).type !== 'response.create') return;
          send({type:'output_audio_buffer.started'});
          gain.gain.value = 0.075;
          setTimeout(() => {
            gain.gain.value = 0;
            send({type:'response.done',response:{status:'completed'}});
            send({type:'output_audio_buffer.stopped'});
          },1200);
        };
      };
      await peer.setRemoteDescription({type:'offer',sdp:localDescription(sdp)});
      await peer.setLocalDescription(await peer.createAnswer());
      await waitForIce(peer,signal);
      return localDescription(peer.localDescription.sdp);
    }
  };
}
