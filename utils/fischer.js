/* FischerBot integration for ChessHv3: Stockfish 19 MultiPV + calibrated style ranking. */
const FBV={p:100,n:320,b:335,r:500,q:910,k:0}, FBC=["d4","e4","d5","e5"], FBE=["c3","d3","e3","f3","c4","f4","c5","f5","c6","d6","e6","f6"], FBF="abcdefgh";
let fbAssetsPromise=null;
function fbAssets(){if(!fbAssetsPromise)fbAssetsPromise=Promise.all(["data/calibrated_weights.json","data/fischer_opening_book.json"].map(p=>fetch(chrome.runtime.getURL(p)).then(r=>{if(!r.ok)throw Error("FischerBot asset load failed: "+p);return r.json();}))).then(([weights,book])=>({weights,book}));return fbAssetsPromise;}
const fbClamp=n=>Math.max(0,Math.min(1,n));
const fbCoord=s=>({f:FBF.indexOf(s[0]),r:Number(s[1])-1});
const fbSquare=(f,r)=>FBF[f]+String(r+1);
function fbAttacked(chess,target,color){
 const b=chess.board(),tf=FBF.indexOf(target[0]),tr=Number(target[1])-1;
 for(let r=0;r<8;r++)for(let f=0;f<8;f++){const p=b[r][f];if(!p||p.color!==color)continue;const dx=tf-f,dy=tr-(7-r),ax=Math.abs(dx),ay=Math.abs(dy);
  if(p.type==="p"){if(ax===1&&dy===(color==="w"?1:-1))return true;continue;}
  if(p.type==="n"){if(ax*ay===2)return true;continue;}
  if(p.type==="k"){if(Math.max(ax,ay)===1)return true;continue;}
  const diag=ax===ay&&ax>0,straight=(dx===0)!==(dy===0);
  if((p.type==="b"&&!diag)||(p.type==="r"&&!straight)||(p.type==="q"&&!diag&&!straight))continue;
  const steps=Math.max(ax,ay),sx=Math.sign(dx),sy=Math.sign(dy);let clear=true;
  for(let k=1;k<steps;k++)if(b[7-((7-r)+sy*k)][f+sx*k]){clear=false;break;}
  if(clear&&steps)return true;
 }return false;
}
function fbMaterial(chess){let n=0;for(const row of chess.board())for(const p of row)if(p&&p.type!=="p"&&p.type!=="k")n+=FBV[p.type]||0;return n;}
function fbPhase(chess,best,cands){
 if(fbMaterial(chess)<=2400)return "endgame";if(best>=130)return "advantageous";if(best<=-110)return "defensive";
 const spread=cands[0]&&cands[1]?Math.abs(cands[0].cp-cands[1].cp):0;let forcing=false;
 if(cands[0]){const s=new Chess(chess.fen()),m=s.move({from:cands[0].uci.slice(0,2),to:cands[0].uci.slice(2,4),promotion:cands[0].uci[4]});forcing=!!(m&&(m.captured||s.in_check()));}
 return chess.in_check()||forcing||spread>=65?"tactical":"quiet_middlegame";
}
function fbBook(fen,assets,cfg){
 const prefix=fen.trim().split(/\s+/).slice(0,3).join(" "),entry=assets.book.entries.find(e=>e.fenPrefix===prefix||e.fenPrefix.startsWith(prefix));if(!entry)return null;
 const mode=cfg.fischerOpeningRepertoire||"modern_fischer_inspired",focus=cfg.fischerRepertoireFocus||"all",tier={signature:1.25,mainline:1.05,secondary:.85};
 const moves=(entry.repertoires[mode]||entry.repertoires.standard_competitive||[]).map(m=>{
  const core=["e4_systems","sicilian_najdorf","kings_indian"].includes(entry.family),pillar=core?1.15:.9,focusBoost=focus==="all"?1:focus===entry.family?1.35:.72;
  return {...m,priorityBoost:Number(Math.min(.32,(mode==="historical_fischer" ? 0.22 : mode==="modern_fischer_inspired" ? 0.14 : 0.04)*m.weight*(tier[entry.priorityTier]||1)*pillar*focusBoost).toFixed(4));
 }).sort((a,b)=>b.priorityBoost-a.priorityBoost);
 return {lineName:entry.lineName,eco:entry.eco,family:entry.family,priorityTier:entry.priorityTier,moves};
}
function fbFeatures(root,c,best,phase,book){
 const us=root.turn(),them=us==="w"?"b":"w",sim=new Chess(root.fen()),from=c.uci.slice(0,2),to=c.uci.slice(2,4),move=sim.move({from,to,promotion:c.uci[4]});
 if(!move)return null;
 const pvSim=new Chess(root.fen()),pvSan=[];for(const u of (c.pv||[]).slice(0,8)){const m=pvSim.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;pvSan.push(m.san);}
 const board=sim.board(),our=Array(8).fill(0),opp=Array(8).fill(0);let bishops=0,active=0,openRooks=0,seventh=0,king="e1";
 for(let r=0;r<8;r++)for(let f=0;f<8;f++){const p=board[r][f];if(!p)continue;const rel=us==="w"?7-r:r;if(p.color===us){if(p.type==="p")our[f]++;if(p.type==="b"){bishops++;if(rel>=2)active++;}if(p.type==="n"&&f>=2&&f<=5&&rel>=2&&rel<=5)active++;if(p.type==="r"){if(rel>=5)active++;if(rel===6)seventh++;}if(p.type==="q"&&rel>=2)active++;if(p.type==="k")king=fbSquare(f,7-r);}else if(p.type==="p")opp[f]++;}
 for(let f=0;f<8;f++){if(our[f]===0&&!opp[f]){}}
 for(let r=0;r<8;r++)for(let f=0;f<8;f++){const p=board[r][f];if(p&&p.color===us&&p.type==="r"){if(!our[f]&&!opp[f])openRooks++;else if(!our[f])openRooks+=.5;}}
 let centerUs=0,centerThem=0;for(const s of FBC){if(fbAttacked(sim,s,us))centerUs++;if(fbAttacked(sim,s,them))centerThem++;}for(const s of FBE){if(fbAttacked(sim,s,us))centerUs+=.25;if(fbAttacked(sim,s,them))centerThem+=.25;}
 let doubled=0,isolated=0,islands=0,inIsland=false;for(let f=0;f<8;f++){if(our[f]>1)doubled+=our[f]-1;if(our[f]){if(!(f>0&&our[f-1])&&!(f<7&&our[f+1]))isolated+=our[f];if(!inIsland){islands++;inIsland=true;}}else inIsland=false;}
 const kc=fbCoord(king),shieldRank=us==="w"?kc.r+1:kc.r-1;let shield=0;if(shieldRank>=0&&shieldRank<=7)for(let df=-1;df<=1;df++){const f=kc.f+df;if(f>=0&&f<8){const p=sim.get(fbSquare(f,shieldRank));if(p&&p.color===us&&p.type==="p")shield++;}}
 const loss=Math.max(0,best-c.cp),check=sim.in_check(),capture=!!move.captured,castle=!!(move.flags&&(move.flags.includes("k")||move.flags.includes("q"))),tc=fbCoord(to),fc=fbCoord(from),relTo=us==="w"?tc.r:7-tc.r,relFrom=us==="w"?fc.r:7-fc.r,end=phase==="endgame",matched=book&&book.moves.find(m=>m.uci===c.uci);
 const tacticalPrecision=fbClamp(.58+(check ? 0.20 : 0)+(capture && FBV[move.captured]>=FBV[move.piece] ? 0.16 : 0)+(move.promotion ? 0.25 : 0)-loss/140);
 const pieceActivity=fbClamp(.34+.09*active+(bishops>=2 ? 0.16 : 0)+.08*openRooks+.10*seventh+(move.piece!=="p"&&move.piece!=="k"&&relTo>=3 ? 0.08 : 0));
 const centralControl=fbClamp(.48+.09*(centerUs-centerThem*.85));
 const pawnStructure=fbClamp(.88-.14*doubled-.10*isolated-.07*Math.max(0,islands-2));
 const kingSafety=fbClamp(end ? 0.72-(fbAttacked(sim,king,them) ? 0.15 : 0):.44+.13*shield+(castle ? 0.24 : 0)-(fbAttacked(sim,king,them) ? 0.20 : 0));
 const initiative=fbClamp(.42+(relTo>relFrom ? 0.16 : 0)+(relTo>=4 ? 0.14 : 0)+(check ? 0.22 : 0)+(capture ? 0.08 : 0));
 const kd=Math.abs(kc.f-3.5)+Math.abs(kc.r-3.5);
 const endgameTechnique=fbClamp(end ? 0.55+(5-kd)*.07+(["k","p","r"].includes(move.piece) ? 0.14 : 0):.50+(seventh>0 ? 0.16 : 0));
 const prophylaxis=fbClamp(.46+.08*Math.max(0,5-centerThem)+(castle ? 0.14 : 0)+(!capture&&!check&&move.piece!=="p" ? 0.10 : 0));
 const openingPreparation=fbClamp(matched ? 0.65+0.35*matched.weight : root.history().length/2<=12 ? 0.48+(castle ? 0.22 : 0)+(["n","b"].includes(move.piece)&&relTo>=2 ? 0.16 : 0):.52);
 const conversionAccuracy=fbClamp(phase==="advantageous" ? 0.55+(capture&&move.captured!=="p" ? 0.22 : 0)+(loss<=12 ? 0.18 : -0.15):.54-loss/180);
 const defensiveResourcefulness=fbClamp(phase==="defensive" ? 0.50+(check||capture ? 0.22 : 0)+(loss<=20 ? 0.20 : -0.15):.55+(castle ? 0.12 : 0));
 let exchangeJudgment=.55;if(capture&&move.captured){if(move.piece==="n"&&move.captured==="b")exchangeJudgment=.84;else if(move.piece==="b"&&move.captured==="n"&&bishops<1)exchangeJudgment=.42;else if(FBV[move.captured]>=FBV[move.piece])exchangeJudgment=.76;}else if(bishops>=2)exchangeJudgment=.68;
 return {san:move.san,pvSan,dims:{tacticalPrecision,pieceActivity,centralControl,pawnStructure,kingSafety,initiative,endgameTechnique,prophylaxis,openingPreparation,conversionAccuracy,defensiveResourcefulness,exchangeJudgment},bookMatch:matched?{lineName:book.lineName,eco:book.eco,family:book.family,priorityTier:book.priorityTier,weight:matched.weight,priorityBoost:matched.priorityBoost,note:matched.note}:null};
}
function fbCp(cp){const n=cp/100;return(n>=0?"+":"")+n.toFixed(2);}
function rankCandidatesWithFischerStyle(fen,raw,cfg,assets){
 const chess=new Chess(fen),sorted=[...raw].sort((a,b)=>b.cp-a.cp),bestCp=sorted[0]?.cp||0,phase=fbPhase(chess,bestCp,sorted),weights={...assets.weights.phase_weights[phase]},book=fbBook(fen,assets,cfg),preset=cfg.fischerStylePreset||"Balanced";
 let lambda=Number(cfg.fischerInfluence??.25);if(preset==="Off")lambda=0;if(preset==="Subtle")lambda=Math.min(lambda,.12);if(preset==="Strong")lambda=Math.max(lambda,.45);if(preset==="Historical")lambda=Math.max(lambda,.7);
 const maxDrop=preset==="Historical"?140:preset==="Strong"?90:preset==="Balanced"?65:40,names={tacticalPrecision:"Tactical Precision",pieceActivity:"Piece Activity",centralControl:"Central Control",pawnStructure:"Pawn Structure",kingSafety:"King Safety",initiative:"Initiative",endgameTechnique:"Endgame Technique",prophylaxis:"Prophylaxis",openingPreparation:"Opening Prep",conversionAccuracy:"Conversion Accuracy",defensiveResourcefulness:"Defensive Resources",exchangeJudgment:"Exchange Judgment"},out=[];
 for(const c of sorted){const f=fbFeatures(chess,c,bestCp,phase,book);if(!f)continue;const d=f.dims;let style=Object.keys(weights).reduce((n,k)=>n+(weights[k]||0)*(d[k]||0),0);
  if(cfg.fischerTacticalPreference==="forcing")style=fbClamp(style+.06*(d.tacticalPrecision-.5)+.05*(d.initiative-.5));else if(cfg.fischerTacticalPreference==="conservative")style=fbClamp(style+.07*(d.prophylaxis-.5)+.05*(d.kingSafety-.5));
  if(phase==="endgame"&&cfg.fischerEndgamePreference==="technical")style=fbClamp(style+.06*(d.endgameTechnique-.5));else if(phase==="endgame"&&cfg.fischerEndgamePreference==="dynamic")style=fbClamp(style+.06*(d.initiative-.5));
  const boost=f.bookMatch&&preset!=="Off"?f.bookMatch.priorityBoost:0;if(boost)style=fbClamp(style+boost);
  const loss=Math.max(0,bestCp-c.cp),engineScore=1/(1+Math.exp(loss/58)),mateBlunder=!!(sorted[0]?.mate>0&&(!c.mate||c.mate<0)),safe=loss<=maxDrop&&!mateBlunder,combined=safe?(1-lambda)*engineScore+lambda*style+boost*.45:engineScore-1;
  out.push({...c,...f,cpLossFromBest:loss,normalizedEngineScore:+engineScore.toFixed(4),fischerStyleScore:+style.toFixed(4),combinedScore:+combined.toFixed(4),safetyPassed:safe,safetyReason:safe?(loss===0?"Optimal objective line":"Within "+maxDrop+"cp guardrail (-"+loss+"cp)"):"Rejected by safety guardrail (-"+loss+"cp exceeds "+maxDrop+"cp limit)"});
 }
 out.sort((a,b)=>b.combinedScore-a.combinedScore);const best=out.reduce((x,m)=>!x||m.cp>x.cp?m:x,null),chosen=out[0];let reasoning="No legal candidate returned by Stockfish.";
 if(chosen){const top=Object.entries(chosen.dims).sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>names[x[0]]+" ("+Math.round(x[1]*100)+"%)");
  reasoning=lambda===0?"Objective Stockfish selection: "+chosen.san+" ("+fbCp(chosen.cp)+").":chosen.uci===best.uci?"Fischer-inspired selection agrees with Stockfish's top move "+chosen.san+" ("+fbCp(chosen.cp)+") in the "+phase.replace("_"," ")+"; style score "+(chosen.fischerStyleScore*100).toFixed(1)+"% via "+top.join(", ")+".":"Fischer-inspired selection prefers "+chosen.san+" ("+fbCp(chosen.cp)+", -"+chosen.cpLossFromBest+"cp vs "+best.san+") in the "+phase.replace("_"," ")+"; style score "+(chosen.fischerStyleScore*100).toFixed(1)+"% via "+top.join(", ")+".";
  if(chosen.bookMatch)reasoning+=" Repertoire match: "+chosen.bookMatch.lineName+" ("+chosen.bookMatch.eco+") — "+chosen.bookMatch.note;
 }
 return {phase,phaseWeights:weights,selectedMove:chosen,bestEngineMove:best,candidates:out,reasoning,bookInfo:book};
}
class FischerEngine{
 constructor(){this.worker=null;this.running=false;this.lastAnalysis=null;this.depth=Number(config.depth)||10;this.multipv=Math.max(1,Math.min(5,Number(config.lines)||5));this.ready=this.init();}
 async init(){
  this.assets=await fbAssets();this.worker=await createWorkerStockfish19();
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Stockfish 19 UCI initialization timed out")),20000),fn=e=>{if(e.data==="uciok"){this.worker.removeEventListener("message",fn);clearTimeout(timer);resolve();}};this.worker.addEventListener("message",fn);this.worker.postMessage("uci");});
  this.worker.postMessage("setoption name Ponder value false");this.worker.postMessage("setoption name Threads value 1");this.worker.postMessage("setoption name Hash value 64");this.worker.postMessage("setoption name MultiPV value "+this.multipv);
  await new Promise(resolve=>{const fn=e=>{if(e.data==="readyok"){this.worker.removeEventListener("message",fn);resolve();}};this.worker.addEventListener("message",fn);this.worker.postMessage("isready");});return true;
 }
 async getMovesByFen(fen,side){
  await this.ready;this.depth=Math.max(1,Number(config.depth)||10);this.multipv=Math.max(1,Math.min(5,Number(config.lines)||5));this.worker.postMessage("setoption name MultiPV value "+this.multipv);
  const started=Date.now();return new Promise(resolve=>{this.running=true;const lines=new Map(),fn=e=>{const line=e.data;if(typeof line!=="string")return;
   if(line.startsWith("info ")){const p=line.trim().split(/\s+/),at=k=>p.indexOf(k),di=at("depth"),mi=at("multipv"),si=at("score"),pi=at("pv");if(di<0||si<0||pi<0||pi+1>=p.length)return;
    const depth=+p[di+1],mpv=mi>=0?+p[mi+1]:1;if(!Number.isFinite(depth)||mpv>this.multipv)return;const type=p[si+1],val=+p[si+2];if(!Number.isFinite(val))return;const pv=p.slice(pi+1);if(!pv[0]||pv[0].length<4)return;
    const prev=lines.get(mpv);if(!prev||depth>=prev.depth){const mate=type==="mate"?val:undefined,cp=type==="mate"?(val>0?30000-Math.abs(val):-30000+Math.abs(val)):val,ni=at("nodes"),npsi=at("nps");lines.set(mpv,{uci:pv[0],cp,mate,pv,depth,nodes:ni>=0?(+p[ni+1]||0):0,nps:npsi>=0?(+p[npsi+1]||0):0});}return;
   }
   if(line.startsWith("bestmove")){this.worker.removeEventListener("message",fn);this.running=false;let raw=[...lines.values()].sort((a,b)=>b.depth-a.depth||b.cp-a.cp).slice(0,this.multipv);if(!raw.length){const u=line.split(/\s+/)[1];if(u&&u!=="(none)")raw=[{uci:u,cp:0,pv:[u],depth:this.depth,nodes:0,nps:0}];}
    let a;try{a=rankCandidatesWithFischerStyle(fen,raw,config,this.assets);}catch(err){console.error("FischerBot analysis error",err);a={phase:"unknown",candidates:raw,selectedMove:raw[0],bestEngineMove:raw[0],reasoning:String(err)};}
    this.lastAnalysis={...a,fen,depth:raw[0]?.depth||this.depth,elapsedMs:Date.now()-started,nodes:raw.reduce((n,c)=>n+c.nodes,0),nps:raw[0]?.nps||0};renderFischerAnalysis(this.lastAnalysis);
    resolve(a.candidates.map(c=>{const cp=fen.split(/\s+/)[1]==="w"?c.cp:-c.cp;return{from:c.uci.slice(0,2),to:c.uci.slice(2,4),promotion:c.uci[4]||"q",eval:c.mate!==undefined?"#"+c.mate:fbCp(cp),fen,side,engineEval:fbCp(cp),fischerStyleScore:c.fischerStyleScore,combinedScore:c.combinedScore,cpLossFromBest:c.cpLossFromBest,safetyPassed:c.safetyPassed,safetyReason:c.safetyReason,fischerReasoning:a.reasoning,fischerDimensions:c.dims,bookMatch:c.bookMatch,pv:c.pv,pvSan:c.pvSan};}));
   }
  };this.worker.addEventListener("message",fn);this.worker.postMessage("stop");this.worker.postMessage("position fen "+fen);this.worker.postMessage("go depth "+this.depth);
  });
 }
 destroy(){if(this.worker){try{this.worker.postMessage("stop");this.worker.terminate();}catch(e){}}this.worker=null;}
}
function renderFischerAnalysis(a){
 if(!document.body)return;let panel=document.getElementById("fischerbot-analysis");if(!panel){panel=document.createElement("section");panel.id="fischerbot-analysis";panel.style.cssText="position:fixed;right:14px;top:90px;z-index:2147483646;width:min(330px,calc(100vw - 28px));max-height:60vh;overflow:auto;background:rgba(20,24,29,.96);color:#f5f5f5;border:1px solid #b38a45;border-radius:12px;padding:12px;font:12px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)";document.body.appendChild(panel);}
 const chosen=a.selectedMove,best=a.bestEngineMove,d=chosen?.dims||{},labels={tacticalPrecision:"Tactical precision",pieceActivity:"Piece activity",centralControl:"Central control",pawnStructure:"Pawn structure",kingSafety:"King safety",initiative:"Initiative",endgameTechnique:"Endgame technique",prophylaxis:"Prophylaxis",openingPreparation:"Opening preparation",conversionAccuracy:"Conversion accuracy",defensiveResourcefulness:"Defensive resources",exchangeJudgment:"Exchange judgment"};
 const bars=Object.entries(d).map(([k,v])=>'<div style="margin:4px 0"><div style="display:flex;justify-content:space-between"><span>'+labels[k]+'</span><b>'+Math.round(v*100)+'%</b></div><div style="height:4px;background:#454b52;border-radius:4px"><div style="height:4px;width:'+Math.round(v*100)+'%;background:#c59b50;border-radius:4px"></div></div></div>').join("");
 panel.innerHTML='<div style="display:flex;justify-content:space-between"><b style="letter-spacing:1.5px;color:#d7b46a">PROJECT BOBBY</b><button id="fischerbot-close" style="background:none;border:0;color:#aaa;font-size:18px">×</button></div><div style="color:#c9c9c9;margin:5px 0 8px">'+String(a.phase||"").replace("_"," ").toUpperCase()+' · depth '+(a.depth||"-")+' · '+(a.elapsedMs||0)+'ms</div><div style="font-size:15px;font-weight:700">Selected: '+(chosen?.san||"—")+' <span style="color:#d7b46a">'+(chosen?Math.round(chosen.fischerStyleScore*100)+"% style":"")+'</span></div><div style="color:#bbb;margin:4px 0 8px">Stockfish best: '+(best?.san||"—")+' '+(best?fbCp(best.cp):"")+'</div><div style="padding:8px;background:#292f36;border-radius:8px;margin-bottom:8px">'+(a.reasoning||"")+'</div><details><summary style="cursor:pointer;color:#d7b46a">12 Fischer dimensions</summary><div style="padding-top:6px">'+bars+'</div></details><div style="margin-top:8px;color:#888">Fischer-inspired ranking, not a claim to reproduce Fischer's thoughts.</div>';
 panel.querySelector("#fischerbot-close").onclick=()=>panel.remove();
}
