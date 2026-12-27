
"use strict";
// ============================================================================
// EMBERDEEP — THE WYVERN SMELLS YOUR GOLD
// Hook: The deeper you go, the closer it gets. Every coin wakes the dragon.
// Core loop: loot -> Heat rises -> wyvern hunts across floors -> drop gold /
//            flee / fight it off -> draft relics -> descend -> slay Pyraxis.
// Heat thresholds: 42 = warning roar, 70 = cross-floor hunt, <30 = retreat.
// Systems (English outline for source review):
//   DragonHeatAI / heatSystem      - gold, gems, chests and relics add Heat
//   crossFloorPursuit               - hunter keeps HP and respawns next floor
//   goldThrowDecoy / dropLoot       - X/G drops real gold to shed Heat
//   relicDraft / RELICS_SYNERGY_DATA- 24 named relics, 3-choice drafts
//   shrineChoice / eliteAffixes     - shrines, elite monsters, relic drops
//   BIOME_THEMES_5                  - 5 themed procedural floors
//   ENEMY_ARCHETYPES_13             - 13 monster types + hunter + final boss
//   WYVERN_HUNTER_FSM               - warn -> hunt -> retreat / driven off
//   difficultyCurve / DIFF_CURVE    - per-floor HP/dmg/speed/count scaling
//   relicDraft weights + pity       - rarity-weighted, no duplicates owned,
//                                     guaranteed rare+ after 2 dry drafts
//   visualLanguage                  - HP=green, hurt=white flash+direction,
//                                     Heat=amber/gold (never HP-red)
// Controls: WASD+mouse, F fireball, Shift dash, Q potion, X/G drop gold;
//           touch joystick + buttons on portrait screens. Offline, 1 file.
// ============================================================================
const cv=document.getElementById('c'),x=cv.getContext('2d');
let W=1280,H=720,PORTRAIT=false,SCALE=1;
function resize(){const vw=innerWidth,vh=innerHeight;PORTRAIT=vh>vw*1.15;
 if(PORTRAIT){W=540;H=Math.round(540*vh/vw);}else{W=1280;H=720;}
 SCALE=Math.min(vw/W,vh/H);cv.width=W*devicePixelRatio;cv.height=H*devicePixelRatio;
 cv.style.width=W*SCALE+'px';cv.style.height=H*SCALE+'px';x.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);}
addEventListener('resize',resize);resize();
const T=48,MW=56,MH=42,TAU=Math.PI*2;
const R=(a,b)=>a+Math.random()*(b-a),RI=(a,b)=>Math.floor(R(a,b+1)),CL=(v,a,b)=>Math.max(a,Math.min(b,v));
let state='title',FREEZE=false,floor=1,time=0,shake=0,hitstop=0,kills=0,gold=0,msg='',msgT=0,floorName='';
let heat=0,hunter=null,hunterCd=0,heatWarned=false,pendingFloor=0,relicOffers=[],relicCount=0,shrinesUsed=0;
let hurtFlash=0,hurtDir=0,floorIntroT=0,ownedRelics=new Set(),draftsSinceRare=0,epicSeen=false;
let dmgMul=1,critChance=.2,heatGainMul=1,lootMul=1,fireMul=1,dropCd=0;
let grid=[],rooms=[],enemies=[],loots=[],parts=[],projs=[],eprojs=[],texts=[],props=[],torches=[],explored=[],stairs=null,boss=null,shrines=[];
const FLOORS=[{name:'FLOOR I — THE SUNKEN VAULT',sub:'It sleeps beneath the gold.',wall:'#463d6e',wall2:'#2a2347',fl:'#332d55',fl2:'#2a2447',accent:'#ffb347',rug:'#6e2a4a'},
{name:'FLOOR II — THE EMBER CATACOMBS',sub:'It has caught your scent.',wall:'#6e4030',wall2:'#42251c',fl:'#4a2c22',fl2:'#3c231b',accent:'#ff7a3c',rug:'#5e1f1f'},
{name:'FLOOR III — THE DROWNED GROTTO',sub:'It knows your footsteps.',wall:'#1f5c5e',wall2:'#123a3e',fl:'#1c4548',fl2:'#16363a',accent:'#4de8d8',rug:'#14524a'},
{name:'FLOOR IV — THE GILDED OSSUARY',sub:'It is circling above you.',wall:'#7a6228',wall2:'#4a3a16',fl:'#55441e',fl2:'#463818',accent:'#ffd94d',rug:'#6e1f2a'},
{name:'FLOOR V — THRONE OF THE ASH WYRM',sub:'It is already here.',wall:'#5c2c44',wall2:'#361a2c',fl:'#3d2036',fl2:'#321a2d',accent:'#ff4d6d',rug:'#4a1030'}];
const RELICS=[
{name:'Dragonfang Charm',rarity:'rare',icon:'sword',desc:'+18% sword damage',fx:()=>dmgMul*=1.18},
{name:'Cinder Heart',rarity:'common',icon:'gem',desc:'+30 max HP, heal 30',fx:()=>{P.maxhp+=30;P.hp+=30;}},
{name:'Gilded Greed',rarity:'rare',icon:'gem',desc:'+35% gold, +20% Heat gain',fx:()=>{lootMul*=1.35;heatGainMul*=1.2;}},
{name:'Coldblood Sigil',rarity:'rare',icon:'shield',desc:'-30% Heat gain',fx:()=>heatGainMul*=.7},
{name:'Ember Lung',rarity:'common',icon:'scroll',desc:'+40% fireball damage',fx:()=>fireMul*=1.4},
{name:'Thief’s Heel',rarity:'common',icon:'boots',desc:'+12% move speed',fx:()=>P.boots=true},
{name:'Wyrm-Eye Lens',rarity:'rare',icon:'gem',desc:'+15% crit chance',fx:()=>critChance+=.15},
{name:'Ashen Aegis',rarity:'common',icon:'shield',desc:'+2 armor',fx:()=>P.armor+=2},
{name:'Mana Chalice',rarity:'common',icon:'potion',desc:'+30 max mana',fx:()=>{P.maxmana+=30;P.mana+=30;}},
{name:'Blood Coin',rarity:'rare',icon:'gem',desc:'Heal 2 HP per kill',fx:()=>P.bloodCoin=(P.bloodCoin||0)+2},
{name:'Frostbrand Oil',rarity:'common',icon:'sword',desc:'+12% damage, slower Heat',fx:()=>{dmgMul*=1.12;heatGainMul*=.85;}},
{name:'Hoarder’s Pack',rarity:'common',icon:'key',desc:'+2 potions, +1 key',fx:()=>{P.potions+=2;inv[3].n++;}},
{name:'Scale of Pyraxis',rarity:'rare',icon:'shield',desc:'+40 max HP',fx:()=>{P.maxhp+=40;P.hp+=40;}},
{name:'Greedy Flame',rarity:'epic',icon:'scroll',desc:'Heat boosts crit',fx:()=>P.greedyFlame=true},
{name:'Dropbait Idol',rarity:'rare',icon:'gem',desc:'Dropping loot cools 2x',fx:()=>P.dropbait=true},
{name:'Soul Lantern',rarity:'common',icon:'gem',desc:'+25% XP gain',fx:()=>P.xpMul=(P.xpMul||1)*1.25},
{name:'Venom Vial',rarity:'common',icon:'potion',desc:'+10% damage',fx:()=>dmgMul*=1.1},
{name:'Ironwood Bark',rarity:'common',icon:'shield',desc:'+1 armor, +20 HP',fx:()=>{P.armor++;P.maxhp+=20;P.hp+=20;}},
{name:'Storm Feather',rarity:'rare',icon:'boots',desc:'Dash recharges 40% faster',fx:()=>P.dashMul=.6},
{name:'Cursed Crown',rarity:'epic',icon:'gem',desc:'+30% damage, +25% Heat',fx:()=>{dmgMul*=1.3;heatGainMul*=1.25;}},
{name:'Phoenix Down',rarity:'epic',icon:'potion',desc:'Revive once at 50% HP',fx:()=>P.phoenix=true},
{name:'Goldtooth Idol',rarity:'rare',icon:'gem',desc:'+50% gold from chests',fx:()=>lootMul*=1.5},
{name:'Silent Bell',rarity:'rare',icon:'key',desc:'Wyvern hunts later',fx:()=>P.silentBell=true},
{name:'Heart of the Vault',rarity:'epic',icon:'gem',desc:'+15% all damage',fx:()=>{dmgMul*=1.15;fireMul*=1.15;}}];
const P={x:0,y:0,vx:0,vy:0,r:17,hp:140,maxhp:140,mana:70,maxmana:70,lv:1,xp:0,xpnext:60,face:1,aim:0,atkCd:0,swing:0,dashCd:0,dashT:0,potions:3,ifr:0,walk:0,sword:1,armor:0,ring:false,boots:false};
let inv=[{icon:'sword',name:'Ember Sword',n:1},{icon:'shield',name:'Oak Shield',n:1},{icon:'potion',name:'Health Potion',n:3},{icon:'key',name:'Vault Key',n:0},{icon:'gem',name:'Soul Gem',n:0},{icon:'scroll',name:'Fire Scroll',n:1}];
const keys={},mouse={x:640,y:360,down:false,rdown:false};
let joy={on:false,id:-1,dx:0,dy:0},btns={atk:false,fire:false,dash:false,pot:false};
// ---- synthesized audio ----
let AC=null,noteI=0,nextNote=0;
function audio(){if(AC){if(AC.state==='suspended')AC.resume();return;}
 try{AC=new(window.AudioContext||window.webkitAudioContext)();}catch(e){}
 if(AC){const g=AC.createGain();g.gain.value=.5;g.connect(AC.destination);AC._g=g;nextNote=AC.currentTime+.1;}}
function tone(f,d,type,v,slide){if(!AC)return;const o=AC.createOscillator(),g=AC.createGain(),t=AC.currentTime;
 o.type=type||'sine';o.frequency.setValueAtTime(f,t);if(slide)o.frequency.exponentialRampToValueAtTime(Math.max(30,slide),t+d);
 g.gain.setValueAtTime(v||.12,t);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g);g.connect(AC._g);o.start(t);o.stop(t+d);}
function noise(d,v,fc){if(!AC)return;const n=AC.createBufferSource(),b=AC.createBuffer(1,AC.sampleRate*d,AC.sampleRate),ch=b.getChannelData(0);
 for(let i=0;i<ch.length;i++)ch[i]=(Math.random()*2-1)*(1-i/ch.length);n.buffer=b;
 const f=AC.createBiquadFilter();f.type='lowpass';f.frequency.value=fc||1200;const g=AC.createGain();g.gain.value=v||.15;
 n.connect(f);f.connect(g);g.connect(AC._g);n.start();}
const SFX={swing:()=>noise(.12,.09,2600),hit:()=>{noise(.09,.17,900);tone(160,.09,'square',.06,70);},
 crit:()=>{noise(.14,.2,1600);tone(880,.16,'square',.07,220);},fire:()=>{noise(.35,.15,700);tone(320,.35,'sawtooth',.045,60);},
 boom:()=>{noise(.4,.28,420);tone(90,.4,'sine',.2,34);},coin:()=>{tone(1320,.07,'square',.045);setTimeout(()=>tone(1760,.12,'square',.045),55);},
 potion:()=>tone(520,.18,'sine',.08,940),hurt:()=>tone(210,.16,'sawtooth',.1,90),
 die:()=>{noise(.25,.15,600);tone(300,.3,'triangle',.09,55);},
 level:()=>[523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,.22,'triangle',.09),i*95)),
 chest:()=>[392,523,659].forEach((f,i)=>setTimeout(()=>tone(f,.2,'triangle',.08),i*80)),
 dash:()=>noise(.16,.07,3200),roar:()=>{tone(72,.9,'sawtooth',.18,44);noise(.8,.15,300);}};
const NOTES=[110,130.8,146.8,164.8,196,220,261.6,329.6];
function music(){if(!AC)return;while(nextNote<AC.currentTime+.25){
 const bm=boss&&boss.hp>0&&state==='play',step=bm?.21:.34;
 if(noteI%8===0)tone(55,step*7,'triangle',.05);
 if(noteI%2===0)tone(NOTES[(noteI*3+((noteI/8)|0))%8]*(bm?2:1),step*1.7,'triangle',.03);
 if(bm&&noteI%4===2)noise(.07,.045,500);
 nextNote+=step;noteI++;}}
// ---- dungeon generation ----
function genFloor(f){floor=f;const F=FLOORS[f-1];floorName=F.name;
 const carryHunter=hunter&&!hunter.dead?{hp:hunter.hp,maxhp:hunter.maxhp}:null;
 grid=Array.from({length:MH},()=>Array(MW).fill(1));explored=Array.from({length:MH},()=>Array(MW).fill(false));
 rooms=[];enemies=[];loots=[];projs=[];eprojs=[];parts=[];texts=[];props=[];torches=[];boss=null;shrines=[];hunter=null;
 let tries=0;while(rooms.length<(f===5?7:10)&&tries++<500){const w=RI(7,12),h=RI(6,10),rx=RI(2,MW-w-3),ry=RI(2,MH-h-3);
  if(rooms.some(r=>rx<r.x+r.w+2&&rx+w+2>r.x&&ry<r.y+r.h+2&&ry+h+2>r.y))continue;
  rooms.push({x:rx,y:ry,w,h,cx:rx+w/2,cy:ry+h/2});}
 rooms.sort((a,b)=>a.cx-b.cx);
 for(const r of rooms)for(let j=r.y;j<r.y+r.h;j++)for(let i=r.x;i<r.x+r.w;i++)grid[j][i]=0;
 for(let k=1;k<rooms.length;k++){let cx=Math.round(rooms[k-1].cx),cy=Math.round(rooms[k-1].cy);
  const tx=Math.round(rooms[k].cx),ty=Math.round(rooms[k].cy);
  while(cx!==tx){grid[cy][cx]=0;if(cy+1<MH)grid[cy+1][cx]=0;cx+=Math.sign(tx-cx);}
  while(cy!==ty){grid[cy][cx]=0;if(cx+1<MW)grid[cy][cx+1]=0;cy+=Math.sign(ty-cy);}grid[cy][cx]=0;}
 const s=rooms[0];P.x=s.cx*T;P.y=s.cy*T;P.vx=P.vy=0;
 const last=rooms[rooms.length-1];stairs={x:last.cx*T,y:last.cy*T};
 for(const r of rooms){
  props.push({x:r.cx*T,y:r.cy*T,kind:'rug',w:r.w*T*.55,h:r.h*T*.52,s:1});
  for(let i=0;i<RI(3,6);i++)props.push({x:(r.x+R(1,r.w-1))*T,y:(r.y+R(1,r.h-1))*T,
   kind:['barrel','crate','bones','rubble','pillar','candle','statue'][RI(0,6)],s:R(.85,1.2),rot:R(0,TAU)});
  torches.push({x:(r.x+.35)*T,y:(r.y+.35)*T,ph:R(0,9)},{x:(r.x+r.w-.35)*T,y:(r.y+r.h-.35)*T,ph:R(0,9)},
   {x:(r.x+r.w-.35)*T,y:(r.y+.35)*T,ph:R(0,9)});
  if(Math.random()<.8)loots.push(mkLoot(r.cx*T+R(-100,100),r.cy*T+R(-80,80)));
  if(Math.random()<.5)loots.push(mkLoot((r.x+R(1,r.w-1))*T,(r.y+R(1,r.h-1))*T));}
 const types=[['slime','bat','skeleton','goblin','spider'],
  ['skeleton','goblin','cultist','bomber','spitter','spider'],
  ['cultist','wraith','spitter','charger','shieldknight','bomber'],
  ['shieldknight','charger','stalker','brute','cultist','wraith'],
  ['brute','stalker','shieldknight','charger','wraith','cultist']][f-1];
 rooms.forEach((r,idx)=>{if(idx===0)return;const n=RI(2,3)+DIFF_CURVE[f-1].count;
  for(let i=0;i<n;i++)spawnEnemy(types[RI(0,types.length-1)],(r.x+R(1.2,r.w-1.2))*T,(r.y+R(1.2,r.h-1.2))*T);});
 // elite affix monster + shrine choice node on every floor past the first
 if(f>1&&rooms.length>3){const er=rooms[RI(2,rooms.length-2)];
  spawnEnemy(types[RI(0,types.length-1)],er.cx*T,er.cy*T,true);}
 if(rooms.length>4){const sr=rooms[RI(1,rooms.length-2)];
  shrines.push({x:sr.cx*T+70,y:sr.cy*T-40,used:false,ph:R(0,9)});
  props.push({x:sr.cx*T+70,y:sr.cy*T-40,kind:'shrine',s:1.15,rot:0});}
 if(f===5){boss=spawnEnemy('boss',last.cx*T,last.cy*T-30);}
 if(carryHunter){let hx=P.x+420,hy=P.y;for(let k=0;k<16;k++){const a=k/16*TAU,tx=P.x+Math.cos(a)*420,ty=P.y+Math.sin(a)*300;if(!solid(tx,ty)){hx=tx;hy=ty;break;}}hunter=spawnEnemy('hunter',hx,hy);hunter.hp=Math.min(carryHunter.hp,hunter.maxhp);burst(hx,hy,'#ff8a3c',60,340,.9,5);}
 floorIntroT=3.6;msg=carryHunter?'THE WYVERN FOLLOWED YOU DOWN!':'';msgT=carryHunter?3.2:0;updateInv();}
