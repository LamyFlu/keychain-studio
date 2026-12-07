// Editor coordinates: X right, Y down. Hole order also defines the alignment anchor.
export function ensureHoles(p) {
  p.holes ??= [{...p.hole}];
  if (!Array.isArray(p.holes) || p.holes.length < 1 || p.holes.length > 24)
    throw Error('穿孔數量須為 1 至 24 個');
  for (const h of p.holes) {
    if (![h.x,h.y,h.diameter,h.wall].every(Number.isFinite) ||
        Math.abs(h.x)>180 || Math.abs(h.y)>180 || h.diameter<2 || h.diameter>15 || h.wall<1 || h.wall>8)
      throw Error('穿孔資料不正確');
  }
  p.holeGroup ??= {mode:'free',angle:180,spacing:30,distribution:'distance',distance:10};
  const g=p.holeGroup;
  g.distribution ??= 'angle';g.distance ??= 10;
  if(!['angle','distance'].includes(g.distribution)||!Number.isFinite(g.distance)||g.distance<2||g.distance>180)
    throw Error('孔中心距須介於 2 至 180 mm');
  if (!['free','edge'].includes(g.mode) || !Number.isFinite(g.angle) ||
      !Number.isFinite(g.spacing) || g.spacing<1 || g.spacing>180)
    throw Error('孔組角度資料不正確');
  if ((p.holes.length-1)*g.spacing>=360 && g.mode==='edge' && g.distribution==='angle')
    throw Error('孔組角度總和須小於 360°，請減小孔間角度');
  p.hole=p.holes[0]; // Legacy readers retain access to the first hole.
  return p.holes;
}
function inside(p,x,y) {
  const a=p.width/2,b=p.height/2;
  if(p.shape==='oval'||p.shape==='circle') return (x/a)**2+(y/b)**2<=1;
  if(Math.abs(x)>a||Math.abs(y)>b)return false;
  if(p.shape!=='rounded')return true;
  const r=Math.min(p.radius,a,b);
  return Math.hypot(Math.max(0,Math.abs(x)-a+r),Math.max(0,Math.abs(y)-b+r))<=r+1e-9;
}
export function fitsHole(p,h,x=h.x,y=h.y) {
  // Match the 128-sided plate and 64-sided clearance used by the exporter,
  // with a small margin for the curved plate's chord approximation.
  const r=h.diameter/2+h.wall+0.025;
  for(let i=0;i<128;i++){
    const a=i*Math.PI/64;
    if(!inside(p,x+r*Math.cos(a),y+r*Math.sin(a)))return false;
  }
  return true;
}
export function limitHole(p,h,x,y) {
  if(!fitsHole(p,h,0,0))throw Error('底板太小，無法保留指定的孔邊厚度');
  if(fitsHole(p,h,x,y))return [x,y];
  let lo=0,hi=1;
  for(let i=0;i<36;i++){const m=(lo+hi)/2;if(fitsHole(p,h,x*m,y*m))lo=m;else hi=m;}
  return [x*lo,y*lo];
}
export function groupAnchor(holes) {
  const m=Math.floor(holes.length/2);
  return holes.length%2 ? [holes[m].x,holes[m].y] :
    [(holes[m-1].x+holes[m].x)/2,(holes[m-1].y+holes[m].y)/2];
}
// A common safe boundary keeps every center on one path even with different hole sizes.
const boundaryCache=new Map();
function boundaryPath(p) {
  const margin=Math.max(...p.holes.map(h=>h.diameter/2+h.wall));
  const key=JSON.stringify([p.shape,p.width,p.height,p.radius,margin]);
  if(boundaryCache.has(key))return boundaryCache.get(key);
  const count=720,points=[],lengths=[0];
  const clearance={diameter:margin*2,wall:0};
  for(let i=0;i<=count;i++){
    const a=i/count*Math.PI*2;
    points.push(limitHole(p,clearance,1000*Math.cos(a),1000*Math.sin(a)));
    if(i)lengths.push(lengths[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
  }
  const path={points,lengths,total:lengths[count],count};
  if(boundaryCache.size>=8)boundaryCache.delete(boundaryCache.keys().next().value);
  boundaryCache.set(key,path);return path;
}
function pathPoint(path,s) {
  const {points,lengths,total,count}=path;
  s=((s%total)+total)%total;
  let lo=0,hi=count;
  while(hi-lo>1){const m=(lo+hi)>>1;if(lengths[m]<=s)lo=m;else hi=m;}
  const t=(s-lengths[lo])/(lengths[hi]-lengths[lo]);
  return points[lo].map((v,i)=>v+(points[hi][i]-v)*t);
}
function firstDistance(path,measure,target) {
  const step=path.total/path.count;
  let previous=0;
  // Find the first forward crossing, including when the boundary turns a corner.
  for(let end=step;end<=path.total+step;end+=step){
    if(measure(end)>=target){
      let lo=previous,hi=end;
      for(let i=0;i<32;i++){const m=(lo+hi)/2;if(measure(m)<target)lo=m;else hi=m;}
      return (lo+hi)/2;
    }
    previous=end;
  }
  throw Error('指定孔距超過底板可用範圍，請減少孔中心距');
}
function arrangeByDistance(p,angle) {
  const path=boundaryPath(p),d=p.holeGroup.distance,n=p.holes.length;
  const index=(((angle%360)+360)%360)/360*path.count,lo=Math.floor(index);
  const center=path.lengths[lo]+(path.lengths[lo+1]-path.lengths[lo])*(index-lo);
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const positions=new Array(n),mid=Math.floor(n/2);
  if(n%2)positions[mid]=center;
  else {
    const half=firstDistance(path,t=>distance(pathPoint(path,center-t),pathPoint(path,center+t)),d);
    positions[mid-1]=center-half;positions[mid]=center+half;
  }
  for(let i=Math.ceil(n/2)-2;i>=0;i--){
    const next=positions[i+1],point=pathPoint(path,next);
    positions[i]=next-firstDistance(path,t=>distance(point,pathPoint(path,next-t)),d);
  }
  for(let i=mid+1;i<n;i++){
    const previous=positions[i-1],point=pathPoint(path,previous);
    positions[i]=previous+firstDistance(path,t=>distance(point,pathPoint(path,previous+t)),d);
  }
  if(positions[n-1]-positions[0]>=path.total-0.01)
    throw Error('孔組繞行超過一圈，請減少孔數或孔中心距');
  p.holes.forEach((h,i)=>{[h.x,h.y]=pathPoint(path,positions[i]);});
}
export function arrangeHoles(p,angle=p.holeGroup.angle) {
  p.holeGroup.angle=angle;
  if(p.holeGroup.distribution==='distance'){arrangeByDistance(p,angle);return;}
  const mid=(p.holes.length-1)/2;
  p.holes.forEach((h,i)=>{
    const a=(angle+(i-mid)*p.holeGroup.spacing)*Math.PI/180;
    [h.x,h.y]=limitHole(p,h,Math.cos(a)*1000,Math.sin(a)*1000);
  });
}
export function rotateHoles(p,angle,snap=true) {
  arrangeHoles(p,angle);
  if(snap){
    let [x,y]=groupAnchor(p.holes);
    // Anchor is the middle hole (odd) or middle pair's midpoint (even).
    const offset=Math.atan2(y,x)*180/Math.PI;
    const correction=Math.round(offset/90)*90-offset;
    if(Math.abs(correction)<5){for(let i=0;i<10;i++){[x,y]=groupAnchor(p.holes);const a=Math.atan2(y,x)*180/Math.PI;arrangeHoles(p,p.holeGroup.angle+Math.round(a/90)*90-a);}}
  }
}
export function constrainHoles(p) {
  ensureHoles(p);
  if(p.holeGroup.mode==='edge' && p.holes.length>=2)arrangeHoles(p);
  else for(const h of p.holes)[h.x,h.y]=limitHole(p,h,h.x,h.y);
}
