import {createLeaderboard} from './leaderboard.js';
import {createViews,createDmd} from './views.js';
import {prepareRenderer,configureRenderer,startTable} from './renderer.js';
import {partyChooserScript} from './party-chooser.js';
import {createMusic,wrapPresentsMusicScript} from './music.js';
const actions = [
  ['left','Left flipper','ShiftLeft'],['right','Right flipper','ShiftRight'],
  ['launch','Launch','Enter'],['start','Start','Digit1'],
  ['nudgeLeft','Nudge left','KeyZ'],['nudgeCenter','Nudge forward','KeyX'],['nudgeRight','Nudge right','Slash'],
  ['action','Action','Space'],
];
const $ = id => document.getElementById(id);
const defaults = Object.fromEntries(actions.map(([id,,key])=>[id,key]));
let settings = {keys:{...defaults},latch:false,showTouch:true};
try {
  const saved=JSON.parse(localStorage.getItem('finni-controls-v1'));
  if(saved && !saved.keys?.action && saved.keys){
    // Upgrade existing controls without discarding custom bindings.
    const used=new Set(Object.values(saved.keys));
    if(saved.keys.nudgeCenter==='Space'){
      saved.keys.nudgeCenter=['KeyX','KeyC','KeyV','KeyN','KeyB','KeyM','KeyG','KeyH'].find(key=>!used.has(key));
      used.delete('Space');used.add(saved.keys.nudgeCenter);
    }
    saved.keys.action=['Space','KeyX','KeyC','KeyV','KeyB','KeyN','KeyM','KeyG'].find(key=>!used.has(key));
  }
  if(saved && actions.every(([id])=>typeof saved.keys?.[id]==='string') && new Set(Object.values(saved.keys)).size===actions.length) settings={...settings,...saved};
} catch {}
let listening=null, connected=false, engine=null, hasPlayed=false, replayVisible=false, enginePhase='Loading game';
const held=new Map(), physical=new Set(), pointers=new Map(), swipes=new Map();
const message=text=>$('message').textContent=text;
function save(){try{localStorage.setItem('finni-controls-v1',JSON.stringify(settings));}catch{message('Browser storage is unavailable. Settings apply for this session.');}}
function label(code){return code.replace(/^Key|^Digit/,'').replace('ShiftLeft','Left Shift').replace('ShiftRight','Right Shift').replace('Arrow','');}
function render(){
  $('bindings').replaceChildren();
  for(const [id,name] of actions){
    const row=document.createElement('div');row.className='binding';
    const text=document.createElement('span');text.textContent=name;
    const button=document.createElement('button');button.textContent=listening===id?'Press a key…':label(settings.keys[id]);
    button.classList.toggle('listening',listening===id);button.setAttribute('aria-label',`Change ${name}: ${label(settings.keys[id])}`);
    button.onclick=()=>{release();listening=id;message('Press a key to bind. Escape cancels.');render();};
    row.append(text,button);$('bindings').append(row);
  }
  $('latch').checked=settings.latch;$('showTouch').checked=settings.showTouch;$('touch').hidden=!settings.showTouch;
  $('flip-zones').hidden=!settings.showTouch;
  $('control-hint').textContent=`${label(settings.keys.start)} start · ${label(settings.keys.action)} action · Hold ${label(settings.keys.launch)}, then release to launch`;
}
function release(){held.clear();physical.clear();pointers.clear();swipes.clear();paint();send();}
function setAction(id,down,source){
  if(down&&($('initials-dialog').open||document.querySelector('.panel:popover-open')))return;
  // Start confirms the selected roster; it never adds a player during a game.
  if(id==='start'){
    if(down&&!$('waiting').hidden&&!$('play').disabled)$('play').click();
    return;
  }
  if(!connected)return;
  if(down&&!$('waiting').hidden)return;
  const sources=held.get(id)||new Set();
  if(settings.latch && ['left','right'].includes(id)){
    if(!down)return;
    if(sources.size)sources.clear();else sources.add(source);
  }else{if(down)sources.add(source);else sources.delete(source);}
  if(sources.size)held.set(id,sources);else held.delete(id);
  paint();send();
}
function paint(){document.querySelectorAll('[data-action]').forEach(b=>{const pressed=held.has(b.dataset.action);b.classList.toggle('pressed',pressed);b.setAttribute('aria-pressed',String(pressed));b.disabled=!connected;});}
function finishPointer(event,cancelled=false){
  swipes.delete(event.pointerId);
  const id=pointers.get(event.pointerId);
  if(!id)return;
  pointers.delete(event.pointerId);
  if(cancelled&&settings.latch&&['left','right'].includes(id)){
    held.delete(id);paint();send();
  }else setAction(id,false,`pointer:${event.pointerId}`);
}
window.addEventListener('pointerup',event=>finishPointer(event));
window.addEventListener('pointercancel',event=>finishPointer(event,true));
for(const [id,name] of actions){
  const button=document.createElement('button');button.textContent=name;button.dataset.action=id;button.disabled=true;
  // Cancelling contextmenu is too late to stop Android's long-press haptic.
  // Cancel the native touch gesture; pointer events still drive game input.
  for(const type of ['touchstart','touchend'])button.addEventListener(type,e=>e.preventDefault(),{passive:false});
  button.addEventListener('contextmenu',e=>e.preventDefault());
  button.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    e.preventDefault();
    try{button.setPointerCapture(e.pointerId);}catch{}
    pointers.set(e.pointerId,id);setAction(id,true,`pointer:${e.pointerId}`);
    if(['touch','pen'].includes(e.pointerType)&&button.parentElement===$('flip-zones')&&held.has(id)){
      swipes.set(e.pointerId,{x:e.clientX,y:e.clientY,nudged:false});
    }
  });
  button.addEventListener('pointermove',e=>{
    const swipe=swipes.get(e.pointerId);
    if(!swipe||swipe.nudged)return;
    const dx=e.clientX-swipe.x,dy=e.clientY-swipe.y;
    // Keep upward thumb movement on the flipper separate from forward nudges.
    if(Math.abs(dx)<24||Math.abs(dx)<=Math.abs(dy)*1.2)return;
    const action=dx<0?'nudgeLeft':'nudgeRight';
    swipe.nudged=true;
    const source=`swipe:${e.pointerId}`;
    setAction(action,true,source);
    setAction(action,false,source);
  });
  button.addEventListener('pointerup',event=>finishPointer(event));
  for(const type of ['pointercancel','lostpointercapture'])button.addEventListener(type,event=>finishPointer(event,true));
  button.addEventListener('keydown',e=>{if(['Enter','Space'].includes(e.code)){e.preventDefault();if(!e.repeat)setAction(id,true,'button');}});
  button.addEventListener('keyup',e=>{if(['Enter','Space'].includes(e.code)){e.preventDefault();setAction(id,false,'button');}});
  (id.startsWith('nudge')?$('nudges'):$('touch')).append(button);
}
const phoneLayout=matchMedia('(max-width:650px), (pointer:coarse) and (max-width:1024px)');
const phoneFullscreen=matchMedia('(pointer:coarse) and (max-width:1024px)');
let graphics='auto';
try{const saved=localStorage.getItem('finni-graphics-v1');if(['auto','performance','detailed'].includes(saved))graphics=saved;}catch{}
const automaticGraphicsKey='finni-automatic-graphics-v1';
let renderQuality=graphics,tablePrepared=false,renderedFrame=false;
if(graphics==='auto'){
  try{
    const saved=JSON.parse(sessionStorage.getItem(automaticGraphicsKey));
    if(['reduced','performance'].includes(saved?.quality)){
      renderQuality=saved.quality;
      if(['1','2','3','4'].includes(saved.players))$('player-count').value=saved.players;
    }
  }catch{}
}
$('graphics').value=graphics;
$('apply-graphics').onclick=()=>{
  release();
  try{localStorage.setItem('finni-graphics-v1',$('graphics').value);}catch{message('Browser storage is unavailable. Graphics could not be saved.');return;}
  try{sessionStorage.removeItem(automaticGraphicsKey);}catch{}
  location.reload();
};
function measureTableFps(){
  return new Promise(resolve=>{
    let started,frames=0;
    function reset(){started=undefined;frames=0;renderedFrame=false;}
    function finish(fps){
      document.removeEventListener('visibilitychange',reset);
      resolve(fps);
    }
    function sample(now){
      if(enginePhase!=='Checking graphics'||document.body.classList.contains('engine-error')){finish(null);return;}
      if(document.hidden)reset();
      else{
        started??=now;
        const elapsed=now-started;
        // Let the camera and static prerender settle before counting frames.
        if(elapsed>=600&&renderedFrame)frames++;
        if(elapsed>=2600){finish(frames*1000/(elapsed-600));return;}
      }
      renderedFrame=false;
      requestAnimationFrame(sample);
    }
    document.addEventListener('visibilitychange',reset);
    requestAnimationFrame(sample);
  });
}
function retryWithLowerGraphics(){
  try{
    sessionStorage.setItem(automaticGraphicsKey,JSON.stringify({
      quality:renderQuality==='reduced'?'performance':'reduced',
      players:$('player-count').value,
    }));
  }catch{return false;}
  enginePhase='Preparing a smoother graphics setting';
  $('loading').textContent=enginePhase+'…';
  location.reload();
  return true;
}
function placeFlippers(){
  release();
  const buttons=['left','right'].map(id=>document.querySelector(`[data-action=${id}]`));
  if(phoneLayout.matches)buttons.forEach(button=>$('flip-zones').append(button));
  else buttons.reverse().forEach(button=>$('touch').prepend(button));
  $('flip-zones').hidden=!settings.showTouch;
}
phoneLayout.addEventListener('change',placeFlippers);
window.addEventListener('resize',release);
window.addEventListener('keydown',e=>{
  if(listening){e.preventDefault();e.stopPropagation();if(e.repeat)return;
    if(e.code==='Escape'){listening=null;message('Binding cancelled.');render();return;}
    if(e.metaKey||e.ctrlKey||e.altKey||['MetaLeft','MetaRight','Tab','ControlLeft','ControlRight','AltLeft','AltRight'].includes(e.code)){message('Choose a key without Ctrl, Alt, Command, or Tab.');return;}
    const conflict=actions.find(([id])=>id!==listening&&settings.keys[id]===e.code);
    if(conflict){message(`Already used by ${conflict[1]}. Choose another key.`);return;}
    settings.keys[listening]=e.code;listening=null;save();message('Control saved.');render();return;
  }
  if(e.target.closest?.('button,input,select,summary')||document.querySelector('.panel:popover-open')||$('initials-dialog').open||e.ctrlKey||e.metaKey||e.altKey)return;
  const action=actions.find(([id])=>settings.keys[id]===e.code);if(!action)return;
  e.preventDefault();if(physical.has(e.code))return;physical.add(e.code);setAction(action[0],true,`key:${e.code}`);
});
window.addEventListener('keyup',e=>{if(!physical.delete(e.code))return;const action=actions.find(([id])=>settings.keys[id]===e.code);if(action){e.preventDefault();setAction(action[0],false,`key:${e.code}`);}});
// Button positions follow the browser's Standard Gamepad mapping.
const gamepadBindings=[
  ['left',[4,6]],['right',[5,7]],['launch',[0]],['action',[2]],
  ['nudgeLeft',[14]],['nudgeCenter',[12]],['nudgeRight',[15]],['start',[9]],
];
const gamepadPressed=new Map();
let gamepadFocusLost=false;
function releaseGamepad(index){
  if(!gamepadPressed.delete(index))return;
  let changed=false;
  for(const [id,sources] of held){
    if(!sources.delete(`gamepad:${index}`))continue;
    if(!sources.size)held.delete(id);
    changed=true;
  }
  if(changed){paint();send();}
}
function pollGamepads(){
  if(!document.hidden&&document.hasFocus()){
    let pads;
    try{pads=window.navigator.getGamepads();}
    catch{
      // A permissions policy can disable gamepad access in embedded players.
      for(const index of gamepadPressed.keys())releaseGamepad(index);
      return;
    }
    for(const index of gamepadPressed.keys()){
      if(!pads[index]?.connected||pads[index].mapping!=='standard')releaseGamepad(index);
    }
    for(const pad of pads){
      if(!pad?.connected||pad.mapping!=='standard')continue;
      const pressed=gamepadPressed.get(pad.index)||new Set();
      gamepadPressed.set(pad.index,pressed);
      for(const [id,buttons] of gamepadBindings){
        const down=buttons.some(index=>pad.buttons[index]?.pressed);
        if(down===pressed.has(id))continue;
        if(down)pressed.add(id);else pressed.delete(id);
        // The first sample after focus returns only records buttons already held.
        if(!down||!gamepadFocusLost)setAction(id,down,`gamepad:${pad.index}`);
      }
    }
    gamepadFocusLost=false;
  }
  requestAnimationFrame(pollGamepads);
}
function releaseOnFocusLoss(){
  gamepadFocusLost=true;
  release();
}
if(typeof window.navigator?.getGamepads==='function'){
  window.addEventListener('gamepaddisconnected',e=>releaseGamepad(e.gamepad.index));
  requestAnimationFrame(pollGamepads);
}
window.addEventListener('blur',releaseOnFocusLoss);
document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseOnFocusLoss();});
window.addEventListener('pagehide',releaseOnFocusLoss);
$('latch').onchange=e=>{release();settings.latch=e.target.checked;save();};
$('showTouch').onchange=e=>{release();settings.showTouch=e.target.checked;save();render();$('flip-zones').hidden=!settings.showTouch;};
$('reset').onclick=()=>{release();listening=null;settings={keys:{...defaults},latch:false,showTouch:true};save();render();message('Default controls restored.');};
$('release').onclick=release;
let toolbarTimer, screenMessageTimer, fullscreenPending=false;
function screenMessage(text){
  $('screen-message').textContent=text;$('screen-message').hidden=false;
  clearTimeout(screenMessageTimer);
  screenMessageTimer=setTimeout(()=>$('screen-message').hidden=true,7000);
}
function showToolbar(){
  document.body.classList.add('toolbar-visible');
  clearTimeout(toolbarTimer);
  toolbarTimer=setTimeout(()=>document.body.classList.remove('toolbar-visible'),1600);
}
function syncFullscreen(){
  release();
  const fullscreen=!!(document.fullscreenElement||document.webkitFullscreenElement);
  document.body.classList.toggle('fullscreen-play',fullscreen);
  $('fullscreen').setAttribute('aria-pressed',String(fullscreen));
  $('fullscreen').setAttribute('aria-label',fullscreen?'Exit full screen':'Enter full screen');
  $('fullscreen').title=fullscreen?'Exit full screen':'Full screen';
  if(fullscreen)$('screen-message').hidden=true;
  if(connected)$('canvas').focus({preventScroll:true});
  showToolbar();
}
async function setFullscreen(fullscreen){
  if(fullscreen===!!(document.fullscreenElement||document.webkitFullscreenElement))return;
  if(fullscreenPending)return;
  fullscreenPending=true;
  release();
  const target=document.documentElement;
  try{
    if(!fullscreen){
      const exit=document.exitFullscreen||document.webkitExitFullscreen;
      if(exit)await exit.call(document);
    }else{
      const enter=target.requestFullscreen||target.webkitRequestFullscreen;
      if(!enter){screenMessage('This browser does not support full screen for games.');return;}
      if(target.requestFullscreen)await enter.call(target,{navigationUI:'hide'});
      else await enter.call(target);
    }
    syncFullscreen();
  }catch{
    screenMessage(`Could not ${fullscreen?'enter':'exit'} full screen. Tap the full screen button to try again.`);
  }finally{fullscreenPending=false;}
}
$('fullscreen').onclick=()=>setFullscreen(!(document.fullscreenElement||document.webkitFullscreenElement));
document.addEventListener('fullscreenchange',syncFullscreen);
document.addEventListener('webkitfullscreenchange',syncFullscreen);
for(const type of ['fullscreenerror','webkitfullscreenerror'])document.addEventListener(type,()=>{
  fullscreenPending=false;
  screenMessage('Could not change full screen. Tap the full screen button to try again.');
});
window.addEventListener('pointermove',e=>{
  const atTop=document.body.classList.contains('portrait-rotated')?e.clientX>innerWidth-24:e.clientY<24;
  if(document.fullscreenElement&&atTop)showToolbar();
});
document.querySelector('.toolbar').addEventListener('pointerenter',showToolbar);
document.querySelector('.toolbar').addEventListener('focusin',showToolbar);
const nativeKeys=['LeftFlipperKey','RightFlipperKey','PlungerKey','StartGameKey','LeftTiltKey','CenterTiltKey','RightTiltKey','LockBarKey'];
const applied=new Set();
function evaluate(script){
  try{return engine?.ccall('vpinball_wasm_eval_script','number',['string'],[script]);}
  catch(error){if(!connected)throw error;fail(error);}
}
function send(){
  if(!connected)return;
  for(let i=0;i<actions.length;i++){
    const id=actions[i][0], down=held.has(id);
    if(down!==applied.has(id)){
      evaluate(`${id==='start'&&down?'bFreePlay=True:':''}Table1_Key${down?'Down':'Up'} ${nativeKeys[i]}`);
      if(!connected)return;
      if(down)applied.add(id);else applied.delete(id);
    }
  }
}
// Our remapping owns keyboard input. Prevent SDL's default bindings from also firing.
for(const type of ['keydown','keyup'])window.addEventListener(type,e=>e.stopImmediatePropagation());
const logs=[];
const leaderboard=createLeaderboard(evaluate,release);
const views=createViews(evaluate,()=>tablePrepared,release);
const dmd=createDmd();
const music=createMusic(error=>log(`Soundtrack: ${error}`));
let tableSupportsBrowserMusic=false;
// Dialogs and popovers restore focus to toolbar buttons. Return it to the
// playfield so the next Start key reaches the game rather than a focused tool.
function focusGame(){if(connected&&!$('initials-dialog').open&&!document.querySelector('.panel:popover-open'))$('canvas').focus({preventScroll:true});}
function startSelectedGame(){
  const players=Number($('player-count').value);
  const count=Number.isInteger(players)&&players>=1&&players<=4?players:1;
  // Enroll the entire roster synchronously, before the first-ball timer fires.
  const start='Table1_KeyDown StartGameKey:Table1_KeyUp StartGameKey';
  evaluate(`bFreePlay=True:${Array(count).fill(start).join(':')}`);
}
function showStartingGame(){
  $('play').disabled=true;
  $('play').textContent='Starting game…';
  $('play').setAttribute('aria-busy','true');
  $('player-count').disabled=true;
  $('loading').textContent='Getting the playfield ready…';
}
function paintBeforeStarting(){
  // VPX starts synchronously. Leave a frame for the loading state to paint first.
  return new Promise(resolve=>{
    let frame;
    const done=()=>{cancelAnimationFrame(frame);clearTimeout(timeout);resolve();};
    const timeout=setTimeout(done,150); // Animation frames pause in background tabs.
    frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(done);});
  });
}
async function replay(){
  if($('play').disabled||$('initials-dialog').open)return;
  showStartingGame();
  if(phoneFullscreen.matches&&window.navigator?.userActivation?.isActive!==false)await setFullscreen(true);
  await paintBeforeStarting();
  if(!connected)return;
  release();
  startSelectedGame();
  if(!connected)return;
  $('play').removeAttribute('aria-busy');
  $('waiting').hidden=true;replayVisible=false;focusGame();
}
function updateReplay(playing,entering){
  if(playing){hasPlayed=true;if(replayVisible){$('waiting').hidden=true;replayVisible=false;}return;}
  if(!connected||!hasPlayed||entering||replayVisible)return;
  release();replayVisible=true;
  document.querySelector('#waiting h2').textContent='Game over';
  document.querySelector('#waiting .start-content > p').textContent='Start a new game on this table.';
  $('player-count').disabled=false;
  $('play').disabled=false;$('play').textContent='Play again';$('play').onclick=replay;
  $('loading').textContent='Ready to play again.';$('waiting').hidden=false;
}
$('initials-dialog').addEventListener('close',focusGame);
for(const panel of document.querySelectorAll('.panel'))panel.addEventListener('toggle',e=>{if(e.newState==='closed')focusGame();});
$('touch-help').onclick=()=>{
  release();
  const showing=document.body.classList.toggle('show-touch-guide');
  $('touch-help').setAttribute('aria-pressed',String(showing));$('touch-guide').hidden=!showing;
  if(!showing)focusGame();
};
$('dismiss-touch-guide').onclick=()=>{document.body.classList.remove('show-touch-guide');$('touch-guide').hidden=true;$('touch-help').setAttribute('aria-pressed','false');focusGame();};
function log(line){
  if(String(line).includes('FINNI_MUSIC_READY')){tableSupportsBrowserMusic=true;return;}
  const soundtrack=String(line).match(/FINNI_MUSIC\|(mu_[a-z0-9]+)?\|(\d+(?:\.\d+)?)/);
  if(soundtrack){music.select(soundtrack[1]??'',Number(soundtrack[2]));return;}
  const display=String(line).match(/FINNI_DMD\|([^']*)/);
  if(display){dmd.draw(display[1]);return;}
  const match=String(line).match(/FINNI_STATE\|([^']*)/);
  if(match){
    const s=match[1].split('|');
    document.body.classList.toggle('game-in-play',s[3]==='True');
    document.body.classList.toggle('ball-in-plunger',s[11]==='True');
    $('score').textContent=Number(s[0]||0).toLocaleString();$('ball').textContent=s[1]==='0'?'—':s[1];
    leaderboard.state({playing:s[3]==='True',entering:s[4]==='True',player:Number(s[5]),players:Number(s[6]),scores:s.slice(7,11).map(Number)});
    updateReplay(s[3]==='True',s[4]==='True');
    return;
  }
  logs.push(String(line).replace(/\u001b\[[0-9;]*[a-zA-Z]/g,''));if(logs.length>120)logs.shift();$('log').textContent=logs.join('\n');
}
function describeEngineError(error,depth=0){
  if(depth>3)return '';
  if(typeof error==='string')return error==='[object Object]'?'':error;
  if(typeof error==='number')return `Engine exception ${error}`;
  if(!error||typeof error!=='object')return '';
  const message=describeEngineError(error.message,depth+1)||describeEngineError(error.reason,depth+1)||describeEngineError(error.error,depth+1)||describeEngineError(error.cause,depth+1);
  const code=error.errno!==undefined?`errno ${error.errno}`:error.code!==undefined?`code ${error.code}`:'';
  const name=typeof error.name==='string'&&error.name!=='Error'?error.name:'';
  return [message||name,code&&`(${code})`].filter(Boolean).join(' ');
}
function fail(error){
  music.select('');
  document.body.classList.add('engine-error');
  const detail=describeEngineError(error)||'The game stopped without an error message.';
  log(`${enginePhase}: ${detail}`);
  if(error&&typeof error==='object'){
    const seen=new WeakSet();
    try{log(JSON.stringify(error,(key,value)=>{
      if(typeof value==='bigint')return String(value);
      if(value&&typeof value==='object'){if(seen.has(value))return '[circular]';seen.add(value);}
      return value;
    }));}catch{}
    if(typeof error.stack==='string')log(error.stack);
  }
  connected=false;tablePrepared=false;held.clear();physical.clear();pointers.clear();swipes.clear();applied.clear();paint();
  $('waiting').hidden=false;$('progress').hidden=true;
  $('loading').textContent=`${enginePhase}: ${detail}`;$('status').textContent='Game unavailable';
  $('play').removeAttribute('aria-busy');
  $('play').disabled=false;$('play').textContent='Reload and retry';$('play').onclick=()=>location.reload();
}
$('canvas').addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  if(enginePhase==='Checking graphics'&&retryWithLowerGraphics())return;
  fail(new Error('Graphics context lost. Reload to restart the game.'));
});
async function downloadTable(signal){
  const response=await fetch('/table.vpx?v=soundtrack-resume',{signal});
  if(!response.ok)throw Error('The Finni VPX table is missing. Build it first (see README).');

  const progress=$('progress');
  // For compressed responses, Content-Length measures the wire transfer while
  // Fetch gives us decoded bytes. Show the amount loaded without a percentage.
  const length=response.headers.has('Content-Encoding')?0:Number(response.headers.get('Content-Length'));
  let bytes=0,reported=0;
  const stream=response.body.pipeThrough(new TransformStream({
    transform(chunk,controller){
      bytes+=chunk.byteLength;
      const loaded=Math.floor(bytes/1048576);
      if(loaded!==reported){
        reported=loaded;
        if(length)progress.value=bytes/length*100;
        $('loading').textContent=`Loading table data… ${loaded} MiB`;
      }
      controller.enqueue(chunk);
    },
  }));
  const table=await new Response(stream).arrayBuffer();
  enginePhase='Preparing engine';
  progress.removeAttribute('value');
  $('loading').textContent='Preparing the VPX engine…';
  return table;
}
function prepareTable(onRendered){
  const result=startTable(engine,'/tables/finni.vpx',onRendered);
  if(result!==1)throw Error(`VPX could not start this table (code ${result}). See the engine log.`);
  // Keep the chrome ball sharp and remove browser tilt penalties before play.
  evaluate('Table1.BallTrail=0:Table1.BallFrontDecal="":Tilt=0:TiltSensitivity=0');
  evaluate(partyChooserScript);
  engine.FS.unlink('/tables/finni.vpx');
  evaluate('Dim FinniDmdDigit, FinniDmdState : bFreePlay=True : For Each FinniDmdDigit In Digits : FinniDmdDigit.Visible=False : Next : digitgrid.Visible=False : DMDFlush : ShowTableInfo');
  tablePrepared=true;
}
async function boot(){
  const download=new AbortController();
  try{
    const probe=document.createElement('canvas').getContext('webgl2');
    if(!probe)throw Error('WebGL 2 is required. Enable graphics acceleration or try a current browser.');
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    let [readyEngine,table]=await Promise.all([
      import('/engine/vpinball.js').then(factory=>factory.default({
        canvas:$('canvas'),
        preRun:[module=>configureRenderer(module,{mobile:phoneLayout.matches,quality:renderQuality})],
        locateFile:path=>`/engine/${path}`,
        print:log,
        printErr:log,
        onAbort:error=>{if(engine)fail(error);},
      })),
      downloadTable(download.signal),
    ]);
    engine=readyEngine;
    prepareRenderer(engine);
    // MEMFS can own the download buffer; avoid a second ~166 MB copy on phones.
    engine.FS.mkdirTree('/tables');engine.FS.writeFile('/tables/finni.vpx',new Uint8Array(table),{canOwn:true});table=null;
    music.preload();
    // Exposes real table scripting for compatibility diagnostics and smoke checks.
    window.finni={evaluate,engine};
    if(graphics==='auto'&&renderQuality!=='performance'){
      enginePhase='Checking graphics';
      $('loading').textContent='Checking graphics for this device…';
      await paintBeforeStarting();
      if(document.body.classList.contains('engine-error'))return;
      prepareTable(()=>{renderedFrame=true;});
      views.apply();
      const fps=await measureTableFps();
      if(fps===null)return;
      if(fps<50&&retryWithLowerGraphics())return;
    }
    $('progress').value=100;$('progress').hidden=true;$('loading').textContent='Table ready.';$('play').disabled=false;$('play').textContent='Start game';$('status').textContent='Ready to play';
    $('play').onclick=async()=>{
      if($('play').disabled)return;
      const browserMusic=music.unlock();
      // Automatic may have initialized SDL before a browser audio gesture.
      void engine.SDL3?.audioContext?.resume().catch(()=>{});
      enginePhase='Starting table';showStartingGame();
      try{
        if(!tablePrepared)await paintBeforeStarting();
        if(document.body.classList.contains('engine-error'))return;
        if(phoneFullscreen.matches&&window.navigator?.userActivation?.isActive!==false)void setFullscreen(true);
        if(!tablePrepared)prepareTable();
        if(browserMusic&&tableSupportsBrowserMusic){
          evaluate('FinniUseBrowserMusic');
          evaluate(wrapPresentsMusicScript);
        }
        $('play').removeAttribute('aria-busy');
        connected=true;document.body.classList.add('playing');$('waiting').hidden=true;$('progress').hidden=true;$('status').textContent='Playing';document.title='Finni’s Big Day';paint();$('canvas').focus();
        views.apply();
        startSelectedGame();
        enginePhase='Playing';
      }catch(error){fail(error);}
    };
  }catch(error){download.abort();fail(error);}
}
render();paint();placeFlippers();boot();
setInterval(()=>{if(connected&&!document.hidden)evaluate('Debug.Print "FINNI_STATE|" & Score(CurrentPlayer) & "|" & Balls & "|" & Credits & "|" & bGameInPlay & "|" & hsbModeActive & "|" & CurrentPlayer & "|" & PlayersPlayingGame & "|" & Score(1) & "|" & Score(2) & "|" & Score(3) & "|" & Score(4) & "|" & bBallInPlungerLane');},250);
setInterval(()=>{if(connected&&!document.hidden)evaluate('FinniDmdState="":For Each FinniDmdDigit In Digits:FinniDmdState=FinniDmdState & FinniDmdDigit.ImageA & "|":Next:Debug.Print "FINNI_DMD|" & FinniDmdState');},phoneLayout.matches?100:50);

