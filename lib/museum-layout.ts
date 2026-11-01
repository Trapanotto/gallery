
export function roomCenter(room: number) {
  return room < 0
    ? { x: 0, z: 10 }
    : { x: room < 10 ? -12 : 12, z: -20 - (room % 10) * 20 + 7.5 };
}
export function museumRoom(x: number, z: number) {
  if (z >= -10) return -1;
  return (
    (x > 0 ? 10 : 0) + Math.max(0, Math.min(9, Math.floor((-z - 10) / 20)))
  );
}
export function walkableFloor(x: number, z: number) {
  if(x>21.4){
    if(x>22.65&&x<23.35&&Math.abs(z-2)>.47)return false;
    if(x<=23.3&&Math.abs(z-2)<1.48)return true;
    return x>=23.25&&x<=72.6&&z>=-22.6&&z<=26.6&&Math.hypot(x-26.2,z-26.43)>.68&&!(Math.abs(x-48)<.58&&Math.abs(z-2)<.42);
  }
  if (z >= -216.5 && z <= -210.45 && Math.abs(x) <= 19.5) return true;
  if (z >= -210.5 && z <= -209 && Math.abs(Math.abs(x) - 12) <= 1.7) return true;
  if (z >= -10.5 && z <= 13.5 && x >= -21.5 && x <= 21.5) return true;
  return (
    z >= -209.4 &&
    z <= -9 &&
    ((x >= -19.5 && x <= -4.5) || (x >= 4.5 && x <= 19.5))
  );
}

export function wcFloorHeight(x:number,z:number){return Math.hypot(x-48,z-2)<2.28?.54:0;}