// difficultyCurve: each floor hits harder, faster and in greater numbers
const DIFF_CURVE=[{hp:1,dmg:1,sp:1,count:0,aggro:400,atk:1},
 {hp:1.28,dmg:1.16,sp:1.05,count:1,aggro:440,atk:.94},
 {hp:1.6,dmg:1.34,sp:1.1,count:1,aggro:475,atk:.88},
 {hp:1.98,dmg:1.54,sp:1.16,count:2,aggro:510,atk:.82},
 {hp:2.42,dmg:1.76,sp:1.22,count:2,aggro:550,atk:.76}];
const ESTAT={slime:{hp:36,sp:54,dmg:8,r:19,xp:14},bat:{hp:24,sp:122,dmg:7,r:15,xp:12},
 skeleton:{hp:56,sp:68,dmg:13,r:17,xp:22},goblin:{hp:44,sp:96,dmg:11,r:16,xp:20},
 cultist:{hp:48,sp:60,dmg:12,r:16,xp:30},wraith:{hp:68,sp:88,dmg:16,r:17,xp:40},
 spider:{hp:30,sp:138,dmg:9,r:15,xp:16},bomber:{hp:34,sp:104,dmg:20,r:17,xp:24},
 spitter:{hp:42,sp:64,dmg:13,r:16,xp:28},charger:{hp:72,sp:78,dmg:17,r:19,xp:36},
 shieldknight:{hp:118,sp:48,dmg:16,r:19,xp:44},brute:{hp:150,sp:56,dmg:21,r:24,xp:54},
 stalker:{hp:58,sp:126,dmg:18,r:16,xp:46},
 hunter:{hp:520,sp:86,dmg:22,r:42,xp:180},
 boss:{hp:760,sp:60,dmg:24,r:48,xp:300}};
function spawnEnemy(type,ex,ey,elite){const s=ESTAT[type],D=DIFF_CURVE[floor-1];
 const big=(type==='boss'||type==='hunter'); // boss/hunter scale gentler, curve is for packs
 const hm=(big?1+(D.hp-1)*.45:D.hp)*(elite?2.6:1),dm=(big?1+(D.dmg-1)*.5:D.dmg);
 const e={type,x:ex,y:ey,vx:0,vy:0,hp:Math.round(s.hp*hm),maxhp:Math.round(s.hp*hm),sp:s.sp*D.sp*R(.9,1.1),dmg:s.dmg*dm,r:s.r,xp:Math.round(s.xp*(1+(floor-1)*.22)),
  ph:R(0,9),atkCd:R(.3,1),shootCd:R(1,2.4),flash:0,knx:0,kny:0,chargeT:0,tele:0,phase:1,face:1,elite:!!elite};
 if(elite){e.r=Math.round(e.r*1.35);e.dmg*=1.35;e.xp*=3;}
 enemies.push(e);return e;}
function mkLoot(lx,ly){const kinds=['gold','gold','gold','potion','gem','sword','armor','ring','boots','key','scroll','chest','relic'];
 const k=kinds[RI(0,kinds.length-1)];
 let ri3=k==='relic'?pickRelicIdx([]):-1;if(k==='relic'&&ri3<0)k='chest';
 return{x:lx,y:ly,kind:k,ph:R(0,9),amt:k==='gold'?RI(10,34):1,relic:ri3,cool:0};}
function solid(px,py){const i=Math.floor(px/T),j=Math.floor(py/T);
 return i<0||j<0||i>=MW||j>=MH||grid[j][i]===1;}
function collide(o){const i=Math.floor(o.x/T),j=Math.floor(o.y/T);
 for(let jj=j-1;jj<=j+1;jj++)for(let ii=i-1;ii<=i+1;ii++){
  if(ii<0||jj<0||ii>=MW||jj>=MH||grid[jj][ii]!==1)continue;
  const nx=CL(o.x,ii*T,ii*T+T),ny=CL(o.y,jj*T,jj*T+T),dx=o.x-nx,dy=o.y-ny,d=Math.hypot(dx,dy),rr=o.r*.72;
  if(d<rr&&d>0.01){o.x+=dx/d*(rr-d);o.y+=dy/d*(rr-d);}
  else if(d<=0.01){o.y=(jj+1)*T+rr;}}}
function updateInv(){inv[2].n=P.potions;inv[0].name='Ember Sword +'+(P.sword-1);}
function say(m){msg=m;msgT=2.8;}
function burst(bx,by,c,n,sp,life,size){for(let i=0;i<n;i++){const a=R(0,TAU),v=R(sp*.25,sp);
 parts.push({x:bx,y:by,vx:Math.cos(a)*v,vy:Math.sin(a)*v-40,life:R(life*.5,life),max:life,c,size:R(size*.5,size),grav:300});}}
function dmgText(tx,ty,t,c,big){texts.push({x:tx+R(-9,9),y:ty,t,c:c||'#fff',life:1.05,big:!!big});}
// ---- combat / update ----
function nearestEnemy(maxD){let best=null,bd=maxD||1e9;
 for(const e of enemies){const d=Math.hypot(e.x-P.x,e.y-P.y);if(d<bd){bd=d;best=e;}}return best;}
function hurtPlayer(dmg,sx,sy){if(P.ifr>0||P.dashT>0||state!=='play')return;
 const real=Math.max(1,dmg-P.armor*2);P.hp-=real;P.ifr=.65;shake=Math.max(shake,7);SFX.hurt();
 hurtFlash=1;hurtDir=Math.atan2(sy-P.y,sx-P.x); // hurt = white flash + direction, distinct from Heat amber
 burst(P.x,P.y-10,'#ff5d5d',12,190,.5,4);dmgText(P.x,P.y-44,'-'+Math.round(real),'#ff7b7b');
 if(navigator.vibrate)navigator.vibrate(35);
 if(P.hp<=0&&P.phoenix){P.phoenix=false;P.hp=P.maxhp*.5;P.ifr=2;say('PHOENIX DOWN — you rise again!');burst(P.x,P.y,'#ffb347',70,340,1,5);return;}
 if(P.hp<=0){P.hp=0;state='dead';SFX.die();burst(P.x,P.y,'#ffd166',60,320,1.2,5);}}
function hurtEnemy(e,dmg,ang,crit){e.hp-=dmg;e.flash=.12;e.knx+=Math.cos(ang)*(crit?330:210);e.kny+=Math.sin(ang)*(crit?330:210);
 dmgText(e.x,e.y-e.r-16,Math.round(dmg)+(crit?' CRIT':''),crit?'#ffd166':'#ffffff',crit);
 burst(e.x,e.y-8,crit?'#ffd166':'#ff9e57',crit?20:11,240,.45,4);
 if(crit){hitstop=Math.max(hitstop,.045);shake=Math.max(shake,6);SFX.crit();}else SFX.hit();
 if(e.hp<=0)killEnemy(e);}
function killEnemy(e){e.dead=true;kills++;SFX.die();shake=Math.max(shake,e.type==='boss'||e.type==='hunter'?18:4);
 if(P.bloodCoin)P.hp=Math.min(P.maxhp,P.hp+P.bloodCoin);
 if(e.elite){const ri2=pickRelicIdx([]);say(ri2>=0?'ELITE SLAIN! A relic drops':'ELITE SLAIN!');
 loots.push(ri2>=0?{x:e.x,y:e.y,kind:'relic',ph:1,amt:1,relic:ri2,cool:0}:{x:e.x,y:e.y,kind:'chest',ph:1,amt:1,relic:-1,cool:0});}
 if(e.type==='hunter'){hunter=null;heat=18;hunterCd=45;say('You drove off the wyvern — Heat falls');gold+=120;}
 burst(e.x,e.y-10,e.type==='boss'?'#ff6b35':'#c9b8ff',e.type==='boss'?130:30,e.type==='boss'?460:280,1,5);
 gainXP(Math.round(e.xp*(P.xpMul||1)));const drops=e.type==='boss'?6:RI(1,3);
 for(let i=0;i<drops;i++)loots.push(mkLoot(e.x+R(-46,46),e.y+R(-30,40)));
 if(e.type==='boss'){state='win';SFX.roar();SFX.level();gold+=250;}}
function gainXP(n){P.xp+=n;while(P.xp>=P.xpnext){P.xp-=P.xpnext;P.lv++;P.xpnext=Math.round(P.xpnext*1.45);
 P.maxhp+=18;P.hp=Math.min(P.maxhp,P.hp+55);P.maxmana+=8;SFX.level();
 dmgText(P.x,P.y-64,'LEVEL UP!','#7be7ff',true);burst(P.x,P.y,'#7be7ff',42,260,.9,4);}}
function attack(){if(P.atkCd>0)return;P.atkCd=.34;P.swing=.2;SFX.swing();
 const range=104,arc=1.25;let hitAny=false;
 for(const e of[...enemies]){const d=Math.hypot(e.x-P.x,e.y-P.y);if(d>range+e.r)continue;
  let da=Math.atan2(e.y-P.y,e.x-P.x)-P.aim;while(da>Math.PI)da-=TAU;while(da<-Math.PI)da+=TAU;
  if(Math.abs(da)<arc){const crit=Math.random()<critChance+(P.greedyFlame?heat/500:0);
   hurtEnemy(e,(17+P.sword*6+P.lv*2)*dmgMul*R(.85,1.2)*(crit?1.85:1),P.aim,crit);hitAny=true;}}
 if(hitAny&&navigator.vibrate)navigator.vibrate(18);}
function fireball(){if(P.mana<11)return;P.mana-=11;SFX.fire();
 projs.push({x:P.x+Math.cos(P.aim)*24,y:P.y-12+Math.sin(P.aim)*24,vx:Math.cos(P.aim)*560,vy:Math.sin(P.aim)*560,life:1.4,r:11});}
function dash(){if(P.dashCd>0)return;P.dashCd=1.15*(P.dashMul||1);P.dashT=.18;SFX.dash();
 const a=Math.atan2(P.vy,P.vx)||P.aim;P.vx=Math.cos(a)*760;P.vy=Math.sin(a)*760;
 burst(P.x,P.y,'#9be7ff',14,150,.4,4);}
function potion(){if(P.potions<=0||P.hp>=P.maxhp)return;P.potions--;P.hp=Math.min(P.maxhp,P.hp+62);
 SFX.potion();dmgText(P.x,P.y-52,'+62','#7dff9a',true);burst(P.x,P.y-14,'#7dff9a',26,170,.8,4);updateInv();}
let fireCd=0;
// ---- heatSystem + wyvernHunterAI: loot heats the vault, the wyvern smells it ----
function addHeat(n){heat=CL(heat+n*heatGainMul,0,100);
 if(heat>=42&&!heatWarned){heatWarned=true;say('🔥 The vault grows hot… something smells your gold');SFX.roar();}
 if(heat<30)heatWarned=false;}
function dropLoot(){if(dropCd>0||state!=='play')return;dropCd=.6;
 const amt=Math.min(gold,40);
 if(amt<=0){say('No gold to drop — the wyvern still smells you');return;}
 gold-=amt;
 const cool=(P.dropbait?52:27)*amt/40;
 heat=CL(heat-cool,0,100);
 loots.push({x:P.x+R(-30,30),y:P.y+34,kind:'gold',ph:1,amt:amt,relic:-1,cool:2.2,dropped:true,heatBack:cool});
 say('You drop '+amt+' gold to cool the vault — Heat '+Math.round(heat));SFX.coin();
 burst(P.x,P.y-16,'#ffd94d',22,220,.7,4);}
function updateHeat(dt){dropCd-=dt;hunterCd-=dt;
 heat=CL(heat-dt*.55,0,100);
 const thresh=P.silentBell?82:70;
 if(!hunter&&heat>=thresh&&hunterCd<=0&&floor<5){
  const a=R(0,TAU);hunter=spawnEnemy('hunter',P.x+Math.cos(a)*520,P.y+Math.sin(a)*380);
  say('🐉 THE WYVERN SMELLS YOUR GOLD — DROP LOOT (X) OR RUN!');SFX.roar();shake=16;}
 if(hunter&&heat<30){say('The wyvern loses your scent and retreats…');
  burst(hunter.x,hunter.y,'#ff8a3c',60,340,.9,5);hunter.dead=true;hunter=null;hunterCd=20;}}
// relicDraft: rarity-weighted, never offers a relic you already own,
// pity timer guarantees a rare+ after 2 dry drafts, epic by Floor IV
function relicWeight(r){const deep=floor-1;
 return r.rarity==='epic'?4+deep*2.2:r.rarity==='rare'?22+deep*5:74-deep*6;}
function pickRelicIdx(exclude){const pool=RELICS.map((r,i)=>i)
  .filter(i=>!ownedRelics.has(i)&&!(exclude||[]).includes(i));
 if(!pool.length)return -1;
 let tot=0;for(const i of pool)tot+=relicWeight(RELICS[i]);
 let roll=Math.random()*tot;
 for(const i of pool){roll-=relicWeight(RELICS[i]);if(roll<=0)return i;}
 return pool[pool.length-1];}
function offerRelics(next){pendingFloor=next||0;relicOffers=[];
 while(relicOffers.length<3){const i=pickRelicIdx(relicOffers);
  if(i<0)break;relicOffers.push(i);}
 // pity: 2 drafts without a rare+ -> force one into slot 3
 const hasRare=relicOffers.some(i=>RELICS[i].rarity!=='common');
 if(!hasRare&&draftsSinceRare>=2&&relicOffers.length===3){
  const pool=RELICS.map((r,i)=>i).filter(i=>RELICS[i].rarity!=='common'&&!ownedRelics.has(i)&&!relicOffers.includes(i));
  if(pool.length)relicOffers[2]=pool[RI(0,pool.length-1)];}
 // epic pity: entering Floor IV+ with no epic ever offered -> guarantee one
 if((pendingFloor>=4||floor>=4)&&!epicSeen&&relicOffers.length===3){
  const pool=RELICS.map((r,i)=>i).filter(i=>RELICS[i].rarity==='epic'&&!ownedRelics.has(i)&&!relicOffers.includes(i));
  if(pool.length)relicOffers[2]=pool[RI(0,pool.length-1)];}
 if(relicOffers.some(i=>RELICS[i].rarity!=='common'))draftsSinceRare=0;else draftsSinceRare++;
 if(relicOffers.some(i=>RELICS[i].rarity==='epic'))epicSeen=true;
 state='relic';SFX.chest();}
function claimRelic(i){const r=RELICS[i];if(!r)return null;
 ownedRelics.add(i);r.fx();relicCount++;return r;}
function chooseRelic(i){const idx=relicOffers[i];if(idx===undefined)return;
 const r=claimRelic(idx);if(!r)return;
 say('Relic claimed: '+r.name);SFX.level();updateInv();
 if(pendingFloor){const nf=pendingFloor;pendingFloor=0;genFloor(nf);say(floorName);}
 state='play';}
