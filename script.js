(function(){
  const canvas=document.getElementById('game');
  const ctx=canvas.getContext('2d');
  const wrap=document.getElementById('game-wrap');
  let DPR=Math.min(window.devicePixelRatio||1,2);
  let CW=900, CH=600;

  function resize(){
    const scale=Math.min(wrap.clientWidth/CW, wrap.clientHeight/CH);
    canvas.style.width=(CW*scale)+'px'; canvas.style.height=(CH*scale)+'px';
    canvas.width=CW*DPR; canvas.height=CH*DPR;
    ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  window.addEventListener('resize',resize); resize();

  const WALL_LEN=60, WALL_THICK=14;
  const WEAPONS={
    pistol:{name:'Pistol', icon:'🔫', dmg:13, cooldown:0.33, speed:560, pellets:1, spread:0.03, life:1.1},
    smg:{name:'SMG', icon:'🔧', dmg:7, cooldown:0.10, speed:600, pellets:1, spread:0.09, life:1.0},
    shotgun:{name:'Shotgun', icon:'💥', dmg:6, cooldown:0.78, speed:520, pellets:6, spread:0.38, life:0.32},
    rifle:{name:'Rifle', icon:'🎯', dmg:16, cooldown:0.28, speed:680, pellets:1, spread:0.015, life:1.3}
  };

  let keys={}, mouse={x:CW/2,y:0}, mouseDown=false;
  let running=false, paused=false, time=0, kills=0, animId=null, lastT=0;

  let player, bots, walls, bullets, trees, pickups, particles, storm;

  function rand(a,b){ return a+Math.random()*(b-a); }
  function dist(ax,ay,bx,by){ return Math.hypot(ax-bx,ay-by); }
  function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }

  function circleRectCollide(cx,cy,cr,rect){
    const rx1=rect.x-rect.w/2, rx2=rect.x+rect.w/2, ry1=rect.y-rect.h/2, ry2=rect.y+rect.h/2;
    const nx=clamp(cx,rx1,rx2), ny=clamp(cy,ry1,ry2);
    const dx=cx-nx, dy=cy-ny;
    return (dx*dx+dy*dy) < cr*cr;
  }
  function collidesAny(x,y,r,list){
    for(const w of list){ if(w.hp>0 && circleRectCollide(x,y,r,w)) return true; }
    return false;
  }
  function moveWithCollision(ent, dx, dy, wallsList){
    ent.x += dx;
    if(collidesAny(ent.x,ent.y,ent.r,wallsList)) ent.x -= dx;
    ent.y += dy;
    if(collidesAny(ent.x,ent.y,ent.r,wallsList)) ent.y -= dy;
  }
  function lineBlocked(x1,y1,x2,y2,wallsList){
    const steps=18;
    for(let i=1;i<steps;i++){
      const t=i/steps, px=x1+(x2-x1)*t, py=y1+(y2-y1)*t;
      for(const w of wallsList){
        if(w.hp<=0) continue;
        if(px>w.x-w.w/2 && px<w.x+w.w/2 && py>w.y-w.h/2 && py<w.y+w.h/2) return true;
      }
    }
    return false;
  }

  function spawnParticles(x,y,color,count){
    for(let i=0;i<count;i++){
      const a=rand(0,Math.PI*2), sp=rand(30,160);
      particles.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,life:rand(0.25,0.55),color,r:rand(2,4)});
    }
  }

  function makeTree(){
    return { x:rand(60,CW-60), y:rand(60,CH-60), r:20, amount:100, maxAmount:100, active:true, respawnTimer:0 };
  }

  function resetGame(){
    time=0; kills=0;
    player={
      x:CW/2, y:CH/2, r:16, hp:100, maxHp:100, speed:190,
      angle:0, wood:50,
      weapons:['pistol'], current:0,
      fireTimer:0, buildFlash:0
    };
    bots=[];
    for(let i=0;i<6;i++){
      let bx,by;
      do{ bx=rand(60,CW-60); by=rand(60,CH-60); } while(dist(bx,by,player.x,player.y)<200);
      bots.push({
        x:bx,y:by,r:16,hp:60,maxHp:60,speed:95,
        state:'wander', wanderTarget:{x:bx,y:by}, wanderTimer:0,
        fireTimer:rand(0,1), fireCooldown:1.0, dmg:8, range:300, hitFlash:0
      });
    }
    walls=[];
    bullets=[];
    trees=[]; for(let i=0;i<7;i++) trees.push(makeTree());
    pickups=[];
    const types=['smg','shotgun','rifle','smg','shotgun'];
    for(const t of types){ pickups.push({x:rand(80,CW-80), y:rand(80,CH-80), type:t}); }
    particles=[];
    storm={ cx:CW/2, cy:CH/2, radius:520 };
    updateWeaponBar();
    updateHUD();
  }

  const stormSchedule=[
    {start:14,end:22,from:520,to:380},
    {start:38,end:46,from:380,to:260},
    {start:62,end:70,from:260,to:160},
    {start:86,end:94,from:160,to:90},
  ];
  function stormRadiusAt(t){
    let r=520;
    for(const ph of stormSchedule){
      if(t<ph.start) return r;
      if(t>=ph.start && t<=ph.end){ const p=(t-ph.start)/(ph.end-ph.start); return ph.from+(ph.to-ph.from)*p; }
      if(t>ph.end) r=ph.to;
    }
    return r;
  }
  function stormPhaseAt(t){
    let phase=0;
    for(const ph of stormSchedule){ if(t>=ph.end) phase++; }
    return phase;
  }

  function fire(shooter, isPlayer){
    const wtype = isPlayer ? shooter.weapons[shooter.current] : 'grunt';
    const w = isPlayer ? WEAPONS[wtype] : {dmg:shooter.dmg, cooldown:shooter.fireCooldown, speed:460, pellets:1, spread:0.12, life:1.1};
    const angle = shooter.angle;
    for(let i=0;i<w.pellets;i++){
      const off=(w.pellets===1)?0:(i/(w.pellets-1)-0.5)*w.spread*(w.pellets-1);
      const a = angle + off + rand(-w.spread*0.3, w.spread*0.3);
      bullets.push({
        x:shooter.x, y:shooter.y,
        vx:Math.cos(a)*w.speed, vy:Math.sin(a)*w.speed,
        r:5, dmg:w.dmg, life:w.life, owner:isPlayer?'player':'bot'
      });
    }
  }

  function placeWallAt(px,py,angle,cost){
    if(player.wood<cost) return false;
    const dirs=[{x:1,y:0},{x:-1,y:0},{x:0,y:1},{x:0,y:-1}];
    let best=dirs[0], bd=-Infinity;
    for(const d of dirs){ const dot=Math.cos(angle)*d.x+Math.sin(angle)*d.y; if(dot>bd){bd=dot;best=d;} }
    let cx=px+best.x*54, cy=py+best.y*54;
    cx=Math.round(cx/WALL_LEN)*WALL_LEN; cy=Math.round(cy/WALL_LEN)*WALL_LEN;
    let w,h;
    if(best.x!==0){ w=WALL_THICK; h=WALL_LEN; } else { w=WALL_LEN; h=WALL_THICK; }
    walls.push({x:cx,y:cy,w,h,hp:80,maxHp:80});
    player.wood -= cost;
    return true;
  }

  function buildWall(){
    if(placeWallAt(player.x, player.y, player.angle, 10)){
      player.buildFlash=0.15;
    }
  }
  function quickFort(){
    if(player.wood < 40) { player.buildFlash=0.15; return; }
    const dirs=[0, Math.PI/2, Math.PI, -Math.PI/2];
    let cost=40;
    for(const a of dirs){
      const dirs2=[{x:1,y:0},{x:-1,y:0},{x:0,y:1},{x:0,y:-1}];
      let best=dirs2[0], bd=-Infinity;
      for(const d of dirs2){ const dot=Math.cos(a)*d.x+Math.sin(a)*d.y; if(dot>bd){bd=dot;best=d;} }
      let cx=player.x+best.x*54, cy=player.y+best.y*54;
      cx=Math.round(cx/WALL_LEN)*WALL_LEN; cy=Math.round(cy/WALL_LEN)*WALL_LEN;
      let w,h; if(best.x!==0){w=WALL_THICK;h=WALL_LEN;} else {w=WALL_LEN;h=WALL_THICK;}
      walls.push({x:cx,y:cy,w,h,hp:80,maxHp:80});
    }
    player.wood -= cost;
    player.buildFlash=0.25;
  }

  function update(dt){
    time+=dt;
    storm.radius = stormRadiusAt(time);

    // player movement
    let mx=0,my=0;
    if(keys['w']||keys['arrowup']) my-=1;
    if(keys['s']||keys['arrowdown']) my+=1;
    if(keys['a']||keys['arrowleft']) mx-=1;
    if(keys['d']||keys['arrowright']) mx+=1;
    mx+=joyVec.x; my+=joyVec.y;
    const len=Math.hypot(mx,my);
    if(len>0){ mx/=len; my/=len; }
    moveWithCollision(player, mx*player.speed*dt, my*player.speed*dt, walls);
    player.x=clamp(player.x, player.r, CW-player.r);
    player.y=clamp(player.y, player.r, CH-player.r);

    // aim
    if(aimActive){ player.angle = Math.atan2(aimVec.y, aimVec.x); }
    else { player.angle = Math.atan2(mouse.y-player.y, mouse.x-player.x); }

    // storm damage
    const dOut = dist(player.x,player.y,storm.cx,storm.cy) - storm.radius;
    if(dOut>0){ player.hp -= (2+stormPhaseAt(time))*dt; }

    if(player.buildFlash>0) player.buildFlash-=dt;

    // fire
    player.fireTimer-=dt;
    if(mouseDown && player.fireTimer<=0){
      player.fireTimer = WEAPONS[player.weapons[player.current]].cooldown;
      fire(player, true);
    }

    if(player.hp<=0){ player.hp=0; endGame(false); return; }

    // trees
    for(const t of trees){
      if(!t.active){ t.respawnTimer-=dt; if(t.respawnTimer<=0){ Object.assign(t, makeTree(), {active:true}); } continue; }
      if(dist(player.x,player.y,t.x,t.y) < t.r+player.r+8){
        const amt = Math.min(t.amount, 18*dt);
        t.amount -= amt; player.wood = Math.min(200, player.wood+amt);
        if(t.amount<=0){ t.active=false; t.respawnTimer=9; }
      }
    }

    // pickups
    for(let i=pickups.length-1;i>=0;i--){
      const p=pickups[i];
      if(dist(player.x,player.y,p.x,p.y) < player.r+14){
        if(!player.weapons.includes(p.type) && player.weapons.length<3){
          player.weapons.push(p.type);
          player.current = player.weapons.length-1;
          updateWeaponBar();
        }
        pickups.splice(i,1);
      }
    }

    // bots
    for(let bi=bots.length-1;bi>=0;bi--){
      const b=bots[bi];
      if(b.hitFlash>0) b.hitFlash-=dt;
      const dO = dist(b.x,b.y,storm.cx,storm.cy)-storm.radius;
      if(dO>0){ b.hp -= (2+stormPhaseAt(time))*dt; if(b.hp<=0){ bots.splice(bi,1); continue; } }

      const dToPlayer = dist(b.x,b.y,player.x,player.y);
      const sees = dToPlayer < b.range && !lineBlocked(b.x,b.y,player.x,player.y,walls);

      if(sees) b.state='engage';
      else if(b.state==='engage') b.state='wander';

      let bdx=0,bdy=0;
      if(b.state==='engage'){
        const ang=Math.atan2(player.y-b.y, player.x-b.x);
        b.angle=ang;
        if(dToPlayer>210){ bdx=Math.cos(ang); bdy=Math.sin(ang); }
        else if(dToPlayer<130){ bdx=-Math.cos(ang); bdy=-Math.sin(ang); }
        else { bdx=Math.cos(ang+Math.PI/2)*0.6; bdy=Math.sin(ang+Math.PI/2)*0.6; }
        b.fireTimer-=dt;
        if(b.fireTimer<=0){ b.fireTimer=b.fireCooldown+rand(-0.1,0.2); fire(b,false); }
      } else {
        b.wanderTimer-=dt;
        if(b.wanderTimer<=0 || dist(b.x,b.y,b.wanderTarget.x,b.wanderTarget.y)<20){
          b.wanderTarget={x:rand(60,CW-60), y:rand(60,CH-60)};
          b.wanderTimer=rand(2,4);
        }
        const ang=Math.atan2(b.wanderTarget.y-b.y, b.wanderTarget.x-b.x);
        bdx=Math.cos(ang); bdy=Math.sin(ang); b.angle=ang;
      }
      const blen=Math.hypot(bdx,bdy);
      if(blen>0){ bdx/=blen; bdy/=blen; }
      moveWithCollision(b, bdx*b.speed*dt, bdy*b.speed*dt, walls);
      b.x=clamp(b.x,b.r,CW-b.r); b.y=clamp(b.y,b.r,CH-b.r);
    }

    // bullets
    for(let i=bullets.length-1;i>=0;i--){
      const p=bullets[i];
      p.x+=p.vx*dt; p.y+=p.vy*dt; p.life-=dt;
      if(p.life<=0 || p.x<0||p.x>CW||p.y<0||p.y>CH){ bullets.splice(i,1); continue; }
      let hit=false;
      // vs walls
      for(const w of walls){
        if(w.hp<=0) continue;
        if(circleRectCollide(p.x,p.y,p.r,w)){
          w.hp -= p.dmg;
          spawnParticles(p.x,p.y,'#c98a4b',5);
          hit=true; break;
        }
      }
      if(hit){ bullets.splice(i,1); continue; }
      if(p.owner==='player'){
        for(const b of bots){
          if(dist(p.x,p.y,b.x,b.y) < p.r+b.r){
            b.hp-=p.dmg; b.hitFlash=0.12;
            spawnParticles(p.x,p.y,'#ff6b6b',6);
            hit=true; break;
          }
        }
      } else {
        if(dist(p.x,p.y,player.x,player.y) < p.r+player.r){
          player.hp-=p.dmg; player.hitFlash=0.2;
          spawnParticles(p.x,p.y,'#ff4d6d',6);
          hit=true;
        }
      }
      if(hit) bullets.splice(i,1);
    }
    // remove dead bots (with kill credit approx: any bot at hp<=0 after bullet loop)
    for(let i=bots.length-1;i>=0;i--){
      if(bots[i].hp<=0){ spawnParticles(bots[i].x,bots[i].y,'#ff6b6b',16); bots.splice(i,1); kills++; }
    }
    walls = walls.filter(w=>w.hp>0);

    if(player.hitFlash>0) player.hitFlash-=dt;

    for(let i=particles.length-1;i>=0;i--){
      const pt=particles[i];
      pt.x+=pt.vx*dt; pt.y+=pt.vy*dt; pt.vx*=0.9; pt.vy*=0.9; pt.life-=dt;
      if(pt.life<=0) particles.splice(i,1);
    }

    if(bots.length===0){ endGame(true); return; }

    updateHUD();
  }

  function updateWeaponBar(){
    for(let i=0;i<3;i++){
      const el=document.getElementById('wslot-'+i);
      const type=player.weapons[i];
      if(type){
        el.querySelector('.icon').textContent=WEAPONS[type].icon;
        el.classList.remove('hidden');
      } else {
        el.querySelector('.icon').textContent='❔';
      }
      el.classList.toggle('active', i===player.current);
    }
  }

  function updateHUD(){
    document.getElementById('hp-fill').style.width=Math.max(0,player.hp/player.maxHp*100)+'%';
    document.getElementById('stat-wood').textContent=Math.floor(player.wood);
    document.getElementById('stat-bots').textContent=bots.length;
    document.getElementById('stat-kills').textContent=kills;
    const phase=stormPhaseAt(time);
    document.getElementById('stat-storm').textContent = dist(player.x,player.y,storm.cx,storm.cy)>storm.radius ? 'DANGER' : ('Phase '+(phase+1));
  }

  function roundedRect(x,y,w,h,r){
    ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r);
  }

  function draw(){
    ctx.clearRect(0,0,CW,CH);
    // grid
    ctx.save(); ctx.strokeStyle='rgba(139,92,246,0.08)'; ctx.lineWidth=1;
    for(let gx=0;gx<=CW;gx+=WALL_LEN){ ctx.beginPath(); ctx.moveTo(gx,0); ctx.lineTo(gx,CH); ctx.stroke(); }
    for(let gy=0;gy<=CH;gy+=WALL_LEN){ ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(CW,gy); ctx.stroke(); }
    ctx.restore();

    // storm overlay (outside safe circle)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0,0,CW,CH);
    ctx.moveTo(storm.cx+storm.radius, storm.cy);
    ctx.arc(storm.cx,storm.cy,storm.radius,0,Math.PI*2,true);
    ctx.fillStyle='rgba(59,130,246,0.28)';
    ctx.fill('evenodd');
    ctx.restore();
    ctx.beginPath(); ctx.arc(storm.cx,storm.cy,storm.radius,0,Math.PI*2);
    ctx.strokeStyle='#60a5fa'; ctx.lineWidth=4; ctx.shadowColor='#60a5fa'; ctx.shadowBlur=14; ctx.stroke();
    ctx.shadowBlur=0;

    // trees
    for(const t of trees){
      if(!t.active) continue;
      ctx.save(); ctx.translate(t.x,t.y);
      ctx.fillStyle='#5a3a1e'; ctx.fillRect(-4,0,8,14);
      ctx.fillStyle='#3f9142';
      ctx.beginPath(); ctx.arc(0,-6,16*(t.amount/t.maxAmount)+4,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }

    // pickups
    for(const p of pickups){
      ctx.save(); ctx.translate(p.x,p.y);
      ctx.font='22px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.shadowColor='#ffd43b'; ctx.shadowBlur=10;
      ctx.fillText(WEAPONS[p.type].icon, 0, 0);
      ctx.restore();
    }

    // walls
    for(const w of walls){
      ctx.save();
      ctx.fillStyle='#c98a4b';
      ctx.beginPath(); roundedRect(w.x-w.w/2, w.y-w.h/2, w.w, w.h, 3); ctx.fill();
      ctx.strokeStyle='#8a5a2c'; ctx.lineWidth=2; ctx.stroke();
      if(w.hp<w.maxHp){
        ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fillRect(w.x-w.w/2, w.y-w.h/2-6, w.w, 4);
        ctx.fillStyle='#4ade80'; ctx.fillRect(w.x-w.w/2, w.y-w.h/2-6, w.w*Math.max(0,w.hp/w.maxHp), 4);
      }
      ctx.restore();
    }

    // particles
    for(const pt of particles){
      ctx.globalAlpha=Math.max(0,pt.life/0.55);
      ctx.fillStyle=pt.color;
      ctx.beginPath(); ctx.arc(pt.x,pt.y,pt.r,0,Math.PI*2); ctx.fill();
      ctx.globalAlpha=1;
    }

    // bots
    for(const b of bots){
      ctx.save(); ctx.translate(b.x,b.y);
      ctx.rotate(b.angle||0);
      ctx.fillStyle = b.hitFlash>0 ? '#ffffff' : '#ff6b6b';
      ctx.beginPath(); ctx.arc(0,0,b.r,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#ffd43b'; ctx.fillRect(b.r-4,-3,10,6);
      ctx.restore();
      if(b.hp<b.maxHp){
        const w=b.r*2;
        ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fillRect(b.x-w/2,b.y-b.r-10,w,4);
        ctx.fillStyle='#ff6b6b'; ctx.fillRect(b.x-w/2,b.y-b.r-10,w*Math.max(0,b.hp/b.maxHp),4);
      }
    }

    // bullets
    for(const p of bullets){
      ctx.save();
      ctx.fillStyle = p.owner==='player' ? '#ffe66d' : '#ff9f9f';
      ctx.shadowColor = p.owner==='player' ? '#ff9f1c' : '#ff4d6d'; ctx.shadowBlur=8;
      ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill();
      ctx.restore();
    }

    // player
    ctx.save(); ctx.translate(player.x,player.y); ctx.rotate(player.angle);
    if(player.hitFlash>0 && Math.floor(time*20)%2===0) ctx.globalAlpha=0.5;
    ctx.fillStyle = player.hitFlash>0 ? '#ffffff' : '#2dd4bf';
    ctx.beginPath(); ctx.arc(0,0,player.r,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#0a2e2a'; ctx.fillRect(player.r-3,-3,10,6);
    ctx.restore();
    if(player.buildFlash>0){
      ctx.save(); ctx.globalAlpha=player.buildFlash*3;
      ctx.strokeStyle='#c98a4b'; ctx.lineWidth=3;
      ctx.beginPath(); ctx.arc(player.x,player.y,player.r+8,0,Math.PI*2); ctx.stroke();
      ctx.restore();
    }
  }

  let joyVec={x:0,y:0}, aimVec={x:1,y:0}, aimActive=false;

  function loop(t){
    if(!running) return;
    const dt=Math.min((t-lastT)/1000,0.05)||0; lastT=t;
    if(!paused) update(dt);
    draw();
    animId=requestAnimationFrame(loop);
  }

  function endGame(won){
    running=false; cancelAnimationFrame(animId);
    document.getElementById('go-title').textContent = won ? 'You Are the Last One Standing!' : 'Eliminated';
    const mm=Math.floor(time/60), ss=Math.floor(time%60);
    document.getElementById('stats-list').innerHTML=`
      <div><span>Placement</span><b>${won?'1st':(bots.length+1)+' of 6'}</b></div>
      <div><span>Eliminations</span><b>${kills}</b></div>
      <div><span>Time survived</span><b>${mm}:${String(ss).padStart(2,'0')}</b></div>
      <div><span>Wood collected</span><b>${Math.floor(player.wood)}</b></div>
    `;
    document.getElementById('gameover-overlay').classList.remove('hidden');
  }

  function startGame(){
    resetGame();
    document.getElementById('start-overlay').classList.add('hidden');
    document.getElementById('gameover-overlay').classList.add('hidden');
    running=true; paused=false; lastT=performance.now();
    animId=requestAnimationFrame(loop);
  }

  window.addEventListener('keydown', e=>{
    const k=e.key.toLowerCase(); keys[k]=true;
    if(k==='e') buildWall();
    if(k==='q') quickFort();
    if(k==='1'||k==='2'||k==='3'){
      const idx=parseInt(k)-1;
      if(player.weapons && player.weapons[idx]){ player.current=idx; updateWeaponBar(); }
    }
  });
  window.addEventListener('keyup', e=>{ keys[e.key.toLowerCase()]=false; });

  canvas.addEventListener('mousemove', e=>{
    const rect=canvas.getBoundingClientRect();
    mouse.x=(e.clientX-rect.left)*(CW/rect.width);
    mouse.y=(e.clientY-rect.top)*(CH/rect.height);
  });
  canvas.addEventListener('mousedown', ()=>{ mouseDown=true; });
  window.addEventListener('mouseup', ()=>{ mouseDown=false; });

  document.getElementById('start-btn').onclick=startGame;
  document.getElementById('restart-btn').onclick=startGame;
  document.getElementById('m-build').addEventListener('touchstart', e=>{ buildWall(); e.preventDefault(); }, {passive:false});
  document.getElementById('m-fort').addEventListener('touchstart', e=>{ quickFort(); e.preventDefault(); }, {passive:false});

  // mobile move joystick
  const jz=document.getElementById('joystick-zone'), jb=document.getElementById('joystick-base'), jn=document.getElementById('joystick-nub');
  let jOrigin={x:0,y:0};
  jz.addEventListener('touchstart', e=>{
    const t=e.changedTouches[0]; jOrigin={x:t.clientX,y:t.clientY};
    const rect=jz.getBoundingClientRect();
    jb.style.display='block'; jn.style.display='block';
    jb.style.left=(t.clientX-rect.left-50)+'px'; jb.style.top=(t.clientY-rect.top-50)+'px';
    jn.style.left=(t.clientX-rect.left-23)+'px'; jn.style.top=(t.clientY-rect.top-23)+'px';
    e.preventDefault();
  },{passive:false});
  jz.addEventListener('touchmove', e=>{
    const t=e.changedTouches[0]; const rect=jz.getBoundingClientRect();
    let dx=t.clientX-jOrigin.x, dy=t.clientY-jOrigin.y; const maxR=50; const d=Math.hypot(dx,dy);
    if(d>maxR){dx=dx/d*maxR;dy=dy/d*maxR;}
    jn.style.left=(jOrigin.x-rect.left+dx-23)+'px'; jn.style.top=(jOrigin.y-rect.top+dy-23)+'px';
    joyVec.x=dx/maxR; joyVec.y=dy/maxR;
    e.preventDefault();
  },{passive:false});
  jz.addEventListener('touchend', ()=>{ joyVec={x:0,y:0}; jb.style.display='none'; jn.style.display='none'; });

  // mobile aim joystick (right side) - drag to aim & auto-fire while active
  const az=document.getElementById('aim-zone'), ab=document.getElementById('aim-base'), an=document.getElementById('aim-nub');
  let aOrigin={x:0,y:0};
  az.addEventListener('touchstart', e=>{
    const t=e.changedTouches[0]; aOrigin={x:t.clientX,y:t.clientY};
    const rect=az.getBoundingClientRect();
    ab.style.display='block'; an.style.display='block';
    ab.style.left=(t.clientX-rect.left-50)+'px'; ab.style.top=(t.clientY-rect.top-50)+'px';
    an.style.left=(t.clientX-rect.left-23)+'px'; an.style.top=(t.clientY-rect.top-23)+'px';
    aimActive=true; mouseDown=true;
    e.preventDefault();
  },{passive:false});
  az.addEventListener('touchmove', e=>{
    const t=e.changedTouches[0]; const rect=az.getBoundingClientRect();
    let dx=t.clientX-aOrigin.x, dy=t.clientY-aOrigin.y; const maxR=50; const d=Math.hypot(dx,dy)||1;
    const cd=Math.min(d,maxR);
    an.style.left=(aOrigin.x-rect.left+(dx/d*cd)-23)+'px'; an.style.top=(aOrigin.y-rect.top+(dy/d*cd)-23)+'px';
    aimVec.x=dx; aimVec.y=dy;
    e.preventDefault();
  },{passive:false});
  az.addEventListener('touchend', ()=>{ aimActive=false; mouseDown=false; ab.style.display='none'; an.style.display='none'; });

  resetGame();
  draw();
})();
