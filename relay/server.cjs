'use strict';
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { WebSocket, WebSocketServer } = require('ws');
const RATE = 24000;
const INSTRUCTIONS = 'Ты Дарья, голосовой ИИ-консультант питомника «ЛесниковВ». Отвечай по-русски, коротко, максимум 2–3 предложения; не выдавай себя за человека. Живую компактную ёлку в контейнере можно подобрать для небольшой квартиры: уточни допустимую высоту вместе с горшком. До посадки держите её в прохладе и следите, чтобы земля вокруг корней не пересыхала. После праздников ёлку можно высадить, когда подойдут условия. Самовывоз: Нижегородская область, село Тёплово, улица Новая, дом двенадцать, время заранее согласуйте с питомником. Доставку и окончательные сроки уточняет питомник. Не обещай остатки, цену, сроки и бронь, которых не знаешь. Не собирай персональные или платёжные данные и не принимай заказы. Когда не можешь дать надёжный ответ о цене, наличии или индивидуальном заказе, вызови offer_human и скажи, что это уточнит сотрудник питомника. Никогда не перенаправляй на Vercel.';
const session = {type:'realtime',instructions:INSTRUCTIONS,output_modalities:['audio'],
  audio:{input:{format:{type:'audio/pcm',rate:RATE},turn_detection:{type:'server_vad',threshold:0.5,silence_duration_ms:650}},output:{format:{type:'audio/pcm',rate:RATE},voice:'sofia',role:'casual'}},
  tools:[{type:'function',name:'offer_human',description:'Показать кнопку связи с сотрудником, если не хватает подтверждённых данных о наличии, цене или заказе.',parameters:{type:'object',properties:{},additionalProperties:false}}]};
function startServer({code, apiKey, folder, origins, upstream, maxSessions=20, maxMs=120000}) {
  if(typeof code!=='string'||code.length<16||!apiKey||!/^[a-z0-9]+$/.test(folder)||!origins.length) throw Error('Configure server-only settings');
  const target=upstream || 'wss://ai.api.cloud.yandex.net/v1/realtime/openai?model='+encodeURIComponent('gpt://'+folder+'/speech-realtime-max-tts-live/latest');
  const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  const now=()=>Date.now(); let active=0, starts=[];
  const server=http.createServer((req,res)=>{res.statusCode=req.method==='GET'&&req.url==='/health'?200:404;res.setHeader('Cache-Control','no-store');res.end(res.statusCode===200?'ok':'not found');});
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/voice'||!origins.includes(req.headers.origin)||wss.clients.size>=16){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
    wss.handleUpgrade(req,socket,head,client=>wss.emit('connection',client));
  });
  wss.on('connection',client=>{
    let up, opened=false, ready=false, ended=false, running=false, audioAllowed=false, pcmBytes=0, connectedAt=0, durationTimer;
    const clientSend=o=>{if(client.readyState===1) client.send(JSON.stringify(o));};
    const upSend=o=>{if(up?.readyState===1)up.send(JSON.stringify(o));};
    const authTimer=setTimeout(()=>end(1008),5000);
    function end(status=1000){if(ended)return;ended=true;clearTimeout(authTimer);clearTimeout(durationTimer);if(opened)--active;if(up?.readyState===0)up.terminate();if(up?.readyState===1)up.close();if(client.readyState===1)client.close(status);}
    client.on('close',()=>end());client.on('error',()=>end(1011));
    client.on('message',(data,binary)=>{
      if(ended)return;
      if(binary){
        if(!ready||data.length<2||data.length%2)return;
        pcmBytes+=data.length;
        if(pcmBytes>RATE*2*(Math.min(now()-connectedAt,maxMs)/1000+2)||up.bufferedAmount>192000){end(1008);return;}
        upSend({type:'input_audio_buffer.append',audio:data.toString('base64')});return;
      }
      let e;try{e=JSON.parse(data.toString());}catch{end(1008);return;}
      if(!opened){
        const given=Buffer.from(typeof e?.code==='string'?e.code:''); const expected=Buffer.from(code);
        if(e?.type!=='start'||given.length!==expected.length||!timingSafeEqual(given,expected)){clientSend({type:'pilot_error',text:'Код тестового доступа не подошёл.'});end(1008);return;}
        clearTimeout(authTimer);
        starts=starts.filter(t=>now()-t<86400000);
        if(starts.length>=maxSessions||active>=2){clientSend({type:'pilot_error',text:'Достигнут лимит тестовых разговоров.'});end(1013);return;}
        opened=true;++active;starts.push(now());connectedAt=now();
        durationTimer=setTimeout(()=>{clientSend({type:'pilot_finished'});end();},maxMs);
        up=new WebSocket(target,{headers:{Authorization:'Api-Key '+apiKey},handshakeTimeout:8000,perMessageDeflate:false,maxPayload:1024*1024});
        up.on('open',()=>upSend({type:'session.update',session}));
        up.on('error',()=>{clientSend({type:'pilot_error',text:'Не удалось соединиться с Яндексом.'});end(1011);});
        up.on('close',()=>{if(!ended)clientSend({type:'pilot_error',text:'Связь с Дарьей прервалась.'});end(1011);});
        up.on('message',raw=>{
          let x;try{x=JSON.parse(raw.toString());}catch{return;}
          switch(x.type){
            case 'session.updated':ready=true;clientSend({type:'pilot_ready'});break;
            case 'response.created':running=true;audioAllowed=true;break;
            case 'response.done':running=false;audioAllowed=false;break;
            case 'input_audio_buffer.speech_started':audioAllowed=false;clientSend({type:'interrupt'});break;
            case 'response.output_audio.delta':
            case 'response.audio.delta':
              if(audioAllowed&&typeof x.delta==='string'&&client.readyState===1){if(client.bufferedAmount>192000){end(1013);return;}client.send(Buffer.from(x.delta,'base64'),{binary:true});}break;
            case 'response.function_call_arguments.done':
              if(x.name==='offer_human'&&typeof x.call_id==='string'){
                clientSend({type:'human'});upSend({type:'conversation.item.create',item:{type:'function_call_output',call_id:x.call_id,output:'Кнопка связи показана. Коротко объясни, что сотрудник уточнит детали.'}});upSend({type:'response.create'});
              }break;
            case 'error':
              if(!ready){clientSend({type:'pilot_error',text:'Яндекс не принял настройки голосовой сессии.'});end(1011);}break;
          }
        }); return;
      }
      if(e?.type==='interrupt'&&ready){audioAllowed=false;if(running){running=false;upSend({type:'response.cancel'});}clientSend({type:'interrupt'});}
    });
  });
  return server;
}
module.exports={startServer,RATE};
if(require.main===module){
  const env=process.env;startServer({code:env.DARYA_PILOT_CODE,apiKey:env.YANDEX_API_KEY,folder:env.YANDEX_FOLDER_ID,origins:(env.DARYA_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean)}).listen(Number(env.PORT||8080),'0.0.0.0');
}