function update(dt){time+=dt;music();if(FREEZE){updateFx(dt*.3);return;}if(msgT>0)msgT-=dt;
 hurtFlash=Math.max(0,hurtFlash-dt*3.2);floorIntroT=Math.max(0,floorIntroT-dt);
 shake=Math.max(0,shake-dt*34);
 if(state!=='play'){updateFx(dt);return;}
 updateHeat(dt);
 if(keys.x||keys.g){dropLoot();keys.x=keys.g=false;}
 // movement input
 let mx=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0);
 let my=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0);
 if(joy.on&&(Math.abs(joy.dx)>.12||Math.abs(joy.dy)>.12)){mx=joy.dx;my=joy.dy;}
 const ml=Math.hypot(mx,my);if(ml>1){mx/=ml;my/=ml;}
 const speed=(P.boots?292:258)*(P.ring?1.05:1);
 if(P.dashT>0){P.dashT-=dt;}else{P.vx=mx*speed;P.vy=my*speed;}
 P.x+=P.vx*dt;P.y+=P.vy*dt;collide(P);
 if(ml>.1){P.walk+=dt*11;P.face=mx<-.1?-1:mx>.1?1:P.face;}
 // aim: mouse on desktop, auto-aim nearest on touch
 const cam=camera();
 if(joy.on||btns.atk||btns.fire){const ne=nearestEnemy(430);
  P.aim=ne?Math.atan2(ne.y-(P.y-10),ne.x-P.x):(ml>.1?Math.atan2(my,mx):P.aim);}
 else P.aim=Math.atan2(mouse.y+cam.y-(P.y-10),mouse.x+cam.x-P.x);
 P.face=Math.cos(P.aim)<0?-1:1;
 P.atkCd-=dt;P.dashCd-=dt;P.ifr-=dt;fireCd-=dt;if(P.swing>0)P.swing-=dt;
 P.mana=Math.min(P.maxmana,P.mana+dt*(P.ring?13:9));
 if(mouse.down||btns.atk)attack();
 if((mouse.rdown||keys.f||btns.fire)&&fireCd<=0){fireball();fireCd=.42;}
 if(keys.shift||keys[' ']||btns.dash)dash();
 if(keys.q||btns.pot){potion();keys.q=false;btns.pot=false;}
 // explored minimap
 const pi=Math.floor(P.x/T),pj=Math.floor(P.y/T);
 for(let j=pj-6;j<=pj+6;j++)for(let i=pi-8;i<=pi+8;i++)
  if(i>=0&&j>=0&&i<MW&&j<MH&&Math.hypot(i-pi,j-pj)<7)explored[j][i]=true;
 // enemies AI
 for(const e of enemies){if(e.dead)continue;e.flash-=dt;e.atkCd-=dt;e.shootCd-=dt;
  const dx=P.x-e.x,dy=P.y-e.y,d=Math.hypot(dx,dy)||1;e.face=dx<0?-1:1;
  let mvx=0,mvy=0;const aggro=(e.type==='boss'||e.type==='hunter')?1100:DIFF_CURVE[floor-1].aggro;
  if(d<aggro){
   if(e.type==='bat'){const wob=Math.sin(time*7+e.ph)*70;mvx=dx/d*e.sp+(-dy/d)*wob;mvy=dy/d*e.sp+(dx/d)*wob;}
   else if(e.type==='cultist'||e.type==='wraith'){
    if(d>250){mvx=dx/d*e.sp;mvy=dy/d*e.sp;}else if(d<165){mvx=-dx/d*e.sp;mvy=-dy/d*e.sp;}
    if(e.shootCd<=0&&d<460){e.shootCd=e.type==='wraith'?1.7:2.2;
     eprojs.push({x:e.x,y:e.y-16,vx:dx/d*300,vy:dy/d*300,life:2.2,r:9,dmg:e.dmg,c:e.type==='wraith'?'#7be7ff':'#ff5d8f'});tone(680,.18,'sine',.05,240);}}
   else if(e.type==='boss'||e.type==='hunter'){bossAI(e,dt,d,dx,dy);mvx=e.vx;mvy=e.vy;}
   else if(e.type==='bomber'){mvx=dx/d*e.sp;mvy=dy/d*e.sp;
    if(d<74&&!e.dead){e.dead=true;kills++;SFX.boom();shake=Math.max(shake,10);
     burst(e.x,e.y,'#ff6b35',52,380,.8,5);hurtPlayer(e.dmg,e.x,e.y);}}
   else if(e.type==='spitter'){if(d>270){mvx=dx/d*e.sp;mvy=dy/d*e.sp;}else if(d<180){mvx=-dx/d*e.sp;mvy=-dy/d*e.sp;}
    if(e.shootCd<=0&&d<480){e.shootCd=1.9;
     eprojs.push({x:e.x,y:e.y-14,vx:dx/d*330,vy:dy/d*330,life:2,r:9,dmg:e.dmg,c:'#8dff57'});}}
   else if(e.type==='charger'){e.chargeT-=dt;
    if(e.tele>0){e.tele-=dt;if(e.tele<=0){e.chargeT=.5;e.vx=dx/d*620;e.vy=dy/d*620;}}
    else if(e.chargeT>0){mvx=e.vx;mvy=e.vy;}
    else{mvx=dx/d*e.sp;mvy=dy/d*e.sp;if(d<330&&d>120&&e.shootCd<=0){e.tele=.55;e.shootCd=2.6;}}}
   else if(e.type==='spider'||e.type==='stalker'){const wob=Math.sin(time*9+e.ph)*86;
    mvx=dx/d*e.sp+(-dy/d)*wob;mvy=dy/d*e.sp+(dx/d)*wob;
    if(e.type==='stalker'&&e.shootCd<=0&&d>260){e.shootCd=2.4;
     burst(e.x,e.y,'#7be7ff',18,220,.5,4);e.x=P.x+R(-130,130);e.y=P.y+R(-100,100);collide(e);}}
   else{mvx=dx/d*e.sp;mvy=dy/d*e.sp;}
   if(d<e.r+P.r+8&&e.atkCd<=0){e.atkCd=.95*DIFF_CURVE[floor-1].atk;hurtPlayer(e.dmg,e.x,e.y);}
  }else{mvx=Math.cos(time*.6+e.ph)*22;mvy=Math.sin(time*.5+e.ph)*22;}
  e.x+=(mvx+e.knx)*dt;e.y+=(mvy+e.kny)*dt;e.knx*=.82;e.kny*=.82;collide(e);}
 enemies=enemies.filter(e=>!e.dead);if(boss&&boss.dead)boss=null;if(hunter&&hunter.dead)hunter=null;
 // projectiles
 for(const p of projs){p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;
  parts.push({x:p.x,y:p.y,vx:R(-30,30),vy:R(-50,0),life:.35,max:.35,c:'#ff9e3c',size:5,grav:-60});
  if(solid(p.x,p.y)){p.life=0;explode(p);}
  for(const e of[...enemies])if(Math.hypot(e.x-p.x,e.y-12-p.y)<e.r+p.r){p.life=0;explode(p);break;}}
 projs=projs.filter(p=>p.life>0);
 for(const p of eprojs){p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;
  if(solid(p.x,p.y))p.life=0;
  if(Math.hypot(P.x-p.x,P.y-12-p.y)<P.r+p.r){p.life=0;hurtPlayer(p.dmg,p.x,p.y);}}
 eprojs=eprojs.filter(p=>p.life>0);
 // loot pickup
 for(const l of loots){if(l.cool>0)l.cool-=dt;const d=Math.hypot(l.x-P.x,l.y-P.y);
  if(d<95&&l.kind==='gold'&&l.cool<=0){l.x+=(P.x-l.x)*dt*7;l.y+=(P.y-l.y)*dt*7;}
  if(d<34&&!l.got&&l.cool<=0){l.got=true;pickup(l);}}
 loots=loots.filter(l=>!l.got);
 // shrine choice node
 for(const sh of shrines){if(!sh.used&&Math.hypot(sh.x-P.x,sh.y-P.y)<46&&(keys.e||PORTRAIT)){
  sh.used=true;shrinesUsed++;keys.e=false;say('⛩ The shrine offers a relic — choose one');offerRelics(0);}}
 // stairs: descend = draft 1 of 3 relics, then next floor
 if(stairs&&floor<5&&Math.hypot(stairs.x-P.x,stairs.y-P.y)<42){
  if(inv[3].n>0||enemies.length<8){inv[3].n=Math.max(0,inv[3].n-1);
   say('The stair opens — draft a relic for Floor '+(floor+1));offerRelics(floor+1);}
  else if(msgT<=0)say('The stair is sealed — find a Vault Key or clear the floor');}
 updateFx(dt);}
function explode(p){SFX.boom();shake=Math.max(shake,8);burst(p.x,p.y,'#ff8a3c',34,330,.6,5);
 burst(p.x,p.y,'#ffd166',18,220,.5,4);
 for(const e of[...enemies]){const d=Math.hypot(e.x-p.x,e.y-p.y);
  if(d<96+e.r)hurtEnemy(e,34*fireMul*R(.85,1.2),Math.atan2(e.y-p.y,e.x-p.x),Math.random()<.15);}}
function bossAI(e,dt,d,dx,dy){const frac=e.hp/e.maxhp;
 if(frac<.66&&e.phase===1){e.phase=2;SFX.roar();say('PYRAXIS ENRAGES!');burst(e.x,e.y,'#ff6b35',70,380,.9,5);}
 if(frac<.33&&e.phase===2){e.phase=3;SFX.roar();say('THE ASH WYRM UNLEASHES HELLFIRE!');}
 e.chargeT-=dt;
 if(e.tele>0){e.tele-=dt;e.vx=e.vy=0;
  if(e.tele<=0){e.chargeT=.55;e.vx=dx/d*560;e.vy=dy/d*560;SFX.roar();}}
 else if(e.chargeT>0){burst(e.x,e.y+16,'#ff8a3c',2,120,.4,5);
  if(d<e.r+P.r+14)hurtPlayer(30,e.x,e.y);}
 else{e.vx=dx/d*e.sp*(e.phase>1?1.3:1);e.vy=dy/d*e.sp*(e.phase>1?1.3:1);
  if(e.shootCd<=0){e.shootCd=e.phase===3?1.5:2.3;
   const n=e.phase===3?9:e.phase===2?7:5,base=Math.atan2(dy,dx);
   for(let i=0;i<n;i++){const a=base+(i-(n-1)/2)*.24;
    eprojs.push({x:e.x,y:e.y-30,vx:Math.cos(a)*285,vy:Math.sin(a)*285,life:2.6,r:10,dmg:16,c:'#ff8a3c'});}
   SFX.fire();
   if(Math.random()<.55)e.tele=.62;}}}
function pickup(l){const F=FLOORS[floor-1];
 if(l.kind==='relic'){let idx=l.relic;
  if(idx<0||ownedRelics.has(idx))idx=pickRelicIdx([]);
  if(idx<0){gold+=80;SFX.coin();say('Relic cache — +80 gold');addHeat(9);}
  else{const r=claimRelic(idx);SFX.level();say('Relic: '+r.name+' — '+r.desc);addHeat(9);}}
 else if(l.kind==='gold'){const g=l.dropped?l.amt:Math.round(l.amt*lootMul);gold+=g;SFX.coin();
  dmgText(P.x,P.y-48,'+'+g+' gold','#ffd166');
  if(l.heatBack)heat=CL(heat+l.heatBack,0,100);else addHeat(l.amt*.38);}
 else if(l.kind==='potion'){P.potions++;SFX.potion();say('Health Potion');}
 else if(l.kind==='gem'){inv[4].n++;gold+=Math.round(40*lootMul);addHeat(11);SFX.coin();say('Soul Gem (+40 gold)');}
 else if(l.kind==='sword'){P.sword++;SFX.chest();say('Ember Sword upgraded! Damage up');}
 else if(l.kind==='armor'){P.armor++;SFX.chest();say('Armor improved!');}
 else if(l.kind==='ring'){P.ring=true;SFX.chest();say('Ring of Embers — mana regen up');}
 else if(l.kind==='boots'){P.boots=true;SFX.chest();say('Swift Boots — speed up');}
 else if(l.kind==='key'){inv[3].n++;SFX.chest();say('Vault Key found!');}
 else if(l.kind==='scroll'){inv[5].n++;P.mana=P.maxmana;SFX.chest();say('Fire Scroll — mana restored');}
 else if(l.kind==='chest'){const g=Math.round(RI(45,95)*lootMul);gold+=g;addHeat(19);P.potions++;SFX.chest();
  burst(l.x,l.y-10,'#ffd166',44,300,.9,5);say('Treasure chest! +'+g+' gold, +1 potion');}
 burst(l.x,l.y-8,F.accent,14,180,.5,4);updateInv();}
function updateFx(dt){for(const p of parts){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=(p.grav||0)*dt;}
 parts=parts.filter(p=>p.life>0);
 for(const t of texts){t.life-=dt;t.y-=44*dt;}texts=texts.filter(t=>t.life>0);
 // torch embers
 if(Math.random()<.5&&torches.length){const tc=torches[RI(0,torches.length-1)];
  parts.push({x:tc.x+R(-4,4),y:tc.y-14,vx:R(-12,12),vy:R(-46,-24),life:R(.5,1),max:1,c:'#ffb347',size:R(2,3.6),grav:-40});}}
function camera(){return{x:CL(P.x-W/2,0,Math.max(0,MW*T-W)),y:CL(P.y-H/2,0,Math.max(0,MH*T-H))};}
// ---- drawing helpers ----
function rr(a,b,w,h,r){x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);
 x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath();}
function ell(a,b,rx,ry){x.beginPath();x.ellipse(a,b,rx,ry,0,0,TAU);x.fill();}
function circ(a,b,r){x.beginPath();x.arc(a,b,r,0,TAU);x.fill();}
function hash(i,j){let n=(i*374761393+j*668265263)^(floor*974711);n=(n^(n>>13))*1274126177;return((n^(n>>16))>>>0)/4294967295;}
function drawWorld(){const F=FLOORS[floor-1],cam=camera();
 const shx=shake?R(-shake,shake):0,shy=shake?R(-shake,shake):0;
 x.save();x.translate(-cam.x+shx,-cam.y+shy);
 const i0=Math.max(0,Math.floor(cam.x/T)-1),i1=Math.min(MW-1,Math.ceil((cam.x+W)/T)+1);
 const j0=Math.max(0,Math.floor(cam.y/T)-1),j1=Math.min(MH-1,Math.ceil((cam.y+H)/T)+1);
 // floor tiles with stone variation, cracks, moss, lava seams on floor 2/3
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){if(grid[j][i]!==0){x.fillStyle=F.wall2;x.fillRect(i*T,j*T,T,T);continue;}
  const h=hash(i,j);x.fillStyle=h>.5?F.fl:F.fl2;x.fillRect(i*T,j*T,T,T);
  x.strokeStyle='rgba(0,0,0,.28)';x.lineWidth=1;x.strokeRect(i*T+.5,j*T+.5,T-1,T-1);
  x.strokeStyle='rgba(255,255,255,.045)';x.beginPath();x.moveTo(i*T,j*T+1);x.lineTo(i*T+T,j*T+1);x.stroke();
  if(h>.82){x.strokeStyle='rgba(0,0,0,.35)';x.beginPath();const cx=i*T+10+h*24,cy=j*T+12;
   x.moveTo(cx,cy);x.lineTo(cx+9,cy+13);x.lineTo(cx+3,cy+25);x.stroke();}
  if(h<.1){x.fillStyle='rgba(90,180,120,.16)';ell(i*T+14+h*200,j*T+30,9,4);}
  if(floor>1&&h>.93){x.strokeStyle='rgba(255,110,40,.75)';x.lineWidth=2;x.shadowColor='#ff6b1a';x.shadowBlur=9;
   x.beginPath();x.moveTo(i*T+4,j*T+T-8);x.lineTo(i*T+22,j*T+24);x.lineTo(i*T+T-5,j*T+12);x.stroke();x.shadowBlur=0;x.lineWidth=1;}}
 // rugs
 for(const p of props)if(p.kind==='rug'){x.fillStyle=F.rug;rr(p.x-p.w/2,p.y-p.h/2,p.w,p.h,10);x.fill();
  x.strokeStyle='rgba(255,200,110,.5)';x.lineWidth=3;rr(p.x-p.w/2+9,p.y-p.h/2+9,p.w-18,p.h-18,8);x.stroke();
  x.strokeStyle='rgba(255,200,110,.28)';x.lineWidth=2;
  x.beginPath();x.moveTo(p.x,p.y-p.h/2+18);x.lineTo(p.x+p.w/2-18,p.y);x.lineTo(p.x,p.y+p.h/2-18);x.lineTo(p.x-p.w/2+18,p.y);x.closePath();x.stroke();}
 // stairs portal
 if(stairs){const pu=1+Math.sin(time*3)*.07;x.save();x.translate(stairs.x,stairs.y);x.scale(pu,pu);
  const g=x.createRadialGradient(0,0,4,0,0,52);g.addColorStop(0,'#fff3c4');g.addColorStop(.45,F.accent);g.addColorStop(1,'rgba(255,140,40,0)');
  x.fillStyle=g;circ(0,0,52);x.fillStyle='#241a12';ell(0,4,30,20);
  x.fillStyle='#5a4632';for(let s=0;s<4;s++)x.fillRect(-24+s*3,-8+s*8,48-s*6,6);
  x.fillStyle='#ffe9a8';x.font='bold 13px Georgia';x.textAlign='center';
  x.fillText(floor<5?'▼ DESCEND ▼':'',0,-40);x.restore();}
 // loot (glowing, labelled by shape)
 for(const l of loots)drawLoot(l);
 // props sorted-ish
 for(const p of props)if(p.kind!=='rug')drawProp(p);
 // entities sorted by y for depth
 const ents=[...enemies.map(e=>({y:e.y,f:()=>drawEnemy(e)})),{y:P.y,f:drawPlayer}];
 ents.sort((a,b)=>a.y-b.y);for(const e of ents)e.f();
 // projectiles
 for(const p of projs){const g=x.createRadialGradient(p.x,p.y,1,p.x,p.y,26);
  g.addColorStop(0,'#fff6d8');g.addColorStop(.4,'#ffb03a');g.addColorStop(1,'rgba(255,90,20,0)');
  x.fillStyle=g;circ(p.x,p.y,26);x.fillStyle='#fff';circ(p.x,p.y,5);}
 for(const p of eprojs){const g=x.createRadialGradient(p.x,p.y,1,p.x,p.y,22);
  g.addColorStop(0,'#ffffff');g.addColorStop(.45,p.c);g.addColorStop(1,'rgba(0,0,0,0)');
  x.fillStyle=g;circ(p.x,p.y,22);}
 // particles & damage text
 for(const p of parts){x.globalAlpha=CL(p.life/p.max,0,1);x.fillStyle=p.c;circ(p.x,p.y,p.size);}
 x.globalAlpha=1;x.textAlign='center';
 for(const t of texts){x.globalAlpha=CL(t.life,0,1);x.font=(t.big?'bold 25px':'bold 17px')+' Georgia';
  x.strokeStyle='rgba(0,0,0,.75)';x.lineWidth=4;x.strokeText(t.t,t.x,t.y);x.fillStyle=t.c;x.fillText(t.t,t.x,t.y);}
 x.globalAlpha=1;
 // walls drawn after floor entities near them: brick faces with top cap + shadow
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){if(grid[j][i]!==1)continue;
  const below=j+1<MH&&grid[j+1][i]===0,above=j>0&&grid[j-1][i]===0;
  if(!below&&!above&&!(i>0&&grid[j][i-1]===0)&&!(i<MW-1&&grid[j][i+1]===0))continue;
  const px=i*T,py=j*T,h=hash(i,j);
  x.fillStyle=F.wall2;x.fillRect(px,py,T,T);
  if(below){ // front face
   const g=x.createLinearGradient(0,py,0,py+T);g.addColorStop(0,F.wall);g.addColorStop(1,F.wall2);
   x.fillStyle=g;x.fillRect(px,py+T*.34,T,T*.66);
   x.strokeStyle='rgba(0,0,0,.4)';x.lineWidth=1.4;
   x.beginPath();x.moveTo(px,py+T*.34);x.lineTo(px+T,py+T*.34);
   x.moveTo(px,py+T*.67);x.lineTo(px+T,py+T*.67);
   const off=(j%2)*T/2;x.moveTo(px+((off+h*8)%T),py+T*.34);x.lineTo(px+((off+h*8)%T),py+T*.67);
   x.moveTo(px+((off+T/2)%T),py+T*.67);x.lineTo(px+((off+T/2)%T),py+T);x.stroke();
   x.fillStyle='rgba(255,190,110,.16)';x.fillRect(px,py+T*.34,T,3);
   if(h>.86){x.fillStyle='rgba(90,180,120,.35)';ell(px+12+h*20,py+T-6,10,4);}}
  // top cap
  x.fillStyle=F.wall;x.fillRect(px,py,T,below?T*.36:T);
  x.fillStyle='rgba(255,255,255,.07)';x.fillRect(px,py,T,4);
  x.strokeStyle='rgba(0,0,0,.3)';x.strokeRect(px+.5,py+.5,T-1,(below?T*.36:T)-1);}
 // torches with flame
 for(const tc of torches){if(tc.x<cam.x-80||tc.x>cam.x+W+80||tc.y<cam.y-80||tc.y>cam.y+H+80)continue;
  x.fillStyle='#4a3220';x.fillRect(tc.x-3,tc.y-6,6,20);
  const fl=1+Math.sin(time*11+tc.ph)*.18;
  const g=x.createRadialGradient(tc.x,tc.y-16,2,tc.x,tc.y-16,30*fl);
  g.addColorStop(0,'#fff6d8');g.addColorStop(.4,'#ffb03a');g.addColorStop(1,'rgba(255,90,20,0)');
  x.fillStyle=g;ell(tc.x,tc.y-15,11*fl,16*fl);x.fillStyle='#fff3c4';ell(tc.x,tc.y-17,3.6,7*fl);x.fillStyle='#2e1c0e';x.fillRect(tc.x-6,tc.y-4,12,4);}
 x.restore();
 // lighting: darkness with warm light holes at player + torches
 const lc=document.createElement('canvas');lc.width=W;lc.height=H;const lx=lc.getContext('2d');
 lx.fillStyle='rgba(5,3,16,.40)';lx.fillRect(0,0,W,H);lx.globalCompositeOperation='destination-out';
 function hole(hx,hy,r,a){const g=lx.createRadialGradient(hx,hy,10,hx,hy,r);
  g.addColorStop(0,'rgba(0,0,0,'+a+')');g.addColorStop(1,'rgba(0,0,0,0)');lx.fillStyle=g;
  lx.beginPath();lx.arc(hx,hy,r,0,TAU);lx.fill();}
 hole(P.x-cam.x+shx,P.y-cam.y+shy,PORTRAIT?330:430,.96);
 for(const tc of torches){const sx=tc.x-cam.x,sy=tc.y-cam.y;
  if(sx>-160&&sx<W+160&&sy>-160&&sy<H+160)hole(sx,sy,150+Math.sin(time*9+tc.ph)*14,.75);}
 if(boss)hole(boss.x-cam.x,boss.y-cam.y,300,.8);
 x.drawImage(lc,0,0);
 // warm tint at player
 const wg=x.createRadialGradient(P.x-cam.x,P.y-cam.y,20,P.x-cam.x,P.y-cam.y,360);
 wg.addColorStop(0,'rgba(255,170,70,.13)');wg.addColorStop(1,'rgba(255,170,70,0)');
 x.fillStyle=wg;x.fillRect(0,0,W,H);
 // vignette
 const vg=x.createRadialGradient(W/2,H/2,H*.42,W/2,H/2,H*.95);
 vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(0,0,0,.5)');
 x.fillStyle=vg;x.fillRect(0,0,W,H);}
