// Rocky shell pieces (tok-ui, Alpha/Beta
// 2026-12-28): pure JS, ES5, require()s nothing.
// The shell pieces Rocky/Torus/universal-amd64
// need that R1-R60 did not have: jiggle +
// heartbeat + fill animation primitives (sampled
// deterministically, caller owns the clock),
// the click-cycle window loop (one click per
// step: minimize 1/2/3, restore one per click),
// guardian warnings quiet presentation (badge
// first, jiggle urgent only, panel on click,
// never modal/focus-steal, ignore-list), touch
// mode morph (content king: dock + window
// controls autohide, bigger targets, touch is
// mouse), and universal-amd64 engine badges
// (native/Wine/Darling/DOS/web/Tok routing
// labels, VM last resort). Host paints and
// enforces; this model only decides. Validation
// never throws, caps explicit, secrets refused.
var RockyShellPieces = (function () {
  var SECRET = /pass(word)?|secret|token|api[-_]?key|credential|private[-_]?key/i;
  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v){return !!v&&typeof v==="object"&&!Array.isArray(v);}
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v){return typeof v==="number"&&isFinite(v)?v:null;}
  // clamp: clamps a number to an inclusive range.
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
  // r6: returns the r6.
  function r6(v){var r=Math.round(v*1e6)/1e6;return r===0?0:r;}
  // txt: returns the txt.
  function txt(v,cap){return typeof v==="string"?v.replace(/[\x00-\x1f\x7f]/g," ").replace(/^\s+|\s+$/g,"").slice(0,cap||96):"";}
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v,d){if(!isObj(v)&&!Array.isArray(v))return false;if(d>6)return true;
    var k=Object.keys(v),i;for(i=0;i<k.length;i++){if(SECRET.test(k[i]))return true;
    if(hasSecret(v[k[i]],d+1))return true;}return false;}

  // ---- animation primitives: sample(kind,t01,opts)
  // t01 = phase 0..1 within one burst/beat.
  function sample(kind,t,opts){
    opts=isObj(opts)?opts:{};t=clamp(num(t)||0,0,1);
    var low=!!opts.lowFx,red=!!opts.reducedMotion;
    if(red)return{ok:true,kind:kind,rotateDeg:0,hop:0,scale:1,ring:0,ringScale:1,fill:kind==="fill"?1:0};
    if(kind==="jiggle"){ // Rocky v0.17.4 values
      var amp=low?8:16,seg=t<0.5?t*2:(t-0.5)*2,second=t>=0.5;
      var swing=Math.sin(seg*Math.PI)*(second?amp*0.75:amp);
      return{ok:true,kind:kind,rotateDeg:r6((second?-1:1)*swing),
        hop:r6(Math.sin(seg*Math.PI)*(low?0.14:0.28)*(second?0.71:1)),
        scale:r6(1+Math.sin(seg*Math.PI)*(low?0.08:0.22)*(second?0.64:1)),
        ring:r6(Math.sin(seg*Math.PI)*0.95),ringScale:r6(1+seg*0.9),fill:0};}
    if(kind==="heartbeat"){ // lub-dub
      var lub=t<0.25?Math.sin(t/0.25*Math.PI):0;
      var dub=t>=0.35&&t<0.65?Math.sin((t-0.35)/0.3*Math.PI):0;
      var s=1+lub*0.12+dub*0.22;
      return{ok:true,kind:kind,rotateDeg:0,hop:0,scale:r6(s),
        ring:r6(dub*0.9),ringScale:r6(1+dub*0.8),fill:0};}
    if(kind==="fill"){ // grey->colour centre-out, heartbeat rhythm
      var h=sample("heartbeat",t,opts);
      return{ok:true,kind:kind,rotateDeg:0,hop:0,scale:h.scale,
        ring:h.ring,ringScale:h.ringScale,fill:r6(clamp(t*1.15,0,1))};}
    if(kind==="jump"||kind==="spin"||kind==="squish"){
      var p=Math.sin(t*Math.PI);
      return{ok:true,kind:kind,
        rotateDeg:kind==="spin"?r6(t*360):0,
        hop:kind==="jump"?r6(p*0.5):0,
        scale:kind==="squish"?r6(1-p*0.25):1,
        ring:0,ringScale:1,fill:0};}
    return{ok:false,error:"unknown-animation",kind:txt(kind,32)};
  }

  // ---- click-cycle loop (Rocky v0.18 behaviour)
  function createCycle(){
    var order=[],phase="minimize";
    // sync: synchronises the view with current state.
    function sync(windows){ // [{id,minimized,active}]
      var ids=[],i;if(!Array.isArray(windows))windows=[];
      for(i=0;i<windows.length&&i<64;i++)
        if(isObj(windows[i])&&txt(windows[i].id,64))ids.push(windows[i]);
      var kept=order.filter(function(id){
        return ids.some(function(w){return w.id===id;});});
      ids.forEach(function(w){if(kept.indexOf(w.id)<0)kept.push(w.id);});
      order=kept;return ids;}
    return{
      // click: handles a click on.
      // UI: rocky shell pieces element events.
      click:function(windows){
        var ws=sync(windows);
        if(!ws.length)return{ok:true,action:"launch"};
        if(ws.length===1)return{ok:true,action:ws[0].minimized?"restore":"minimize",id:ws[0].id};
        var byId={};ws.forEach(function(w){byId[w.id]=w;});
        var visible=order.filter(function(id){return !byId[id].minimized;});
        var hidden=order.filter(function(id){return byId[id].minimized;});
        if(phase==="minimize"&&visible.length){
          var active=visible.filter(function(id){return byId[id].active;})[0];
          var target=active||visible[0];
          if(!active&&hidden.length===0&&ws.every(function(w){return !w.active;}))
            return{ok:true,action:"focus",id:visible[0]};
          if(visible.length===1)phase="restore";
          return{ok:true,action:"minimize",id:target};}
        phase="restore";
        if(hidden.length){
          if(hidden.length===1)phase="minimize";
          return{ok:true,action:"restore",id:hidden[0]};}
        phase="minimize";return this.click(windows);},
      // view: builds the read-only view of the current state.
      // UI: rocky shell pieces surface descriptor/view.
      view:function(){return{order:order.slice(),phase:phase};},
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot:function(){return{order:order.slice(),phase:phase};},
      // restore: restores state from a snapshot, validating every field.
      restore:function(s){if(!isObj(s)||hasSecret(s,0))return{ok:false};
        order=Array.isArray(s.order)?s.order.filter(function(x){return txt(x,64);}).slice(0,64):[];
        phase=s.phase==="restore"?"restore":"minimize";return{ok:true};}
    };}

  // ---- guardian warnings: quiet by default
  var URGENCY={info:0,warning:1,urgent:2,critical:3};
  // createGuardian: creates the guardian model with validated state and
  // intents.
  function createGuardian(){
    var warnings=[],ignored=[],nextId=1;
    // isIgnored: reports whether the ignored condition holds.
    function isIgnored(w){return ignored.some(function(e){
      return e===w.kind+"|"+w.pattern;});}
    return{
      // raise: returns the raise.
      raise:function(w,nowMs){
        if(!isObj(w)||hasSecret(w,0))return{ok:false,error:"bad-warning"};
        var item={id:nextId++,kind:txt(w.kind,32)||"general",
          pattern:txt(w.pattern||w.title,96),
          title:txt(w.title,96),body:txt(w.body,240),
          urgency:URGENCY[w.urgency]!==undefined?w.urgency:"warning",
          at:num(nowMs)||0,snoozedUntil:0};
        if(isIgnored(item))return{ok:true,ignored:true,id:item.id};
        var old=warnings.filter(function(x){
          return x.kind===item.kind&&x.pattern===item.pattern;})[0];
        if(old){old.title=item.title;old.body=item.body;
          old.urgency=item.urgency;old.at=item.at;
          return{ok:true,id:old.id,updated:true};}
        if(warnings.length>=64)warnings.shift();
        warnings.push(item);return{ok:true,id:item.id};},
      // present: returns the present.
      present:function(nowMs,ctx){ // ctx {fullscreen,dnd}
        ctx=isObj(ctx)?ctx:{};var now=num(nowMs)||0;
        var live=warnings.filter(function(w){return w.snoozedUntil<=now;});
        var top=live.slice().sort(function(a,b){
          return URGENCY[b.urgency]-URGENCY[a.urgency];})[0];
        if(!top)return{badge:0,jiggle:false,panel:false,modal:false,focusSteal:false};
        var urgent=URGENCY[top.urgency]>=2;
        // queued: returns the queued.
        var queued=(ctx.fullscreen||ctx.dnd)&&top.urgency!=="critical";
        return{badge:live.length,jiggle:urgent&&!queued,
          panel:urgent&&!queued,queued:!!queued,
          modal:false,focusSteal:false,topId:top.id,
          autoDismissMs:12000};},
      // ignore: returns the ignore.
      ignore:function(id){var w=warnings.filter(function(x){return x.id===id;})[0];
        if(!w)return{ok:false};
        ignored.push(w.kind+"|"+w.pattern);
        warnings=warnings.filter(function(x){return x.id!==id;});
        return{ok:true,ignored:ignored.slice()};},
      // unignore: returns the unignore.
      unignore:function(entry){ignored=ignored.filter(function(e){return e!==entry;});
        return{ok:true,ignored:ignored.slice()};},
      // snooze: snoozes.
      snooze:function(id,nowMs){var w=warnings.filter(function(x){return x.id===id;})[0];
        if(!w)return{ok:false};w.snoozedUntil=(num(nowMs)||0)+3600000;return{ok:true};},
      // dismiss: dismisses.
      dismiss:function(id){warnings=warnings.filter(function(x){return x.id!==id;});
        return{ok:true};},
      // view: builds the read-only view of the current state.
      // UI: rocky shell pieces surface descriptor/view.
      view:function(){return{warnings:warnings.slice(),ignored:ignored.slice()};}
    };}

  // ---- touch mode morph: content king
  function touchLayout(mode,opts){
    opts=isObj(opts)?opts:{};
    var touch=mode==="touch";
    return{ok:true,mode:touch?"touch":"desktop",
      targetPx:touch?56:36,cellPx:touch?72:48,
      dockAutohide:touch,controlsAutohide:touch,
      hoverZoom:!touch,longPressMenu:touch,
      touchIsMouse:true, // tap=click drag=drag long=right
      revealEdgePx:touch?24:4,
      idleHideMs:touch?2500:0,
      launcherPrimary:touch};}

  // ---- universal-amd64 engine badges
  var ENGINES={elf:{badge:"Native",rung:0},
    pe:{badge:"Windows · Wine",rung:1},
    macho:{badge:"macOS · Darling",rung:1,experimental:true},
    dos:{badge:"DOS",rung:3},web:{badge:"Web · Pluto",rung:1},
    tok:{badge:"Tok",rung:0},apk:{badge:"Android",rung:4},
    arm:{badge:"ARM · translated",rung:2},
    vm:{badge:"VM · last resort",rung:5}};
  // engineBadge: returns the engine badge.
  function engineBadge(kind){var e=ENGINES[kind];
    if(!e)return{ok:false,error:"unknown-engine"};
    return{ok:true,kind:kind,badge:e.badge,rung:e.rung,
      experimental:!!e.experimental,
      vm:e.rung===5};}

  return{sample:sample,createCycle:createCycle,
    createGuardian:createGuardian,touchLayout:touchLayout,
    engineBadge:engineBadge};
})();
if(typeof module!=="undefined"&&module.exports)
  module.exports=RockyShellPieces;
