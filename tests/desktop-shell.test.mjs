import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const require=createRequire(import.meta.url);
const {readWindowState,trackWindowState,windowGeometry,watchDisplays,fitWindow,trackWindowLifetime,screenPickerGeometry,showWindowWhenReady,interceptDeferredUpdate}=require('../client/electron/window-state.cjs');
const {windowChromeOptions,applyWindowChrome,applyWindowZoom}=require('../client/electron/window-chrome.cjs');

const primary={workArea:{x:0,y:0,width:1280,height:680},scaleFactor:1.5};
const left={workArea:{x:-1920,y:40,width:1920,height:1040},scaleFactor:1};
function displays(){
 const screen=new EventEmitter();
 screen.all=[left,primary];
 screen.getPrimaryDisplay=()=>primary;
 screen.getAllDisplays=()=>screen.all;
 return screen;
}

class Window extends EventEmitter {
 bounds={x:-1200,y:100,width:900,height:700};
 minimum=[390,500];
 isDestroyed(){return !!this.destroyed;}
 isVisible(){return !this.hidden;}
 isMinimized(){return !!this.minimized;}
 isMaximized(){return !!this.maximized;}
 isFullScreen(){return !!this.fullscreen;}
 getBounds(){return this.bounds;}
 getNormalBounds(){return this.bounds;}
 getMinimumSize(){return this.minimum;}
 setMinimumSize(...size){this.minimum=size;}
 setBounds(bounds){this.bounds=bounds;}
 hide(){this.hidden=true;}
 close(){
  let prevented=false;
  this.emit('close',{preventDefault(){prevented=true;}});
  if(!prevented){this.destroyed=true;this.emit('closed');}
 }
}