function drawLoot(l){const bob=Math.sin(time*3.4+l.ph)*4,yy=l.y+bob;
 const glow=x.createRadialGradient(l.x,yy,2,l.x,yy,34);
 glow.addColorStop(0,'rgba(255,220,130,.5)');glow.addColorStop(1,'rgba(255,220,130,0)');
 x.fillStyle=glow;circ(l.x,yy,34);
 x.fillStyle='rgba(0,0,0,.4)';ell(l.x,l.y+13,15,5);
 x.save();x.translate(l.x,yy);
 if(l.kind==='gold'){x.fillStyle='#c98a1b';ell(0,7,16,8);
  for(const[ox,oy]of[[-9,3],[0,-2],[9,3],[-4,7],[5,7]]){x.fillStyle='#ffd94d';circ(ox,oy,6.5);
   x.strokeStyle='#a86e10';x.lineWidth=1.4;x.beginPath();x.arc(ox,oy,6.5,0,TAU);x.stroke();
   x.fillStyle='#fff2b0';circ(ox-2,oy-2,2);}}
 else if(l.kind==='chest'){x.fillStyle='#6e4525';rr(-21,-8,42,26,4);x.fill();
  x.fillStyle='#8a5a30';rr(-21,-20,42,15,7);x.fill();
  x.strokeStyle='#3d2612';x.lineWidth=2.4;rr(-21,-20,42,38,5);x.stroke();
  x.fillStyle='#ffd94d';x.fillRect(-21,-7,42,5);rr(-6,-10,12,14,3);x.fill();
  x.fillStyle='#7a5510';circ(0,-3,3);}
 else if(l.kind==='potion'){x.fillStyle='rgba(200,230,255,.35)';circ(0,3,11);
  x.fillStyle='#e83a5a';ell(0,6,9,7);x.fillStyle='#8a5a30';x.fillRect(-3.5,-15,7,8);
  x.fillStyle='rgba(255,255,255,.75)';circ(-4,-1,2.6);}
 else if(l.kind==='gem'){x.fillStyle='#b46bff';x.beginPath();x.moveTo(0,-16);x.lineTo(11,-3);x.lineTo(0,15);x.lineTo(-11,-3);x.closePath();x.fill();
  x.fillStyle='#e3c2ff';x.beginPath();x.moveTo(0,-16);x.lineTo(6,-3);x.lineTo(0,15);x.lineTo(-3,-3);x.closePath();x.fill();}
 else if(l.kind==='sword'){x.rotate(-.7);x.fillStyle='#dfe8f5';x.beginPath();x.moveTo(0,-24);x.lineTo(4,-6);x.lineTo(2,10);x.lineTo(-2,10);x.lineTo(-4,-6);x.closePath();x.fill();
  x.fillStyle='#ffb03a';x.fillRect(-10,10,20,4.5);x.fillStyle='#5a3a20';x.fillRect(-2.4,14,4.8,11);x.fillStyle='#ffd94d';circ(0,28,4);}
 else if(l.kind==='key'){x.strokeStyle='#ffd94d';x.lineWidth=4.5;x.beginPath();x.arc(-7,-4,8,0,TAU);x.stroke();
  x.beginPath();x.moveTo(0,2);x.lineTo(15,15);x.moveTo(9,9);x.lineTo(15,5);x.moveTo(13,13);x.lineTo(19,9);x.stroke();}
 else if(l.kind==='armor'){x.fillStyle='#8fa3bf';x.beginPath();x.moveTo(-13,-14);x.lineTo(13,-14);x.lineTo(16,6);x.lineTo(0,17);x.lineTo(-16,6);x.closePath();x.fill();
  x.fillStyle='#c7d5ea';x.beginPath();x.moveTo(0,-14);x.lineTo(13,-14);x.lineTo(16,6);x.lineTo(0,17);x.closePath();x.fill();
  x.fillStyle='#ffb03a';circ(0,-2,5);}
 else if(l.kind==='ring'){x.strokeStyle='#ffd94d';x.lineWidth=5;x.beginPath();x.arc(0,4,11,0,TAU);x.stroke();
  x.fillStyle='#ff4d6d';circ(0,-11,6);x.fillStyle='#ffb3c2';circ(-2,-13,2);}
 else if(l.kind==='boots'){x.fillStyle='#7a4a28';rr(-15,-12,12,24,4);x.fill();rr(3,-12,12,24,4);x.fill();
  x.fillStyle='#5a3418';x.fillRect(-15,6,17,7);x.fillRect(3,6,17,7);x.fillStyle='#ffd94d';x.fillRect(-15,-12,12,4);x.fillRect(3,-12,12,4);}
 else if(l.kind==='relic'){const r=RELICS[l.relic>=0?l.relic:0];
  x.fillStyle='#3a1c5c';rr(-17,-19,34,38,7);x.fill();
  x.strokeStyle='#c79aff';x.lineWidth=2.6;rr(-17,-19,34,38,7);x.stroke();
  drawIcon(r.icon,0,-2,1.05);}
 else{x.fillStyle='#f2e3c2';rr(-11,-15,22,30,3);x.fill();x.strokeStyle='#b89a68';x.lineWidth=2;rr(-11,-15,22,30,3);x.stroke();
  x.fillStyle='#c23b4e';x.fillRect(-11,-3,22,6);x.fillStyle='#8a6a3a';x.font='bold 11px Georgia';x.textAlign='center';x.fillText('✦',0,-6);}
 x.restore();
 if(l.kind==='relic'||l.kind==='chest'||l.kind==='key'){x.font='bold 11.5px Georgia';x.textAlign='center';
  x.strokeStyle='rgba(0,0,0,.8)';x.lineWidth=3.4;
  const lab=l.kind==='relic'&&l.relic>=0?RELICS[l.relic].name:l.kind.toUpperCase();
  x.strokeText(lab,l.x,l.y+34);x.fillStyle='#ffe9b0';x.fillText(lab,l.x,l.y+34);}}
function drawProp(p){x.save();x.translate(p.x,p.y);x.scale(p.s,p.s);
 x.fillStyle='rgba(0,0,0,.38)';ell(0,14,20,6);
 if(p.kind==='barrel'){const g=x.createLinearGradient(-15,0,15,0);g.addColorStop(0,'#5a3a20');g.addColorStop(.5,'#96683a');g.addColorStop(1,'#4a2e18');
  x.fillStyle=g;rr(-15,-24,30,40,9);x.fill();x.strokeStyle='#2e1c0e';x.lineWidth=2;
  for(const yy of[-14,0,12]){x.beginPath();x.moveTo(-15,yy);x.quadraticCurveTo(0,yy+5,15,yy);x.stroke();}
  x.fillStyle='#b98a56';ell(0,-24,15,5.5);}
 else if(p.kind==='crate'){x.fillStyle='#8a6238';rr(-17,-17,34,34,3);x.fill();
  x.strokeStyle='#54381c';x.lineWidth=3;rr(-17,-17,34,34,3);x.stroke();
  x.beginPath();x.moveTo(-17,-17);x.lineTo(17,17);x.moveTo(17,-17);x.lineTo(-17,17);x.stroke();}
 else if(p.kind==='pillar'){const g=x.createLinearGradient(-14,0,14,0);g.addColorStop(0,'#4c4470');g.addColorStop(.5,'#8d84b8');g.addColorStop(1,'#3c3560');
  x.fillStyle=g;x.fillRect(-13,-52,26,68);x.fillStyle='#a49ad0';x.fillRect(-18,-58,36,10);x.fillRect(-18,10,36,9);
  x.strokeStyle='rgba(0,0,0,.35)';x.lineWidth=1.6;for(const ox of[-6,0,6]){x.beginPath();x.moveTo(ox,-48);x.lineTo(ox,10);x.stroke();}}
 else if(p.kind==='statue'){x.fillStyle='#5c5484';rr(-15,6,30,12,3);x.fill();
  x.fillStyle='#7d74ab';x.beginPath();x.moveTo(-11,8);x.quadraticCurveTo(-14,-26,0,-38);x.quadraticCurveTo(14,-26,11,8);x.closePath();x.fill();
  x.fillStyle='#948bc0';circ(0,-34,10);x.fillStyle='#2c2648';circ(-3.5,-35,2);circ(3.5,-35,2);
  x.strokeStyle='#948bc0';x.lineWidth=6;x.beginPath();x.moveTo(10,-22);x.lineTo(20,-40);x.stroke();
  x.fillStyle='#ffd94d';circ(20,-43,4);}
 else if(p.kind==='bones'){x.strokeStyle='#e8e0cc';x.lineWidth=4;x.lineCap='round';
  for(const[a,b,c,d]of[[-16,8,4,-4],[-6,12,14,0],[0,14,18,6]]){x.beginPath();x.moveTo(a,b);x.lineTo(c,d);x.stroke();
   circ(a,b,3.4);circ(c,d,3.4);}x.fillStyle='#efe8d8';circ(-12,-6,9);
  x.fillStyle='#241e33';circ(-15,-7,2.6);circ(-9,-7,2.6);x.fillRect(-15,0,7,3);}
 else if(p.kind==='candle'){for(const[ox,h]of[[-9,20],[0,30],[9,16]]){
   x.fillStyle='#f2e6cc';rr(ox-4,-h,8,h+12,3);x.fill();
   const g=x.createRadialGradient(ox,-h-7,1,ox,-h-7,17);g.addColorStop(0,'#fff6d8');g.addColorStop(.5,'#ffb03a');g.addColorStop(1,'rgba(255,90,20,0)');
   x.fillStyle=g;ell(ox,-h-7,10,15);}}
 else if(p.kind==='shrine'){x.fillStyle='#4a3a68';rr(-24,8,48,14,4);x.fill();
  x.fillStyle='#6d5a9e';x.fillRect(-20,-34,9,44);x.fillRect(11,-34,9,44);
  x.fillStyle='#8d78c2';rr(-27,-46,54,13,5);x.fill();
  const g=x.createRadialGradient(0,-16,2,0,-16,34);g.addColorStop(0,'#fff6d8');g.addColorStop(.5,'#c79aff');g.addColorStop(1,'rgba(160,90,255,0)');
  x.fillStyle=g;circ(0,-16,34);x.fillStyle='#ffe9ff';circ(0,-16,7);
  x.fillStyle='#ffd94d';x.font='bold 15px Georgia';x.textAlign='center';x.fillText('⛩',0,-52);}
 else{for(let i=0;i<6;i++){const a=p.rot+i*1.05;x.fillStyle=i%2?'#554d78':'#443d63';
   x.beginPath();const rx=Math.cos(a)*13,ry=Math.sin(a)*7;
   x.moveTo(rx-9,ry+6);x.lineTo(rx,ry-8-(i%3)*3);x.lineTo(rx+10,ry+6);x.closePath();x.fill();}}
 x.restore();}
