import test from 'node:test';
import assert from 'node:assert/strict';
import {startWindowDrag} from '../../src/frontend/app.js';

test('drag only starts on a trusted single left click outside controls', () => {
  let drags = 0, prevented = 0;
  const handler = {postMessage(message) { assert.equal(message, null); drags++; }};
  const event = {button:0, detail:1, isTrusted:true, preventDefault() { prevented++; },
    target:{closest:() => null}};
  for (const selector of ['button','label','input','select','option','.picker','dialog','#notification-text','#toast']) {
    const target = {closest:list => list.split(', ').includes(selector)};
    startWindowDrag({...event, target}, handler);
  }
  for (const change of [{isTrusted:false}, {detail:2}, {button:1}, {button:2}]) {
    startWindowDrag({...event, ...change}, handler);
  }
  startWindowDrag(event, undefined);
  assert.deepEqual([drags, prevented], [0, 0]);
  startWindowDrag(event, handler);
  assert.deepEqual([drags, prevented], [1, 1]);
});

import {alternatives, placement} from '../../src/frontend/pickers.mjs';

test('each menu offers only the remaining values in the original order', () => {
  for (const values of [['en','zh','ja','ko'],['marin','cedar','alloy','sage']]) {
    const options = values.map(value => ({value}));
    for (const value of values) {
      assert.deepEqual(alternatives({options, value}).map(o => o.value), values.filter(v => v !== value));
    }
  }
});

test('menus fit the space around the trigger and avoid the overlaid title bar', () => {
  assert.deepEqual(placement({top:216,bottom:256},376,32,9), {up:true,maxHeight:172});
  assert.deepEqual(placement({top:280,bottom:320},436,32,9), {up:true,maxHeight:236});
  assert.deepEqual(placement({top:48,bottom:80},526,32,3), {up:false,maxHeight:298});
  assert.deepEqual(placement({top:290,bottom:330},526,32,9), {up:false,maxHeight:184});
  assert.deepEqual(placement({top:355,bottom:395},526,32,9), {up:true,maxHeight:298});
});