function stateFile(t){
 const dir=mkdtempSync(join(tmpdir(),'volna-window-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return join(dir,'window-state.json');
}

test('invalid saved window settings do not break startup',t=>{
 const file=stateFile(t);
 for(const input of ['null','[]','"bad"','broken']){
  writeFileSync(file,input);
  assert.deepEqual(readWindowState(file),{});
 }
});

test('restore defaults to the primary work area even when it is listed second',()=>{
 const screen=displays();
 assert.deepEqual(windowGeometry({},screen),{x:50,y:0,width:1180,height:680,minWidth:390,minHeight:500});
 assert.deepEqual(windowGeometry({x:-2600,y:400,width:420,height:540},screen),
                  {x:430,y:70,width:420,height:540,minWidth:390,minHeight:500});
});

test('detaching a display and changing its DPI repositions hidden windows without forcing a restore',()=>{
 const screen=displays(),chat=new Window(),main=new Window();
 main.hidden=true;
 chat.maximized=true;
 watchDisplays(screen,new Set([main,chat]));
 screen.all=[primary];
 screen.emit('display-removed',{},left);
 assert.deepEqual(main.bounds,{x:190,y:0,width:900,height:680});
 assert.equal(main.hidden,true);
 assert.equal(chat.bounds.x,-1200);
 chat.maximized=false;
 fitWindow(chat,screen);
 assert.deepEqual(chat.bounds,main.bounds);
 const small={workArea:{x:0,y:30,width:380,height:450},scaleFactor:2};
 screen.getPrimaryDisplay=()=>small;
 screen.all=[small];
 screen.emit('display-metrics-changed',{},small,['scaleFactor','workArea']);
 assert.deepEqual(main.bounds,small.workArea);
 assert.deepEqual(main.minimum,[380,450]);
 assert.deepEqual(windowGeometry({},screen),{...small.workArea,minWidth:380,minHeight:450});
});

test('closing a minimized maximized window preserves the normal bounds and maximize state',t=>{
 const file=stateFile(t),win=new Window();
 trackWindowState(win,file);
 win.maximized=true;
 win.emit('maximize');
 win.minimized=true;
 win.maximized=false;
 win.close();
 assert.deepEqual(readWindowState(file),{...win.bounds,maximized:true});
});

test('the 28 CSS pixel title bar follows manual zoom at creation, theme and preference changes',()=>{
 const calls=[],window={isDestroyed:()=>false,webContents:{setZoomFactor:zoom=>calls.push(zoom)},
  setBackgroundColor:()=>{},setTitleBarOverlay:options=>calls.push(options.height)};
 for(const zoom of [.75,1,1.25,1.5,2]){
  const expected=Math.round(28*zoom);
  assert.equal(windowChromeOptions('win32',zoom).titleBarOverlay.height,expected);
  applyWindowChrome(window,'light','win32',zoom);
  assert.equal(calls.at(-1),expected);
  applyWindowZoom(window,zoom,true);
  assert.deepEqual(calls.slice(-2),[zoom,expected]);
 }
 calls.length=0;
 applyWindowZoom(window,1.5,false);
 assert.deepEqual(calls,[1.5],'native system frame must not receive overlay calls');
});

test('without a tray the last chat requests a normal app quit even when hidden notification windows exist',async()=>{
 const main=new Window(),chat=new Window(),windows=new Set();
 let quits=0;
 const options={main,windows,hasTray:()=>false,isQuitting:()=>false,quit:()=>quits++};
 trackWindowLifetime(main,options);
 trackWindowLifetime(chat,options);
 main.close();
 assert.equal(main.hidden,true);
 assert.equal(main.isDestroyed(),false,'the main IPC target stays live while a chat is open');
 assert.equal(quits,0);
 chat.close();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(quits,1);
});

test('closing to tray keeps the main window alive, and turning tray off lets the next close exit',async()=>{
 const main=new Window(),windows=new Set();
 let tray=true,quits=0;
 trackWindowLifetime(main,{main,windows,hasTray:()=>tray,isQuitting:()=>quits>0,quit:()=>quits++});
 main.close();
 assert.equal(main.hidden,true);
 assert.equal(quits,0);
 main.hidden=false;
 tray=false;
 main.close();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(quits,1);
 main.close();
 assert.equal(windows.size,0);
 assert.equal(main.isDestroyed(),true);
});

test('the screen picker fits the parent display when DPI or taskbar leaves less than 900 by 650 DIP',()=>{
 const area={x:-800,y:30,width:800,height:540};
 assert.deepEqual(screenPickerGeometry({x:-790,y:50,width:600,height:500},area),{...area,minWidth:520,minHeight:400});
 const small={x:1000,y:-30,width:500,height:380};
 assert.deepEqual(screenPickerGeometry(small,small),{...small,minWidth:500,minHeight:380});
 const centered=screenPickerGeometry({x:-1500,y:140,width:1000,height:800},left.workArea);
 assert.equal(centered.x,-1450);
 assert.equal(centered.y,215);
});

test('maximized startup waits for the renderer before any call which reveals the window',()=>{
 for(const maximized of [true,false]){
  const calls=[],window=new EventEmitter();
  window.show=()=>calls.push('show');
  window.maximize=()=>calls.push('maximize');
  showWindowWhenReady(window,maximized);
  assert.deepEqual(calls,[]);
  window.emit('ready-to-show');
  window.emit('ready-to-show');
  assert.deepEqual(calls,maximized?['maximize','show']:['show']);
 }
});

test('a deferred update keeps the window accessible while a session write, call or transfer prevents restart',async()=>{
 const {createUpdates}=require('../client/electron/updates.cjs');
 const updater=new EventEmitter();
 updater.checkForUpdates=async()=>updater.emit('update-available',{version:'new'});
 updater.downloadUpdate=async()=>updater.emit('update-downloaded',{version:'new'});
 let busy=true,call=false,installs=0,prevented=0,shown=0;
 const updates=createUpdates({updater,version:'old',supported:true,publish:()=>{},install:()=>installs++,
  isSessionBusy:()=>busy,inCall:()=>call});
 const quit=()=>interceptDeferredUpdate({preventDefault:()=>prevented++},updates,()=>shown++);
 assert.equal(quit(),false);
 await updates.check();
 updates.defer();
 assert.equal(quit(),true);
 assert.equal(shown,1);
 call=true;
 busy=false;
 assert.equal(quit(),true);
 assert.equal(shown,2);
 assert.equal(installs,0);
 call=false;
 assert.equal(quit(),true);
 assert.equal(installs,1);
 assert.equal(quit(),false,'the actual installer quit must be allowed through');
 assert.equal(shown,2);
 assert.equal(prevented,3);
});
