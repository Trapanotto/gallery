'use client';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
export function AnalogStick({label,onChange}:{label:string;onChange:(x:number,y:number)=>void}) {
  const pointer=useRef<number|null>(null);
  const change=useRef(onChange);change.current=onChange;
  const [position,setPosition]=useState({x:0,y:0});
  const reset=()=>{pointer.current=null;setPosition({x:0,y:0});change.current(0,0);};
  useEffect(()=>{const hidden=()=>{if(document.hidden)reset();};window.addEventListener('blur',reset);document.addEventListener('visibilitychange',hidden);return()=>{window.removeEventListener('blur',reset);document.removeEventListener('visibilitychange',hidden);change.current(0,0);};},[]);
  const move=(e:PointerEvent<HTMLDivElement>)=>{
    e.stopPropagation();
    if(e.cancelable)e.preventDefault();
    if(pointer.current!==e.pointerId)return;
    const b=e.currentTarget.getBoundingClientRect(),r=b.width*.3;
    let x=(e.clientX-b.left-b.width/2)/r,y=(e.clientY-b.top-b.height/2)/r;
    const length=Math.hypot(x,y);if(length>1){x/=length;y/=length;}
    setPosition({x:x*r,y:y*r});
    const magnitude=Math.hypot(x,y),strength=Math.max(0,(magnitude-.12)/.88);
    change.current(magnitude?x/magnitude*strength:0,magnitude?y/magnitude*strength:0);
  };
  return <div className="analog-stick" aria-label={label} onContextMenu={e=>e.preventDefault()}
    onClick={e=>{e.preventDefault();e.stopPropagation();}}
    onPointerDown={e=>{e.stopPropagation();e.preventDefault();if(pointer.current!==null)return;pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);move(e);}}
    onPointerMove={move} onPointerUp={e=>{e.stopPropagation();if(e.pointerId===pointer.current){reset();if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}}
    onPointerCancel={e=>{e.stopPropagation();if(e.pointerId===pointer.current)reset();}} onLostPointerCapture={e=>{e.stopPropagation();if(e.pointerId===pointer.current)reset();}}>
    <span className="analog-thumb" style={{transform:`translate(${position.x}px, ${position.y}px)`}}/><span className="analog-label">{label}</span>
  </div>;
}
