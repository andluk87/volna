const WINDOW_TITLEBAR_HEIGHT=28;
function windowChromeTheme(theme){
 if(!['light','dark'].includes(theme))throw Error('Invalid window theme');
 return theme==='light'?{color:'#f1f1f1',symbolColor:'#707579',background:'#ffffff'}:{color:'#242f3d',symbolColor:'#7f91a4',background:'#17212b'};
}
// The renderer reserves 28 CSS pixels. The native overlay uses DIP, so only
// the page zoom (not the monitor scale factor) belongs in this conversion.
const overlayHeight=zoom=>Math.round(WINDOW_TITLEBAR_HEIGHT*zoom);
function windowChromeOptions(platform,zoom=1){
 if(platform!=='win32')return {};
 const {color,symbolColor}=windowChromeTheme('dark');
 return {titleBarStyle:'hidden',titleBarOverlay:{color,symbolColor,height:overlayHeight(zoom)}};
}
function applyWindowChrome(window,theme,platform,zoom=1){
 const {color,symbolColor,background}=windowChromeTheme(theme);
 if(platform!=='win32'||!window||window.isDestroyed())return false;
 window.setBackgroundColor(background);window.setTitleBarOverlay({color,symbolColor,height:overlayHeight(zoom)});return true;
}
function applyWindowZoom(window,zoom,overlay){
 window.webContents.setZoomFactor(zoom);
 if(overlay)window.setTitleBarOverlay({height:overlayHeight(zoom)});
}
module.exports={WINDOW_TITLEBAR_HEIGHT,windowChromeTheme,windowChromeOptions,applyWindowChrome,applyWindowZoom};
