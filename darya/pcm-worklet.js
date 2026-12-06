class Recorder extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new ArrayBuffer(2400);this.view=new DataView(this.buffer);this.pos=0;}
  process(inputs){
    const channel=inputs[0]?.[0];
    if(channel)for(const sample of channel){
      const x=Math.min(1,Math.max(-1,sample));
      this.view.setInt16(this.pos,x<0?x*32768:x*32767,true);this.pos+=2;
      if(this.pos===this.buffer.byteLength){
        this.port.postMessage(this.buffer,[this.buffer]);
        this.buffer=new ArrayBuffer(2400);this.view=new DataView(this.buffer);this.pos=0;
      }
    }
    return true;
  }
}
registerProcessor('darya-recorder',Recorder);
