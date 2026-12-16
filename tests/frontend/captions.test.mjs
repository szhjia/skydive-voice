import test from 'node:test';
import assert from 'node:assert/strict';
import {PlaybackCaption, bindCaptions} from '../../src/frontend/captions.mjs';
import {messages} from '../../src/frontend/i18n.mjs';

test('early transcript waits for sound, pauses freeze the clock and the drained tail catches up',()=>{
  const caption = new PlaybackCaption('request');
  caption.update('Build complete. All tests passed.');
  assert.equal(caption.frame(0,false,false),'');
  assert.equal(caption.frame(10,true,false).trim(),'Build');
  assert.equal(caption.frame(10.4,true,false).trim(),'Build complete.');
  assert.equal(caption.frame(15,false,false).trim(),'Build complete.');
  assert.equal(caption.frame(16,true,false).trim(),'Build complete.');
  assert.equal(caption.frame(16.1,false,true).trim(),'Build complete.');
  assert.equal(caption.frame(16.3,false,true),'Build complete. All tests passed.');
  assert.equal(caption.frame(16.5,true,true),'Build complete. All tests passed.');
});

test('deltas can extend words and final corrections replace the fallback without duplication',()=>{
  const caption = new PlaybackCaption('Different script');
  assert.equal(caption.frame(0,true,false).trim(),'Different');
  caption.update('Bui');
  assert.equal(caption.frame(.04,true,false),'Bui');
  caption.update('ld complete');
  assert.equal(caption.frame(.08,true,false).trim(),'Build');
  caption.update('Build completed.',true);
  caption.update('extra');
  assert.equal(caption.frame(.4,true,false),'Build completed.');
});

test('localized scripts and grapheme clusters remain intact without a transcript',()=>{
  for (const {sample} of Object.values(messages)) {
    const caption = new PlaybackCaption(sample);
    const first = caption.frame(0,true,false);
    assert.ok(first && sample.startsWith(first) && first !== sample);
    assert.equal(caption.frame(10,true,false),sample);
  }
  const caption = new PlaybackCaption('👩🏽‍💻你好');
  assert.equal(caption.frame(0,true,false),'👩🏽‍💻');
  assert.equal(caption.frame(.2,true,false),'👩🏽‍💻你');
});

test('late matching text does not rewind captions and punctuation delays the next sentence',()=>{
  const caption = new PlaybackCaption('Build complete. All tests passed.');
  caption.frame(0,true,false);
  assert.equal(caption.frame(.85,true,false).trim(),'Build complete.');
  caption.update('Bui');
  assert.equal(caption.frame(.9,true,false).trim(),'Build complete.');
  caption.update('ld complete. All tests passed.');
  assert.equal(caption.frame(1,true,false).trim(),'Build complete. All');
});

test('bars track measured level history, decay to silence and respect reduced motion',()=>{
  const line = {dataset:{},scrollWidth:600}, wave = {
    d:'idle',getAttribute(){return this.d;},setAttribute(name,value){this[name]=value;}
  };
  const motion = {matches:false};
  const ui = bindCaptions({defaultView:{matchMedia:()=>motion},getElementById:id=>id==='wave'?wave:line});
  ui.frame('<b>untrusted</b>',.01);
  assert.equal(line.textContent,'<b>untrusted</b>');
  assert.equal(line.scrollLeft,600);
  const low = wave.d;
  ui.frame('next',.6);
  assert.notEqual(low,wave.d);
  assert.match(wave.d,/v20$/);
  for(let i=0;i<6;i++)ui.frame('next',0);
  assert.equal(wave.d,'M2 11v2M6 11v2M10 11v2M14 11v2M18 11v2M22 11v2');
  motion.matches=true;
  ui.frame('last',.6);
  assert.equal(wave.d,'idle');
  assert.equal(line.textContent,'last');
  ui.reset('greeting');
  assert.equal(line.dataset.active,'false');
  assert.equal(line.textContent,'greeting');
});