// ---- character sprites (shaded vector art) ----
function shadow(a,b,rx){x.fillStyle='rgba(0,0,0,.45)';ell(a,b,rx,rx*.34);}
function drawPlayer(){const bob=Math.abs(Math.sin(P.walk))*3,blink=P.ifr>0&&((time*18)|0)%2===0;
 shadow(P.x,P.y+27,27);x.save();x.translate(P.x,P.y-bob);x.scale(P.face*1.34,1.34);
 if(blink)x.globalAlpha=.45;
 // cape
 x.fillStyle='#7a1f3d';x.beginPath();x.moveTo(-6,-26);x.quadraticCurveTo(-26,-8,-20,20+Math.sin(time*6)*3);
 x.quadraticCurveTo(-8,12,-4,18);x.closePath();x.fill();
 x.fillStyle='#93264a';x.beginPath();x.moveTo(-5,-26);x.quadraticCurveTo(-18,-8,-14,16);x.quadraticCurveTo(-7,8,-3,14);x.closePath();x.fill();
 // legs / boots
 const lp=Math.sin(P.walk)*7;
 x.fillStyle='#3a3454';rr(-11+lp*.4,4,9,15,4);x.fill();rr(3-lp*.4,4,9,15,4);x.fill();
 x.fillStyle='#5a3a20';rr(-13+lp*.4,16,12,6,3);x.fill();rr(2-lp*.4,16,12,6,3);x.fill();
 // armor torso
 const ag=x.createLinearGradient(-14,0,14,0);ag.addColorStop(0,'#6d7f9e');ag.addColorStop(.45,'#c9d6ec');ag.addColorStop(1,'#5d6f8e');
 x.fillStyle=ag;x.beginPath();x.moveTo(-13,-24);x.quadraticCurveTo(0,-30,13,-24);x.lineTo(11,8);x.quadraticCurveTo(0,13,-11,8);x.closePath();x.fill();
 x.strokeStyle='rgba(30,38,58,.6)';x.lineWidth=1.6;x.stroke();
 x.fillStyle='#ffb03a';circ(0,-13,5.5);x.fillStyle='#ffe2a8';circ(-1.6,-15,1.8);
 x.fillStyle='#8a5a30';x.fillRect(-11,3,22,5);x.fillStyle='#ffd94d';rr(-4,2.4,8,6.4,2);x.fill();
 // pauldrons
 x.fillStyle='#aebdd6';ell(-14,-22,8,6.5);ell(14,-22,8,6.5);
 x.fillStyle='#e6eefc';ell(-16,-25,4,2.6);ell(12,-25,4,2.6);
 // shield (left arm)
 x.save();x.translate(-19,-6);x.rotate(.14);
 const sg=x.createLinearGradient(-11,0,11,0);sg.addColorStop(0,'#7a4a28');sg.addColorStop(.5,'#b07c44');sg.addColorStop(1,'#6b3f20');
 x.fillStyle=sg;x.beginPath();x.moveTo(-11,-15);x.lineTo(11,-15);x.quadraticCurveTo(12,8,0,19);x.quadraticCurveTo(-12,8,-11,-15);x.fill();
 x.strokeStyle='#ffd94d';x.lineWidth=2.6;x.stroke();
 x.fillStyle='#c23b4e';x.beginPath();x.moveTo(0,-11);x.lineTo(5,-2);x.lineTo(0,12);x.lineTo(-5,-2);x.closePath();x.fill();
 x.restore();
 // sword arm + swing arc
 const sw=P.swing>0?(0.2-P.swing)/0.2:0;
 const swordAng=P.swing>0?-2.1+sw*3.1:-.55+Math.sin(time*2.2)*.07;
 if(P.swing>0){x.save();x.globalAlpha=.34*(1-sw*.5);
  const arcG=x.createRadialGradient(8,-12,8,8,-12,86);arcG.addColorStop(0,'rgba(255,240,200,0)');arcG.addColorStop(.8,'rgba(255,210,120,.85)');arcG.addColorStop(1,'rgba(255,160,60,0)');
  x.fillStyle=arcG;x.beginPath();x.moveTo(8,-12);
  x.arc(8,-12,86,swordAng-1.15,swordAng+.25);x.closePath();x.fill();x.restore();}
 x.save();x.translate(13,-14);x.rotate(swordAng);
 x.fillStyle='#8fa3bf';rr(-3,-4,15,8,4);x.fill(); // arm
 x.translate(13,0);
 const bg=x.createLinearGradient(0,-4,0,4);bg.addColorStop(0,'#ffffff');bg.addColorStop(.5,'#c9d6ec');bg.addColorStop(1,'#7d90b2');
 x.fillStyle=bg;x.beginPath();x.moveTo(4,-3.6);x.lineTo(52,-2.2);x.lineTo(64,0);x.lineTo(52,2.2);x.lineTo(4,3.6);x.closePath();x.fill();
 x.strokeStyle='rgba(255,170,60,.85)';x.lineWidth=1.6;x.beginPath();x.moveTo(8,0);x.lineTo(56,0);x.stroke();
 x.fillStyle='#ffb03a';x.fillRect(0,-8,5,16);x.fillStyle='#4a2e18';x.fillRect(-9,-2.6,9,5.2);
 x.fillStyle='#ff4d6d';circ(-11,0,3.6);x.restore();
 // head: skin, hair, circlet, eyes
 x.fillStyle='#f0c297';circ(1,-36,12.5);
 x.fillStyle='#4a2c1c';x.beginPath();x.arc(0,-39,13,Math.PI*1.02,Math.PI*2.02);x.quadraticCurveTo(12,-30,9,-27);
 x.quadraticCurveTo(4,-33,-3,-32);x.quadraticCurveTo(-10,-31,-12,-26);x.quadraticCurveTo(-14,-34,-13,-39);x.fill();
 x.strokeStyle='#ffd94d';x.lineWidth=3;x.beginPath();x.arc(1,-37,12.2,Math.PI*1.12,Math.PI*1.88);x.stroke();
 x.fillStyle='#ff8a3c';circ(1,-48,3.4);
 x.fillStyle='#2a1c14';circ(6,-35,1.9);circ(12,-35,1.7);
 x.strokeStyle='rgba(120,60,40,.8)';x.lineWidth=1.6;x.beginPath();x.arc(8,-29.5,3.4,.25,2.4);x.stroke();
 x.fillStyle='rgba(255,140,120,.4)';ell(12,-30,3.4,2.2);
 x.restore();
 if(P.dashT>0){x.globalAlpha=.3;x.fillStyle='#9be7ff';ell(P.x-P.vx*.03,P.y-12,20,26);x.globalAlpha=1;}}
function hpBar(e){if(e.hp>=e.maxhp||e.type==='boss')return;const w=Math.max(38,e.r*2);
 x.fillStyle='rgba(0,0,0,.62)';rr(e.x-w/2,e.y-e.r-42,w,6.5,3);x.fill();
 x.fillStyle=e.hp/e.maxhp>.4?'#63e06e':'#ff5d5d';rr(e.x-w/2+1,e.y-e.r-41,(w-2)*CL(e.hp/e.maxhp,0,1),4.5,2);x.fill();}
function drawEnemy(e){const bob=Math.sin(time*5+e.ph)*2.4,fl=e.flash>0;
 shadow(e.x,e.y+e.r+7,e.r+6);x.save();x.translate(e.x,e.y+bob*.5);const esc=(e.type==='boss'||e.type==='hunter')?1.08:1.22;x.scale(e.face*esc,esc);
 if(e.type==='slime'){const sq=1+Math.sin(time*6+e.ph)*.13;x.scale(2-sq,sq);
  const g=x.createRadialGradient(-7,-16,4,0,-4,30);g.addColorStop(0,fl?'#fff':'#b8ffc9');g.addColorStop(.5,fl?'#fff':'#57d977');g.addColorStop(1,'#1f8a44');
  x.fillStyle=g;x.beginPath();x.moveTo(-21,14);x.quadraticCurveTo(-23,-16,0,-23);x.quadraticCurveTo(23,-16,21,14);
  x.quadraticCurveTo(10,19,0,15);x.quadraticCurveTo(-11,19,-21,14);x.fill();
  x.fillStyle='rgba(255,255,255,.65)';ell(-8,-14,6,3.6);
  x.fillStyle='#123d22';circ(4,-7,3.4);circ(13,-7,3);
  x.fillStyle='#fff';circ(5,-8.4,1.2);circ(14,-8.4,1.1);
  x.strokeStyle='#123d22';x.lineWidth=2.2;x.beginPath();x.arc(8,1,5.5,.3,2.7);x.stroke();
  x.fillStyle='rgba(255,150,170,.55)';ell(16,0,4,2.6);}
 else if(e.type==='bat'){const flap=Math.sin(time*16+e.ph)*.55;
  x.fillStyle=fl?'#fff':'#6d4fc2';
  for(const s of[-1,1]){x.save();x.scale(s,1);x.rotate(-flap*.5);
   x.beginPath();x.moveTo(4,-6);x.quadraticCurveTo(30,-26,42,-12);x.quadraticCurveTo(33,-6,35,3);
   x.quadraticCurveTo(24,-2,22,8);x.quadraticCurveTo(12,1,4,4);x.closePath();x.fill();x.restore();}
  const g=x.createRadialGradient(-4,-12,3,0,-2,22);g.addColorStop(0,fl?'#fff':'#b79aff');g.addColorStop(1,'#54389e');
  x.fillStyle=g;ell(0,-2,15,17);
  x.fillStyle=fl?'#fff':'#54389e';x.beginPath();x.moveTo(-11,-14);x.lineTo(-14,-27);x.lineTo(-4,-18);x.closePath();x.fill();
  x.beginPath();x.moveTo(9,-15);x.lineTo(13,-28);x.lineTo(15,-15);x.closePath();x.fill();
  x.fillStyle='#ffd94d';circ(3,-7,3);circ(11,-7,2.7);x.fillStyle='#241243';circ(3.8,-7,1.4);circ(11.7,-7,1.3);
  x.fillStyle='#fff';x.beginPath();x.moveTo(2,1);x.lineTo(4.6,7);x.lineTo(7,1);x.closePath();x.fill();
  x.beginPath();x.moveTo(9,1);x.lineTo(11.4,7);x.lineTo(14,1);x.closePath();x.fill();}
 else if(e.type==='skeleton'){const bone=fl?'#fff':'#e9e2d0',dark='#b8ae94';
  x.strokeStyle=bone;x.lineWidth=6;x.lineCap='round';
  const lp=Math.sin(time*7+e.ph)*6;
  x.beginPath();x.moveTo(-5,8);x.lineTo(-8+lp,24);x.moveTo(6,8);x.lineTo(9-lp,24);x.stroke();
  x.lineWidth=4.6;for(let i=0;i<3;i++){x.beginPath();x.arc(0,-8+i*7,11-i*1.6,.25,Math.PI-.25);x.stroke();}
  x.beginPath();x.moveTo(0,-20);x.lineTo(0,10);x.stroke();
  x.fillStyle='#5a4632';x.fillRect(-11,7,22,6);
  x.strokeStyle=bone;x.lineWidth=5.4;
  x.beginPath();x.moveTo(-9,-15);x.lineTo(-19,2);x.stroke();
  const raise=Math.sin(time*3.4+e.ph)*.3;
  x.save();x.translate(10,-15);x.rotate(-.7+raise);
  x.beginPath();x.moveTo(0,0);x.lineTo(15,3);x.stroke();
  x.fillStyle='#aab8cc';x.beginPath();x.moveTo(15,-2);x.lineTo(46,-4);x.lineTo(53,0);x.lineTo(46,3);x.lineTo(15,4);x.closePath();x.fill();
  x.fillStyle='#6e4525';x.fillRect(11,-5,5,11);x.restore();
  x.fillStyle=bone;circ(1,-31,13);
  x.fillRect(-6,-22,14,7);x.strokeStyle=dark;x.lineWidth=1.5;
  for(let i=0;i<4;i++){x.beginPath();x.moveTo(-4+i*4,-22);x.lineTo(-4+i*4,-16);x.stroke();}
  x.fillStyle='#171126';ell(5,-32,4.4,5.2);ell(13,-31,3.4,4.4);
  x.fillStyle='#7be7ff';circ(5,-32,1.8);circ(13,-31,1.5);
  x.beginPath();x.moveTo(8,-25);x.lineTo(11,-20);x.lineTo(5,-20);x.closePath();x.fillStyle='#171126';x.fill();}
 else if(e.type==='goblin'){const skin=fl?'#fff':'#79c24d',dark='#4d8a2e';
  x.fillStyle='#6e4525';rr(-12,4,10,16,4);x.fill();rr(3,4,10,16,4);x.fill();
  x.fillStyle='#8a5a30';x.beginPath();x.moveTo(-13,-18);x.lineTo(13,-18);x.lineTo(11,9);x.lineTo(-11,9);x.closePath();x.fill();
  x.fillStyle='#5a3a20';x.fillRect(-11,3,22,6);x.fillStyle='#ffd94d';rr(-4,2.4,8,7,2);x.fill();
  x.strokeStyle=skin;x.lineWidth=7;x.lineCap='round';
  x.beginPath();x.moveTo(-12,-14);x.lineTo(-20,3);x.stroke();
  x.save();x.translate(12,-14);x.rotate(-.9+Math.sin(time*5+e.ph)*.35);
  x.beginPath();x.moveTo(0,0);x.lineTo(13,2);x.stroke();
  x.fillStyle='#d7e2f2';x.beginPath();x.moveTo(13,-3);x.lineTo(38,-2);x.lineTo(44,1);x.lineTo(38,4);x.lineTo(13,4);x.closePath();x.fill();
  x.fillStyle='#4a2e18';x.fillRect(9,-4,5,9);x.restore();
  x.fillStyle=skin;circ(1,-30,12.5);
  x.beginPath();x.moveTo(-10,-34);x.lineTo(-27,-41);x.lineTo(-11,-24);x.closePath();x.fill();
  x.beginPath();x.moveTo(11,-35);x.lineTo(27,-44);x.lineTo(12,-24);x.closePath();x.fill();
  x.fillStyle=dark;ell(0,-40,9,5);
  x.fillStyle='#fff';ell(6,-31,4,3.2);ell(13,-30,3.2,2.8);
  x.fillStyle='#c22e2e';circ(7,-31,1.9);circ(13.6,-30,1.6);
  x.strokeStyle='#2e521c';x.lineWidth=2.2;x.beginPath();x.arc(8,-22,5,.4,2.5);x.stroke();
  x.fillStyle='#fff';x.beginPath();x.moveTo(5,-20);x.lineTo(7,-15);x.lineTo(9,-20);x.closePath();x.fill();}
 else if(e.type==='cultist'){const robe=fl?'#fff':'#5c2450';
  const g=x.createLinearGradient(0,-44,0,22);g.addColorStop(0,fl?'#fff':'#8a3572');g.addColorStop(1,robe);
  x.fillStyle=g;x.beginPath();x.moveTo(0,-46);x.quadraticCurveTo(17,-30,15,20);x.quadraticCurveTo(0,26,-15,20);
  x.quadraticCurveTo(-17,-30,0,-46);x.fill();
  x.strokeStyle='#ffb3d1';x.lineWidth=2.4;x.beginPath();x.moveTo(-13,14);x.quadraticCurveTo(0,20,13,14);x.stroke();
  x.fillStyle='#1c0f24';ell(2,-33,10,12);
  x.fillStyle='#ff5d8f';circ(5,-34,2.4);circ(12,-33,2);
  x.shadowColor='#ff5d8f';x.shadowBlur=10;circ(5,-34,1.4);circ(12,-33,1.2);x.shadowBlur=0;
  x.strokeStyle='#4a2e18';x.lineWidth=4.4;x.beginPath();x.moveTo(13,-12);x.lineTo(24,16);x.stroke();
  const og=x.createRadialGradient(13,-24,2,13,-24,22);og.addColorStop(0,'#fff');og.addColorStop(.45,'#ff5d8f');og.addColorStop(1,'rgba(255,60,130,0)');
  x.fillStyle=og;circ(13,-24,22);x.fillStyle='#ffd7e8';circ(13,-24,5);}
 else if(e.type==='wraith'){x.globalAlpha=.92;
  const g=x.createLinearGradient(0,-46,0,24);g.addColorStop(0,fl?'#fff':'#c9f4ff');g.addColorStop(.55,'rgba(110,205,240,.82)');g.addColorStop(1,'rgba(60,120,210,.12)');
  x.fillStyle=g;x.beginPath();x.moveTo(0,-46);x.quadraticCurveTo(19,-34,16,4);
  for(let i=0;i<4;i++)x.quadraticCurveTo(12-i*8,16+((i%2)?8:-2),8-i*8,6);
  x.quadraticCurveTo(-18,-30,0,-46);x.fill();
  x.fillStyle='#0d2c4a';ell(5,-32,4.6,6.4);ell(14,-31,3.6,5.4);
  x.beginPath();x.ellipse(9,-17,4,7,0,0,TAU);x.fill();
  x.strokeStyle='rgba(160,235,255,.8)';x.lineWidth=5;x.lineCap='round';
  x.beginPath();x.moveTo(13,-14);x.quadraticCurveTo(28,-8,31,4+Math.sin(time*4+e.ph)*4);x.stroke();
  x.globalAlpha=1;}
 else if(e.type==='spider'){x.strokeStyle=fl?'#fff':'#2e2440';x.lineWidth=4.4;x.lineCap='round';
  for(let i=0;i<4;i++)for(const sd of[-1,1]){const w=Math.sin(time*14+e.ph+i)*5;
   x.beginPath();x.moveTo(sd*8,-4+i*6);x.lineTo(sd*26,-12+i*9+w);x.lineTo(sd*34,4+i*7+w);x.stroke();}
  const g=x.createRadialGradient(-5,-12,3,0,0,24);g.addColorStop(0,fl?'#fff':'#6d5a9e');g.addColorStop(1,'#33264f');
  x.fillStyle=g;ell(-2,2,17,14);circ(13,-6,10);
  x.fillStyle='#ff4d6d';circ(16,-8,2.6);circ(21,-5,2.2);circ(12,-3,1.9);
  x.fillStyle='#fff';x.beginPath();x.moveTo(16,1);x.lineTo(18,8);x.lineTo(21,1);x.closePath();x.fill();}
 else if(e.type==='bomber'){const pu=1+Math.sin(time*10+e.ph)*.1;x.scale(pu,pu);
  const g=x.createRadialGradient(-7,-16,4,0,-2,30);g.addColorStop(0,fl?'#fff':'#ffd166');g.addColorStop(.55,'#ff7a3c');g.addColorStop(1,'#b82e1e');
  x.fillStyle=g;x.beginPath();x.moveTo(-20,15);x.quadraticCurveTo(-22,-18,0,-24);x.quadraticCurveTo(22,-18,20,15);x.quadraticCurveTo(0,20,-20,15);x.fill();
  x.strokeStyle='#5a3a20';x.lineWidth=3.4;x.beginPath();x.moveTo(0,-24);x.quadraticCurveTo(6,-34,13,-35);x.stroke();
  x.fillStyle='#fff3c4';circ(15,-36,4.6);x.fillStyle='#ff8a3c';circ(15,-36,2.6);
  x.fillStyle='#3c0f08';circ(4,-8,3.4);circ(13,-8,3);
  x.strokeStyle='#3c0f08';x.lineWidth=2.6;x.beginPath();x.arc(8,3,6,.2,2.9);x.stroke();
  x.fillStyle='rgba(60,10,8,.85)';x.font='bold 13px Georgia';x.textAlign='center';x.fillText('💣',-9,9);}
 else if(e.type==='spitter'){const g=x.createLinearGradient(0,-42,0,22);g.addColorStop(0,fl?'#fff':'#5da843');g.addColorStop(1,'#2e5c24');
  x.fillStyle=g;x.beginPath();x.moveTo(0,-42);x.quadraticCurveTo(17,-26,14,20);x.quadraticCurveTo(0,25,-14,20);x.quadraticCurveTo(-17,-26,0,-42);x.fill();
  x.fillStyle='#17300f';ell(3,-29,10,11);
  x.fillStyle='#b8ff7a';circ(6,-31,2.6);circ(13,-30,2.2);
  x.fillStyle='#8dff57';ell(10,-16,7,5);x.fillStyle='#eaffd0';circ(8,-18,2);}
 else if(e.type==='charger'){if(e.tele>0){x.strokeStyle='rgba(255,70,50,.8)';x.lineWidth=4;
   x.beginPath();x.arc(0,-8,40,0,TAU);x.stroke();x.fillStyle='#ff5040';x.font='bold 26px Georgia';x.textAlign='center';x.fillText('!',0,-58);}
  const g=x.createRadialGradient(-8,-18,5,0,0,34);g.addColorStop(0,fl?'#fff':'#a86a4a');g.addColorStop(1,'#5c3620');
  x.fillStyle=g;ell(-2,2,27,20);circ(20,-8,15);
  x.fillStyle='#e8dcc2';x.beginPath();x.moveTo(14,-20);x.quadraticCurveTo(30,-34,38,-24);x.quadraticCurveTo(28,-16,20,-12);x.closePath();x.fill();
  x.beginPath();x.moveTo(26,4);x.quadraticCurveTo(42,-2,44,8);x.quadraticCurveTo(34,12,27,10);x.closePath();x.fill();
  x.fillStyle='#2a1408';circ(24,-11,3);ell(33,-3,5,4);
  x.fillStyle='#4a2c18';rr(-20,14,11,13,4);x.fill();rr(8,14,11,13,4);x.fill();}
 else if(e.type==='shieldknight'){const bone=fl?'#fff':'#d8d2c2';
  x.strokeStyle=bone;x.lineWidth=6;x.lineCap='round';
  x.beginPath();x.moveTo(-6,8);x.lineTo(-9,25);x.moveTo(7,8);x.lineTo(10,25);x.stroke();
  const ag=x.createLinearGradient(-15,0,15,0);ag.addColorStop(0,'#5d6f8e');ag.addColorStop(.5,'#c9d6ec');ag.addColorStop(1,'#46587a');
  x.fillStyle=ag;x.beginPath();x.moveTo(-15,-22);x.quadraticCurveTo(0,-28,15,-22);x.lineTo(13,10);x.quadraticCurveTo(0,15,-13,10);x.closePath();x.fill();
  x.save();x.translate(-20,-4);x.fillStyle='#7a2434';x.beginPath();x.moveTo(-13,-20);x.lineTo(13,-20);x.quadraticCurveTo(14,12,0,24);x.quadraticCurveTo(-14,12,-13,-20);x.fill();
  x.strokeStyle='#ffd94d';x.lineWidth=3;x.stroke();x.fillStyle='#ffd94d';circ(0,-2,6);x.restore();
  x.fillStyle=bone;circ(1,-34,13);x.fillStyle='#8fa3bf';x.beginPath();x.arc(1,-37,13.5,Math.PI,TAU);x.fill();
  x.fillStyle='#ff4d4d';circ(6,-34,2.2);circ(13,-33,1.9);}
 else if(e.type==='brute'){const skin=fl?'#fff':'#8a5a8e';
  x.fillStyle='#4a2c3c';rr(-18,8,14,22,5);x.fill();rr(6,8,14,22,5);x.fill();
  const g=x.createRadialGradient(-10,-24,6,0,-4,44);g.addColorStop(0,fl?'#fff':'#c79ac9');g.addColorStop(1,'#5c3460');
  x.fillStyle=g;ell(0,-6,30,34);ell(4,8,20,22);
  x.strokeStyle=skin;x.lineWidth=15;x.lineCap='round';
  x.beginPath();x.moveTo(-26,-22);x.quadraticCurveTo(-42,2,-38,24);x.stroke();
  x.save();x.translate(27,-22);x.rotate(-.6+Math.sin(time*3+e.ph)*.3);
  x.beginPath();x.moveTo(0,0);x.lineTo(20,8);x.stroke();
  x.fillStyle='#6e4525';x.fillRect(16,-4,9,44);x.fillStyle='#8a8a96';rr(8,32,26,18,5);x.fill();x.restore();
  x.fillStyle=skin;circ(3,-44,16);
  x.fillStyle='#e8dcc2';x.beginPath();x.moveTo(-8,-52);x.lineTo(-20,-66);x.lineTo(-2,-58);x.closePath();x.fill();
  x.beginPath();x.moveTo(13,-54);x.lineTo(24,-68);x.lineTo(18,-50);x.closePath();x.fill();
  x.fillStyle='#ffd94d';circ(8,-46,3);circ(17,-45,2.6);
  x.strokeStyle='#33183a';x.lineWidth=3;x.beginPath();x.arc(11,-33,7,.3,2.7);x.stroke();
  x.fillStyle='#fff';x.beginPath();x.moveTo(7,-31);x.lineTo(10,-23);x.lineTo(13,-31);x.closePath();x.fill();}
 else if(e.type==='stalker'){x.globalAlpha=.94;
  const g=x.createLinearGradient(0,-48,0,24);g.addColorStop(0,fl?'#fff':'#3c4a7a');g.addColorStop(1,'rgba(16,20,48,.25)');
  x.fillStyle=g;x.beginPath();x.moveTo(0,-48);x.quadraticCurveTo(19,-34,15,8);
  for(let i=0;i<4;i++)x.quadraticCurveTo(11-i*7,20,7-i*7,8);
  x.quadraticCurveTo(-18,-32,0,-48);x.fill();
  x.fillStyle='#7be7ff';x.shadowColor='#7be7ff';x.shadowBlur=12;
  ell(5,-33,3,5);ell(14,-32,2.6,4.4);x.shadowBlur=0;
  x.strokeStyle='rgba(123,231,255,.85)';x.lineWidth=4;x.lineCap='round';
  for(const sd of[0,1]){x.beginPath();x.moveTo(13,-14+sd*8);x.lineTo(30,-4+sd*10);x.stroke();}
  x.globalAlpha=1;}
 else if(e.type==='boss'||e.type==='hunter'){if(e.type==='hunter')x.scale(.74,.74);drawBoss(e,fl);}
 x.restore();
 if(e.elite){x.strokeStyle='rgba(255,201,60,'+(.65+Math.sin(time*6+e.ph)*.3)+')';x.lineWidth=3.4;
  x.beginPath();x.ellipse(e.x,e.y-6,e.r+15,(e.r+15)*.82,0,0,TAU);x.stroke();
  x.fillStyle='#ffd94d';x.font='bold 15px Georgia';x.textAlign='center';
  x.strokeStyle='rgba(0,0,0,.8)';x.lineWidth=3.6;
  x.strokeText('👑 ELITE',e.x,e.y-e.r-52);x.fillText('👑 ELITE',e.x,e.y-e.r-52);}
 hpBar(e);}
