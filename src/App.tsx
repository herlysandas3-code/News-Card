import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, FabricImage, FabricText, Rect, Line, ActiveSelection, type FabricObject } from "fabric";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { LayoutTemplate, Image as ImageIcon, Type, Shapes, Upload, Download, Save, Undo2, Redo2, Trash2, Plus, Eye, Layers, Settings, LogIn, LogOut, Check, ChevronDown, Copy, AlignCenter, Bold, FileImage, Sparkles } from "lucide-react";

type Template = {id:string;name:string;category:string;headline:string;subheadline:string;accent:string;bg:string;};
const templates:Template[]=[
 {id:"reference",name:"Person News",category:"People",headline:"বার কাউন্সিলের লিখিত পরীক্ষায়",subheadline:"পাস করলেন জাইমা রহমান",accent:"#df3b32",bg:"#f8f8f6"},
 {id:"breaking",name:"Breaking News",category:"Urgent",headline:"বড় ধরনের দুর্ঘটনা",subheadline:"ঘটনাস্থলে উদ্ধার অভিযান চলছে",accent:"#d71920",bg:"#fff8f6"},
 {id:"politics",name:"Political Update",category:"Politics",headline:"নির্বাচন নিয়ে বড় ঘোষণা",subheadline:"নতুন সিদ্ধান্ত জানাল কর্তৃপক্ষ",accent:"#c92525",bg:"#f7f7f5"},
 {id:"sports",name:"Sports News",category:"Sports",headline:"দারুণ জয় পেল বাংলাদেশ",subheadline:"শেষ মুহূর্তে ম্যাচের মোড়",accent:"#087b50",bg:"#f4f8f4"},
 {id:"world",name:"World Update",category:"World",headline:"বিশ্বজুড়ে নতুন পরিস্থিতি",subheadline:"আন্তর্জাতিক সংবাদ আপডেট",accent:"#1765a5",bg:"#f2f7fb"},
 {id:"business",name:"Business News",category:"Business",headline:"অর্থনীতিতে নতুন দিগন্ত",subheadline:"বাজারে ইতিবাচক পরিবর্তন",accent:"#bd7b12",bg:"#fbf7ee"}
];
const url=import.meta.env.VITE_SUPABASE_URL as string|undefined;
const key=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;
const db:SupabaseClient|null=url&&key?createClient(url,key):null;
const FONT="Hind Siliguri";
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));

