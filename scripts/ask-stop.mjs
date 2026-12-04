// 2026-11-09: a hard timeout must collect the server's grounded stopped answer before saving.
export function stopAndCollect(ws,id,{timeoutMs=5000}={}) {
  return new Promise(resolve=>{
    let timer;
    const finish=result=>{clearTimeout(timer);ws.off('message',message);ws.off('close',closed);ws.off('error',closed);resolve(result);};
    const message=raw=>{let m;try{m=JSON.parse(String(raw));}catch{return;}if(m.type==='agent_stop_checked'&&m.agentId===id)finish({checked:true,answer:String(m.answer||'')});};
    const closed=()=>finish({checked:false});
    ws.on('message',message);ws.on('close',closed);ws.on('error',closed);
    timer=setTimeout(closed,timeoutMs);
    try{ws.send(JSON.stringify({type:'stop',id}));}catch{closed();}
  });
}