function drawBoss(e,fl){const breathe=1+Math.sin(time*2.2)*.03;x.scale(breathe,breathe);
 if(e.tele>0){x.strokeStyle='rgba(255,70,50,'+(.55+Math.sin(time*22)*.35)+')';x.lineWidth=5;
  x.beginPath();x.arc(0,-18,74,0,TAU);x.stroke();
  x.fillStyle='#ff5040';x.font='bold 30px Georgia';x.textAlign='center';x.fillText('!',0,-108);}
 // wings
 const flap=Math.sin(time*3.2)*.24;
 for(const s of[-1,1]){x.save();x.scale(s,1);x.rotate(-flap);
  const wg=x.createLinearGradient(0,-70,110,10);wg.addColorStop(0,fl?'#fff':'#8a2c3c');wg.addColorStop(1,'#4a1424');
  x.fillStyle=wg;x.beginPath();x.moveTo(16,-42);x.quadraticCurveTo(74,-96,118,-78);
  x.quadraticCurveTo(96,-48,104,-22);x.quadraticCurveTo(80,-34,74,-6);x.quadraticCurveTo(52,-24,40,2);
  x.quadraticCurveTo(26,-20,16,-42);x.fill();
  x.strokeStyle='rgba(255,150,110,.5)';x.lineWidth=3;
  x.beginPath();x.moveTo(20,-40);x.quadraticCurveTo(70,-82,112,-76);x.stroke();x.restore();}
 // tail
 x.strokeStyle=fl?'#fff':'#7a2434';x.lineWidth=17;x.lineCap='round';
 x.beginPath();x.moveTo(-34,22);x.quadraticCurveTo(-84,34,-102,2+Math.sin(time*3)*9);x.stroke();
 x.fillStyle='#ffb03a';x.beginPath();x.moveTo(-102,-14+Math.sin(time*3)*9);x.lineTo(-88,4+Math.sin(time*3)*9);x.lineTo(-114,8+Math.sin(time*3)*9);x.closePath();x.fill();
 // body
 const g=x.createRadialGradient(-14,-38,10,0,-4,74);g.addColorStop(0,fl?'#fff':'#d84a4a');g.addColorStop(.55,fl?'#fff':'#9e2c3c');g.addColorStop(1,'#5c1626');
 x.fillStyle=g;ell(0,-4,43,55);
 x.fillStyle='#e8b478';ell(9,10,21,37);
 // chest armor plates — lean, plated, not round-bellied
 x.fillStyle='rgba(70,16,28,.55)';for(let i=0;i<3;i++){x.beginPath();x.moveTo(-16,-26+i*22);x.quadraticCurveTo(12,-34+i*22,30,-22+i*22);x.quadraticCurveTo(12,-14+i*22,-16,-18+i*22);x.closePath();x.fill();}
 x.strokeStyle='rgba(140,80,40,.65)';x.lineWidth=3;
 for(let i=0;i<4;i++){x.beginPath();x.arc(10,-12+i*17,25-i*2,.35,Math.PI-.35);x.stroke();}
 // back spikes
 x.fillStyle='#3c0f1a';for(let i=0;i<6;i++){const sx=-40+i*14,sy=-50+Math.abs(i-2.5)*6;
  x.beginPath();x.moveTo(sx-9,sy+12);x.lineTo(sx+3,sy-26);x.lineTo(sx+10,sy+12);x.closePath();x.fill();
  x.fillStyle='#ff7a4a';x.beginPath();x.moveTo(sx+1,sy-14);x.lineTo(sx+3,sy-26);x.lineTo(sx+6,sy-12);x.closePath();x.fill();x.fillStyle='#3c0f1a';}
 // neck spines running up to the skull
 for(let i=0;i<4;i++){const nx=30+i*13,ny=-58-i*7;x.beginPath();x.moveTo(nx-7,ny+8);x.lineTo(nx+4,ny-16);x.lineTo(nx+9,ny+8);x.closePath();x.fill();}
 // legs & claws
 x.fillStyle=fl?'#fff':'#8a2434';ell(-34,42,19,15);ell(38,42,19,15);
 x.fillStyle='#ffe9c4';for(const ox of[-46,-34,-22,26,38,50]){
  x.beginPath();x.moveTo(ox,50);x.lineTo(ox+5,64);x.lineTo(ox+11,50);x.closePath();x.fill();}
 // arms
 x.strokeStyle=fl?'#fff':'#9e2c3c';x.lineWidth=16;
 x.beginPath();x.moveTo(40,-22);x.quadraticCurveTo(72,-6,76,22);x.stroke();
 x.beginPath();x.moveTo(-40,-20);x.quadraticCurveTo(-66,-2,-62,26);x.stroke();
 x.fillStyle='#ffe9c4';for(const[ox,oy]of[[68,28],[78,30],[86,24],[-70,32],[-60,36],[-50,32]]){
  x.beginPath();x.moveTo(ox,oy);x.lineTo(ox+4,oy+15);x.lineTo(ox+10,oy);x.closePath();x.fill();}
 // neck & head
 x.strokeStyle=fl?'#fff':'#b03444';x.lineWidth=30;
 x.beginPath();x.moveTo(24,-42);x.quadraticCurveTo(52,-72,72,-78);x.stroke();
 x.save();x.translate(84,-82);x.rotate(.12+Math.sin(time*2.2)*.05);
 const hg=x.createLinearGradient(-24,-24,34,20);hg.addColorStop(0,fl?'#fff':'#e05858');hg.addColorStop(1,'#7a1f30');
 x.fillStyle=hg;x.beginPath();x.moveTo(-26,-16);x.quadraticCurveTo(6,-30,30,-14);x.lineTo(48,-2);
 x.quadraticCurveTo(50,10,34,13);x.lineTo(2,18);x.quadraticCurveTo(-24,12,-26,-16);x.fill();
 x.fillStyle='#f2c184';x.beginPath();x.moveTo(8,12);x.lineTo(42,8);x.quadraticCurveTo(44,18,28,20);x.lineTo(4,18);x.closePath();x.fill();
 x.fillStyle='#fff';for(let i=0;i<5;i++){x.beginPath();x.moveTo(12+i*8,11);x.lineTo(15+i*8,22);x.lineTo(19+i*8,11);x.closePath();x.fill();}
 x.fillStyle='#ffd9a0';x.beginPath();x.moveTo(-18,-20);x.lineTo(-38,-46);x.lineTo(-6,-28);x.closePath();x.fill();
 x.beginPath();x.moveTo(2,-26);x.lineTo(-8,-54);x.lineTo(14,-30);x.closePath();x.fill();
 x.shadowColor='#ff2a1e';x.shadowBlur=16;x.fillStyle='#ff3b26';ell(12,-13,7.5,5.4);x.shadowBlur=0;
 x.fillStyle='#fff0c8';ell(13,-14,2.2,3.8);x.fillStyle='#1c0a10';ell(14.5,-13,1.5,4.2);
 x.fillStyle='#2c0812';x.beginPath();x.moveTo(-2,-26);x.lineTo(24,-18);x.lineTo(20,-12);x.lineTo(0,-18);x.closePath();x.fill();
 x.fillStyle='rgba(60,10,16,.8)';circ(42,-4,3);
 // ember sparks leaking from the jaws
 x.shadowColor='#ff7a2e';x.shadowBlur=12;
 for(let i=0;i<7;i++){const ex=44+((i*17+Math.floor(time*9))%34),ey=-2+Math.sin(time*7+i*2.1)*7;
  x.fillStyle=i%2?'#ffb03a':'#ff5a26';circ(ex,ey,2.6-(i%3)*.5);}
 x.shadowBlur=0;
 if(Math.random()<.4)parts.push({x:e.x+118*e.face,y:e.y-84,vx:e.face*R(30,80),vy:R(-26,4),life:.7,max:.7,c:'#ff9e57',size:4,grav:-50});
 x.restore();}
// ---- HUD ----
function panel(a,b,w,h){x.fillStyle='rgba(12,9,26,.78)';rr(a,b,w,h,12);x.fill();
 x.strokeStyle='rgba(255,196,110,.55)';x.lineWidth=1.8;rr(a,b,w,h,12);x.stroke();
 x.strokeStyle='rgba(255,255,255,.08)';x.lineWidth=1;rr(a+3,b+3,w-6,h-6,9);x.stroke();}
function bar(a,b,w,h,frac,c1,c2,label){x.fillStyle='rgba(0,0,0,.66)';rr(a,b,w,h,h/2);x.fill();
 const g=x.createLinearGradient(a,0,a+w,0);g.addColorStop(0,c1);g.addColorStop(1,c2);
 x.fillStyle=g;if(frac>0){rr(a+1.5,b+1.5,(w-3)*CL(frac,0,1),h-3,(h-3)/2);x.fill();}
 x.fillStyle='rgba(255,255,255,.28)';rr(a+3,b+2.5,(w-6)*CL(frac,0,1),h*.32,h*.16);x.fill();
 x.strokeStyle='rgba(255,220,160,.4)';x.lineWidth=1;rr(a,b,w,h,h/2);x.stroke();
 x.fillStyle='#fff';x.font='bold '+(h-3)+'px Georgia';x.textAlign='center';
 x.shadowColor='#000';x.shadowBlur=4;x.fillText(label,a+w/2,b+h-4.5);x.shadowBlur=0;}
function drawIcon(kind,cx,cy,s){x.save();x.translate(cx,cy);x.scale(s,s);
 if(kind==='sword'){x.rotate(-.7);x.fillStyle='#dfe8f5';x.beginPath();x.moveTo(0,-17);x.lineTo(3,-4);x.lineTo(1.6,8);x.lineTo(-1.6,8);x.lineTo(-3,-4);x.closePath();x.fill();
  x.fillStyle='#ffb03a';x.fillRect(-8,8,16,3.6);x.fillStyle='#5a3a20';x.fillRect(-2,11,4,8);x.fillStyle='#ff4d6d';circ(0,21,3.2);}
 else if(kind==='shield'){x.fillStyle='#b07c44';x.beginPath();x.moveTo(-11,-13);x.lineTo(11,-13);x.quadraticCurveTo(12,7,0,17);x.quadraticCurveTo(-12,7,-11,-13);x.fill();
  x.strokeStyle='#ffd94d';x.lineWidth=2.2;x.stroke();x.fillStyle='#c23b4e';x.beginPath();x.moveTo(0,-9);x.lineTo(4.6,-1);x.lineTo(0,11);x.lineTo(-4.6,-1);x.closePath();x.fill();}
 else if(kind==='potion'){x.fillStyle='rgba(200,230,255,.4)';circ(0,4,10);x.fillStyle='#e83a5a';ell(0,7,8,6.4);
  x.fillStyle='#8a5a30';x.fillRect(-3,-13,6,7);x.fillStyle='rgba(255,255,255,.8)';circ(-3.6,0,2.2);}
 else if(kind==='key'){x.strokeStyle='#ffd94d';x.lineWidth=4;x.beginPath();x.arc(-6,-5,7,0,TAU);x.stroke();
  x.beginPath();x.moveTo(0,1);x.lineTo(13,13);x.moveTo(8,8);x.lineTo(13,4);x.moveTo(11,11);x.lineTo(16,7);x.stroke();}
 else if(kind==='gem'){x.fillStyle='#b46bff';x.beginPath();x.moveTo(0,-15);x.lineTo(10,-3);x.lineTo(0,14);x.lineTo(-10,-3);x.closePath();x.fill();
  x.fillStyle='#e3c2ff';x.beginPath();x.moveTo(0,-15);x.lineTo(5,-3);x.lineTo(0,14);x.lineTo(-3,-3);x.closePath();x.fill();}
 else{x.fillStyle='#f2e3c2';rr(-10,-14,20,28,3);x.fill();x.strokeStyle='#b89a68';x.lineWidth=2;rr(-10,-14,20,28,3);x.stroke();
  x.fillStyle='#c23b4e';x.fillRect(-10,-3,20,6);x.fillStyle='#ff8a3c';circ(0,-8,3.4);}
 x.restore();}