export default function App(){
 const canvasEl=useRef<HTMLCanvasElement|null>(null);
 const canvas=useRef<Canvas|null>(null);
 const history=useRef<string[]>([]);
 const historyIndex=useRef(-1);
 const [activeTab,setActiveTab]=useState("Templates");
 const [selectedTemplate,setSelectedTemplate]=useState("reference");
 const [selectedName,setSelectedName]=useState("Untitled news card");
 const [selectedType,setSelectedType]=useState("Facebook Portrait · 1080 × 1350");
 const [selectedObject,setSelectedObject]=useState<FabricObject|null>(null);
 const [objects,setObjects]=useState<FabricObject[]>([]);
 const [headline,setHeadline]=useState(templates[0].headline);
 const [subheadline,setSubheadline]=useState(templates[0].subheadline);
 const [brand,setBrand]=useState("সত্যের প্রহর");
 const [dateText,setDateText]=useState("১০ ডিসেম্বর ২০২৬  |  সংবাদ ডেস্ক");
 const [accent,setAccent]=useState("#df3b32");
 const [fontSize,setFontSize]=useState(39);
 const [textColor,setTextColor]=useState("#111111");
 const [user,setUser]=useState<any>(null);
 const [email,setEmail]=useState("");
 const [notice,setNotice]=useState(db?"Supabase configured":"Demo mode · Add Supabase keys to enable accounts and cloud saves");
 const [savedId,setSavedId]=useState<string|null>(null);
 const [savedDesigns,setSavedDesigns]=useState<any[]>([]);
 const [busy,setBusy]=useState(false);

 const addHistory=()=>{if(!canvas.current)return;const c=canvas.current;const json=JSON.stringify(c.toJSON());history.current=history.current.slice(0,historyIndex.current+1);history.current.push(json);historyIndex.current=history.current.length-1;};
 const refreshLayers=()=>{if(!canvas.current)return;setObjects([...canvas.current.getObjects()]);};
 const addText=(text:string,top:number,color= "#111111",size=42,bold=true)=>{const c=canvas.current;if(!c)return;const t=new FabricText(text,{left:48,top,width:444,fontFamily:FONT,fontSize:size,fontWeight:bold?"bold":"normal",fill:color,textAlign:"center",lineHeight:1.12,selectable:true,editable:true});c.add(t);c.setActiveObject(t);c.requestRenderAll();refreshLayers();addHistory();};
 const addRect=()=>{const c=canvas.current;if(!c)return;const r=new Rect({left:55,top:130,width:160,height:75,fill:accent,rx:4,ry:4});c.add(r);c.setActiveObject(r);c.requestRenderAll();refreshLayers();addHistory();};
 const applyTemplate=async(t:Template)=>{const c=canvas.current;if(!c)return;setSelectedTemplate(t.id);setHeadline(t.headline);setSubheadline(t.subheadline);setAccent(t.accent);c.clear();c.backgroundColor=t.bg;
  const photo=new Rect({left:0,top:0,width:244,height:365,fill:"#e4e4e4",selectable:true});
  c.add(photo);
  const logo=new FabricText("সত্যের প্রহর",{left:260,top:45,width:265,fontFamily:FONT,fontSize:38,fontWeight:"bold",fill:"#151515",textAlign:"center"});
  const headlineObj=new FabricText(t.headline,{left:24,top:380,width:492,fontFamily:FONT,fontSize:fontSize,fontWeight:"bold",fill:"#111111",textAlign:"center",lineHeight:1.12});
  const subObj=new FabricText(t.subheadline,{left:24,top:468,width:492,fontFamily:FONT,fontSize:42,fontWeight:"bold",fill:t.accent,textAlign:"center",lineHeight:1.1});
  const brandBg=new Rect({left:205,top:555,width:130,height:40,fill:t.accent});
  const brandText=new FabricText(brand,{left:205,top:558,width:130,fontFamily:FONT,fontSize:25,fontWeight:"bold",fill:"#ffffff",textAlign:"center"});
  const date=new FabricText(dateText,{left:22,top:608,width:496,fontFamily:FONT,fontSize:17,fill:"#222222",textAlign:"center"});
  const footer=new Rect({left:0,top:642,width:540,height:33,fill:t.accent,selectable:true});
  const footerText=new FabricText("সত্যের পথে, মানুষের পাশে",{left:0,top:646,width:540,fontFamily:FONT,fontSize:20,fontWeight:"bold",fill:"#ffffff",textAlign:"center"});
  c.add(logo,headlineObj,subObj,brandBg,brandText,date,footer,footerText);c.discardActiveObject();c.requestRenderAll();refreshLayers();addHistory();
 };
 useEffect(()=>{if(!canvasEl.current)return;const c=new Canvas(canvasEl.current,{width:540,height:675,backgroundColor:"#f8f8f6",preserveObjectStacking:true,selection:true});canvas.current=c;
  c.on("selection:created",e=>setSelectedObject((e.selected?.[0] as FabricObject)||null));c.on("selection:updated",e=>setSelectedObject((e.selected?.[0] as FabricObject)||null));c.on("selection:cleared",()=>setSelectedObject(null));c.on("object:modified",()=>{refreshLayers();addHistory();});
  void applyTemplate(templates[0]);
  return()=>{void c.dispose();canvas.current=null;};
 },[]);
 useEffect(()=>{if(!db)return;db.auth.getSession().then(({data})=>setUser(data.session?.user??null));const {data:{subscription}}=db.auth.onAuthStateChange((_e,s)=>setUser(s?.user??null));return()=>subscription.unsubscribe();},[]);
 useEffect(()=>{if(user)loadDesigns();},[user]);
 const loadDesigns=async()=>{if(!db||!user)return;const {data,error}=await db.from("designs").select("*").order("updated_at",{ascending:false});if(error)setNotice(error.message);else setSavedDesigns(data||[]);};
 const signIn=async()=>{if(!db){setNotice("Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.");return;}if(!email.trim())return;setBusy(true);const {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:window.location.origin}});setNotice(error?error.message:"Magic link sent. Check your email.");setBusy(false);};
 const signOut=async()=>{await db?.auth.signOut();setUser(null);};
 const updateText=(which:"headline"|"subheadline"|"brand"|"date",value:string)=>{const c=canvas.current;if(!c)return;const all=c.getObjects();const idx=which==="headline"?2:which==="subheadline"?3:which==="brand"?5:6;const obj=all[idx] as FabricText|undefined;if(obj&&"text" in obj){obj.set("text",value);c.requestRenderAll();}if(which==="headline")setHeadline(value);if(which==="subheadline")setSubheadline(value);if(which==="brand")setBrand(value);if(which==="date")setDateText(value);};
 const changeAccent=(value:string)=>{setAccent(value);const c=canvas.current;if(!c)return;const objs=c.getObjects();(objs[3] as FabricText|undefined)?.set("fill",value);(objs[4] as Rect|undefined)?.set("fill",value);(objs[7] as Rect|undefined)?.set("fill",value);c.requestRenderAll();};
 const uploadImage=(file?:File)=>{if(!file||!canvas.current)return;const reader=new FileReader();reader.onload=async()=>{const img=await FabricImage.fromURL(String(reader.result));img.set({left:0,top:0,scaleX:244/img.width,scaleY:365/img.height});canvas.current?.add(img);canvas.current?.requestRenderAll();refreshLayers();addHistory();};reader.readAsDataURL(file);};
 const exportPng=()=>{const c=canvas.current;if(!c)return;const data=c.toDataURL({format:"png",multiplier:2});const a=document.createElement("a");a.href=data;a.download=`${selectedName.replace(/[^a-z0-9\u0980-\u09FF]+/gi,"-")||"news-card"}.png`;a.click();};
 const undo=()=>{const c=canvas.current;if(!c||historyIndex.current<=0)return;historyIndex.current--;c.loadFromJSON(JSON.parse(history.current[historyIndex.current])).then(()=>{c.requestRenderAll();refreshLayers();});};
 const redo=()=>{const c=canvas.current;if(!c||historyIndex.current>=history.current.length-1)return;historyIndex.current++;c.loadFromJSON(JSON.parse(history.current[historyIndex.current])).then(()=>{c.requestRenderAll();refreshLayers();});};
 const deleteSelected=()=>{const c=canvas.current;if(!c||!c.getActiveObject())return;c.remove(c.getActiveObject()!);c.discardActiveObject();c.requestRenderAll();refreshLayers();addHistory();setSelectedObject(null);};
 const saveDesign=async()=>{if(!canvas.current)return;const payload={name:selectedName,template_id:selectedTemplate,canvas_json:canvas.current.toJSON(),width:1080,height:1350};if(!db||!user){localStorage.setItem("news-card-studio-draft",JSON.stringify(payload));setNotice("Saved in this browser. Sign in with Supabase for cloud storage.");return;}setBusy(true);const result=savedId?await db.from("designs").update(payload).eq("id",savedId).select().single():await db.from("designs").insert({...payload,user_id:user.id}).select().single();if(result.error)setNotice(result.error.message);else{setSavedId(result.data.id);setNotice("Cloud save successful");await loadDesigns();}setBusy(false);};
 const openSaved=async(row:any)=>{const c=canvas.current;if(!c)return;await c.loadFromJSON(row.canvas_json);c.requestRenderAll();setSavedId(row.id);setSelectedName(row.name);refreshLayers();setNotice("Design loaded");};
 const addUploadedLogo=async(file?:File)=>{if(!file||!canvas.current)return;const reader=new FileReader();reader.onload=async()=>{const img=await FabricImage.fromURL(String(reader.result));img.set({left:270,top:95,scaleX:180/img.width,scaleY:90/img.height});canvas.current?.add(img);canvas.current?.requestRenderAll();refreshLayers();addHistory();};reader.readAsDataURL(file);};
 const selectedProps=selectedObject as any;
 const renameLayer=(obj:FabricObject)=>((obj as any).text as string)||obj.type;
 const setSelectedProp=(prop:string,value:any)=>{if(!canvas.current||!selectedObject)return;selectedObject.set(prop,value);canvas.current.requestRenderAll();refreshLayers();};
 const addPhotoPlaceholder=()=>{const c=canvas.current;if(!c)return;const r=new Rect({left:20,top:20,width:210,height:330,fill:"#d6d9df",stroke:"#ffffff",strokeWidth:2});c.add(r);c.setActiveObject(r);c.requestRenderAll();refreshLayers();addHistory();};
 const sidebarItems=[["Templates",LayoutTemplate],["Uploads",Upload],["Text",Type],["Elements",Shapes],["Layers",Layers],["Settings",Settings]] as const;
 return <div className="app-shell">
  <header className="topbar"><div className="brandmark"><span className="mark">▶</span><b>News Card <em>Studio</em></b></div><div className="docname"><input value={selectedName} onChange={e=>setSelectedName(e.target.value)} aria-label="Design name"/><span className="save-state"><i/> {notice}</span></div><div className="top-actions"><button className="iconbtn" title="Undo" onClick={undo}><Undo2/></button><button className="iconbtn" title="Redo" onClick={redo}><Redo2/></button><select value={selectedType} onChange={e=>setSelectedType(e.target.value)}><option>Facebook Portrait · 1080 × 1350</option><option>Instagram Square · 1080 × 1080</option><option>Facebook Landscape · 1200 × 630</option><option>Story · 1080 × 1920</option></select><button className="outline" onClick={()=>window.print()}><Eye size={16}/> Preview</button><button className="primary" onClick={exportPng}><Download size={16}/> Export PNG</button>{user?<button className="iconbtn" title="Sign out" onClick={signOut}><LogOut/></button>:<button className="iconbtn" title="Sign in" onClick={()=>document.getElementById("email-login")?.focus()}><LogIn/></button>}</div></header>
  <div className="workspace">
   <nav className="rail">{sidebarItems.map(([label,Icon])=><button key={label} className={activeTab===label?"rail-item active":"rail-item"} onClick={()=>setActiveTab(label)}><Icon size={21}/><span>{label}</span></button>)}</nav>
   <aside className="left-panel"><div className="panel-head"><h2>{activeTab}</h2><span className="muted">{activeTab==="Templates"?"6 layouts":"Studio tools"}</span></div>
    {activeTab==="Templates"&&<><input className="search" placeholder="Search templates..."/><div className="template-grid">{templates.map(t=><button key={t.id} className={`template-card ${selectedTemplate===t.id?"chosen":""}`} onClick={()=>applyTemplate(t)}><div className="mini-card" style={{background:t.bg}}><div className="mini-logo">সত্যের প্রহর</div><div className="mini-title">{t.headline}</div><div className="mini-sub" style={{color:t.accent}}>{t.subheadline}</div><div className="mini-band" style={{background:t.accent}}/></div><span>{t.name}</span></button>)}</div><button className="wide-btn" onClick={()=>applyTemplate({...templates[0],id:"custom",name:"New custom layout"})}><Plus size={16}/> Create new template</button><div className="reference-note"><img src="/assets/reference-news-card.jpg"/><div><b>Reference layout loaded</b><small>Based on your uploaded Bangla news card.</small></div></div></>}
    {activeTab==="Uploads"&&<div className="upload-box"><Upload size={28}/><b>Upload photos & logos</b><p>Use JPG, PNG or WebP files.</p><label className="wide-btn">Upload image<input type="file" accept="image/*" hidden onChange={e=>uploadImage(e.target.files?.[0])}/></label><label className="wide-btn secondary">Add channel logo<input type="file" accept="image/*" hidden onChange={e=>addUploadedLogo(e.target.files?.[0])}/></label><img className="ref-logo" src="/assets/sotter-prohor-logo.jpg" alt="সত্যের প্রহর logo"/><small>Your uploaded channel logo is included in project assets.</small></div>}
    {activeTab==="Text"&&<div className="tool-list"><button onClick={()=>addText("নতুন শিরোনাম",380,"#111111",42)}><Type/> Add headline</button><button onClick={()=>addText("সাবহেডলাইন লিখুন",475,accent,40)}><Bold/> Add subheadline</button><button onClick={()=>addText("সত্যের পথে, মানুষের পাশে",620,"#222222",20,false)}><Plus/> Add body text</button><p className="hint">Select a text object on the canvas to edit it in Properties.</p></div>}
    {activeTab==="Elements"&&<div className="tool-list"><button onClick={addRect}><Shapes/> Add rectangle</button><button onClick={addPhotoPlaceholder}><ImageIcon/> Add photo placeholder</button><button onClick={()=>addText("●",140,accent,44)}><Sparkles/> Add accent symbol</button></div>}
    {activeTab==="Layers"&&<div className="layer-list">{objects.slice().reverse().map((o,i)=><button key={i} onClick={()=>{canvas.current?.setActiveObject(o);canvas.current?.requestRenderAll();setSelectedObject(o);}}><Layers size={15}/><span>{renameLayer(o).slice(0,25)}</span></button>)}</div>}
    {activeTab==="Settings"&&<div className="settings-box"><label>Design name<input value={selectedName} onChange={e=>setSelectedName(e.target.value)}/></label><label>Canvas format<select value={selectedType} onChange={e=>setSelectedType(e.target.value)}><option>Facebook Portrait · 1080 × 1350</option><option>Instagram Square · 1080 × 1080</option><option>Facebook Landscape · 1200 × 630</option><option>Story · 1080 × 1920</option></select></label><p className="hint">MVP preview uses a 540 × 675 editor canvas. Export is rendered at 2× resolution.</p></div>}
   </aside>
   <main className="editor"><div className="canvas-toolbar"><span>Canvas · 1080 × 1350</span><div><button onClick={undo}><Undo2 size={16}/></button><button onClick={redo}><Redo2 size={16}/></button><button onClick={deleteSelected}><Trash2 size={16}/></button></div></div><div className="canvas-wrap"><div className="canvas-shadow"><canvas ref={canvasEl}/></div></div><div className="editor-foot"><span>Tip: click a text layer to select it, then edit its properties.</span><span>Autoscale preview · 50%</span></div></main>
   <aside className="right-panel"><div className="right-tabs"><b>Properties</b><span>Layers</span><span>Settings</span></div>
    {selectedObject&&selectedProps?.type==="Text"?<div className="properties"><h3>Text settings</h3><label>Text<textarea value={selectedProps.text||""} onChange={e=>setSelectedProp("text",e.target.value)}/></label><label>Font family<select value={selectedProps.fontFamily||FONT} onChange={e=>setSelectedProp("fontFamily",e.target.value)}><option>Hind Siliguri</option><option>Noto Sans Bengali</option><option>Arial</option></select></label><label>Font size <b>{Math.round(selectedProps.fontSize||24)} px</b><input type="range" min="12" max="76" value={selectedProps.fontSize||24} onChange={e=>setSelectedProp("fontSize",Number(e.target.value))}/></label><label>Text color<input type="color" value={typeof selectedProps.fill==="string"&&selectedProps.fill.startsWith("#")?selectedProps.fill:"#111111"} onChange={e=>setSelectedProp("fill",e.target.value)}/></label><label>Alignment<select value={selectedProps.textAlign||"center"} onChange={e=>setSelectedProp("textAlign",e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label><button className="wide-btn secondary" onClick={()=>setSelectedProp("fontWeight",selectedProps.fontWeight==="bold"?"normal":"bold")}><Bold size={15}/> Toggle bold</button></div>:<div className="properties"><h3>{selectedObject?"Object settings":"Quick content editor"}</h3><label>Main headline<input value={headline} onChange={e=>updateText("headline",e.target.value)}/></label><label>Subheadline<input value={subheadline} onChange={e=>updateText("subheadline",e.target.value)}/></label><label>Channel name<input value={brand} onChange={e=>updateText("brand",e.target.value)}/></label><label>Date / source<input value={dateText} onChange={e=>updateText("date",e.target.value)}/></label><label>Accent color<input type="color" value={accent} onChange={e=>changeAccent(e.target.value)}/></label><label>Headline size <b>{fontSize}px</b><input type="range" min="24" max="68" value={fontSize} onChange={e=>setFontSize(Number(e.target.value))}/></label></div>}
    <div className="layers-bottom"><h3><Layers size={16}/> Layers <span>{objects.length}</span></h3>{objects.slice().reverse().slice(0,8).map((o,i)=><button key={i} className="layer-row" onClick={()=>{canvas.current?.setActiveObject(o);canvas.current?.requestRenderAll();setSelectedObject(o);}}><span>◉</span>{renameLayer(o).slice(0,23)||"Shape"}<small>⋮</small></button>)}</div>
    <div className="cloud-save"><h3>Workspace</h3>{user?<><p className="signed">Signed in: {user.email}</p><button className="wide-btn" onClick={saveDesign} disabled={busy}><Save size={16}/> Save to cloud</button><div className="saved-list">{savedDesigns.map(row=><button key={row.id} onClick={()=>openSaved(row)}>{row.name}</button>)}</div></>:<><p>Sign in to save and manage designs across devices.</p><input id="email-login" type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)}/><button className="wide-btn" onClick={signIn} disabled={busy}><LogIn size={16}/> Email me a sign-in link</button><button className="wide-btn secondary" onClick={saveDesign}><Save size={16}/> Save local draft</button></>}</div>
   </aside>
  </div>
 </div>;
}