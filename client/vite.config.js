import {rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const desktop=process.env.VOLNA_DESKTOP_BUILD==='1';
export default defineConfig({
 base:'./',
 plugins:[{name:'omit-production-demo',closeBundle(){
  rmSync(new URL('./dist/demo',import.meta.url),{recursive:true,force:true});
  rmSync(new URL('./dist/landing.html',import.meta.url),{force:true});
 }}],
 build:{rollupOptions:{
  // Only the web build serves the Qt call host. The Electron builder copies index.html only.
  input:desktop?undefined:{
   main:fileURLToPath(new URL('./index.html',import.meta.url)),
   nativeCall:fileURLToPath(new URL('./native-call.html',import.meta.url))
  },
  output:{
   manualChunks(id){
    if(/\/node_modules\/(react|react-dom|scheduler)\//.test(id))return 'react';
    if(id.endsWith('/web-k-icons.mjs'))return 'icons';
    if(id.includes('/node_modules/@capacitor/'))return 'capacitor';
   }
  }
 }},
 ...(desktop?{publicDir:'.desktop-public'}:{}),
 server:{proxy:{'/api':'http://127.0.0.1:3000'}}
});