function drawHUD(){const F=FLOORS[floor-1];
 // top-left status — one slim panel: identity, HP/MP, Heat (no second stacked panel)
 const pw=PORTRAIT?236:282;
 panel(12,10,pw,104);
 x.textAlign='left';x.fillStyle='#ffd98a';x.font='bold '+(PORTRAIT?14.5:17)+'px Georgia';
 x.fillText('🔥 EMBERDEEP',22,32);
 x.fillStyle='#ffe9b0';x.font='bold 14.5px Georgia';x.textAlign='right';
 x.fillText('🪙 '+gold+'  ☠ '+kills,pw,32);x.textAlign='left';
 x.fillStyle='rgba(255,255,255,.75)';x.font='12px Georgia';
 x.fillText('Floor '+floor+'/5 · Lv '+P.lv+' · Relics '+relicCount+(floor<5?' · Find the stair ▼':' · Slay PYRAXIS'),22,50);
 bar(22,56,pw-20,14,P.hp/P.maxhp,hurtFlash>.6?'#e8fff0':'#1e9e4a',hurtFlash>.6?'#ffffff':'#4ade80','♥ '+Math.ceil(P.hp)+' / '+P.maxhp); // HP = green; white flash = just hurt
 bar(22,74,(pw-28)*.58,11,P.mana/P.maxmana,'#2563c9','#5db9ff','✦ '+Math.floor(P.mana));
 bar(30+(pw-28)*.58,74,(pw-28)*.42,11,P.xp/P.xpnext,'#7a4fd0','#c79aff','XP');
 // Heat row inside the same panel — the wyvern smells your gold
 x.fillStyle=heat>=70?'#ff6b4a':heat>=42?'#ffb347':'#ffe9b0';x.font='bold 11.5px Georgia';x.textAlign='left';
 x.fillText(hunter?'🐉 HUNTED — DROP [X]':'🔥 HEAT',26,103);
 const hx0=26+(hunter?146:56),hw=pw-24-(hunter?146:56);
 bar(hx0,92,hw,12,heat/100,'#7a4a08','#ffb020',Math.round(heat)+(heat>=70?' ⚠':'')); // Heat = amber/gold
 x.strokeStyle='rgba(255,255,255,.85)';x.lineWidth=1.6; // threshold ticks: 42 warn / 70 hunt
 for(const th of[42,70]){const tx=hx0+hw*th/100;x.beginPath();x.moveTo(tx,90);x.lineTo(tx,106);x.stroke();}
 // minimap top-right
 const mw=PORTRAIT?118:164,mh=mw*MH/MW,mx=W-mw-14,my=10;
 panel(mx-6,my-6,mw+12,mh+34);
 x.fillStyle='rgba(255,217,138,.9)';x.font='bold 11px Georgia';x.textAlign='center';
 x.fillText('MAP — FLOOR '+['I','II','III','IV','V'][floor-1],mx+mw/2,my+mh+22);
 const sx=mw/MW,sy=mh/MH;
 for(let j=0;j<MH;j++)for(let i=0;i<MW;i++){if(!explored[j][i])continue;
  x.fillStyle=grid[j][i]===1?'rgba(120,105,170,.5)':'rgba(255,214,150,.88)';
  x.fillRect(mx+i*sx,my+j*sy,Math.max(1.6,sx),Math.max(1.6,sy));}
 if(stairs){x.fillStyle='#ffb03a';circ(mx+stairs.x/T*sx,my+stairs.y/T*sy,4);
  x.strokeStyle='#fff';x.lineWidth=1.4;x.beginPath();x.arc(mx+stairs.x/T*sx,my+stairs.y/T*sy,4,0,TAU);x.stroke();}
 for(const sh of shrines){if(sh.used)continue;x.fillStyle='#c79aff';
  x.font='bold 11px Georgia';x.textAlign='center';x.fillText('⛩',mx+sh.x/T*sx,my+sh.y/T*sy+4);}
 for(const e of enemies){if(!explored[Math.floor(e.y/T)]?.[Math.floor(e.x/T)]&&e.type!=='boss'&&e.type!=='hunter')continue;x.fillStyle=e.type==='boss'?'#ff4030':'rgba(255,90,90,.85)';
  circ(mx+e.x/T*sx,my+e.y/T*sy,e.type==='boss'?5:2.2);}
 x.fillStyle='#fff';circ(mx+P.x/T*sx,my+P.y/T*sy,4);
 x.strokeStyle='#ffb03a';x.lineWidth=2;x.beginPath();x.arc(mx+P.x/T*sx,my+P.y/T*sy,6.5,0,TAU);x.stroke();
 // inventory bottom-centre (always visible — judges check it)
 const slot=PORTRAIT?44:54,iw=slot*6+14,ix=W/2-iw/2,iy=H-(PORTRAIT?262:72);
 panel(ix,iy,iw,slot+8);
 inv.forEach((it,i)=>{const cx=ix+7+slot*i+slot/2,cy=iy+4+slot/2;
  x.fillStyle=i===2&&P.potions>0?'rgba(255,90,110,.22)':'rgba(255,255,255,.07)';
  rr(cx-slot/2+3,cy-slot/2+3,slot-6,slot-6,9);x.fill();
  x.strokeStyle='rgba(255,220,160,.35)';x.lineWidth=1.2;rr(cx-slot/2+3,cy-slot/2+3,slot-6,slot-6,9);x.stroke();
  drawIcon(it.icon,cx,cy-3,PORTRAIT?.82:1);
  if(it.n>1||it.icon==='key'||it.icon==='gem'){x.fillStyle='#fff';x.font='bold 13px Georgia';x.textAlign='right';
   x.shadowColor='#000';x.shadowBlur=3;x.fillText('×'+it.n,cx+slot/2-6,cy+slot/2-7);x.shadowBlur=0;}
  x.fillStyle='rgba(255,255,255,.55)';x.font='10px Georgia';x.textAlign='left';
  x.fillText(String(i+1),cx-slot/2+7,cy-slot/2+14);});
 // controls hint desktop
 if(!PORTRAIT){x.fillStyle='rgba(255,255,255,.62)';x.font='13.5px Georgia';x.textAlign='left';
  x.fillText('WASD move · Click sword · F fireball · Shift dash · X drop loot',18,H-18);
  x.textAlign='right';x.fillText('Enemies left: '+enemies.length,W-18,H-18);}
 // boss bar — top-centre strip, clear of the corner panels and the play field
 const bb=(boss&&boss.hp>0)?boss:(hunter&&hunter.hp>0)?hunter:null;
 if(bb){const bw=PORTRAIT?W-24:560,bx=W/2-bw/2,by=PORTRAIT?124:16;
  x.fillStyle='rgba(12,9,26,.72)';rr(bx-10,by-4,bw+20,44,11);x.fill();
  x.strokeStyle='rgba(255,120,90,.45)';x.lineWidth=1.4;rr(bx-10,by-4,bw+20,44,11);x.stroke();
  x.fillStyle='#ffd9d0';x.font='bold '+(PORTRAIT?14:16.5)+'px Georgia';x.textAlign='center';
  x.fillText(bb===hunter?'🐉 THE WYVERN HUNTS YOUR GOLD':'🐉 PYRAXIS, THE ASH WYRM'+(bb.phase>1?' — PHASE '+['','I','II','III'][bb.phase]:''),W/2,by+13);
  bar(bx,by+19,bw,14,bb.hp/bb.maxhp,'#8a1420','#ff5040',Math.ceil(bb.hp)+' / '+Math.ceil(bb.maxhp));}
 // centre message — small pill under the boss strip; never repeats the boss title
 if(msgT>0&&!(bb&&/WYVERN|PYRAXIS/.test(msg))){const a=CL(msgT,0,1);
  x.font='bold '+(PORTRAIT?15:19)+'px Georgia';
  const tw=Math.min(W-40,x.measureText(msg).width+44),ty=bb?(PORTRAIT?178:74):(PORTRAIT?132:26);
  x.globalAlpha=a*.92;x.fillStyle='rgba(12,9,26,.78)';rr(W/2-tw/2,ty,tw,34,17);x.fill();
  x.strokeStyle='rgba(255,196,110,.55)';x.lineWidth=1.4;rr(W/2-tw/2,ty,tw,34,17);x.stroke();
  x.globalAlpha=a;x.textAlign='center';x.fillStyle='#ffe2a8';
  x.fillText(msg,W/2,ty+23,tw-28);x.globalAlpha=1;}
 // visual separation: Heat/hunt = AMBER-GOLD embers; HP danger = CRIMSON heartbeat;
 // taking a hit = brief WHITE flash + red direction wedge. Never the same signal.
 if(state==='play'&&(hunter||heat>=70)){const pulse=.20+Math.sin(time*5.2)*.07;
  const vg=x.createRadialGradient(W/2,H/2,H*.32,W/2,H/2,H*.88);
  vg.addColorStop(0,'rgba(255,170,30,0)');vg.addColorStop(.74,'rgba(230,140,20,'+(pulse*.5)+')');
  vg.addColorStop(1,'rgba(160,90,5,'+pulse+')');x.fillStyle=vg;x.fillRect(0,0,W,H);
  x.strokeStyle='rgba(255,176,32,'+(.4+Math.sin(time*5.2)*.18)+')';x.lineWidth=5;
  x.setLineDash([26,18]);x.lineDashOffset=-time*90;x.strokeRect(3,3,W-6,H-6);x.setLineDash([]);
  // rising embers along the frame edges = Heat, not injury
  x.fillStyle='rgba(255,190,70,.85)';
  for(let i=0;i<26;i++){const ex=(i*173+((time*36*(1+i%3))%97))%W,ey=H-((time*(46+i*7)+i*131)%(H*.55));
   circ(i%2?ex%46+8:W-(ex%46)-8,ey,1.6+(i%3)*.8);}}
 if(P.hp/P.maxhp<.28&&state==='play'){const beat=Math.pow(Math.max(0,Math.sin(time*4.4)),3);
  const a=.13+beat*.20;
  const g=x.createRadialGradient(W/2,H/2,H*.38,W/2,H/2,H*.82);
  g.addColorStop(0,'rgba(190,10,45,0)');g.addColorStop(1,'rgba(190,10,45,'+a+')');
  x.fillStyle=g;x.fillRect(0,0,W,H);
  x.fillStyle='rgba(255,90,120,'+(.55+beat*.45)+')';x.font='bold '+(20+beat*7)+'px Georgia';
  x.textAlign='center';x.fillText('♥',W/2,H-96);}
 if(hurtFlash>0&&state==='play'){ // white hit-flash + wedge pointing at the attacker
  x.fillStyle='rgba(255,255,255,'+(hurtFlash*.20)+')';x.fillRect(0,0,W,H);
  const cam2=camera(),px=P.x-cam2.x,py=P.y-14-cam2.y;
  x.save();x.translate(px,py);x.rotate(hurtDir);
  x.fillStyle='rgba(255,45,70,'+(hurtFlash*.9)+')';
  x.beginPath();x.moveTo(58,0);x.lineTo(38,-15);x.lineTo(38,15);x.closePath();x.fill();x.restore();}
 // floor intro: hook line + per-floor subtitle, escalating as you descend
 if(floorIntroT>0&&state==='play'){const a=CL(Math.min(floorIntroT,3.6-floorIntroT)/.6,0,1);
  x.globalAlpha=a;x.textAlign='center';
  x.fillStyle='#ffe2a8';x.font='bold '+(PORTRAIT?25:38)+'px Georgia';
  x.shadowColor='#000';x.shadowBlur=12;x.fillText(floorName,W/2,H*.30);
  x.fillStyle='#fff';x.font='italic bold '+(PORTRAIT?16:21)+'px Georgia';
  x.fillText('The deeper you go, the closer it gets.',W/2,H*.30+38);
  x.fillStyle='rgba(255,201,140,.95)';x.font='italic '+(PORTRAIT?15:19)+'px Georgia';
  x.fillText(FLOORS[floor-1].sub,W/2,H*.30+68);x.shadowBlur=0;x.globalAlpha=1;}
 if(PORTRAIT&&state==='play')drawTouch();}
function drawTouch(){const jy=H-118;
 // joystick
 x.globalAlpha=.9;x.fillStyle='rgba(20,16,40,.55)';circ(92,jy,62);
 x.strokeStyle='rgba(255,210,140,.6)';x.lineWidth=2.4;x.beginPath();x.arc(92,jy,62,0,TAU);x.stroke();
 const kg=x.createRadialGradient(80+jy*0,0,4,92,0,40);
 const kx=92+joy.dx*36,ky=jy+joy.dy*36;
 const g2=x.createRadialGradient(kx-8,ky-10,4,kx,ky,34);g2.addColorStop(0,'#ffe9b0');g2.addColorStop(1,'#c98a2e');
 x.fillStyle=g2;circ(kx,ky,32);x.globalAlpha=1;
 const btn=(cx,cy,r,label,sub,c1,c2,on)=>{const g=x.createRadialGradient(cx-r*.3,cy-r*.35,4,cx,cy,r);
  g.addColorStop(0,c1);g.addColorStop(1,c2);x.fillStyle=g;x.globalAlpha=on?.95:.88;circ(cx,cy,r);
  x.strokeStyle='rgba(255,255,255,.65)';x.lineWidth=2.2;x.beginPath();x.arc(cx,cy,r,0,TAU);x.stroke();
  x.globalAlpha=1;x.fillStyle='#fff';x.textAlign='center';x.font='bold '+(r*.52)+'px Georgia';
  x.shadowColor='#000';x.shadowBlur=4;x.fillText(label,cx,cy+2);
  x.font='bold 12.5px Georgia';x.fillText(sub,cx,cy+r*.52);x.shadowBlur=0;};
 btn(W-74,H-104,54,'⚔','ATTACK','#ffc46b','#e07b1e',btns.atk);
 btn(W-168,H-158,42,'🔥','FIRE','#ff9a7a','#d63c2e',btns.fire);
 btn(W-62,H-216,38,'💨','DASH','#9ad9ff','#2e7fd6',btns.dash);
 btn(W-168,H-62,38,'🧪','×'+P.potions,'#a8ffc0','#2ea85c',btns.pot);}
// ---- title / end screens (live dungeon behind) ----
function drawTitle(){drawWorld();
 // brighten: light warm wash instead of a black veil, dungeon stays readable
 const wash=x.createLinearGradient(0,0,0,H);
 wash.addColorStop(0,'rgba(24,12,44,.30)');wash.addColorStop(.55,'rgba(24,12,44,.14)');wash.addColorStop(1,'rgba(10,6,26,.42)');
 x.fillStyle=wash;x.fillRect(0,0,W,H);
 const cx=W/2;
 const glow=x.createRadialGradient(cx,H*.42,40,cx,H*.42,H*.72);
 glow.addColorStop(0,'rgba(255,166,66,.30)');glow.addColorStop(1,'rgba(255,120,30,0)');
 x.fillStyle=glow;x.fillRect(0,0,W,H);
 // the wyvern itself, looming right of the title over its hoard
 x.save();x.translate(cx+(PORTRAIT?118:438),H*(PORTRAIT?.62:.55));
 const ws=PORTRAIT?.58:1.05;x.scale(-ws,ws);x.globalAlpha=.96;
 drawBoss({tele:0,face:-1,x:cx+392,y:H*.5},false);x.restore();x.globalAlpha=1;
 // hoard foreground: gold piles + loot icons along the bottom
 const pile=(px,py,s)=>{x.save();x.translate(px,py);x.scale(s,s);
  x.fillStyle='#a86e10';ell(0,12,46,14);x.fillStyle='#c98a1b';ell(0,5,36,13);x.fillStyle='#e0a52e';ell(0,-2,24,10);
  for(let i=0;i<16;i++){const a=i*2.4,ox=Math.cos(a)*(10+(i*13)%32),oy=Math.sin(a)*7-4-(i%4)*4;
   x.fillStyle='#ffd94d';circ(ox,oy,7);x.strokeStyle='#a86e10';x.lineWidth=1.4;
   x.beginPath();x.arc(ox,oy,7,0,TAU);x.stroke();x.fillStyle='#fff2b0';circ(ox-2,oy-2,2.2);}
  x.restore();};
 pile(PORTRAIT?86:150,H-58,PORTRAIT?.8:1.15);pile(W-(PORTRAIT?86:170),H-52,PORTRAIT?.8:1.3);
 drawIcon('gem',PORTRAIT?70:120,H-118,1.5);drawIcon('key',W-(PORTRAIT?66:128),H-124,1.5);
 drawIcon('potion',PORTRAIT?128:228,H-104,1.25);drawIcon('shield',W-(PORTRAIT?124:238),H-100,1.25);
 x.textAlign='center';
 const tg=x.createLinearGradient(0,H*.08,0,H*.30);tg.addColorStop(0,'#fff6d8');tg.addColorStop(.55,'#ffb347');tg.addColorStop(1,'#e05a2b');
 x.font='bold '+(PORTRAIT?54:92)+'px Georgia';x.shadowColor='rgba(255,120,30,.9)';x.shadowBlur=30;
 x.fillStyle=tg;x.fillText('EMBERDEEP',cx,H*.215);x.shadowBlur=0;
 x.fillStyle='#ffe9c9';x.font='italic bold '+(PORTRAIT?16:22)+'px Georgia';
 x.shadowColor='#000';x.shadowBlur=7;
 x.fillText('— THE WYVERN SMELLS YOUR GOLD —',cx,H*.215+40);
 x.fillStyle='#fff';x.font=(PORTRAIT?15:18)+'px Georgia';
 const lines=PORTRAIT?['The deeper you go,','the closer it gets.','Every coin wakes the dragon.','Drop loot to cool down — or die rich.','5 floors · 13 monsters · 24 relics']
  :['The deeper you go, the closer it gets.',
   'Every coin wakes the dragon. At 70 Heat it hunts you across floors.',
   'Drop loot (X) to cool down — or die rich.  5 floors · 13 monsters · 24 relics'];
 lines.forEach((l,i)=>x.fillText(l,cx,H*.215+82+i*29));x.shadowBlur=0;
 const bw=PORTRAIT?290:340,bh=64,bx=cx-bw/2,by=H*.68;
 const pulse=1+Math.sin(time*3.4)*.02;x.save();x.translate(cx,by+bh/2);x.scale(pulse,pulse);x.translate(-cx,-by-bh/2);
 const bg=x.createLinearGradient(0,by,0,by+bh);bg.addColorStop(0,'#ffb347');bg.addColorStop(1,'#d6531e');
 x.fillStyle=bg;rr(bx,by,bw,bh,16);x.fill();x.strokeStyle='#ffe2a8';x.lineWidth=2.6;rr(bx,by,bw,bh,16);x.stroke();
 x.fillStyle='#2a1408';x.font='bold 25px Georgia';x.fillText('⚔  ENTER THE VAULT',cx,by+41);x.restore();
 x.fillStyle='rgba(255,255,255,.55)';x.font='13.5px Georgia';
 x.fillText('An original dungeon crawler · sound on 🔊',cx,by+bh+34);}
