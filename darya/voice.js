(() => {
  'use strict';
  const $ = id=>document.getElementById(id);
  const el=$('darya-dialog'), status=$('darya-status'), start=$('darya-start');
  const transcript=$('darya-transcript');
  const cards=document.getElementById("darya-catalog-cards");
  const stop=$('darya-stop'), interrupt=$('darya-interrupt'), manager=$('darya-human'), ROOT=24000;
  const conf=$('darya-relay').content;
  const localhost=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const endpoint=(window.ConsultantCatalog?.preview?'':conf)||(localhost?'ws://'+location.hostname+':8080/voice':'');
  let stream, context, socket, current=0, nextAudio=0, sources=new Set();
  let acceptLine, connectTimer, microphoneReady, pendingTranscript;
  function say(value){status.textContent=value;}
  function showTranscript(){
    if(!pendingTranscript)return;
    transcript.textContent=pendingTranscript;
    transcript.hidden=false;
    pendingTranscript=undefined;
  }
  function clearAudio(){pendingTranscript=undefined;for(const source of sources)try{source.stop();}catch{}sources.clear();nextAudio=0;}
  function end(msg){
    ++current;clearAudio(); if(cards)cards.replaceChildren();
    acceptLine=undefined;
    microphoneReady=undefined;
    clearTimeout(connectTimer);
    if(stream){for(const track of stream.getTracks())track.stop();stream=undefined;}
    if(socket){socket.close();socket=undefined;}
    if(context){void context.close().catch(()=>{});context=undefined;}
    start.disabled=!endpoint;stop.disabled=true;interrupt.disabled=true;
    stop.textContent='Завершить';
    if(msg)say(msg);
  }
  function play(bytes){
    if(!context||bytes.byteLength<2||bytes.byteLength%2)return;
    const d=new DataView(bytes), b=context.createBuffer(1,bytes.byteLength/2,ROOT), samples=b.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=d.getInt16(i*2,true)/32768;
    const src=context.createBufferSource();src.buffer=b;src.connect(context.destination);
    const now=context.currentTime;
    if(!nextAudio||nextAudio<now){
      const priming=context.createBufferSource();
      priming.buffer=context.createBuffer(1,Math.round(ROOT*0.12),ROOT);
      priming.connect(context.destination);
      sources.add(priming);
      priming.onended=()=>sources.delete(priming);
      priming.start(now+0.04);
      nextAudio=now+1;
    }
    src.onended=()=>{
      sources.delete(src);
      if(!sources.size&&socket?.readyState===1){
        showTranscript();
        microphoneReady?.();
        say('Дарья слушает…');
      }
    };
    sources.add(src);src.start(nextAudio);nextAudio+=b.duration;interrupt.disabled=false;say('Дарья отвечает…');
  }
  const consultant=$('chat-button'), options=$('consultant-options');
  function showOptions(open){
    options.hidden=!open;
    consultant.setAttribute('aria-expanded',String(open));
  }
  consultant.addEventListener('click',()=>showOptions(options.hidden));
  document.addEventListener('click',event=>{
    if(!options.hidden&&!event.target.closest('#ai-chat-widget'))showOptions(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!options.hidden){
      showOptions(false);
      consultant.focus();
    }
  });
  $('contact-ivan').addEventListener('click',()=>{
    showOptions(false);
    window.openChat();
  });
  $('contact-darya').addEventListener('click',()=>{
    showOptions(false);
    transcript.hidden=true;transcript.textContent='';
    if(!el.open)el.showModal();
    manager.hidden=true;start.disabled=!endpoint;
    say(endpoint?'Нажмите «Начать разговор» и разрешите доступ к микрофону.':'Голосовой канал ещё не подключён. Можно написать Ивану.');
  });
  $('darya-close').onclick=()=>el.close();
  $('darya-ivan').onclick=()=>{el.close();window.openChat();};
  el.addEventListener('close',()=>{end();consultant.focus();});
  window.addEventListener('pagehide',()=>end());
  stop.onclick=()=>end(stop.textContent==='Выйти из очереди'?'Вы вышли из очереди.':'Разговор завершён.');
  interrupt.onclick=()=>{clearAudio();interrupt.disabled=true;say('Дарья слушает…');if(socket?.readyState===1)socket.send(JSON.stringify({type:'interrupt'}));};
  window.addEventListener('lesnikovv:cart',()=>{
    if(socket?.readyState===1)socket.send(JSON.stringify({type:'cart_update',cart:window.ConsultantCatalog.cart()}));
  });
  start.onclick=async()=>{
    if(acceptLine){await acceptLine();return;}
    if(!endpoint)return;
    transcript.hidden=true;transcript.textContent='';
    if(!/^wss:\/\//.test(endpoint)&&!(localhost&&/^ws:\/\//.test(endpoint))) {say('Голосовой канал должен быть защищён.');return;}
    if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext){say('Микрофон недоступен. Попробуйте открыть сайт в Chrome или напишите Ивану.');return;}
    const run=++current;manager.hidden=true;start.disabled=true;stop.disabled=false;
    try{
      context=new AudioContext({sampleRate:ROOT}); if(context.sampleRate!==ROOT){end('Этот браузер не поддерживает нужный формат звука. Напишите Ивану.');return;}
      await context.resume();if(run!==current)return;
      const ws=new WebSocket(endpoint);socket=ws;ws.binaryType='arraybuffer';
      let ready=false, finishTimer;
      connectTimer=setTimeout(()=>{
        if(run===current)end('Сервер Дарьи не ответил вовремя. Попробуйте снова или напишите Ивану.');
      },10000);
      async function connectMicrophone(){
        acceptLine=undefined;
        start.disabled=true;stop.textContent='Завершить';
        say('Консультант Дарья подключается…');
        try{
          await context.resume();
          if(run!==current)return;
          const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
          if(run!==current){s.getTracks().forEach(t=>t.stop());return;}
          stream=s;
          await context.audioWorklet.addModule('darya/pcm-worklet.js');
          if(run!==current)return;
          const mic=context.createMediaStreamSource(stream), rec=new AudioWorkletNode(context,'darya-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
          rec.port.onmessage=e=>{if(ready&&ws.readyState===1&&ws.bufferedAmount<48000)ws.send(e.data);};
          const muted=context.createGain();muted.gain.value=0;mic.connect(rec).connect(muted).connect(context.destination);
                    const version=await window.ConsultantCatalog.version;
          if(run!==current||ws.readyState!==1)return;
          ws.send(JSON.stringify({type:'start',version,cart:window.ConsultantCatalog.cart()}));
        }catch(err){
          if(run===current)end(err.name==='NotAllowedError'?'Разрешите микрофон для этой страницы или напишите Ивану.':'Не удалось запустить микрофон. Можно написать Ивану.');
        }
      }
      ws.onopen=()=>ws.send(JSON.stringify({type:'join'}));
      ws.onerror=()=>{if(run===current)end('Не удалось подключиться к Дарье. Можно написать Ивану.');};
      ws.onclose=()=>{
        clearTimeout(finishTimer);
        if(run===current)end('Связь закрыта. Можно написать Ивану.');
      };
      ws.onmessage=e=>{
        if(run!==current)return;
        if(e.data instanceof ArrayBuffer){play(e.data);return;}
        let m;try{m=JSON.parse(e.data);}catch{return;}
        if(m.type==='catalog_cards'){
          cards.replaceChildren();
          window.ConsultantCatalog.showCards(cards,m.cards,()=>el.close());
          return;
        }
        clearTimeout(connectTimer);
        if(m.type==='queue_waiting'){
          stop.textContent='Выйти из очереди';
          say('Дарья сейчас разговаривает. Ваше место в очереди: '+m.position+'.');
        }
        if(m.type==='queue_ready'){
          if(m.wasQueued){
            acceptLine=connectMicrophone;
            start.disabled=false;
            say('Дарья готова к разговору. Нажмите «Начать разговор» в течение '+m.seconds+' секунд.');
          }else{
            void connectMicrophone();
          }
        }
        if(m.type==='pilot_ready'){say('Дарья готовит приветствие…');}
        if(m.type==='greeting_done'){
          microphoneReady=()=>{ready=true;microphoneReady=undefined;};
          if(!sources.size){microphoneReady();say('Дарья слушает…');}
        }
        if(m.type==='interrupt'){clearAudio();interrupt.disabled=true;say('Дарья слушает…');}
        if(m.type==='human')manager.hidden=false;
        if(m.type==='transcript'&&typeof m.text==='string'){
          pendingTranscript=m.text;
          if(!sources.size)showTranscript();
        }
        if(m.type==='conversation_finished'){
          ready=false;
          stop.disabled=false;interrupt.disabled=true;
          finishTimer=setTimeout(()=>{
            if(run===current){showTranscript();end('Разговор завершён.');}
          },Math.max(0,nextAudio-context.currentTime)*1000);
          return;
        }
        if(m.type==='pilot_error')end(m.text);
        if(m.type==='pilot_finished')end('Две минуты тестового разговора закончились.');
      };
      say('Консультант Дарья подключается…');
    }catch(err){
      if(run===current)end(err.name==='NotAllowedError'?'Разрешите микрофон для этой страницы или напишите Ивану.':'Не удалось запустить микрофон. Можно написать Ивану.');
    }
  };
})();
