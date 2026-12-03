// SPDX-License-Identifier: GPL-3.0-or-later
// Sound player selection/repeat semantics follow VPX AudioPlayer/SoundPlayer.
// See public/licenses/VPX-Physics-NOTICE.txt.
import {loadDmdAtlasDisplayBitmap,DMD_ATLAS_FILE} from './dmd-atlas.js';
import {createAudioBufferCache} from './audio-buffer-cache.js';
import {createEffectDecoder,decodePCM16Wave} from './audio-pcm.js';
import {createNativeAudioPlayer} from './native-audio-player.js';
import {openEffectBank} from './effect-bank.js';

export function createAudio(manifest,base,options={}) {
  let context,decodeEffect,player,unlocked=false,starting=false,muted=false,disposed=false,initialEvents=[],initialReady=Promise.resolve(),initialPlayback,stopEpoch=0;
  const stopped=new Map();
  let bankReady,sourcesReady;
  function prepareEffectSources(){
    if(!options.sourceBank)return Promise.resolve();
    if(!bankReady){const task=(async()=>{const url=new URL('native-audio/effects.json',new URL(base,globalThis.location?.href??'http://localhost/')),metadata=await fetch(url);if(!metadata.ok)throw Error('Metadata unavailable');const index=await metadata.json(),response=await fetch(new URL(index.file,url));if(!response.ok)throw Error('Source data unavailable');return openEffectBank(manifest,index,await response.arrayBuffer());})().catch(cause=>{throw Error('Table sounds could not be loaded. Retry loading the game.',{cause});});bankReady=task;task.catch(()=>{if(bankReady===task)bankReady=undefined;});}return bankReady;
  }
  function prepareSources(){
    if(!options.sourceBank)return Promise.resolve();
    if(!sourcesReady){
      const task=Promise.all([prepareEffectSources(),options.prepareAllMusic===false?undefined:nativePlayer().prepareMusicSources()]).then(()=>{preloadCallouts();}).catch(cause=>{throw Error('Table sounds could not be loaded. Retry loading the game.',{cause});});
      sourcesReady=task;task.catch(()=>{if(sourcesReady===task)sourcesReady=undefined;});
    }
    return sourcesReady;
  }
  const sources=new Map();
  for(const[name,entry]of Object.entries(manifest))if(!entry.music&&!sources.has(entry.file??name))sources.set(entry.file??name,{name,entry});
  const buffers=createAudioBufferCache(async key=>{
    const{name,entry}=sources.get(key),load=async file=>{const response=await fetch(base+'audio/'+file);if(!response.ok)throw Error('Audio '+name+' unavailable');return response.arrayBuffer();};
    const bytes=await load(entry.file);context??=new AudioContext();decodeEffect??=createEffectDecoder(context);
    return decodeEffect(bytes,entry,()=>load(entry.fallbackFile));
  });
  let calloutPreload;
  const publishedLines=new Set();
  const publishedTakes=createAudioBufferCache(async name=>{
    const text=options.liveCallouts[name];
    const query=new URLSearchParams({text});
    const response=await fetch(`/api/finni/callouts/${encodeURIComponent(name)}?${query}`,{signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error('Published take unavailable');
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength>4000000)throw Error('Published take is too large');
    const buffer=decodePCM16Wave(context,bytes);
    if(buffer.sampleRate!==32000||buffer.numberOfChannels!==2||buffer.duration>30.1)throw Error('Invalid published take format');
    const revision=response.headers.get('X-Finni-Take');
    if(!revision)throw Error('Published take revision missing');
    return {sourceKey:`published:${revision}`,length:buffer.length,sampleRate:buffer.sampleRate,
      numberOfChannels:buffer.numberOfChannels,getChannelData:channel=>buffer.getChannelData(channel)};
  });
  function preloadCallouts(){
    if(!options.liveCallouts||calloutPreload)return;
    calloutPreload=(async()=>{
      const response=await fetch('/api/finni/callouts',{signal:AbortSignal.timeout(5000)});
      if(!response.ok)return;
      const ids=await response.json();
      for(const id of ids)if(Object.hasOwn(options.liveCallouts,id))publishedLines.add(id);
      const queue=publishedLines.values();
      await Promise.all(Array.from({length:3},async()=>{
        for(const id of queue){
          if(disposed)return;
          await publishedTakes.get(id).catch(()=>{});
        }
      }));
    })().catch(()=>{});
  }
  function loadBankSound(name){
    const line=options.calloutAliases?.[name]??name;
    const ready=publishedTakes.peek(line);
    if(ready)return Promise.resolve(ready);
    return prepareEffectSources().then(bank=>bank.get(name));
  }
  function nativePlayer(){
    context??=new AudioContext();
    if(!player){player=createNativeAudioPlayer(context,base,manifest,{...options,prepareMusicOnEffects:options.prepareAllMusic!==false,loadBuffer:name=>options.sourceBank?loadBankSound(name):buffers.get(manifest[name].file??name)});player.setMuted(muted);}
    return player;
  }
  async function unlock(start=false){
    if(disposed)return;starting||=start;context??=new AudioContext();const resumed=context.resume();
    // Early controls may satisfy browser activation while the table is still
    // loading. Its initialization sounds belong to the actual Start action.
    if(options.deferInitialization&&!starting){await resumed;return;}
    unlocked=true;const active=nativePlayer();
    if(!initialPlayback)initialPlayback=(async()=>{await initialReady;for(const event of initialEvents){if(disposed)break;if(event.type==='stop')active.stop(event.name);else if(event.epoch===stopEpoch&&event.stopped===(stopped.get(event.name)??0))await active.play(event.name,event.settings);}initialEvents=[];if(!disposed)await active.activate();})();
    if(options.prepareAllMusic!==false)active.prefetchMusic();await Promise.all([resumed,initialPlayback]);
  }
  return {
    prepare:names=>nativePlayer().prepare(names),
    prepareSources,
    initialize(events){
      if(unlocked||initialPlayback)throw Error('Audio initialization must precede unlock');
      initialEvents=events.filter(e=>e.type==='play'||e.type==='stop').map(e=>({...e,name:e.name===undefined?undefined:String(e.name).toLowerCase(),settings:{...e.settings},epoch:stopEpoch,stopped:stopped.get(String(e.name).toLowerCase())??0}));
      const names=initialEvents.filter(e=>e.type==='play'&&manifest[e.name]).map(e=>e.name);
      initialReady=Promise.all([nativePlayer().prepare(names.filter(n=>!manifest[n].music)),nativePlayer().prepareMusic(names.filter(n=>manifest[n].music))]);return initialReady;
    },
    whenInitialized:()=>initialReady,
    unlock:()=>unlock(),start:()=>unlock(true),
    async play(name,settings={}){name=String(name).toLowerCase();if(!unlocked||disposed||!manifest[name])return;const epoch=stopEpoch,version=stopped.get(name)??0;await initialPlayback;if(!disposed&&epoch===stopEpoch&&version===(stopped.get(name)??0))await nativePlayer().play(name,settings);},
    stop(name){if(name===undefined)stopEpoch++;else{name=String(name).toLowerCase();stopped.set(name,(stopped.get(name)??0)+1);}player?.stop(name);},
    setMuted(value){muted=!!value;player?.setMuted(muted);},get muted(){return muted;},
    dispose(){disposed=true;stopEpoch++;initialEvents=[];player?.dispose();},
  };
}

export async function createDisplay(canvas,objectsReady,base) {
  const [objects,atlas,sprite]=await Promise.all([
    objectsReady,
    fetch(`${base}dmd-atlas.json`).then(r=>{if(!r.ok)throw Error('DMD atlas unavailable');return r.json();}),
    loadDmdAtlasDisplayBitmap(`${base}${DMD_ATLAS_FILE}`),
  ]);
  canvas.width=1024;canvas.height=256;
  const context=canvas.getContext('2d'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let last='';
  function draw(){
    const names=Array.from({length:41},(_,i)=>String(objects.get(`digit${String(i+1).padStart(3,'0')}`)?.imagea||'d_empty').toLowerCase()
      .replace(reduced.matches?/_anim\d{2}/g:/$^/,''));
    const state=names.join('|');if(state===last)return;last=state;
    context.fillStyle='#100a04';context.clearRect(0,0,1024,256);context.fillRect(0,0,1024,256);context.imageSmoothingEnabled=false;
    function paint(name,x,y,w,h){const rect=atlas[name];if(rect)context.drawImage(sprite,...rect,x*4,y*4,w*4,h*4);}
    paint(names[40]==='d_empty'?'bkempty':names[40],0,0,256,64);
    for(let i=0;i<40;i++)paint(names[i],8+i%20*12,i<20?6:34,12,22);
  }
  return {draw,dispose(){sprite.close();}};
}
