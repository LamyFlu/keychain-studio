import {ensureHoles} from './holes.js';
import {printDefaults,printSettings} from './model.js';

export const fresh=()=>({schema:'block-studio-keychain',version:1,...printDefaults,shape:'oval',width:60,height:32,radius:5,mode:'single',textMode:'inlay',baseColor:'#3C8D83',textColor:'#F3C56B',hole:{x:-24,y:0,diameter:4,wall:2},front:[{id:crypto.randomUUID(),text:'你好！',font:'sans',fontSize:8,width:38,x:-17,y:-5,align:'center',color:'#F3C56B',expand:0.1,visible:true}],back:[]});
export function valid(v,a,b){return typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;}
export function validate(q){if(q?.shape==='circle'&&q.width===q.height)q.shape='oval';if(q?.holes)q.hole=q.holes[0];if(!q||q.schema!=='block-studio-keychain'||q.version!==1||!['oval','rectangle','rounded'].includes(q.shape)||!valid(q.width,15,180)||!valid(q.height,15,180)||!valid(q.radius,0,40)||!['single','double'].includes(q.mode)||!['inlay','raised'].includes(q.textMode)||!/^#[0-9a-f]{6}$/i.test(q.baseColor)||!/^#[0-9a-f]{6}$/i.test(q.textColor)||!q.hole||!valid(q.hole.diameter,2,15)||!valid(q.hole.wall,1,8)||!valid(q.hole.x,-90,90)||!valid(q.hole.y,-90,90))throw Error('專案格式或底板數值不正確');ensureHoles(q);Object.assign(q,printSettings(q));let ids=new Set();for(const side of ['front','back']){if(!Array.isArray(q[side])||q[side].length>30)throw Error('文字框數量不正確');for(const b of q[side]){b.color??=q.textColor;b.expand??=0.1;b.visible??=true;if(!/^#[0-9a-f]{6}$/i.test(b.color)||!valid(b.expand,0,0.4)||typeof b.visible!=='boolean')throw Error('文字圖層顏色、加粗量或顯示狀態不正確');if(!b.id||ids.has(b.id)||typeof b.text!=='string'||b.text.length>300||!['sans','sans-bold','serif','serif-bold','wenkai'].includes(b.font)||!valid(b.fontSize,2,40)||!valid(b.width,4,20000)||!valid(b.x,-20000,20000)||!valid(b.y,-20000,20000)||!['left','center','right'].includes(b.align))throw Error('文字框資料不正確');ids.add(b.id);}}return q;}
export function fitBox(b,fonts,preserve='center'){
 const font=fonts[b.font];if(!font)return;
 const oldWidth=b.width,anchor=b.align==='right'?1:b.align==='center'?0.5:0;
 const width=Math.max(4,...b.text.split('\n').map(line=>font.getAdvanceWidth(line,b.fontSize,{kerning:true})+0.6+2*(b.expand??0.1)));
 b.width=Math.round(width*1000)/1000;
 if(preserve==='anchor')b.x+=(oldWidth-b.width)*anchor;
 else if(preserve==='center')b.x+=(oldWidth-b.width)/2;
 b.autoFit=true;
}
export function fitProject(project,fonts){for(const side of ['front','back'])for(const b of project[side])fitBox(b,fonts,'anchor');}