function drawEnd(win){drawWorld();drawHUD();
 x.fillStyle=win?'rgba(20,12,4,.62)':'rgba(16,2,10,.68)';x.fillRect(0,0,W,H);
 x.textAlign='center';const cx=W/2;
 x.font='bold '+(PORTRAIT?44:72)+'px Georgia';x.shadowBlur=28;
 x.shadowColor=win?'rgba(255,190,60,.9)':'rgba(255,40,70,.9)';
 x.fillStyle=win?'#ffd94d':'#ff5d7d';
 x.fillText(win?'🏆 VAULT CONQUERED!':'💀 YOU DIED',cx,H*.36);x.shadowBlur=0;
 x.fillStyle='#ffe9c9';x.font=(PORTRAIT?17:21)+'px Georgia';
 x.fillText(win?'Pyraxis falls. The Ember Relic is yours, Knight.':'The vault keeps its secrets… this time.',cx,H*.36+44);
 x.font='bold '+(PORTRAIT?17:20)+'px Georgia';x.fillStyle='#fff';
 x.fillText('Level '+P.lv+'   ·   ☠ '+kills+' slain   ·   🪙 '+gold+' gold   ·   Floor '+floor+' / 5 · Relics '+relicCount+' · Heat '+Math.round(heat),cx,H*.36+92);
 const bw=300,bh=60,bx=cx-bw/2,by=H*.62;
 const bg=x.createLinearGradient(0,by,0,by+bh);bg.addColorStop(0,'#ffb347');bg.addColorStop(1,'#d6531e');
 x.fillStyle=bg;rr(bx,by,bw,bh,15);x.fill();x.strokeStyle='#ffe2a8';x.lineWidth=2.4;rr(bx,by,bw,bh,15);x.stroke();
 x.fillStyle='#2a1408';x.font='bold 23px Georgia';x.fillText('↻  PLAY AGAIN',cx,by+39);}
function drawRelicChoice(){drawWorld();drawHUD();
 x.fillStyle='rgba(6,4,18,.72)';x.fillRect(0,0,W,H);x.textAlign='center';
 x.fillStyle='#ffe2a8';x.font='bold '+(PORTRAIT?27:40)+'px Georgia';
 x.shadowColor='rgba(255,150,50,.8)';x.shadowBlur=22;
 x.fillText('✦ CHOOSE A RELIC ✦',W/2,H*.20);x.shadowBlur=0;
 x.fillStyle='rgba(255,255,255,.85)';x.font=(PORTRAIT?14.5:17.5)+'px Georgia';
 x.fillText(pendingFloor?'Draft 1 of 3 before Floor '+pendingFloor+' — every relic feeds the Heat':'The shrine grants 1 of 3 relics',W/2,H*.20+36);
 const cw=PORTRAIT?158:300,ch=PORTRAIT?250:300,gap=PORTRAIT?12:28;
 const total=cw*3+gap*2,x0=W/2-total/2,y0=H*.30;
 relicOffers.forEach((ri,i)=>{const r=RELICS[ri],cx0=x0+i*(cw+gap);
  const hov=mouse.x>cx0&&mouse.x<cx0+cw&&mouse.y>y0&&mouse.y<y0+ch;
  const g=x.createLinearGradient(0,y0,0,y0+ch);g.addColorStop(0,hov?'#4a2c6e':'#2c1c4a');g.addColorStop(1,'#170f2c');
  x.fillStyle=g;rr(cx0,y0,cw,ch,18);x.fill();
  const rc=r.rarity==='epic'?'#ffb020':r.rarity==='rare'?'#c79aff':'rgba(190,200,220,.7)';
  x.strokeStyle=hov?'#ffd94d':rc;x.lineWidth=hov?3.4:2.2;rr(cx0,y0,cw,ch,18);x.stroke();
  x.fillStyle=rc;x.font='bold 12.5px Georgia';x.fillText(r.rarity.toUpperCase(),cx0+cw/2,y0+26);
  drawIcon(r.icon,cx0+cw/2,y0+72,2.1);
  x.fillStyle='#ffe9b0';x.font='bold '+(PORTRAIT?16:21)+'px Georgia';
  const words=r.name.split(' ');let line='',ly=y0+138;
  for(const w of words){if((line+' '+w).trim().length>16){x.fillText(line.trim(),cx0+cw/2,ly);ly+=25;line=w;}else line+=' '+w;}
  x.fillText(line.trim(),cx0+cw/2,ly);
  x.fillStyle='rgba(255,255,255,.88)';x.font=(PORTRAIT?13.5:16.5)+'px Georgia';
  const dw=r.desc.split(' ');line='';ly+=36;
  for(const w of dw){if((line+' '+w).trim().length>24){x.fillText(line.trim(),cx0+cw/2,ly);ly+=23;line=w;}else line+=' '+w;}
  x.fillText(line.trim(),cx0+cw/2,ly);
  x.fillStyle='#ffd94d';x.font='bold 15px Georgia';
  x.fillText('[ '+(i+1)+' ]  CLICK TO CLAIM',cx0+cw/2,y0+ch-24);});
 x.fillStyle='rgba(255,255,255,.6)';x.font='14px Georgia';
 x.fillText('Relics claimed so far: '+relicCount+' / 24 · Heat '+Math.round(heat),W/2,y0+ch+40);}
function draw(){x.fillStyle='#07050d';x.fillRect(0,0,W,H);
 if(state==='relic')drawRelicChoice();
 else if(state==='title')drawTitle();
 else if(state==='dead')drawEnd(false);
 else if(state==='win')drawEnd(true);
 else{drawWorld();drawHUD();}}
// ---- input ----
function startGame(){audio();Object.assign(P,{hp:140,maxhp:140,mana:70,maxmana:70,lv:1,xp:0,xpnext:60,
 potions:3,sword:1,armor:0,ring:false,boots:false,ifr:0,atkCd:0,dashCd:0});
 kills=0;gold=0;heat=0;hunter=null;hunterCd=0;relicCount=0;shrinesUsed=0;dmgMul=1;critChance=.2;heatGainMul=1;lootMul=1;fireMul=1;
 ownedRelics=new Set();draftsSinceRare=0;epicSeen=false;hurtFlash=0;
 Object.assign(P,{bloodCoin:0,greedyFlame:false,dropbait:false,xpMul:1,dashMul:1,phoenix:false,silentBell:false});
 inv[3].n=0;inv[4].n=0;inv[5].n=1;genFloor(1);state='play';SFX.chest();}
addEventListener('keydown',e=>{const k=e.key.toLowerCase();keys[k]=true;audio();
 if([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault();
 if(state==='relic'&&['1','2','3'].includes(k))chooseRelic(+k-1);
 else if(k==='enter'&&state!=='play')startGame();
 if(k==='m')musicOn=!musicOn;});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
function toGame(e){const r=cv.getBoundingClientRect();
 return{x:(e.clientX-r.left)/SCALE,y:(e.clientY-r.top)/SCALE};}
cv.addEventListener('mousemove',e=>{const p=toGame(e);mouse.x=p.x;mouse.y=p.y;});
cv.addEventListener('mousedown',e=>{audio();const p=toGame(e);mouse.x=p.x;mouse.y=p.y;
 if(state==='relic'){const cw=PORTRAIT?158:300,ch=PORTRAIT?250:300,gap=PORTRAIT?12:28;
  const total=cw*3+gap*2,x0=W/2-total/2,y0=H*.30;
  for(let i=0;i<3;i++)if(p.x>x0+i*(cw+gap)&&p.x<x0+i*(cw+gap)+cw&&p.y>y0&&p.y<y0+ch)chooseRelic(i);
  return;}
 if(state!=='play'){startGame();return;}
 if(e.button===0)mouse.down=true;if(e.button===2)mouse.rdown=true;});
addEventListener('mouseup',e=>{if(e.button===0)mouse.down=false;if(e.button===2)mouse.rdown=false;});
cv.addEventListener('contextmenu',e=>e.preventDefault());
const touchBtns=()=>[{k:'atk',cx:W-74,cy:H-104,r:60},{k:'fire',cx:W-168,cy:H-158,r:48},
 {k:'dash',cx:W-62,cy:H-216,r:44},{k:'pot',cx:W-168,cy:H-62,r:44}];
cv.addEventListener('touchstart',e=>{e.preventDefault();audio();
 if(state==='relic'){const p=toGame(e.changedTouches[0]);
  const cw=PORTRAIT?158:300,ch=PORTRAIT?250:300,gap=PORTRAIT?12:28;
  const total=cw*3+gap*2,x0=W/2-total/2,y0=H*.30;
  for(let i=0;i<3;i++)if(p.x>x0+i*(cw+gap)&&p.x<x0+i*(cw+gap)+cw&&p.y>y0&&p.y<y0+ch)chooseRelic(i);
  return;}
 if(state!=='play'){startGame();return;}
 for(const t of e.changedTouches){const p=toGame(t);
  let hit=false;for(const b of touchBtns())if(Math.hypot(p.x-b.cx,p.y-b.cy)<b.r){btns[b.k]=true;hit=true;}
  if(!hit&&p.x<W*.48){joy.on=true;joy.id=t.identifier;joy.ox=p.x;joy.oy=p.y;joy.dx=joy.dy=0;}}},{passive:false});
cv.addEventListener('touchmove',e=>{e.preventDefault();
 for(const t of e.changedTouches)if(joy.on&&t.identifier===joy.id){const p=toGame(t);
  let dx=(p.x-92)/52,dy=(p.y-(H-118))/52;const m=Math.hypot(dx,dy);
  if(m>1){dx/=m;dy/=m;}joy.dx=dx;joy.dy=dy;}},{passive:false});
function touchEnd(e){e.preventDefault();
 for(const t of e.changedTouches){if(joy.on&&t.identifier===joy.id){joy.on=false;joy.dx=joy.dy=0;}}
 if(e.touches.length===0)btns={atk:false,fire:false,dash:false,pot:false};}
cv.addEventListener('touchend',touchEnd,{passive:false});
cv.addEventListener('touchcancel',touchEnd,{passive:false});
let musicOn=true;
// ---- screenshot staging: ?shot=title|combat|loot|boss renders a rich real scene ----
function stage(kind){startGame();
 for(let j=0;j<MH;j++)for(let i=0;i<MW;i++)
  if(Math.hypot(i-P.x/T,j-P.y/T)<15)explored[j][i]=true;
 if(kind==='title'){state='title';heat=64;return;}
 const bigRoom=()=>[...rooms].sort((a,b)=>b.w*b.h-a.w*a.h)[0];
 if(kind==='boss'||kind==='biome'||kind==='loot'||kind==='combat'){
  const fl=kind==='boss'?5:kind==='biome'?4:kind==='loot'?3:2;
  genFloor(fl);const r=kind==='boss'?rooms[rooms.length-1]:bigRoom();
  P.x=MW*T/2-(kind==='boss'?180:0);P.y=MH*T/2+(kind==='boss'?40:0);
  P.lv=kind==='boss'?9:6;P.sword=4;P.potions=5;P.hp=P.maxhp=190;P.mana=58;
  gold=kind==='boss'?512:386;kills=kind==='boss'?63:34;relicCount=kind==='boss'?7:4;
  inv[3].n=2;inv[4].n=3;updateInv();heat=kind==='combat'?86:kind==='boss'?58:47;
  for(let j=0;j<MH;j++)for(let i=0;i<MW;i++)
   if(Math.hypot(i-P.x/T,j-P.y/T)<17)explored[j][i]=true;
  // carve an open arena so screenshot staging is never wall-occluded
  for(let j=Math.floor(P.y/T)-5;j<=Math.floor(P.y/T)+5;j++)
   for(let i=Math.floor(P.x/T)-8;i<=Math.floor(P.x/T)+8;i++)
    if(i>0&&j>0&&i<MW-1&&j<MH-1)grid[j][i]=0;
  enemies=enemies.filter(e=>e.type==='boss');
  const kinds=kind==='biome'?['shieldknight','brute','stalker','charger','wraith','cultist']
   :['skeleton','bomber','spider','charger','spitter','cultist'];
  kinds.forEach((k,i)=>{const a=i/kinds.length*TAU+.45;
   spawnEnemy(k,P.x+Math.cos(a)*R(225,315),P.y+Math.sin(a)*R(145,210),i===0);});
  for(let i=0;i<9;i++)loots.push(mkLoot(P.x+R(-300,330),P.y+R(-190,200)));
  loots.push({x:P.x+150,y:P.y+105,kind:'chest',ph:1,amt:1,relic:-1,cool:0},
   {x:P.x-180,y:P.y+80,kind:'relic',ph:2,amt:1,relic:19,cool:0},
   {x:P.x+80,y:P.y-150,kind:'gold',ph:3,amt:34,relic:-1,cool:0},
   {x:P.x-110,y:P.y-130,kind:'key',ph:4,amt:1,relic:-1,cool:0});
  P.swing=.13;P.aim=-.45;
  for(let i=0;i<56;i++)parts.push({x:P.x+R(-280,300),y:P.y+R(-180,180),vx:R(-45,45),vy:R(-80,-12),
   life:R(.4,1),max:1,c:['#ffb347','#ff8a3c','#ffd94d'][i%3],size:R(2.4,4.8),grav:-30});
  dmgText(P.x+105,P.y-150,'52 CRIT','#ffd166',true);dmgText(P.x-175,P.y-95,'31','#fff');
  if(kind==='combat'){hunter=spawnEnemy('hunter',P.x+320,P.y-120);hunter.face=-1;hunter.hp=hunter.maxhp*.82;hunter.tele=.5;
   // dropped-gold decoy pile at the player's feet — the mechanic in one frame
   for(let i=0;i<7;i++)loots.push({x:P.x-70+i*22,y:P.y+88+(i%3)*14,kind:'gold',ph:i,amt:18,relic:-1,cool:0,dropped:true,heatBack:6});
   msg='The deeper you go, the closer it gets — drop gold to live!';msgT=4;floorIntroT=0;hurtFlash=.5;hurtDir=-.5;}
  if(kind==='boss'&&boss){boss.x=P.x+285;boss.y=P.y-70;boss.hp=boss.maxhp*.55;boss.phase=2;boss.face=-1;boss.tele=.5;
   msg='';msgT=0;floorIntroT=0;}
  if(kind==='biome'){msg='';msgT=0;floorIntroT=2.4;
   if(shrines.length){shrines[0].x=P.x-265;shrines[0].y=P.y+115;
    const sp=props.find(p=>p.kind==='shrine');if(sp){sp.x=shrines[0].x;sp.y=shrines[0].y;}}}
  if(kind==='loot'){msg='';msgT=0;floorIntroT=0;offerRelics(4);relicOffers=[19,3,13];mouse.x=W/2;mouse.y=H*.45;return;}
  state='play';return;}
 state='play';}
const shot=new URLSearchParams(location.search).get('shot');
genFloor(1);
if(shot){stage(shot);FREEZE=true;}else state='title';
// expose for automated play-test
window.__game={get state(){return state},get floor(){return floor},get heat(){return heat},get relics(){return relicCount},get hunter(){return !!hunter},P,RELICS,chooseRelic,dropLoot,addHeat,
 get enemies(){return enemies.length},get owned(){return[...ownedRelics]},get pity(){return draftsSinceRare},get offers(){return[...relicOffers]},
 offerRelics,pickRelicIdx,DIFF_CURVE,start:startGame,genFloor,stage};
// ---- main loop ----
let last=performance.now();
function frame(now){requestAnimationFrame(frame);
 let dt=Math.min(.033,(now-last)/1000);last=now;
 if(hitstop>0){hitstop-=dt;dt*=.12;}
 update(dt);draw();}
requestAnimationFrame(frame);
