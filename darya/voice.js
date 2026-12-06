(() => {
  'use strict';
  const $ = id=>document.getElementById(id);
  const el=$('darya-dialog'), status=$('darya-status'), code=$('darya-code'), start=$('darya-start');
  const stop=$('darya-stop'), interrupt=$('darya-interrupt'), manager=$('darya-human'), ROOT=24000;
  const conf=$('darya-relay').content;
  const localhost=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const endpoint=conf||(localhost?'ws://'+location.hostname+':8080/voice':'');
  let stream, context, socket, current=0, nextAudio=0, sources=new Set();
  function say(value){status.textContent=value;}
  function clearAudio(){for(const source of sources)try{source.stop();}catch{}sources.clear();nextAudio=0;}
  function end(msg){
    ++current;clearAudio();
    if(stream){for(const track of stream.getTracks())track.stop();stream=undefined;}
    if(socket){socket.close();socket=undefined;}
    if(context){void context.close().catch(()=>{});context=undefined;}
    start.disabled=!endpoint;stop.disabled=true;interrupt.disabled=true;code.value='';
    if(msg)say(msg);
  }
  function play(bytes){
    if(!context||bytes.byteLength<2||bytes.byteLength%2)return;
    const d=new DataView(bytes), b=context.createBuffer(1,bytes.byteLength/2,ROOT), samples=b.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=d.getInt16(i*2,true)/32768;
    const src=context.createBufferSource();src.buffer=b;src.connect(context.destination);
    const now=context.currentTime;
    if(nextAudio<now)nextAudio=now+0.07;
    if(nextAudio-now>3){clearAudio();nextAudio=now+0.07;}
    src.onended=()=>{sources.delete(src);if(!sources.size&&socket?.readyState===1)say('Дарья слушает…');};
    sources.add(src);src.start(nextAudio);nextAudio+=b.duration;interrupt.disabled=false;say('Дарья отвечает…');
  }
  $('contact-ivan').addEventListener('click',()=>window.openChat());
  $('contact-darya').addEventListener('click',()=>{
    if(!el.open)el.showModal();
    manager.hidden=true;start.disabled=!endpoint;
    say(endpoint?'Введите код пилота и разрешите доступ к микрофону.':'Голосовой канал ещё не подключён. Можно написать Ивану.');
  });
  $('darya-close').onclick=()=>el.close();
  $('darya-ivan').onclick=()=>{el.close();window.openChat();};
  el.addEventListener('close',()=>{end();$('contact-darya').closest('#cm').querySelector('#cmBtn').focus();});
  window.addEventListener('pagehide',()=>end());
  stop.onclick=()=>end('Разговор завершён.');
  interrupt.onclick=()=>{clearAudio();interrupt.disabled=true;say('Дарья слушает…');if(socket?.readyState===1)socket.send(JSON.stringify({type:'interrupt'}));};
  start.onclick=async()=>{
    if(!endpoint||!code.value.trim()) {say('Введите код пилота.');return;}
    if(!/^wss:\/\//.test(endpoint)&&!(localhost&&/^ws:\/\//.test(endpoint))) {say('Голосовой канал должен быть защищён.');return;}
    if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext){say('Микрофон недоступен. Попробуйте открыть сайт в Chrome или напишите Ивану.');return;}
    const run=++current, pass=code.value.trim();code.value='';manager.hidden=true;start.disabled=true;stop.disabled=false;
    try{
      context=new AudioContext({sampleRate:ROOT}); if(context.sampleRate!==ROOT){end('Этот браузер не поддерживает нужный формат звука. Напишите Ивану.');return;}
      await context.resume();if(run!==current)return;
      const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
      if(run!==current){s.getTracks().forEach(t=>t.stop());return;} stream=s;
      await context.audioWorklet.addModule('darya/pcm-worklet.js');if(run!==current)return;
      const ws=new WebSocket(endpoint);socket=ws;ws.binaryType='arraybuffer';
      const mic=context.createMediaStreamSource(stream), rec=new AudioWorkletNode(context,'darya-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      let ready=false;
      rec.port.onmessage=e=>{if(ready&&ws.readyState===1&&ws.bufferedAmount<48000)ws.send(e.data);};
      const muted=context.createGain();muted.gain.value=0;mic.connect(rec).connect(muted).connect(context.destination);
      ws.onopen=()=>ws.send(JSON.stringify({type:'start',code:pass}));
      ws.onerror=()=>{if(run===current)end('Не удалось подключиться к Дарье. Можно написать Ивану.');};
      ws.onclose=()=>{if(run===current)end('Связь закрыта. Можно написать Ивану.');};
      ws.onmessage=e=>{
        if(run!==current)return;
        if(e.data instanceof ArrayBuffer){play(e.data);return;}
        let m;try{m=JSON.parse(e.data);}catch{return;}
        if(m.type==='pilot_ready'){ready=true;say('Дарья слушает…');}
        if(m.type==='interrupt'){clearAudio();interrupt.disabled=true;say('Дарья слушает…');}
        if(m.type==='human')manager.hidden=false;
        if(m.type==='pilot_error')end(m.text);
        if(m.type==='pilot_finished')end('Две минуты тестового разговора закончились.');
      };
      say('Подключаю Дарью…');
    }catch(err){
      if(run===current)end(err.name==='NotAllowedError'?'Разрешите микрофон для этой страницы или напишите Ивану.':'Не удалось запустить микрофон. Можно написать Ивану.');
    }
  };
})();
