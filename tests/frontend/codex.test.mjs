import test from 'node:test';
import assert from 'node:assert/strict';
import {bindCodexSetup} from '../../src/frontend/app.js';
import {codexSetup} from '../../src/frontend/i18n.mjs';

const cli='/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice';

test('each locale proposes manual AGENTS.md setup with the same local speech contract',()=>{
  const prompts=new Set();
  for(const lang of ['en','zh','ja','ko']){
    const setup=codexSetup(lang);
    assert.deepEqual(Object.keys(setup).sort(),Object.keys(codexSetup('en')).sort());
    for(const value of Object.values(setup))assert.ok(value.trim());
    for(const value of ['AGENTS.md','Skydive Voice',cli,'status','speech','enabled','speak',
      '15','OpenAI',setup.timing,setup.summary,setup.requires,setup.privacy]){
      assert.ok(setup.promptText.includes(value),value);
    }
    assert.equal(setup.promptText.split(cli).length,2);
    assert.doesNotMatch(setup.promptText,/hooks?\.json|\/hooks|Stop|notify|last_assistant_message|transcript_path|\$HOME|~\/\.codex|--runtime-dir|--mock|\/Users\//);
    prompts.add(setup.promptText);
  }
  assert.equal(prompts.size,4);
  assert.deepEqual(codexSetup('unknown'),codexSetup('en'));
  assert.match(codexSetup('zh').promptText,/重连时可能向 OpenAI 发送 API 密钥/);
  assert.match(codexSetup('zh').promptText,/不重试/);
  assert.match(codexSetup('zh').promptText,/亲自发起首次真实任务/);
});

test('changing language refreshes the entire preview and what gets copied',async()=>{
  const writes=[];
  const {ui,nodes:n}=setupUI({writeText:async value=>writes.push(value)});
  try {
    n['codex-setup'].click();
    ui.translate('ja');
    const ja=codexSetup('ja');
    assert.equal(n['codex-title'].textContent,ja.configure);
    assert.equal(n['codex-privacy'].textContent,ja.privacy);
    assert.equal(n['prompt-panel'].textContent,ja.promptText);
    await n['codex-copy'].click();
    assert.deepEqual(writes,[ja.promptText]);
  } finally {ui.dispose();}
});

function setupUI(clipboard) {
  const ids=['codex-setup','codex-dialog','codex-title','codex-guide','codex-privacy',
    'prompt-panel','codex-copy','codex-close','codex-feedback'];
  const nodes=Object.fromEntries(ids.map(id=>[id,{
    listeners:{},setAttribute(name,value){this[name]=value;},
    addEventListener(name,fn){this.listeners[name]=fn;},
    click(){return this.listeners.click({isTrusted:true});},
    showModal(){this.open=true;},close(){this.open=false;this.listeners.close();},focus(){this.focused=true;}
  }]));
  const selected=[];
  const ui=bindCodexSetup({
    getElementById:id=>nodes[id],defaultView:{navigator:{clipboard}},
    getSelection:()=>({selectAllChildren:element=>selected.push(element.textContent)})
  },{dismissToast(){}});
  ui.translate('zh');
  return {ui,nodes,selected};
}

test('opening the preview does not copy, and copy feedback expires after two seconds',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const writes=[];
  const {ui,nodes:n}=setupUI({writeText:async value=>writes.push(value)});
  const zh=codexSetup('zh');
  try {
    await n['codex-copy'].click();
    n['codex-setup'].click();
    assert.equal(n['codex-dialog'].open,true);
    assert.equal(n['codex-guide'].textContent,zh.guide);
    assert.equal(n['codex-privacy'].textContent,zh.privacy);
    assert.equal(n['prompt-panel'].textContent,zh.promptText);
    assert.equal(n['codex-copy'].textContent,'复制提示词');
    assert.deepEqual(writes,[]);
    await n['codex-copy'].click();
    assert.deepEqual(writes,[zh.promptText]);
    assert.equal(n['codex-feedback'].textContent,zh.copied);
    t.mock.timers.tick(1999);
    assert.equal(n['codex-feedback'].hidden,false);
    t.mock.timers.tick(1);
    assert.equal(n['codex-feedback'].hidden,true);
    n['prompt-panel'].scrollTop=60;
    n['codex-close'].click();
    assert.equal(n['codex-dialog'].open,false);
    n['codex-setup'].click();
    assert.equal(n['prompt-panel'].scrollTop,0);
    assert.equal(n['codex-feedback'].hidden,true);
  } finally {ui.dispose();}
});

test('late clipboard failures cannot select a new prompt or reopen a closed dialog',async()=>{
  let reject;
  const {ui,nodes:n,selected}=setupUI({writeText:()=>new Promise((_,fail)=>{reject=fail;})});
  try {
    n['codex-setup'].click();
    for(const action of [()=>ui.translate('ja'),()=>n['codex-close'].click()]){
      const pending=n['codex-copy'].click();
      action();
      reject(new Error('PRIVATE'));
      await pending;
      assert.deepEqual(selected,[]);
      assert.equal(n['codex-feedback'].hidden,true);
    }
    assert.equal(n['codex-dialog'].open,false);
  } finally {ui.dispose();}
});

test('duplicate clicks do not create duplicate writes',async()=>{
  let finish,calls=0;
  const {ui,nodes:n}=setupUI({writeText:()=>new Promise(resolve=>{calls++;finish=resolve;})});
  try {
    n['codex-setup'].click();
    const first=n['codex-copy'].click();
    await n['codex-copy'].click();
    finish();
    await first;
    assert.equal(calls,1);
  } finally {ui.dispose();}
});

test('missing or rejected clipboard offers the exact text for manual copy without claiming success',async()=>{
  for (const clipboard of [undefined,{writeText:async()=>{throw new Error('PRIVATE');}}]) {
    const {ui,nodes:n,selected}=setupUI(clipboard);
    try {
      n['codex-setup'].click();
      await n['codex-copy'].click();
      assert.equal(n['codex-dialog'].open,true);
      assert.equal(n['codex-feedback'].textContent,codexSetup('zh').manual);
      assert.equal(n['prompt-panel'].focused,true);
      assert.deepEqual(selected,[codexSetup('zh').promptText]);
    } finally {ui.dispose();}
  }
});
